export function logWorker(
  level: "info" | "warn" | "error",
  event: string,
  meta: Record<string, unknown> = {},
): void {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    service: "kornhwa-worker",
    level,
    event,
    ...meta,
  });
  if (level === "error") console.error(payload);
  else if (level === "warn") console.warn(payload);
  else console.log(payload);
}
