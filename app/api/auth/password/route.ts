import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { passwordProblem } from "@/lib/password-policy";
import { setSessionCookie } from "@/lib/session-cookie";
import { reserveAttempt, THROTTLE_MESSAGE } from "@/lib/login-throttle";
import { isSameOrigin } from "@/lib/request-security";

export async function POST(request: Request) {
  const user = await getCurrentUser({ allowUnverified: true });
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "مصدر الطلب غير موثوق." }, { status: 403 });
  // من فعّل MFA يجب أن تكون جلسته متحققة بها.
  if (user.mfa_enabled && !user.mfa_verified) return NextResponse.json({ error: "أعد الدخول برمز المصادقة أولًا." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const problem = passwordProblem(body.newPassword, user.username);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    const attempt = await reserveAttempt(request, user.username);
    if (attempt.blocked) return NextResponse.json({ error: THROTTLE_MESSAGE }, { status: 429 });
    const account = await prisma.users.findUnique({ where: { id: user.id }, select: { password_hash: true } });
    if (!account || typeof body.currentPassword !== "string" || !await bcrypt.compare(body.currentPassword, account.password_hash)) {
      return NextResponse.json({ error: "كلمة المرور الحالية غير صحيحة." }, { status: 401 });
    }
    await attempt.succeed();
    const updated = await prisma.users.update({
      where: { id: user.id },
      data: { password_hash: await bcrypt.hash(body.newPassword as string, 12), token_version: { increment: 1 }, updated_at: new Date() },
      select: { token_version: true },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "security.password_changed", table_name: "users", record_id: user.id } });
    await setSessionCookie({ userId: user.id, username: user.username, role: user.role, mfaVerified: user.mfa_verified, tokenVersion: updated.token_version });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "تعذر تغيير كلمة المرور." }, { status: 500 });
  }
}
