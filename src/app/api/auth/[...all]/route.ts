import { toNextJsHandler } from "better-auth/next-js";
import { ensureSuperAdminSeeded } from "@/db/seed";
import { auth } from "@/lib/auth";

const handler = toNextJsHandler(auth);

export async function GET(request: Request) {
  await ensureSuperAdminSeeded();
  return handler.GET(request);
}

export async function POST(request: Request) {
  await ensureSuperAdminSeeded();
  return handler.POST(request);
}
