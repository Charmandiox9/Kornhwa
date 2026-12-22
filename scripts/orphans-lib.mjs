export function buildReferencedKeySet({
  works = [],
  chapters = [],
  pages = [],
  activeJobs = [],
} = {}) {
  const referenced = new Set();

  for (const work of works) {
    if (
      work &&
      typeof work.coverObjectKey === "string" &&
      work.coverObjectKey
    ) {
      referenced.add(work.coverObjectKey);
    }
  }

  for (const chapter of chapters) {
    if (
      chapter &&
      typeof chapter.coverObjectKey === "string" &&
      chapter.coverObjectKey
    ) {
      referenced.add(chapter.coverObjectKey);
    }
  }

  for (const page of pages) {
    if (page && typeof page.objectKey === "string" && page.objectKey) {
      referenced.add(page.objectKey);
      referenced.add(`${page.objectKey}.thumb.webp`);
      referenced.add(`${page.objectKey}.thumb-sm.webp`);
    }
  }

  for (const job of activeJobs) {
    const files = job?.payload?.files;
    if (Array.isArray(files)) {
      for (const file of files) {
        if (file && typeof file.key === "string" && file.key) {
          referenced.add(file.key);
        }
      }
    }
  }

  return referenced;
}

export function classifyOrphans(
  objects = [],
  referenced = new Set(),
  { graceCutoff = new Date(0), prefix = "" } = {},
) {
  const normalizedPrefix = typeof prefix === "string" ? prefix : "";
  const cutoffDate =
    graceCutoff instanceof Date ? graceCutoff : new Date(graceCutoff);

  const orphans = [];
  let totalObjects = 0;
  let totalBytes = 0;
  let orphanBytes = 0;

  for (const obj of objects) {
    const key = obj?.Key;
    const size = Number(obj?.Size ?? 0);
    totalObjects += 1;
    totalBytes += size;

    if (!key || referenced.has(key)) continue;
    if (normalizedPrefix && !key.startsWith(normalizedPrefix)) continue;

    const rawLastModified = obj?.LastModified;
    const lastModified =
      rawLastModified instanceof Date
        ? rawLastModified
        : rawLastModified
          ? new Date(rawLastModified)
          : new Date();

    if (lastModified > cutoffDate) continue;

    orphanBytes += size;
    orphans.push({
      key,
      size,
      lastModified: lastModified.toISOString(),
    });
  }

  return {
    totalObjects,
    totalBytes,
    orphanBytes,
    orphans,
  };
}

export function chunkKeys(keys = [], batchSize = 1000) {
  const size = Number(batchSize);
  if (!Number.isInteger(size) || size < 1) {
    throw new Error(
      "El tamaño de lote para eliminar objetos debe ser un entero positivo.",
    );
  }

  const list = Array.from(keys);
  const chunks = [];
  for (let i = 0; i < list.length; i += size) {
    chunks.push(list.slice(i, i + size));
  }
  return chunks;
}

export function parseOrphanArgs(argv = [], env = process.env) {
  let deleteMode = false;
  let confirmDelete = false;
  let prefix = "";
  let graceHours = Math.max(0, Number(env?.ORPHAN_GRACE_HOURS ?? 24));

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "--delete") {
      deleteMode = true;
    } else if (arg === "--confirm-delete") {
      confirmDelete = true;
    } else if (arg === "--prefix") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("Falta el valor para --prefix.");
      }
      prefix = value;
      i += 1;
    } else if (arg.startsWith("--prefix=")) {
      prefix = arg.slice("--prefix=".length);
    } else if (arg === "--grace-hours") {
      const raw = argv[i + 1];
      if (raw === undefined || raw.startsWith("--")) {
        throw new Error("Falta el valor numérico para --grace-hours.");
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new Error(
          "El valor de --grace-hours debe ser un número mayor o igual que 0.",
        );
      }
      graceHours = parsed;
      i += 1;
    } else if (arg.startsWith("--grace-hours=")) {
      const raw = arg.slice("--grace-hours=".length);
      const parsed = Number(raw);
      if (raw === "" || !Number.isFinite(parsed) || parsed < 0) {
        throw new Error(
          "El valor de --grace-hours debe ser un número mayor o igual que 0.",
        );
      }
      graceHours = parsed;
    }
  }

  if (deleteMode && !confirmDelete) {
    throw new Error(
      "Para eliminar objetos huérfanos en S3 debes pasar también --confirm-delete junto con --delete.",
    );
  }

  return {
    mode: deleteMode ? "delete" : "dry-run",
    shouldDelete: deleteMode,
    confirmDelete,
    prefix,
    graceHours,
  };
}
