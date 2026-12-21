export function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  const query = token ? "?token=" + encodeURIComponent(token) : "";
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/" + query + "#restablecer",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
