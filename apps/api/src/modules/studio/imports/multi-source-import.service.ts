import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../../infrastructure/database/database.service";
import { saveCoverBuffer } from "../../../infrastructure/storage/covers";
import { discardFiles } from "../../../infrastructure/storage/object-storage";
import { StudioAccessService } from "../studio-access.service";
import {
  normalizeTitle,
  numericKey,
  parseChapterNumber,
} from "../manhwaweb.mapper";
import { parseAliases, parseGenres } from "../work.validation";
import {
  IMPORT_SOURCE_KEYS,
  IMPORT_SOURCE_LABELS,
  cleanInlineText,
  isGenericSourceId,
  isImportSourceKey,
  type ImportSourceAdapter,
  type ImportSourceKey,
  type SourceSearchCandidate,
  type SourceSearchItem,
  type SourceSearchPage,
  type SourceWorkInternal,
  type SourceWorkPreview,
} from "./import-source.types";
import { ManhwaWebSourceAdapter } from "./manhwaweb.adapter";
import { MangaDexSourceAdapter } from "./mangadex.adapter";
import { KomiwaSourceAdapter } from "./komiwa.adapter";
import { SomosTmoSourceAdapter } from "./somostmo.adapter";
import { groupSearchItems, type SearchGroup } from "./group-search";

const MAX_IMPORT_CHAPTERS = 2000;
const REFRESH_CONCURRENCY = 3;
const MAX_COVER_BYTES = 10 * 1024 * 1024;

type FlatSearchResultDto = {
  items: SourceSearchItem[];
  page: number;
  hasMore: boolean;
};

type SourceStatusDto = {
  source: ImportSourceKey;
  sourceLabel: string;
  count: number;
  hasMore: boolean;
  error: string | null;
};

