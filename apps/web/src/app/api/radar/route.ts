import type { NextRequest } from "next/server";
export async function POST(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (
    !/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host) ||
    request.headers.get("origin") !== "http://" + host ||
    request.headers.get("content-type") !== "application/json" ||
    request.headers.get("x-radar") !== "manual"
  )
    return Response.json({ code: "local_only" }, { status: 403 });
  const n = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(n) || n < 1 || n > 16384)
    return Response.json({ code: "too_large" }, { status: 413 });
  const root =
    process.env.GT_RADAR_QA === "isolated-52" ? "http://127.0.0.1:8052" : "http://127.0.0.1:8000";
  try {
    const body = await request.text();
    if (Buffer.byteLength(body) !== n) return new Response(null, { status: 400 });
    const cookies = request.cookies
      .getAll()
      .filter((x) => ["gt_session", "gt_csrf", "gt_radar_guest"].includes(x.name))
      .map((x) => x.name + "=" + encodeURIComponent(x.value))
      .join("; ");
    const r = await fetch(root + "/api/account/radar", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: root,
        "X-Radar": "manual",
        "X-CSRF-Token": request.headers.get("x-csrf-token") ?? "",
        Cookie: cookies,
      },
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(18000)]),
    });
    const headers = new Headers({ "Cache-Control": "no-store" });
    for (const cookie of r.headers.getSetCookie())
      if (cookie.startsWith("gt_radar_guest=")) headers.append("Set-Cookie", cookie);
    return Response.json(await r.json(), { headers, status: r.status });
  } catch {
    return Response.json({ code: "Radar unavailable · check local port 8000" }, { status: 503 });
  }
}
