import { NextResponse } from "next/server";
import { proxyPlatformRequest, resolveAdminSession } from "@/lib/platform-proxy";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ modelId: string }> },
) {
  const resolved = await resolveAdminSession();
  if (!resolved.ok) {
    return resolved.response;
  }

  const { modelId } = await context.params;
  try {
    const upstream = await proxyPlatformRequest(
      `/api/platform/models/${encodeURIComponent(modelId)}`,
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
    console.error("[api/models/[modelId]] Failed to reach FastAPI:", error);
    return NextResponse.json(
      { error: "Inference backend is unreachable." },
      { status: 502 },
    );
  }
}
