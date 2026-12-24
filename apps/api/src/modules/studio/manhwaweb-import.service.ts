import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
} from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { saveCoverBuffer } from "../../infrastructure/storage/covers";
import { discardFiles } from "../../infrastructure/storage/object-storage";
import { StudioAccessService } from "./studio-access.service";
import { ManhwaWebClient } from "./manhwaweb.client";
import {
  isValidSourceId,
  MANHWAWEB_SOURCE,
  mapManhwaWebSearchItem,
  mapManhwaWebWork,
  normalizeTitle,
  numericKey,
  parseChapterNumber,
  slugFromLink,
  type ManhwaWebChapterRef,
  type ManhwaWebSearchItem,
  type WorkTypeValue,
} from "./manhwaweb.mapper";
import { parseAliases, parseGenres } from "./work.validation";

const MAX_IMPORT_CHAPTERS = 500;
const REFRESH_CONCURRENCY = 3;
const MAX_COVER_BYTES = 10 * 1024 * 1024;

type SearchResultDto = {
  items: ManhwaWebSearchItem[];
  page: number;
  hasMore: boolean;
};

type PreviewDto = {
  sourceId: string;
  title: string;
  alternativeTitle: string | null;
  synopsis: string;
  author: string;
  artist: string | null;
  type: WorkTypeValue;
  demography: string | null;
  contentRating: string | null;
  statusLabel: string | null;
  genres: string[];
  aliases: string[];
  coverUrl: string | null;
  chapters: Array<{ number: string; title: string | null; versions: number }>;
  unavailableChapterCount: number;
  alreadyImported: boolean;
  existingWorkId: string | null;
};

type ImportResultDto = {
  workId: string;
  title: string;
  chaptersQueued: number;
  chapterNumbers: string[];
  coverImported: boolean;
  warnings: string[];
};

type RefreshReportDto = {
  checked: number;
  matched: number;
  upToDate: number;
  chaptersQueued: number;
  updated: Array<{
    workId: string;
    title: string;
    sourceId: string;
    matchedBy: "source" | "title";
    addedChapters: string[];
  }>;
  skipped: Array<{ workId: string; title: string; reason: string }>;
  errors: Array<{ workId: string; title: string; reason: string }>;
};

type RefreshWorkRow = Prisma.WorkGetPayload<{
  select: {
    id: true;
    title: true;
    source: true;
    sourceId: true;
    aliases: { select: { value: true } };
    chapters: { select: { number: true; editorialOrder: true } };
  };
}>;

