import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { decrypt } from "@/lib/session";
import { normalizeRole } from "@/lib/role-policy";

const publicApiPaths = new Set([
  "/api/auth/login",
  "/api/auth/logout",
  "/api/webhooks/telegram",
  "/api/webhooks/whatsapp",
  "/api/cron/research",
  "/api/cron/pep",
]);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  if (pathname.startsWith("/v1/")) return NextResponse.next();
  const session = await decrypt(request.cookies.get("session")?.value);

  if (publicApiPaths.has(pathname)) return NextResponse.next();

  if (pathname === "/login") {
    return session
      ? NextResponse.redirect(new URL("/", request.url))
      : NextResponse.next();
  }

  if (!session) {
    if (isApi) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const manager = ["branch_manager", "system_admin"].includes(normalizeRole(session.role));
  if (manager && !session.mfaVerified && !isApi && pathname !== "/security") {
    return NextResponse.redirect(new URL("/security", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};


