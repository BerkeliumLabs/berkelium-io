import { NextResponse } from "next/server";
import { proxyPlatformRequest, resolveAdminSession } from "@/lib/platform-proxy";

export async function GET() {
  const resolved = await resolveAdminSession();
  if (!resolved.ok) {
    return resolved.response;
  }

  try {
    const upstream = await proxyPlatformRequest(
      "/api/platform/models/catalog",
      resolved.context,
      { method: "GET" },
    );
    const body = await upstream.text();
    return new NextResponse(body, {
      status: upstream.status,
      headers: {
        "Content-Type":
          upstream.headers.get("content-type") ?? "application/json",
      },
    });
  } catch (error) {
    console.error("[api/models] Failed to reach FastAPI:", error);
    return NextResponse.json(
      { error: "Inference backend is unreachable." },
      { status: 502 },
    );
  }
}
