import { NextResponse } from "next/server";
import { verifyApiKeyToken } from "@/db/api-keys-repo";
import { verifyInternalSecret } from "@/lib/internal-auth";

export async function POST(request: Request) {
  const providedSecret = request.headers.get("x-internal-secret");
  if (!verifyInternalSecret(providedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { token?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const token = body.token?.trim() ?? "";
  if (!token) {
    return NextResponse.json({ error: "Invalid API key." }, { status: 401 });
  }

  const verified = await verifyApiKeyToken(token);
  if (!verified) {
    return NextResponse.json(
      { error: "Invalid, expired, or revoked API key." },
      { status: 401 },
    );
  }

  return NextResponse.json(verified);
}
