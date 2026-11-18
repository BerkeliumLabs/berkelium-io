import { NextRequest, NextResponse } from "next/server";
import { ensureSuperAdminSeeded } from "@/db/seed";
import { auth } from "@/lib/auth";
import { sanitizeCallbackUrl } from "@/lib/redirect";

const PUBLIC_PATHS = ["/login"];

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.includes(pathname)) return true;
  if (pathname.startsWith("/api/auth")) return true;
  if (pathname.startsWith("/_next")) return true;
  if (pathname === "/favicon.ico") return true;
  return false;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  await ensureSuperAdminSeeded();

  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (isPublicPath(pathname)) {
    if (session && pathname === "/login") {
      const target = sanitizeCallbackUrl(
        request.nextUrl.searchParams.get("callbackUrl"),
        "/",
      );
      return NextResponse.redirect(new URL(target, request.url));
    }
    return NextResponse.next();
  }

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    const requestedPath = sanitizeCallbackUrl(`${pathname}${search}`, "/");
    if (requestedPath !== "/") {
      loginUrl.searchParams.set("callbackUrl", requestedPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