type GroupedSearchResultDto = {
  query: string;
  page: number;
  groups: SearchGroup[];
  hasMore: boolean;
  sources: SourceStatusDto[];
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
    source: ImportSourceKey;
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
      source: ImportSourceKey;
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
export class MultiSourceImportService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MultiSourceImportService.name);
  private autoRefreshTimer: NodeJS.Timeout | null = null;
  private autoRefreshRunning = false;

  onModuleInit(): void {
    if (
      process.env.NODE_ENV === "test" ||
      process.env.AUTO_REFRESH_ONGOING !== "true"
    ) {
      return;
    }
    const rawHours = Number(process.env.AUTO_REFRESH_ONGOING_INTERVAL_HOURS ?? 6);
    const hours = Number.isFinite(rawHours)
      ? Math.max(1, Math.min(168, rawHours))
      : 6;
    const intervalMs = Math.round(hours * 60 * 60 * 1000);
    this.logger.log(
      `Revisión programada de obras ONGOING activa cada ${hours} h.`,
    );
    this.autoRefreshTimer = setInterval(() => {
      void this.runScheduledOngoingRefresh();
    }, intervalMs);
    this.autoRefreshTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.autoRefreshTimer) {
      clearInterval(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }
  }

  private async runScheduledOngoingRefresh(): Promise<void> {
    if (this.autoRefreshRunning) return;
    this.autoRefreshRunning = true;
    try {
      const adminRole = await this.db.userRole.findFirst({
        where: { role: "ADMIN" },
        orderBy: { grantedAt: "asc" },
        select: { userId: true },
      });
      if (!adminRole) {
        this.logger.warn(
          "Revisión programada omitida: no existe un usuario ADMIN.",
        );
        return;
      }

      const report = await this.runRefresh(adminRole.userId, true, true);
      await this.db.auditEvent
        .create({
          data: {
            actorId: adminRole.userId,
            action: "AUTO_REFRESH_ONGOING_COMPLETED",
            subjectType: "Work",
            metadata: {
              checked: report.checked,
              chaptersQueued: report.chaptersQueued,
              upToDate: report.upToDate,
              skippedCount: report.skipped.length,
              errorCount: report.errors.length,
            },
          },
        })
        .catch(() => undefined);

      if (report.chaptersQueued > 0 || report.errors.length > 0) {
        const lines: string[] = [
          `Revisadas: ${report.checked} · Al día: ${report.upToDate} · Capítulos en cola: ${report.chaptersQueued} · Errores: ${report.errors.length}`,
        ];
        if (report.updated.length > 0) {
          lines.push("", "Novedades:");
          for (const item of report.updated.slice(0, 15)) {
            lines.push(
              `- ${item.title} (${IMPORT_SOURCE_LABELS[item.source]}): +${item.addedChapters.length} cap.`,
            );
          }
        }
        if (report.errors.length > 0) {
          lines.push("", "Errores:");
          for (const err of report.errors.slice(0, 15)) {
            lines.push(`- ${err.title}: ${err.reason}`);
          }
        }
        await this.db.adminNote
          .create({
            data: {
              kind: "NOTE",
              status: "PENDING",
              title:
                report.errors.length > 0
                  ? `Sync ONGOING: ${report.chaptersQueued} cap. nuevos · ${report.errors.length} error(es)`
                  : `Sync ONGOING: ${report.chaptersQueued} cap. nuevos`,
              content: lines.join("\n").slice(0, 4000),
              authorId: adminRole.userId,
            },
          })
          .catch(() => undefined);
      }

      this.logger.log(
        `Sync ONGOING completado: checked=${report.checked} queued=${report.chaptersQueued} errors=${report.errors.length}`,
      );
    } catch (error) {
      this.logger.error(
        `Error en revisión programada ONGOING: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.autoRefreshRunning = false;
    }
  }
  private readonly adapters: Record<ImportSourceKey, ImportSourceAdapter>;

  constructor(
    private readonly db: DatabaseService,
    private readonly access: StudioAccessService,
    manhwaweb: ManhwaWebSourceAdapter,
    mangadex: MangaDexSourceAdapter,
    komiwa: KomiwaSourceAdapter,
    somostmo: SomosTmoSourceAdapter,
  ) {
    this.adapters = {
      manhwaweb,
      mangadex,
      somostmo,
      komiwa,
    };
  }

  private adapterFor(sourceRaw: unknown): ImportSourceAdapter {
    if (!isImportSourceKey(sourceRaw)) {
      throw new BadRequestException("La fuente indicada no es válida.");
    }
    return this.adapters[sourceRaw];
  }

  private errorReason(error: unknown, label: string): string {
    if (error instanceof HttpException) {
      const message = error.message;
      if (typeof message === "string" && message.trim()) return message;
    }
    return `No se pudo consultar ${label}.`;
  }

  private async enrichSearchItems(
    items: SourceSearchCandidate[],
  ): Promise<SourceSearchItem[]> {
    if (!items.length) return [];
    const linked = await this.db.work.findMany({
      where: {
        OR: items.map((item) => ({
          source: item.source,
          sourceId: item.sourceId,
        })),
      },
      select: { id: true, source: true, sourceId: true },
    });
    const linkedByKey = new Map<string, string>();
    for (const work of linked) {
      if (work.source && work.sourceId) {
        const key = `${work.source}:${work.sourceId}`;
        if (!linkedByKey.has(key)) linkedByKey.set(key, work.id);
      }
    }
    return items.map((item) => {
      const existingWorkId =
        linkedByKey.get(`${item.source}:${item.sourceId}`) ?? null;
      return {
        ...item,
        alreadyImported: Boolean(existingWorkId),
        existingWorkId,
      };
    });
  }

  async searchSource(
    req: IncomingMessage,
    sourceRaw: string,
    queryRaw: unknown,
    pageRaw: unknown,
  ): Promise<FlatSearchResultDto> {
    await this.access.user(req);
    const adapter = this.adapterFor(sourceRaw);
    const query = typeof queryRaw === "string" ? queryRaw.trim() : "";
    if (!query || query.length > 100) {
      throw new BadRequestException(
        "Escribe un título de hasta 100 caracteres para buscar.",
      );
    }
    const page = parsePage(pageRaw);
    const result = await adapter.search(query, page);
    const items = await this.enrichSearchItems(result.items);
    items.sort((a, b) => Number(b.alreadyImported) - Number(a.alreadyImported));
    return { items, page, hasMore: result.hasMore };
  }

  async search(
    req: IncomingMessage,
    queryRaw: unknown,
    pageRaw: unknown,
    sourcesRaw: unknown,
  ): Promise<GroupedSearchResultDto> {
    await this.access.user(req);
    const query = typeof queryRaw === "string" ? queryRaw.trim() : "";
    if (!query || query.length > 100) {
      throw new BadRequestException(
        "Escribe un título de hasta 100 caracteres para buscar.",
      );
    }
    const page = parsePage(pageRaw);
    let selectedSources: ImportSourceKey[] = [...IMPORT_SOURCE_KEYS];
    if (typeof sourcesRaw === "string" && sourcesRaw.trim()) {
      const requested = sourcesRaw
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
      if (
        !requested.length ||
        requested.some((value) => !isImportSourceKey(value))
      ) {
        throw new BadRequestException("La fuente indicada no es válida.");
      }
      selectedSources = IMPORT_SOURCE_KEYS.filter((source) =>
        requested.includes(source),
      );
    }
    const settled = await Promise.allSettled(
      selectedSources.map(async (source) => ({
        source,
        result: await this.adapters[source].search(query, page),
      })),
    );
    const candidates: SourceSearchCandidate[] = [];
    const statuses: SourceStatusDto[] = selectedSources.map((source, index) => {
      const outcome = settled[index]!;
      const adapter = this.adapters[source];
      if (outcome.status === "fulfilled") {
        candidates.push(...outcome.value.result.items);
        return {
          source,
          sourceLabel: adapter.label,
          count: outcome.value.result.items.length,
          hasMore: outcome.value.result.hasMore,
          error: null,
        };
      }
      return {
        source,
        sourceLabel: adapter.label,
        count: 0,
        hasMore: false,
        error: this.errorReason(outcome.reason, adapter.label),
      };
    });
    const enriched = await this.enrichSearchItems(candidates);
    return {
      query,
      page,
      groups: groupSearchItems(enriched),
      hasMore: statuses.some((status) => status.hasMore),
      sources: statuses,
    };
  }

  async image(
    req: IncomingMessage,
    sourceRaw: string,
    urlRaw: unknown,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    await this.access.user(req);
    const adapter = this.adapterFor(sourceRaw);
    if (typeof urlRaw !== "string" || !urlRaw) {
      throw new BadRequestException("Falta indicar la imagen.");
    }
    return adapter.fetchImage(urlRaw);
  }

  async preview(
    req: IncomingMessage,
    sourceRaw: string,
    sourceId: string,
  ): Promise<SourceWorkPreview> {
    await this.access.user(req);
    const adapter = this.adapterFor(sourceRaw);
    if (!isGenericSourceId(sourceId)) {
      throw new BadRequestException(
        "El identificador de la obra no es válido.",
      );
    }
    const work = await adapter.getWork(sourceId);
    const existing = await this.db.work.findFirst({
      where: { source: adapter.source, sourceId: work.sourceId },
      select: { id: true },
    });
    const { coverRemoteUrl: _coverRemoteUrl, chapters, ...rest } = work;
    return {
      ...rest,
      sourceLabel: adapter.label,
      chapters: chapters.map((chapter) => ({
        number: chapter.number,
        title: chapter.title,
        chapterRef: chapter.chapterRef,
        uploadedAt: chapter.uploadedAt,
        versions: 1,
      })),
      alreadyImported: Boolean(existing),
      existingWorkId: existing?.id ?? null,
    };
  }

  async importWork(
    req: IncomingMessage,
    sourceRaw: string,
    body: unknown,
  ): Promise<ImportResultDto> {
    const user = await this.access.user(req, true);
    const adapter = this.adapterFor(sourceRaw);
    if (!isRecord(body)) {
      throw new BadRequestException("Revisa los datos de la importación.");
    }
    const sourceId = body.sourceId;
    if (!isGenericSourceId(sourceId)) {
      throw new BadRequestException(
        "El identificador de la obra no es válido.",
      );
    }
    const rawChapterNumbers = body.chapterNumbers ?? body.chapters;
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
    const work = await adapter.getWork(sourceId);
    const existing = await this.db.work.findFirst({
      where: { source: adapter.source, sourceId: work.sourceId },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException("Esta obra ya fue importada en el estudio.");
    }
    const availableByKey = new Map<
      string,
      SourceWorkInternal["chapters"][number]
    >();
    for (const chapter of work.chapters) {
      if (!chapter.chapterRef) continue;
      availableByKey.set(numericKey(chapter.numeric), chapter);
    }
    const missing: string[] = [];
    const selected: Array<SourceWorkInternal["chapters"][number]> = [];
    for (const item of requested) {
      const chapter = availableByKey.get(item.key);
      if (!chapter) missing.push(item.text);
      else selected.push(chapter);
    }
    if (missing.length) {
      const previewList = missing.slice(0, 10).join(", ");
      throw new BadRequestException(
        `Capítulos no disponibles en ${adapter.label}: ${previewList}${missing.length > 10 ? "…" : ""}.`,
      );
    }
    selected.sort((a, b) => a.numeric - b.numeric);

    const baseSlug =
      work.title
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 80) || "obra";
    const slug = `${baseSlug}-${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
    const aliasMap = parseAliases(work.aliases);
    const genres = parseGenres(work.genres);

    let workId: string;
    try {
      workId = await this.db.$transaction(
        async (tx) => {
          const createdWork = await tx.work.create({
            data: {
              slug,
              title: work.title,
              synopsis: work.synopsis,
              author: work.author,
              artist: work.artist,
              demography: work.demography,
              category: null,
              contentRating: work.contentRating,
              releaseYear: work.releaseYear,
              language: "es",
              type: work.type,
              status: "DRAFT",
              downloadsEnabled: false,
              source: adapter.source,
              sourceId: work.sourceId,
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
              data: { workId: createdWork.id, genreId: genre.id },
            });
          }
          for (let index = 0; index < selected.length; index += 1) {
            const chapter = selected[index]!;
            const uploadedDate = chapter.uploadedAt
              ? new Date(chapter.uploadedAt)
              : null;
            const validUploadedDate =
              uploadedDate && Number.isFinite(uploadedDate.getTime())
                ? uploadedDate
                : null;
            const chapterRow = await tx.chapter.create({
              data: {
                workId: createdWork.id,
                number: chapter.numeric,
                title: chapter.title
                  ? cleanInlineText(chapter.title, 200) || null
                  : null,
                editorialOrder: index + 1,
                status: "PROCESSING",
                ...(validUploadedDate
                  ? {
                      publishedAt: validUploadedDate,
                      createdAt: validUploadedDate,
                    }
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
              include: {
                revisions: { orderBy: { revision: "desc" }, take: 1 },
              },
            });
            const revision = chapterRow.revisions[0]!;
            await tx.job.create({
              data: {
                type: "IMPORT_PROCESSING",
                idempotencyKey: `import:${revision.id}`,
                ownerId: user.id,
                workId: createdWork.id,
                chapterId: chapterRow.id,
                revisionId: revision.id,
                payload: {
                  kind: "remote-images",
                  source: adapter.source,
                  sourceWorkId: work.sourceId,
                  chapterRef: chapter.chapterRef,
                  chapterNumber: chapter.number,
                  ...(adapter.source === "manhwaweb"
                    ? { chapterSlug: chapter.chapterRef }
                    : {}),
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
              subjectId: createdWork.id,
              metadata: {
                source: adapter.source,
                sourceId: work.sourceId,
                chapters: selected.length,
              },
            },
          });
          return createdWork.id;
        },
        { timeout: 300_000, maxWait: 10_000 },
      );
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const already = await this.db.work.findFirst({
          where: { source: adapter.source, sourceId: work.sourceId },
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
    if (work.coverRemoteUrl) {
      let storedKey: string | null = null;
      try {
        const { bytes } = await adapter.fetchImage(
          work.coverRemoteUrl,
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
      title: work.title,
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
    return this.runRefresh(user.id, user.admin, onlyOngoing);
  }

  private async runRefresh(
    userId: string,
    admin: boolean,
    onlyOngoing = false,
  ): Promise<RefreshReportDto> {
    const works = await this.db.work.findMany({
      where: {
        AND: [
          admin ? {} : { assignments: { some: { userId } } },
          onlyOngoing
            ? {
                status: "ONGOING",
                source: { in: [...IMPORT_SOURCE_KEYS] },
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
      where: {
        source: { in: [...IMPORT_SOURCE_KEYS] },
        sourceId: { not: null },
      },
      select: { id: true, source: true, sourceId: true },
    });
    const linkedByKey = new Map<string, string>();
    for (const linked of linkedWorks) {
      if (linked.source && linked.sourceId) {
        const key = `${linked.source}:${linked.sourceId}`;
        if (!linkedByKey.has(key)) linkedByKey.set(key, linked.id);
      }
    }
    const searchCache = new Map<string, SourceSearchPage>();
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
            userId,
            linkedByKey,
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
          source: outcome.source,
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

  private async findManhwaWebByTitle(
    work: RefreshWorkRow,
    searchCache: Map<string, SourceSearchPage>,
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
        result = await this.adapters.manhwaweb.search(query, 0);
        searchCache.set(cacheKey, result);
      }
      for (const item of result.items) {
        if (!isGenericSourceId(item.sourceId)) continue;
        const names = [
          item.title,
          item.alternativeTitle ?? "",
          ...item.alternativeTitles,
        ];
        if (names.some((name) => targetTitles.has(normalizeTitle(name)))) {
          return item.sourceId;
        }
      }
    }
    return null;
  }

  private async refreshOne(
    work: RefreshWorkRow,
    userId: string,
    linkedByKey: Map<string, string>,
    searchCache: Map<string, SourceSearchPage>,
  ): Promise<RefreshOneOutcome> {
    let matchedBy: "source" | "title" = "source";
    let adapter: ImportSourceAdapter;
    let sourceId: string;
    if (
      work.source &&
      isImportSourceKey(work.source) &&
      work.sourceId &&
      isGenericSourceId(work.sourceId)
    ) {
      adapter = this.adapters[work.source];
      sourceId = work.sourceId;
    } else {
      let matchId: string | null;
      try {
        matchId = await this.findManhwaWebByTitle(work, searchCache);
      } catch (error) {
        return {
          kind: "error",
          matched: false,
          reason: this.errorReason(error, "ManhwaWeb"),
        };
      }
      if (!matchId) {
        return {
          kind: "skipped",
          matched: false,
          reason: "No se encontró una obra con el mismo título en ManhwaWeb.",
        };
      }
      const linkedTo = linkedByKey.get(`manhwaweb:${matchId}`);
      if (linkedTo && linkedTo !== work.id) {
        return {
          kind: "skipped",
          matched: false,
          reason:
            "La obra de ManhwaWeb con ese título ya está vinculada a otra obra del estudio.",
        };
      }
      adapter = this.adapters.manhwaweb;
      sourceId = matchId;
      matchedBy = "title";
    }

    let remoteWork: SourceWorkInternal;
    try {
      remoteWork = await adapter.getWork(sourceId);
    } catch (error) {
      if (matchedBy === "source" && error instanceof NotFoundException) {
        return {
          kind: "skipped",
          matched: false,
          reason: `La obra vinculada ya no está disponible en ${adapter.label}.`,
        };
      }
      return {
        kind: "error",
        matched: false,
        reason: this.errorReason(error, adapter.label),
      };
    }
    const effectiveSource = adapter.source;
    const effectiveSourceId = remoteWork.sourceId;
    const existingKeys = new Set(
      work.chapters.map((chapter) => numericKey(Number(chapter.number))),
    );
    const newChapters = remoteWork.chapters
      .filter(
        (chapter) =>
          Boolean(chapter.chapterRef) &&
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
      txOutcome = await this.db.$transaction(
        async (tx) => {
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
          if (matchedBy === "title") {
            if (
              fresh.source &&
              fresh.sourceId &&
              (fresh.source !== "manhwaweb" ||
                fresh.sourceId !== effectiveSourceId)
            ) {
              return {
                kind: "skipped",
                reason: "La obra ya está vinculada a otra fuente.",
              };
            }
            const other = await tx.work.findFirst({
              where: {
                source: "manhwaweb",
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
              data: { source: "manhwaweb", sourceId: effectiveSourceId },
            });
            linkedByKey.set(`manhwaweb:${effectiveSourceId}`, work.id);
          }

          const existingNow = new Set(
            fresh.chapters.map((chapter) => numericKey(Number(chapter.number))),
          );
          const toAdd = newChapters.filter(
            (chapter) => !existingNow.has(numericKey(chapter.numeric)),
          );
          if (!toAdd.length) return { kind: "upToDate" };
          let nextOrder =
            Math.max(
              0,
              ...fresh.chapters.map((chapter) => chapter.editorialOrder),
            ) + 1;
          const added: string[] = [];
          for (const chapter of toAdd) {
            if (!chapter.chapterRef) continue;
            const uploadedDate = chapter.uploadedAt
              ? new Date(chapter.uploadedAt)
              : null;
            const validUploadedDate =
              uploadedDate && Number.isFinite(uploadedDate.getTime())
                ? uploadedDate
                : null;
            const chapterRow = await tx.chapter.create({
              data: {
                workId: work.id,
                number: chapter.numeric,
                title: chapter.title
                  ? cleanInlineText(chapter.title, 200) || null
                  : null,
                editorialOrder: nextOrder,
                status: "PROCESSING",
                ...(validUploadedDate
                  ? {
                      publishedAt: validUploadedDate,
                      createdAt: validUploadedDate,
                    }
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
              include: {
                revisions: { orderBy: { revision: "desc" }, take: 1 },
              },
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
                  source: effectiveSource,
                  sourceWorkId: effectiveSourceId,
                  chapterRef: chapter.chapterRef,
                  chapterNumber: chapter.number,
                  ...(effectiveSource === "manhwaweb"
                    ? { chapterSlug: chapter.chapterRef }
                    : {}),
                  ...(chapter.coverRemoteUrl
                    ? { coverUrl: chapter.coverRemoteUrl }
                    : {}),
                },
              },
            });
            added.push(chapter.number);
          }
          if (!added.length) return { kind: "upToDate" };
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
                source: effectiveSource,
                sourceId: effectiveSourceId,
                matchedBy,
                addedChapters: added,
              },
            },
          });
          return { kind: "updated", added };
        },
        { timeout: 120_000, maxWait: 10_000 },
      );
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
        source: effectiveSource,
        matchedBy,
        addedChapters: txOutcome.added,
      };
    }
    if (txOutcome.kind === "skipped") {
      return { kind: "skipped", matched: false, reason: txOutcome.reason };
    }
    return { kind: "upToDate", matched: true };
  }
}
