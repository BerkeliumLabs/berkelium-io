import { NextResponse } from "next/server";
import { proxyPlatformRequest, resolveAdminSession } from "@/lib/platform-proxy";

export async function GET() {
  const resolved = await resolveAdminSession();
  if (!resolved.ok) {
    return resolved.response;
  }

  try {
    const upstream = await proxyPlatformRequest(
      "/api/platform/settings",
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
    console.error("[api/settings] Failed to reach FastAPI:", error);
    return NextResponse.json(
      { error: "Inference backend is unreachable." },
      { status: 502 },
    );
  }
}

export async function PUT(request: Request) {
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
      "/api/platform/settings",
      resolved.context,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: payload,
      },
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
    console.error("[api/settings] Failed to update FastAPI settings:", error);
    return NextResponse.json(
      { error: "Inference backend is unreachable." },
      { status: 502 },
    );
  }
}

export async function DELETE() {
  const resolved = await resolveAdminSession();
  if (!resolved.ok) {
    return resolved.response;
  }

  try {
    const upstream = await proxyPlatformRequest(
      "/api/platform/settings",
      resolved.context,
      { method: "DELETE" },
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
    console.error("[api/settings] Failed to clear FastAPI settings:", error);
    return NextResponse.json(
      { error: "Inference backend is unreachable." },
      { status: 502 },
    );
  }
}
