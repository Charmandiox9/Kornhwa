import {
  BadRequestException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from "@nestjs/common";
import busboy = require("busboy");
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32 } from "node:zlib";
import { DatabaseService } from "../../infrastructure/database/database.service";
import {
  Bucket,
  discardFiles,
  ensureBucket,
  openPage,
  storage,
} from "../../infrastructure/storage/object-storage";
import { openCover, saveCoverBuffer } from "../../infrastructure/storage/covers";
import {
  buildCentralHeader,
  buildDataDescriptor,
  buildEndOfCentralDir,
  buildLocalHeader,
  dosTimestamp,
  sanitizeNumber,
  sanitizeSlug,
  writeChunk,
  ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
  type ZipEntryMeta,
} from "../downloads/zip";
import { extractWorkBundleZip, type WorkBundleManifest } from "./archive";
import { StudioAccessService } from "./studio-access.service";
import { normalizeTitle } from "./manhwaweb.mapper";

type BundleWorkType = "MANGA" | "MANHWA" | "MANHUA" | "COMIC";
type BundleWorkStatus =
  | "DRAFT"
  | "ONGOING"
  | "COMPLETED"
  | "HIATUS"
  | "CANCELLED"
  | "WITHDRAWN";

const MB = 1024 * 1024;
const MAX_BUNDLE_BYTES = 500 * MB;
const UPLOAD_CONCURRENCY = 6;
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;

const VALID_WORK_TYPES = new Set<BundleWorkType>([
  "MANGA",
  "MANHWA",
  "MANHUA",
  "COMIC",
]);
const VALID_WORK_STATUSES = new Set<BundleWorkStatus>([
  "DRAFT",
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
  "WITHDRAWN",
]);

function inferExtFromKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "jpg";
  if (lower.endsWith(".png")) return "png";
  return "webp";
}

function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
  return base || "obra";
}

async function readStreamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks);
}

