import assert from "node:assert/strict";
import test from "node:test";
import {
  buildReferencedKeySet,
  chunkKeys,
  classifyOrphans,
  parseOrphanArgs,
} from "./orphans-lib.mjs";

test("buildReferencedKeySet protege portadas de capítulo y todas las variantes", () => {
  const referenced = buildReferencedKeySet({
    works: [{ coverObjectKey: "covers/work-1.webp" }],
    chapters: [{ coverObjectKey: "covers/chapter-1.webp" }],
    pages: [{ objectKey: "pages/ch-1/001.webp" }],
    activeJobs: [
      {
        payload: {
          files: [{ key: "uploads/job-1/raw.png" }, { key: null }],
        },
      },
    ],
  });

  assert.equal(referenced.has("covers/work-1.webp"), true);
  assert.equal(referenced.has("covers/chapter-1.webp"), true);
  assert.equal(referenced.has("pages/ch-1/001.webp"), true);
  assert.equal(referenced.has("pages/ch-1/001.webp.thumb.webp"), true);
  assert.equal(referenced.has("pages/ch-1/001.webp.thumb-sm.webp"), false);
  assert.equal(referenced.has("uploads/job-1/raw.png"), true);
  assert.equal(referenced.size, 5);
});

test("classifyOrphans clasifica .thumb-sm.webp como huérfano recuperable", () => {
  const graceCutoff = new Date("2026-12-20T00:00:00.000Z");
  const referenced = buildReferencedKeySet({
    pages: [{ objectKey: "pages/ch-1/001.webp" }],
  });

  const objects = [
    {
      Key: "pages/ch-1/001.webp",
      Size: 1000,
      LastModified: new Date("2026-12-01T00:00:00.000Z"),
    },
    {
      Key: "pages/ch-1/001.webp.thumb.webp",
      Size: 300,
      LastModified: new Date("2026-12-01T00:00:00.000Z"),
    },
    {
      Key: "pages/ch-1/001.webp.thumb-sm.webp",
      Size: 120,
      LastModified: new Date("2026-12-01T00:00:00.000Z"),
    },
  ];

  const result = classifyOrphans(objects, referenced, { graceCutoff });

  assert.equal(result.totalObjects, 3);
  assert.equal(result.totalBytes, 1420);
  assert.equal(result.orphanBytes, 120);
  assert.deepEqual(result.orphans, [
    {
      key: "pages/ch-1/001.webp.thumb-sm.webp",
      size: 120,
      lastModified: "2026-12-01T00:00:00.000Z",
    },
  ]);
});

test("classifyOrphans nunca marca chapter.coverObjectKey como huérfano", () => {
  const graceCutoff = new Date("2026-12-20T00:00:00.000Z");
  const referenced = buildReferencedKeySet({
    chapters: [{ coverObjectKey: "covers/chapter-protected.webp" }],
  });

  const objects = [
    {
      Key: "covers/chapter-protected.webp",
      Size: 1200,
      LastModified: new Date("2026-12-01T00:00:00.000Z"),
    },
    {
      Key: "covers/chapter-orphan.webp",
      Size: 800,
      LastModified: new Date("2026-12-01T00:00:00.000Z"),
    },
  ];

  const result = classifyOrphans(objects, referenced, { graceCutoff });

  assert.equal(result.totalObjects, 2);
  assert.equal(result.totalBytes, 2000);
  assert.equal(result.orphanBytes, 800);
  assert.deepEqual(result.orphans, [
    {
      key: "covers/chapter-orphan.webp",
      size: 800,
      lastModified: "2026-12-01T00:00:00.000Z",
    },
  ]);
});

test("classifyOrphans respeta graceCutoff y filtra por prefix", () => {
  const graceCutoff = new Date("2026-12-20T00:00:00.000Z");
  const referenced = new Set();
  const objects = [
    {
      Key: "pages/old.webp",
      Size: 100,
      LastModified: new Date("2026-12-20T00:00:00.000Z"),
    },
    {
      Key: "pages/recent.webp",
      Size: 200,
      LastModified: new Date("2026-12-20T00:00:01.000Z"),
    },
    {
      Key: "covers/old.webp",
      Size: 300,
      LastModified: new Date("2026-12-10T00:00:00.000Z"),
    },
  ];

  const result = classifyOrphans(objects, referenced, {
    graceCutoff,
    prefix: "pages/",
  });

  assert.equal(result.totalObjects, 3);
  assert.equal(result.totalBytes, 600);
  assert.equal(result.orphanBytes, 100);
  assert.deepEqual(
    result.orphans.map((o) => o.key),
    ["pages/old.webp"],
  );
});

test("chunkKeys divide claves en lotes según el tamaño indicado", () => {
  assert.deepEqual(chunkKeys([], 1000), []);
  assert.deepEqual(chunkKeys(["a", "b", "c", "d", "e"], 2), [
    ["a", "b"],
    ["c", "d"],
    ["e"],
  ]);

  const manyKeys = Array.from({ length: 2005 }, (_, i) => `k-${i}`);
  const batches = chunkKeys(manyKeys);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 1000);
  assert.equal(batches[1].length, 1000);
  assert.equal(batches[2].length, 5);

  assert.throws(() => chunkKeys(["a"], 0), /entero positivo/);
});

test("parseOrphanArgs exige --confirm-delete cuando se pasa --delete", () => {
  assert.throws(() => parseOrphanArgs(["--delete"], {}), /--confirm-delete/);

  assert.deepEqual(parseOrphanArgs([], { ORPHAN_GRACE_HOURS: "48" }), {
    mode: "dry-run",
    shouldDelete: false,
    confirmDelete: false,
    prefix: "",
    graceHours: 48,
  });

  assert.deepEqual(
    parseOrphanArgs(
      [
        "--delete",
        "--confirm-delete",
        "--prefix",
        "pages/",
        "--grace-hours=12",
      ],
      {},
    ),
    {
      mode: "delete",
      shouldDelete: true,
      confirmDelete: true,
      prefix: "pages/",
      graceHours: 12,
    },
  );

  assert.deepEqual(
    parseOrphanArgs(["--prefix=covers/", "--grace-hours", "0"], {}),
    {
      mode: "dry-run",
      shouldDelete: false,
      confirmDelete: false,
      prefix: "covers/",
      graceHours: 0,
    },
  );

  assert.throws(
    () => parseOrphanArgs(["--grace-hours", "-1"], {}),
    />= 0|mayor o igual/,
  );
});