type RefreshOneOutcome =
  | {
      kind: "updated";
      matched: true;
      workId: string;
      title: string;
      sourceId: string;
      matchedBy: "source" | "title";
      addedChapters: string[];
    }
  | { kind: "upToDate"; matched: true }
  | { kind: "skipped"; matched: boolean; reason: string }
  | { kind: "error"; matched: boolean; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isUniqueConstraintError(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

function parsePage(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") return 0;
  if (typeof raw !== "string" || !/^\d{1,2}$/.test(raw)) {
    throw new BadRequestException("La página indicada no es válida.");
  }
  const page = Number(raw);
  if (!Number.isInteger(page) || page < 0 || page > 50) {
    throw new BadRequestException("La página indicada no es válida.");
  }
  return page;
}

@Injectable()
export class ManhwaWebImportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: StudioAccessService,
    private readonly client: ManhwaWebClient,
  ) {}

  async search(
    req: IncomingMessage,
    queryRaw: unknown,
    pageRaw: unknown,
  ): Promise<SearchResultDto> {
    await this.access.user(req);
    const query = typeof queryRaw === "string" ? queryRaw.trim() : "";
    if (!query || query.length > 100) {
      throw new BadRequestException(
        "Escribe un título de hasta 100 caracteres para buscar.",
      );
    }
    const page = parsePage(pageRaw);
    const result = await this.client.search(query, page);
    const mapped = result.items
      .map((raw) => mapManhwaWebSearchItem(raw))
      .filter((item): item is ManhwaWebSearchItem => item !== null);
    const unique = new Map<string, ManhwaWebSearchItem>();
    for (const item of mapped) {
      if (!unique.has(item.sourceId)) unique.set(item.sourceId, item);
    }
    const sourceIds = [...unique.keys()];
    const linked = sourceIds.length
      ? await this.db.work.findMany({
          where: { source: MANHWAWEB_SOURCE, sourceId: { in: sourceIds } },
          select: { id: true, sourceId: true },
        })
      : [];
    const linkedBySourceId = new Map(
      linked
        .filter((work): work is { id: string; sourceId: string } =>
          Boolean(work.sourceId),
        )
        .map((work) => [work.sourceId, work.id]),
    );
    const items = [...unique.values()]
      .map((item) => {
        const existingWorkId = linkedBySourceId.get(item.sourceId) ?? null;
        return {
          ...item,
          alreadyImported: Boolean(existingWorkId),
          existingWorkId,
        };
      })
      .sort((a, b) => Number(b.alreadyImported) - Number(a.alreadyImported));
    return { items, page, hasMore: result.hasMore };
  }

  async image(
    req: IncomingMessage,
    url: unknown,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    await this.access.user(req);
    if (typeof url !== "string" || !url) {
      throw new BadRequestException("Falta indicar la imagen.");
    }
    return this.client.fetchImage(url);
  }

  async preview(req: IncomingMessage, sourceId: string): Promise<PreviewDto> {
    await this.access.user(req);
    if (!isValidSourceId(sourceId)) {
      throw new BadRequestException(
        "El identificador de la obra no es válido.",
      );
    }
    const rawWork = await this.client.getWork(sourceId);
    const mapped = mapManhwaWebWork(rawWork, sourceId);
    const existing = await this.db.work.findFirst({
      where: { source: MANHWAWEB_SOURCE, sourceId: mapped.sourceId },
      select: { id: true },
    });
    const importable = mapped.chapters.filter(
      (chapter) => chapter.links.length > 0,
    );
    return {
      sourceId: mapped.sourceId,
      title: mapped.title,
      alternativeTitle: mapped.alternativeTitle,
      synopsis: mapped.synopsis,
      author: mapped.author,
      artist: mapped.artist,
      type: mapped.type,
      demography: mapped.demography,
      contentRating: mapped.contentRating,
      statusLabel: mapped.statusLabel,
      genres: mapped.genres,
      aliases: mapped.aliases,
      coverUrl: mapped.coverUrl,
      chapters: importable.map((chapter) => ({
        number: chapter.number,
        title: null,
        versions: chapter.links.length,
      })),
      unavailableChapterCount: mapped.unavailableChapterCount,
      alreadyImported: Boolean(existing),
      existingWorkId: existing?.id ?? null,
    };
  }

  async importWork(
    req: IncomingMessage,
    body: unknown,
  ): Promise<ImportResultDto> {
    const user = await this.access.user(req, true);
    if (!isRecord(body)) {
      throw new BadRequestException("Revisa los datos de la importación.");
    }
    const sourceId = body.sourceId;
    if (!isValidSourceId(sourceId)) {
      throw new BadRequestException(
        "El identificador de la obra no es válido.",
      );
    }
    const rawChapterNumbers = body.chapterNumbers;
    if (
      !Array.isArray(rawChapterNumbers) ||
      rawChapterNumbers.length < 1 ||
      rawChapterNumbers.length > MAX_IMPORT_CHAPTERS
    ) {
      throw new BadRequestException(
        `Selecciona entre 1 y ${MAX_IMPORT_CHAPTERS} capítulos para importar.`,
      );
    }
    const requested: Array<{ number: number; text: string; key: string }> = [];
    const requestedKeys = new Set<string>();
    for (const rawNumber of rawChapterNumbers) {
      if (typeof rawNumber !== "string") {
        throw new BadRequestException("Número de capítulo no válido.");
      }
      const parsed = parseChapterNumber(rawNumber);
      if (!parsed) {
        throw new BadRequestException("Número de capítulo no válido.");
      }
      const key = numericKey(parsed.number);
      if (requestedKeys.has(key)) continue;
      requestedKeys.add(key);
      requested.push({ number: parsed.number, text: parsed.text, key });
    }
    if (!requested.length) {
      throw new BadRequestException("Selecciona al menos un capítulo.");
    }

    const rawWork = await this.client.getWork(sourceId);
    const mapped = mapManhwaWebWork(rawWork, sourceId);
    const existing = await this.db.work.findFirst({
      where: { source: MANHWAWEB_SOURCE, sourceId: mapped.sourceId },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException("Esta obra ya fue importada en el estudio.");
    }

    const availableByKey = new Map<
      string,
      ManhwaWebChapterRef & { slug: string }
    >();
    for (const chapter of mapped.chapters) {
      if (!chapter.links.length) continue;
      const slug = slugFromLink(chapter.links[0]!);
      if (!slug) continue;
      availableByKey.set(numericKey(chapter.numeric), { ...chapter, slug });
    }
    const missing: string[] = [];
    const selected: Array<ManhwaWebChapterRef & { slug: string }> = [];
    for (const item of requested) {
      const chapter = availableByKey.get(item.key);
      if (!chapter) {
        missing.push(item.text);
      } else {
        selected.push(chapter);
      }
    }
    if (missing.length) {
      const preview = missing.slice(0, 10).join(", ");
      throw new BadRequestException(
        `Capítulos no disponibles en ManhwaWeb: ${preview}${missing.length > 10 ? "…" : ""}.`,
      );
    }
    selected.sort((a, b) => a.numeric - b.numeric);

    const baseSlug =
      mapped.title
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 80) || "obra";
    const slug = `${baseSlug}-${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
    const aliasMap = parseAliases(mapped.aliases);
    const genres = parseGenres(mapped.genres);

    let workId: string;
    try {
      workId = await this.db.$transaction(async (tx) => {
        const work = await tx.work.create({
          data: {
            slug,
            title: mapped.title,
            synopsis: mapped.synopsis,
            author: mapped.author,
            artist: mapped.artist,
            demography: mapped.demography,
            category: null,
            contentRating: mapped.contentRating,
            releaseYear: null,
            language: "es",
            type: mapped.type,
            status: "DRAFT",
            downloadsEnabled: false,
            source: MANHWAWEB_SOURCE,
            sourceId: mapped.sourceId,
            assignments: { create: { userId: user.id } },
            ...(aliasMap.size
              ? {
                  aliases: {
                    create: [...aliasMap.entries()].map(
                      ([normalized, value]) => ({ normalized, value }),
                    ),
                  },
                }
              : {}),
          },
        });
        for (const rawGenre of genres) {
          const genre = await tx.genre.upsert({
            where: { name: rawGenre },
            create: { name: rawGenre },
            update: { name: rawGenre },
          });
          await tx.workGenre.create({
            data: { workId: work.id, genreId: genre.id },
          });
        }
        for (let index = 0; index < selected.length; index += 1) {
          const chapter = selected[index]!;
          const uploadedDate = chapter.uploadedAt
            ? new Date(chapter.uploadedAt)
            : null;
          const chapterRow = await tx.chapter.create({
            data: {
              workId: work.id,
              number: chapter.number,
              title: null,
              editorialOrder: index + 1,
              status: "PROCESSING",
              ...(uploadedDate
                ? { publishedAt: uploadedDate, createdAt: uploadedDate }
                : {}),
              revisions: {
                create: {
                  revision: 1,
                  status: "PROCESSING",
                  createdById: user.id,
                  pageCount: 0,
                },
              },
            },
            include: { revisions: { orderBy: { revision: "desc" }, take: 1 } },
          });
          const revision = chapterRow.revisions[0]!;
          await tx.job.create({
            data: {
              type: "IMPORT_PROCESSING",
              idempotencyKey: `import:${revision.id}`,
              ownerId: user.id,
              workId: work.id,
              chapterId: chapterRow.id,
              revisionId: revision.id,
              payload: {
                kind: "remote-images",
                source: MANHWAWEB_SOURCE,
                sourceWorkId: mapped.sourceId,
                chapterSlug: chapter.slug,
                chapterNumber: chapter.number,
                ...(chapter.coverRemoteUrl
                  ? { coverUrl: chapter.coverRemoteUrl }
                  : {}),
              },
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            actorId: user.id,
            action: "WORK_IMPORTED",
            subjectType: "Work",
            subjectId: work.id,
            metadata: {
              source: MANHWAWEB_SOURCE,
              sourceId: mapped.sourceId,
              chapters: selected.length,
            },
          },
        });
        return work.id;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const already = await this.db.work.findFirst({
          where: { source: MANHWAWEB_SOURCE, sourceId: mapped.sourceId },
          select: { id: true },
        });
        if (already) {
          throw new ConflictException(
            "Esta obra ya fue importada en el estudio.",
          );
        }
      }
      throw error;
    }

    let coverImported = false;
    const warnings: string[] = [];
    if (mapped.coverRemoteUrl) {
      let storedKey: string | null = null;
      try {
        const { bytes } = await this.client.fetchImage(
          mapped.coverRemoteUrl,
          fetch,
          MAX_COVER_BYTES,
        );
        const saved = await saveCoverBuffer(workId, bytes);
        storedKey = saved.key;
        await this.db.work.update({
          where: { id: workId },
          data: { coverObjectKey: saved.key },
        });
        coverImported = true;
      } catch {
        if (storedKey) await discardFiles([{ key: storedKey }]);
        warnings.push(
          "La obra se importó, pero no se pudo guardar la portada.",
        );
      }
    } else {
      warnings.push("La obra no tiene una portada compatible.");
    }

    return {
      workId,
      title: mapped.title,
      chaptersQueued: selected.length,
      chapterNumbers: selected.map((chapter) => chapter.number),
      coverImported,
      warnings,
    };
  }

  async refresh(
    req: IncomingMessage,
    onlyOngoing = false,
  ): Promise<RefreshReportDto> {
    const user = await this.access.user(req, true);
    const works = await this.db.work.findMany({
      where: {
        AND: [
          user.admin ? {} : { assignments: { some: { userId: user.id } } },
          onlyOngoing
            ? {
                status: "ONGOING",
                source: MANHWAWEB_SOURCE,
                sourceId: { not: null },
              }
            : { status: { not: "WITHDRAWN" } },
        ],
      },
      select: {
        id: true,
        title: true,
        source: true,
        sourceId: true,
        aliases: { select: { value: true } },
        chapters: { select: { number: true, editorialOrder: true } },
      },
      orderBy: { updatedAt: "desc" },
    });
    const report: RefreshReportDto = {
      checked: works.length,
      matched: 0,
      upToDate: 0,
      chaptersQueued: 0,
      updated: [],
      skipped: [],
      errors: [],
    };
    if (!works.length) return report;

    const linkedWorks = await this.db.work.findMany({
      where: { source: MANHWAWEB_SOURCE, sourceId: { not: null } },
      select: { id: true, sourceId: true },
    });
    const linkedBySourceId = new Map<string, string>();
    for (const linked of linkedWorks) {
      if (linked.sourceId && !linkedBySourceId.has(linked.sourceId)) {
        linkedBySourceId.set(linked.sourceId, linked.id);
      }
    }
    const searchCache = new Map<
      string,
      Awaited<ReturnType<ManhwaWebClient["search"]>>
    >();
    const outcomes: RefreshOneOutcome[] = new Array(works.length);
    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(REFRESH_CONCURRENCY, works.length) },
      async () => {
        for (;;) {
          const index = cursor;
          cursor += 1;
          if (index >= works.length) return;
          outcomes[index] = await this.refreshOne(
            works[index]!,
            user.id,
            linkedBySourceId,
            searchCache,
          );
        }
      },
    );
    await Promise.all(workers);

    for (let index = 0; index < works.length; index += 1) {
      const work = works[index]!;
      const outcome = outcomes[index]!;
      if (outcome.matched) report.matched += 1;
      if (outcome.kind === "updated") {
        report.updated.push({
          workId: outcome.workId,
          title: outcome.title,
          sourceId: outcome.sourceId,
          matchedBy: outcome.matchedBy,
          addedChapters: outcome.addedChapters,
        });
        report.chaptersQueued += outcome.addedChapters.length;
      } else if (outcome.kind === "upToDate") {
        report.upToDate += 1;
      } else if (outcome.kind === "skipped") {
        report.skipped.push({
          workId: work.id,
          title: work.title,
          reason: outcome.reason,
        });
      } else {
        report.errors.push({
          workId: work.id,
          title: work.title,
          reason: outcome.reason,
        });
      }
    }
    return report;
  }

  private errorReason(error: unknown): string {
    if (error instanceof HttpException) {
      const message = error.message;
      if (typeof message === "string" && message.trim()) return message;
    }
    return "No se pudo consultar ManhwaWeb.";
  }

  private async findSourceWorkByTitle(
    work: RefreshWorkRow,
    searchCache: Map<string, Awaited<ReturnType<ManhwaWebClient["search"]>>>,
  ): Promise<string | null> {
    const queries: string[] = [];
    for (const candidate of [
      work.title,
      ...work.aliases.map((alias) => alias.value),
    ]) {
      const trimmed = candidate.trim();
      if (!trimmed) continue;
      const key = normalizeTitle(trimmed) || trimmed.toLowerCase();
      if (
        queries.some(
          (query) => (normalizeTitle(query) || query.toLowerCase()) === key,
        )
      ) {
        continue;
      }
      queries.push(trimmed.slice(0, 100));
      if (queries.length >= 3) break;
    }
    const targetTitles = new Set(
      queries.map((query) => normalizeTitle(query)).filter(Boolean),
    );
    if (!targetTitles.size) return null;
    for (const query of queries) {
      const cacheKey = normalizeTitle(query) || query.toLowerCase();
      let result = searchCache.get(cacheKey);
      if (!result) {
        result = await this.client.search(query, 0);
        searchCache.set(cacheKey, result);
      }
      for (const item of result.items) {
        if (!isValidSourceId(item._id)) continue;
        const names = [item.name_esp, item.the_real_name, item.name_raw].filter(
          (name): name is string => typeof name === "string",
        );
        if (names.some((name) => targetTitles.has(normalizeTitle(name)))) {
          return item._id;
        }
      }
    }
    return null;
  }

  private async refreshOne(
    work: RefreshWorkRow,
    userId: string,
    linkedBySourceId: Map<string, string>,
    searchCache: Map<string, Awaited<ReturnType<ManhwaWebClient["search"]>>>,
  ): Promise<RefreshOneOutcome> {
    let matchedBy: "source" | "title" | null = null;
    let sourceId: string | null = null;
    const linkedBySource =
      work.source === MANHWAWEB_SOURCE && isValidSourceId(work.sourceId);

    if (linkedBySource && work.sourceId) {
      sourceId = work.sourceId;
      matchedBy = "source";
    } else {
      let matchId: string | null;
      try {
        matchId = await this.findSourceWorkByTitle(work, searchCache);
      } catch (error) {
        return {
          kind: "error",
          matched: false,
          reason: this.errorReason(error),
        };
      }
      if (!matchId) {
        return {
          kind: "skipped",
          matched: false,
          reason: "No se encontró una obra con el mismo título en ManhwaWeb.",
        };
      }
      const linkedTo = linkedBySourceId.get(matchId);
      if (linkedTo && linkedTo !== work.id) {
        return {
          kind: "skipped",
          matched: false,
          reason:
            "La obra de ManhwaWeb con ese título ya está vinculada a otra obra del estudio.",
        };
      }
      sourceId = matchId;
      matchedBy = "title";
    }

    let mapped: ReturnType<typeof mapManhwaWebWork>;
    try {
      const rawWork = await this.client.getWork(sourceId);
      mapped = mapManhwaWebWork(rawWork, sourceId);
    } catch (error) {
      const reason = this.errorReason(error);
      if (matchedBy === "source" && /no se encontró/i.test(reason)) {
        return {
          kind: "skipped",
          matched: false,
          reason: "La obra vinculada ya no está disponible en ManhwaWeb.",
        };
      }
      return { kind: "error", matched: false, reason };
    }

    const effectiveSourceId = mapped.sourceId;
    const effectiveMatchedBy = matchedBy;
    const existingKeys = new Set(
      work.chapters.map((chapter) => numericKey(Number(chapter.number))),
    );
    const newChapters = mapped.chapters
      .filter(
        (chapter) =>
          chapter.links.length > 0 &&
          !existingKeys.has(numericKey(chapter.numeric)),
      )
      .sort((a, b) => a.numeric - b.numeric);
    if (!newChapters.length) {
      return { kind: "upToDate", matched: true };
    }

    type TxOutcome =
      | { kind: "updated"; added: string[] }
      | { kind: "upToDate" }
      | { kind: "skipped"; reason: string };
    let txOutcome: TxOutcome;
    try {
      txOutcome = await this.db.$transaction(async (tx) => {
        const fresh = await tx.work.findUnique({
          where: { id: work.id },
          select: {
            id: true,
            status: true,
            source: true,
            sourceId: true,
            chapters: { select: { number: true, editorialOrder: true } },
          },
        });
        if (!fresh || fresh.status === "WITHDRAWN") {
          return {
            kind: "skipped",
            reason: "La obra cambió durante la actualización.",
          };
        }
        if (effectiveMatchedBy === "title") {
          if (
            fresh.source === MANHWAWEB_SOURCE &&
            fresh.sourceId &&
            fresh.sourceId !== effectiveSourceId
          ) {
            return {
              kind: "skipped",
              reason: "La obra ya está vinculada a otra obra de ManhwaWeb.",
            };
          }
          const other = await tx.work.findFirst({
            where: {
              source: MANHWAWEB_SOURCE,
              sourceId: effectiveSourceId,
              id: { not: work.id },
            },
            select: { id: true },
          });
          if (other) {
            return {
              kind: "skipped",
              reason:
                "La obra de ManhwaWeb con ese título ya está vinculada a otra obra del estudio.",
            };
          }
          await tx.work.update({
            where: { id: work.id },
            data: { source: MANHWAWEB_SOURCE, sourceId: effectiveSourceId },
          });
          linkedBySourceId.set(effectiveSourceId, work.id);
        }

        const existingNow = new Set(
          fresh.chapters.map((chapter) => numericKey(Number(chapter.number))),
        );
        const toAdd = newChapters.filter(
          (chapter) => !existingNow.has(numericKey(chapter.numeric)),
        );
        if (!toAdd.length) return { kind: "upToDate" };
        const prepared: Array<ManhwaWebChapterRef & { slug: string }> = [];
        for (const chapter of toAdd) {
          const slug = slugFromLink(chapter.links[0] ?? "");
          if (!slug) continue;
          prepared.push({ ...chapter, slug });
        }
        if (!prepared.length) return { kind: "upToDate" };
        let nextOrder =
          Math.max(
            0,
            ...fresh.chapters.map((chapter) => chapter.editorialOrder),
          ) + 1;
        const added: string[] = [];
        for (const chapter of prepared) {
          const uploadedDate = chapter.uploadedAt
            ? new Date(chapter.uploadedAt)
            : null;
          const chapterRow = await tx.chapter.create({
            data: {
              workId: work.id,
              number: chapter.numeric,
              title: null,
              editorialOrder: nextOrder,
              status: "PROCESSING",
              ...(uploadedDate
                ? { publishedAt: uploadedDate, createdAt: uploadedDate }
                : {}),
              revisions: {
                create: {
                  revision: 1,
                  status: "PROCESSING",
                  createdById: userId,
                  pageCount: 0,
                },
              },
            },
            include: { revisions: { orderBy: { revision: "desc" }, take: 1 } },
          });
          nextOrder += 1;
          const revision = chapterRow.revisions[0]!;
          await tx.job.create({
            data: {
              type: "IMPORT_PROCESSING",
              idempotencyKey: `import:${revision.id}`,
              ownerId: userId,
              workId: work.id,
              chapterId: chapterRow.id,
              revisionId: revision.id,
              payload: {
                kind: "remote-images",
                source: MANHWAWEB_SOURCE,
                sourceWorkId: effectiveSourceId,
                chapterSlug: chapter.slug,
                chapterNumber: chapter.number,
                ...(chapter.coverRemoteUrl
                  ? { coverUrl: chapter.coverRemoteUrl }
                  : {}),
              },
            },
          });
          added.push(chapter.number);
        }
        await tx.work.update({
          where: { id: work.id },
          data: { updatedAt: new Date() },
        });
        await tx.auditEvent.create({
          data: {
            actorId: userId,
            action: "WORK_REFRESHED",
            subjectType: "Work",
            subjectId: work.id,
            metadata: {
              source: MANHWAWEB_SOURCE,
              sourceId: effectiveSourceId,
              matchedBy: effectiveMatchedBy,
              addedChapters: added,
            },
          },
        });
        return { kind: "updated", added };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return {
          kind: "error",
          matched: false,
          reason:
            "No se pudieron agregar los capítulos: otra actualización está en curso.",
        };
      }
      return {
        kind: "error",
        matched: false,
        reason: "No se pudieron agregar los capítulos nuevos.",
      };
    }

    if (txOutcome.kind === "updated" && txOutcome.added.length) {
      return {
        kind: "updated",
        matched: true,
        workId: work.id,
        title: work.title,
        sourceId: effectiveSourceId,
        matchedBy: effectiveMatchedBy,
        addedChapters: txOutcome.added,
      };
    }
    if (txOutcome.kind === "skipped") {
      return { kind: "skipped", matched: false, reason: txOutcome.reason };
    }
    return { kind: "upToDate", matched: true };
  }

  private async resolveChapterMatch(
    req: IncomingMessage,
    chapterId: string,
    mutation: boolean,
  ) {
    const user = await this.access.user(req, mutation);
    const chapter = await this.db.chapter.findUnique({
      where: { id: chapterId },
      select: {
        id: true,
        workId: true,
        number: true,
        currentRevisionId: true,
        work: {
          select: {
            id: true,
            title: true,
            source: true,
            sourceId: true,
          },
        },
        revisions: {
          orderBy: { revision: "desc" },
          take: 1,
          select: {
            id: true,
            revision: true,
            pages: {
              orderBy: { position: "asc" },
              select: {
                id: true,
                position: true,
                width: true,
                height: true,
                bytes: true,
                originalName: true,
              },
            },
          },
        },
      },
    });
    if (!chapter) {
      throw new BadRequestException("No se encontró el capítulo.");
    }
    await this.access.assigned(chapter.workId, user.id, user.admin);
    if (
      chapter.work.source !== MANHWAWEB_SOURCE ||
      !chapter.work.sourceId ||
      !isValidSourceId(chapter.work.sourceId)
    ) {
      throw new BadRequestException(
        "Esta obra no está vinculada a ManhwaWeb.",
      );
    }

    const rawWork = await this.client.getWork(chapter.work.sourceId);
    const mapped = mapManhwaWebWork(rawWork, chapter.work.sourceId);
    const targetKey = numericKey(Number(chapter.number.toString()));
    const matched = mapped.chapters.find(
      (c) => numericKey(c.numeric) === targetKey,
    );
    const chapterSlug = matched?.links
      .map((link) => slugFromLink(link))
      .find((slug): slug is string => Boolean(slug));
    if (!matched || !chapterSlug) {
      throw new BadRequestException(
        `No se encontró el capítulo ${chapter.number.toString()} en ManhwaWeb.`,
      );
    }

    return { user, chapter, matched, chapterSlug, sourceId: chapter.work.sourceId };
  }

  async compareChapter(req: IncomingMessage, chapterId: string) {
    const { chapter, chapterSlug, sourceId } = await this.resolveChapterMatch(
      req,
      chapterId,
      false,
    );
    const remoteUrls = await this.client.getChapterImages(chapterSlug);
    const localRev = chapter.revisions[0];
    const localPages = (localRev?.pages ?? []).map((p) => ({
      id: p.id,
      position: p.position,
      width: p.width,
      height: p.height,
      bytes: Number(p.bytes),
      originalName: p.originalName,
      previewUrl: `/api/studio/pages/${encodeURIComponent(p.id)}/thumb`,
    }));
    const remotePages = remoteUrls.map((url, idx) => ({
      position: idx + 1,
      url,
      proxyUrl: `/api/studio/imports/manhwaweb/image?url=${encodeURIComponent(url)}`,
    }));

    return {
      chapterId: chapter.id,
      chapterNumber: chapter.number.toString(),
      sourceId,
      chapterSlug,
      localCount: localPages.length,
      remoteCount: remotePages.length,
      hasCountDifference: localPages.length !== remotePages.length,
      localPages,
      remotePages,
    };
  }

  async applyChapterUpdate(req: IncomingMessage, chapterId: string) {
    const { user, chapter, matched, chapterSlug, sourceId } =
      await this.resolveChapterMatch(req, chapterId, true);

    const created = await this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, chapter.workId, user.id);
      const activeJob = await tx.job.findFirst({
        where: {
          chapterId: chapter.id,
          type: "IMPORT_PROCESSING",
          status: { in: ["QUEUED", "PAUSED", "RUNNING"] },
        },
        select: { id: true },
      });
      if (activeJob) {
        throw new ConflictException(
          "Este capítulo ya tiene un procesamiento pendiente o en curso.",
        );
      }
      const nextRevisionNumber = (chapter.revisions[0]?.revision ?? 0) + 1;
      const revision = await tx.chapterRevision.create({
        data: {
          chapterId: chapter.id,
          revision: nextRevisionNumber,
          status: "PROCESSING",
          createdById: user.id,
        },
      });
      const job = await tx.job.create({
        data: {
          type: "IMPORT_PROCESSING",
          status: "QUEUED",
          idempotencyKey: `import:${revision.id}`,
          ownerId: user.id,
          workId: chapter.workId,
          chapterId: chapter.id,
          revisionId: revision.id,
          payload: {
            kind: "remote-images",
            source: MANHWAWEB_SOURCE,
            sourceWorkId: sourceId,
            chapterSlug,
            chapterNumber: matched.number,
            ...(matched.coverRemoteUrl
              ? { coverUrl: matched.coverRemoteUrl }
              : {}),
          },
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId: user.id,
          action: "CHAPTER_MANHWAWEB_UPDATE_QUEUED",
          subjectType: "Chapter",
          subjectId: chapter.id,
          metadata: {
            source: MANHWAWEB_SOURCE,
            sourceId,
            chapterSlug,
            revisionId: revision.id,
          },
        },
      });
      return { revisionId: revision.id, jobId: job.id };
    });

    return {
      queued: true,
      chapterId: chapter.id,
      ...created,
    };
  }
}
