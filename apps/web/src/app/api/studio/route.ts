import type { NextRequest } from "next/server";
export async function POST(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (
    !/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host) ||
    request.headers.get("origin") !== "http://" + host ||
    request.headers.get("content-type") !== "application/json"
  )
    return new Response(null, { status: 403 });
  const length = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length <= 0 || length > 16384)
    return new Response(null, { status: 413 });
  try {
    const body = await request.text();
    if (Buffer.byteLength(body) !== length) return new Response(null, { status: 400 });
    const res = await fetch("http://127.0.0.1:8372/research", {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(7500),
      cache: "no-store",
    });
    return Response.json(await res.json(), {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ detail: "Local Python evaluator unavailable · port 8372" }, { status: 503 });
  }
}
