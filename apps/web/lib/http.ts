export class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    body: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export async function fetchJson<T>(
  path: string,
  init: RequestInit = {},
  signal?: AbortSignal,
): Promise<T> {
  const isMutation =
    init.method !== undefined && init.method.toUpperCase() !== "GET";
  const headers = new Headers(init.headers);
  if (isMutation && path.startsWith("/api/library")) {
    headers.set("X-Kornhwa", "library");
  }
  if (
    init.body !== undefined &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });

  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok) {
    const message =
      typeof data.message === "string" && data.message
        ? data.message
        : "No se pudo completar la solicitud.";
    throw new ApiError(response.status, message, data);
  }
  return data as T;
}
