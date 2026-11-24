import { NextResponse } from "next/server";
import {
  proxyAnalyticsRequest,
  resolveAnalyticsSession,
} from "@/lib/analytics-proxy";

export async function GET(request: Request) {
  const resolved = await resolveAnalyticsSession();
  if (!resolved.ok) {
    return resolved.response;
  }

  const url = new URL(request.url);
  try {
    const upstream = await proxyAnalyticsRequest(
      "/v1/analytics/overview",
      url.searchParams,
      resolved.context,
    );
    const data = await upstream.json();
    return NextResponse.json(data, { status: upstream.status });
  } catch {
    return NextResponse.json(
      { error: "Unable to reach inference analytics backend." },
      { status: 502 },
    );
  }
}
