import { NextResponse } from "next/server";
import { proxyPlatformRequest, resolveAdminSession } from "@/lib/platform-proxy";

export async function POST(request: Request) {
  const resolved = await resolveAdminSession();
  if (!resolved.ok) {
    return resolved.response;
  }

  let payload: string;
  try {
    payload = await request.text();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  try {
    const upstream = await proxyPlatformRequest(
      "/api/platform/models/download",
      resolved.context,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        signal: request.signal,
      },
    );

    if (!upstream.ok || !upstream.body) {
      const errorText = await upstream.text();
      return new NextResponse(errorText, {
        status: upstream.status,
        headers: {
          "Content-Type":
            upstream.headers.get("content-type") ?? "application/json",
        },
      });
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    console.error("[api/models/download] Failed to stream from FastAPI:", error);
    return NextResponse.json(
      { error: "Inference backend is unreachable." },
      { status: 502 },
    );
  }
}
