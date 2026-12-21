import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { encrypt, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/session";
import { openTotpSecret, sealTotpSecret, verifyTotp } from "@/lib/mfa";
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const account = await prisma.users.findUnique({ where: { id: user.id }, select: { mfa_pending_secret: true, mfa_enabled: true } });
    if (!account?.mfa_pending_secret || account.mfa_enabled) return NextResponse.json({ error: "ابدأ إعداد MFA أولًا." }, { status: 409 });
    const secret = openTotpSecret(account.mfa_pending_secret);
    if (!verifyTotp(secret, body.code)) return NextResponse.json({ error: "رمز المصادقة غير صحيح." }, { status: 400 });
    await prisma.$transaction(async tx => {
      const changed = await tx.users.updateMany({ where: { id: user.id, mfa_enabled: false }, data: { mfa_secret: account.mfa_pending_secret, mfa_pending_secret: null, mfa_enabled: true } });
      if (changed.count !== 1) throw new Error("MFA_STATE");
      await tx.audit_log.create({ data: { user_id: user.id, action: "security.mfa_enabled", table_name: "users", record_id: user.id, new_data: { enabled: true } } });
    });
    const token = await encrypt({ userId: user.id, username: user.username, role: user.role, mfaVerified: true });
    (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: SESSION_MAX_AGE, path: "/" });
    return NextResponse.json({ success: true, enabled: true, verified: true });
  } catch {
    return NextResponse.json({ error: "تعذر تفعيل المصادقة الثنائية." }, { status: 503 });
  }
}