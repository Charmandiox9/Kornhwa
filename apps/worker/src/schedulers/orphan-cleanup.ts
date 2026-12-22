import os from "node:os";
import { cleanupOrphanTempDirs } from "../storage-stream.js";
import { logWorker } from "../observability/logger.js";

export function startTempCleanupScheduler(
  intervalMs = 60 * 60_000,
  maxAgeMs = 6 * 3600_000,
): NodeJS.Timeout {
  const run = () => {
    void cleanupOrphanTempDirs(os.tmpdir(), "kornhwa-", maxAgeMs)
      .then((removed) => {
        if (removed > 0) {
          logWorker("info", "temp_dirs_cleaned", { removed });
        }
      })
      .catch(() => undefined);
  };
  run();
  return setInterval(run, intervalMs).unref();
}