@Injectable()
export class WorkBundleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: StudioAccessService,
  ) {}

  async exportWorkBundle(
    req: IncomingMessage,
    workId: string,
    res: ServerResponse,
  ): Promise<void> {
    const u = await this.access.user(req, false);
    if (!idPattern.test(workId)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    await this.access.assigned(workId, u.id, u.admin);

    const work = await this.db.work.findUnique({
      where: { id: workId },
      include: {
        genres: { include: { genre: true } },
        aliases: { orderBy: { value: "asc" } },
        chapters: {
          orderBy: [{ editorialOrder: "asc" }, { id: "asc" }],
          include: {
            currentRevision: {
              include: {
                pages: {
                  orderBy: { position: "asc" },
                  select: { objectKey: true, originalName: true },
                },
              },
            },
            revisions: {
              orderBy: { revision: "desc" },
              take: 1,
              include: {
                pages: {
                  orderBy: { position: "asc" },
                  select: { objectKey: true, originalName: true },
                },
              },
            },
          },
        },
      },
    });
    if (!work) {
      throw new NotFoundException("No se encontró la obra.");
    }

    const workCoverFile = work.coverObjectKey
      ? `cover.${inferExtFromKey(work.coverObjectKey)}`
      : null;

    const chaptersForBundle = work.chapters.map((chapter) => {
      const chosenRev =
        chapter.currentRevision && chapter.currentRevision.pages.length > 0
          ? chapter.currentRevision
          : chapter.revisions[0];
      const folder = `chapters/cap-${sanitizeNumber(chapter.number.toString())}`;
      const coverFile = chapter.coverObjectKey
        ? `${folder}/cover.${inferExtFromKey(chapter.coverObjectKey)}`
        : null;
      const pages = chosenRev?.pages ?? [];
      return {
        id: chapter.id,
        number: chapter.number.toString(),
        title: chapter.title,
        editorialOrder: chapter.editorialOrder,
        status: chapter.status,
        publishedAt: chapter.publishedAt?.toISOString() ?? null,
        folder,
        coverObjectKey: chapter.coverObjectKey,
        coverFile,
        pages,
      };
    });

    const manifest: WorkBundleManifest = {
      format: "kornhwa-work-bundle",
      version: 1,
      exportedAt: new Date().toISOString(),
      work: {
        title: work.title,
        synopsis: work.synopsis,
        author: work.author,
        artist: work.artist,
        demography: work.demography,
        category: work.category,
        contentRating: work.contentRating,
        releaseYear: work.releaseYear,
        language: work.language,
        type: work.type,
        status: work.status,
        downloadsEnabled: work.downloadsEnabled,
        source: work.source,
        sourceId: work.sourceId,
        genres: work.genres.map((g) => g.genre.name),
        aliases: work.aliases.map((a) => a.value),
        coverFile: workCoverFile,
      },
      chapters: chaptersForBundle.map((c) => ({
        number: c.number,
        title: c.title,
        editorialOrder: c.editorialOrder,
        status: c.status,
        publishedAt: c.publishedAt,
        folder: c.folder,
        coverFile: c.coverFile,
        pageCount: c.pages.length,
      })),
    };

    const filename = `${sanitizeSlug(work.slug)}-export.zip`;
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    const { dosTime, dosDate } = dosTimestamp(new Date());
    const entries: ZipEntryMeta[] = [];
    let offset = 0;

    const writeBufferEntry = async (name: string, data: Buffer) => {
      const nameBuf = Buffer.from(name, "utf8");
      const entryOffset = offset;
      const localHeader = buildLocalHeader(
        nameBuf,
        0,
        0,
        dosTime,
        dosDate,
        ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
      );
      await writeChunk(res, localHeader);
      offset += localHeader.length;
      if (data.length > 0) {
        await writeChunk(res, data);
        offset += data.length;
      }
      const crc = crc32(data) >>> 0;
      const descriptor = buildDataDescriptor(crc, data.length);
      await writeChunk(res, descriptor);
      offset += descriptor.length;
      entries.push({
        name,
        crc,
        size: data.length,
        offset: entryOffset,
      });
    };

    try {
      await writeBufferEntry(
        "kornhwa-work.json",
        Buffer.from(JSON.stringify(manifest, null, 2), "utf8"),
      );

      if (work.coverObjectKey && workCoverFile) {
        try {
          const coverFile = await openCover(work.coverObjectKey);
          const buf = await readStreamToBuffer(coverFile.getStream());
          await writeBufferEntry(workCoverFile, buf);
        } catch {
          // Omitir portada si el objeto ya no existe en S3.
        }
      }

      for (const ch of chaptersForBundle) {
        if (ch.coverObjectKey && ch.coverFile) {
          try {
            const coverFile = await openCover(ch.coverObjectKey);
            const buf = await readStreamToBuffer(coverFile.getStream());
            await writeBufferEntry(ch.coverFile, buf);
          } catch {
            // Omitir portada de capítulo si falta en S3.
          }
        }
        for (let i = 0; i < ch.pages.length; i += 1) {
          const page = ch.pages[i]!;
          const ext = inferExtFromKey(page.objectKey);
          const entryName = `${ch.folder}/${String(i + 1).padStart(3, "0")}.${ext}`;
          const file = await openPage(page.objectKey);
          const nameBuf = Buffer.from(entryName, "utf8");
          const entryOffset = offset;
          const localHeader = buildLocalHeader(
            nameBuf,
            0,
            0,
            dosTime,
            dosDate,
            ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
          );
          await writeChunk(res, localHeader);
          offset += localHeader.length;
          let crc = 0;
          let size = 0;
          for await (const rawChunk of file.getStream()) {
            const chunk = Buffer.isBuffer(rawChunk)
              ? rawChunk
              : Buffer.from(rawChunk as Uint8Array);
            crc = crc32(chunk, crc);
            size += chunk.length;
            await writeChunk(res, chunk);
            offset += chunk.length;
          }
          crc = crc >>> 0;
          const descriptor = buildDataDescriptor(crc, size);
          await writeChunk(res, descriptor);
          offset += descriptor.length;
          entries.push({
            name: entryName,
            crc,
            size,
            offset: entryOffset,
          });
        }
      }

      const centralDirOffset = offset;
      let centralDirSize = 0;
      for (const entry of entries) {
        const ch = buildCentralHeader(
          entry,
          dosTime,
          dosDate,
          ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
        );
        await writeChunk(res, ch);
        centralDirSize += ch.length;
      }
      await writeChunk(
        res,
        buildEndOfCentralDir(entries.length, centralDirSize, centralDirOffset),
      );
      res.end();

      await this.db.auditEvent
        .create({
          data: {
            actorId: u.id,
            action: "WORK_EXPORTED",
            subjectType: "Work",
            subjectId: work.id,
            metadata: {
              chapters: chaptersForBundle.length,
            },
          },
        })
        .catch(() => undefined);
    } catch {
      if (!res.headersSent) {
        throw new ServiceUnavailableException(
          "No se pudo exportar la obra. Inténtalo de nuevo.",
        );
      }
      res.destroy();
    }
  }

  async importWorkBundle(req: IncomingMessage) {
    const u = await this.access.user(req, true);
    const dir = await mkdtemp(join(tmpdir(), "kornhwa-bundle-"));
    const uploadedKeys: Array<{ key: string }> = [];

    try {
      const limitError = () =>
        new PayloadTooLargeException(
          "El archivo ZIP exportado no puede superar los 500 MB.",
        );
      if (Number(req.headers["content-length"]) > MAX_BUNDLE_BYTES + MB) {
        throw limitError();
      }
      let parser: ReturnType<typeof busboy>;
      try {
        parser = busboy({
          headers: req.headers,
          defParamCharset: "utf8",
          limits: { files: 1, fields: 0, fileSize: MAX_BUNDLE_BYTES + 1 },
        });
      } catch {
        throw new BadRequestException("Se esperaba una carga multipart.");
      }

      let invalid: Error | undefined;
      let fileCount = 0;
      let archiveSize = 0;
      let wireBytes = 0;
      const archivePath = join(dir, "bundle.zip");
      const writes: Promise<void>[] = [];

      parser.on("filesLimit", () => {
        invalid = new BadRequestException("Sube un único archivo ZIP.");
      });
      parser.on("file", (field, stream, { filename }) => {
        const name = filename?.normalize("NFC") || "";
        if (
          (field !== "file" && field !== "files") ||
          !name ||
          !/\.zip$/i.test(name) ||
          fileCount > 0
        ) {
          invalid = new BadRequestException(
            "Selecciona un archivo .zip exportado desde Kornhwa.",
          );
          stream.resume();
          return;
        }
        fileCount += 1;
        const meter = new Transform({
          transform(chunk: Buffer, _encoding, done) {
            archiveSize += chunk.length;
            if (archiveSize > MAX_BUNDLE_BYTES) invalid = limitError();
            done(null, invalid ? undefined : chunk);
          },
        });
        stream.on("limit", () => {
          invalid = limitError();
        });
        writes.push(
          pipeline(stream, meter, createWriteStream(archivePath, { flags: "wx" }))
            .then(() => {
              if (!archiveSize) {
                invalid = new BadRequestException("El archivo ZIP está vacío.");
              }
            })
            .catch(() => {
              invalid = new BadRequestException("La carga se interrumpió.");
            }),
        );
      });
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          wireBytes += chunk.length;
          if (wireBytes > MAX_BUNDLE_BYTES + MB) done(limitError());
          else done(null, chunk);
        },
      });
      try {
        await pipeline(req, meter, parser);
      } catch (error) {
        throw error instanceof PayloadTooLargeException
          ? error
          : new BadRequestException("La carga está incompleta.");
      } finally {
        await Promise.all(writes);
      }
      if (invalid) throw invalid;
      if (!fileCount) {
        throw new BadRequestException("Selecciona un archivo .zip.");
      }

      const archiveBuffer = await readFile(archivePath);
      await rm(archivePath, { force: true });
      const bundle = extractWorkBundleZip(archiveBuffer);

      const meta = bundle.manifest.work;
      const workType: BundleWorkType = VALID_WORK_TYPES.has(
        meta.type as BundleWorkType,
      )
        ? (meta.type as BundleWorkType)
        : "MANHWA";
      const workStatus: BundleWorkStatus = VALID_WORK_STATUSES.has(
        meta.status as BundleWorkStatus,
      )
        ? (meta.status as BundleWorkStatus)
        : "DRAFT";

      let workCoverKey: string | null = null;
      if (bundle.cover) {
        const saved = await saveCoverBuffer(u.id, bundle.cover, "work");
        workCoverKey = saved.key;
        uploadedKeys.push({ key: saved.key });
      }

      // Upload chapter covers and page images before creating DB records
      const preparedChapters: Array<{
        number: number;
        numberText: string;
        title: string | null;
        editorialOrder: number;
        coverObjectKey: string | null;
        files: Array<{ key: string; name: string }>;
      }> = [];

      const uploadsQueue: Array<{ key: string; data: Buffer }> = [];
      for (let idx = 0; idx < bundle.chapters.length; idx += 1) {
        const ch = bundle.chapters[idx]!;
        let chapterCoverKey: string | null = null;
        if (ch.cover) {
          const saved = await saveCoverBuffer(u.id, ch.cover, "chapter");
          chapterCoverKey = saved.key;
          uploadedKeys.push({ key: saved.key });
        }
        const batchId = randomUUID();
        const files: Array<{ key: string; name: string }> = [];
        for (let p = 0; p < ch.images.length; p += 1) {
          const img = ch.images[p]!;
          const key = `originals/${batchId}/${p}`;
          files.push({ key, name: img.name });
          uploadedKeys.push({ key });
          uploadsQueue.push({ key, data: img.data });
        }
        preparedChapters.push({
          number: Number(ch.number),
          numberText: ch.number,
          title: ch.title ?? null,
          editorialOrder: ch.editorialOrder ?? idx + 1,
          coverObjectKey: chapterCoverKey,
          files,
        });
      }

      if (uploadsQueue.length > 0) {
        await ensureBucket();
        let nextIdx = 0;
        const worker = async () => {
          while (nextIdx < uploadsQueue.length) {
            const current = nextIdx++;
            const item = uploadsQueue[current]!;
            await storage().send(
              new PutObjectCommand({
                Bucket,
                Key: item.key,
                Body: item.data,
                ContentLength: item.data.length,
                ContentType: "application/octet-stream",
              }),
            );
          }
        };
        await Promise.all(
          Array.from(
            { length: Math.min(UPLOAD_CONCURRENCY, uploadsQueue.length) },
            () => worker(),
          ),
        );
      }

      const baseSlug = slugifyTitle(meta.title);
      const uniqueSlug = `${baseSlug}-${randomUUID().slice(0, 6)}`;
      const uniqueGenres = [
        ...new Set(
          (meta.genres ?? [])
            .map((g) => g.trim())
            .filter(Boolean)
            .slice(0, 30),
        ),
      ];
      const uniqueAliases = [
        ...new Map(
          (meta.aliases ?? [])
            .map((a) => a.trim())
            .filter(Boolean)
            .slice(0, 30)
            .map((value) => [normalizeTitle(value), value]),
        ).entries(),
      ].filter(([normalized]) => normalized.length > 0);

      const createdWork = await this.db.$transaction(async (tx) => {
        const work = await tx.work.create({
          data: {
            slug: uniqueSlug,
            title: meta.title.trim().slice(0, 200),
            synopsis: (meta.synopsis ?? "").trim().slice(0, 5000),
            author: meta.author?.trim().slice(0, 200) || null,
            artist: meta.artist?.trim().slice(0, 200) || null,
            demography: meta.demography?.trim().slice(0, 80) || null,
            category: meta.category?.trim().slice(0, 80) || null,
            contentRating: meta.contentRating?.trim().slice(0, 80) || null,
            releaseYear:
              typeof meta.releaseYear === "number" &&
              Number.isInteger(meta.releaseYear)
                ? meta.releaseYear
                : null,
            language: (meta.language || "es").slice(0, 10),
            type: workType,
            status: workStatus,
            downloadsEnabled: Boolean(meta.downloadsEnabled),
            coverObjectKey: workCoverKey,
            ...(u.admin
              ? {}
              : {
                  assignments: {
                    create: { userId: u.id, assignedBy: u.id },
                  },
                }),
          },
          select: { id: true, title: true },
        });

        for (const genreName of uniqueGenres) {
          const genre = await tx.genre.upsert({
            where: { name: genreName },
            update: {},
            create: { name: genreName },
          });
          await tx.workGenre.create({
            data: { workId: work.id, genreId: genre.id },
          });
        }

        if (uniqueAliases.length > 0) {
          await tx.workAlias.createMany({
            data: uniqueAliases.map(([normalized, value]) => ({
              workId: work.id,
              normalized,
              value,
            })),
            skipDuplicates: true,
          });
        }

        let order = 1;
        let queuedCount = 0;
        for (const ch of preparedChapters) {
          const chapter = await tx.chapter.create({
            data: {
              workId: work.id,
              number: ch.number,
              title: ch.title,
              editorialOrder: order,
              status: ch.files.length > 0 ? "PROCESSING" : "DRAFT",
              coverObjectKey: ch.coverObjectKey,
              revisions: {
                create: {
                  revision: 1,
                  status: ch.files.length > 0 ? "PROCESSING" : "DRAFT",
                  createdById: u.id,
                },
              },
            },
            include: { revisions: true },
          });
          order += 1;

          if (ch.files.length > 0) {
            await tx.job.create({
              data: {
                type: "IMPORT_PROCESSING",
                status: "QUEUED",
                idempotencyKey: `bundle:${work.id}:${chapter.id}:${randomUUID()}`,
                ownerId: u.id,
                workId: work.id,
                chapterId: chapter.id,
                revisionId: chapter.revisions[0]!.id,
                payload: {
                  files: ch.files,
                  kind: "images",
                  source: "work-bundle",
                },
              },
            });
            queuedCount += 1;
          }
        }

        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "WORK_BUNDLE_IMPORTED",
            subjectType: "Work",
            subjectId: work.id,
            metadata: {
              chaptersQueued: queuedCount,
              totalImages: uploadsQueue.length,
              coverImported: Boolean(workCoverKey),
            },
          },
        });

        return {
          workId: work.id,
          title: work.title,
          chaptersQueued: queuedCount,
          coverImported: Boolean(workCoverKey),
          totalImages: uploadsQueue.length,
        };
      });

      return createdWork;
    } catch (error) {
      if (uploadedKeys.length > 0) {
        await discardFiles(uploadedKeys).catch(() => undefined);
      }
      throw error;
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
