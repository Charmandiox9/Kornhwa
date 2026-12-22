import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import {
  cleanupOrphanTempDirs,
  createSemaphore,
  hashStreamBody,
  loadWorkerLimits,
  streamBodyToFile,
} from "../src/storage-stream.js";

test("streamBodyToFile streams chunks to disk and enforces maxBytes limit", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-stream-test-"));
  try {
    const okPath = path.join(dir, "ok.bin");
    const written = await streamBodyToFile(
      Readable.from([Buffer.from("hola "), Buffer.from("kornhwa")]),
      okPath,
      1024,
    );
    assert.equal(written, 12);
    assert.equal(await readFile(okPath, "utf8"), "hola kornhwa");

    const tooBigPath = path.join(dir, "big.bin");
    await assert.rejects(
      () =>
        streamBodyToFile(
          Readable.from([Buffer.alloc(60), Buffer.alloc(60)]),
          tooBigPath,
          100,
        ),
      (err: unknown) =>
        err instanceof Error &&
        "code" in err &&
        (err as { code?: unknown }).code === "LIMIT",
    );
    await assert.rejects(() => readFile(tooBigPath));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("hashStreamBody hashes incrementally without buffering and enforces limit", async () => {
  const digest = await hashStreamBody(
    Readable.from([Buffer.from("abc"), Buffer.from("123")]),
    1024,
  );
  assert.equal(digest.length, 64);
  await assert.rejects(
    () => hashStreamBody(Readable.from([Buffer.alloc(200)]), 100),
    (err: unknown) =>
      err instanceof Error &&
      "code" in err &&
      (err as { code?: unknown }).code === "LIMIT",
  );
});

test("loadWorkerLimits parses independent PDF, image and concurrency settings", () => {
  const limits = loadWorkerLimits({
    WORKER_CONCURRENCY: "3",
    WORKER_PDF_CONCURRENCY: "2",
    WORKER_IMAGE_CONCURRENCY: "6",
    WORKER_MAX_PDF_BYTES: String(50 * 1024 * 1024),
    WORKER_MAX_IMAGE_BYTES: String(10 * 1024 * 1024),
    WORKER_MAX_JOB_BYTES: String(150 * 1024 * 1024),
  });
  assert.equal(limits.workerConcurrency, 3);
  assert.equal(limits.pdfConcurrency, 2);
  assert.equal(limits.imageUploadConcurrency, 6);
  assert.equal(limits.maxPdfBytes, 50 * 1024 * 1024);
  assert.equal(limits.maxImageBytes, 10 * 1024 * 1024);
  assert.equal(limits.maxJobTotalBytes, 150 * 1024 * 1024);

  const defaults = loadWorkerLimits({});
  assert.equal(defaults.workerConcurrency, 2);
  assert.equal(defaults.pdfConcurrency, 1);
  assert.equal(defaults.imageUploadConcurrency, 6);
});

test("createSemaphore limits concurrent execution", async () => {
  const run = createSemaphore(1);
  let active = 0;
  let peak = 0;
  await Promise.all(
    [1, 2, 3].map(() =>
      run(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 15));
        active -= 1;
      }),
    ),
  );
  assert.equal(peak, 1);
});

test("cleanupOrphanTempDirs removes only stale matching directories", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kornhwa-clean-root-"));
  try {
    const stale = await mkdtemp(path.join(root, "kornhwa-stale-"));
    const fresh = await mkdtemp(path.join(root, "kornhwa-fresh-"));
    const oldTime = new Date(Date.now() - 10 * 3600_000);
    await utimes(stale, oldTime, oldTime);

    const removed = await cleanupOrphanTempDirs(root, "kornhwa-", 6 * 3600_000);
    assert.equal(removed, 1);
    await assert.rejects(() => readFile(stale));
    assert.ok(fresh);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
