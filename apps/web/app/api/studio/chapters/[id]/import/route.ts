// Keep multipart requests out of Next's buffered rewrite path.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id))
    return new Response(null, { status: 400 });
  const headers = new Headers();
  for (const name of [
    "content-type",
    "content-length",
    "cookie",
    "origin",
    "x-kornhwa",
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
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
    return new Response(res.body, {
      status: res.status,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return Response.json(
      {
        message:
          "No se pudo completar la carga. Comprueba el borrador antes de reintentar.",
      },
      { status: 502 },
    );
  }
}
