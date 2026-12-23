// Keep multipart requests out of Next's buffered rewrite path.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id))
    return Response.json(
      { message: "Identificador de capítulo no válido." },
      { status: 400 },
    );
  const headers = new Headers();
  for (const name of ["content-type", "cookie", "origin", "x-kornhwa"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const contentLength = request.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength)) {
    headers.set("content-length", contentLength);
  }
  const origin = process.env.API_ORIGIN || "http://127.0.0.1:4000";
  const options: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers,
    body: request.body,
    duplex: "half",
    signal: request.signal,
    redirect: "error",
  };
  try {
    const res = await fetch(
      origin + "/api/studio/chapters/" + id + "/import",
      options,
    );
    const raw = await res.text();
    let parsed: unknown = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      parsed = null;
    }
    if (parsed !== null) {
      return Response.json(parsed, {
        status: res.status,
        headers: { "cache-control": "no-store" },
      });
    }
    return Response.json(
      {
        message:
          res.status === 413
            ? "Los archivos superan el límite permitido por el servidor."
            : `Error del servidor al procesar la carga (HTTP ${res.status}).`,
      },
      {
        status: res.status >= 400 ? res.status : 502,
        headers: { "cache-control": "no-store" },
      },
    );
  } catch (error) {
    console.error("[studio-import-proxy]", error);
    return Response.json(
      {
        message:
          "No se pudo completar la carga. Comprueba el borrador antes de reintentar.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
