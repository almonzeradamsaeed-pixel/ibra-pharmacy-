import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { setSessionCookie } from "@/lib/session-cookie";
import { consumeRecoveryCode, consumeTotp } from "@/lib/mfa-consume";
import { requiresMfa } from "@/lib/current-user";
import { reserveAttempt, THROTTLE_MESSAGE } from "@/lib/login-throttle";

// تجزئة لكلمة عشوائية: تجعل زمن الرد متقاربًا حين لا يوجد المستخدم.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomUUID(), 12);

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    if (
      typeof body !== "object" || body === null ||
      !("username" in body) || typeof body.username !== "string" ||
      !("password" in body) || typeof body.password !== "string" ||
      body.username.trim().length === 0 || body.password.length === 0
    ) {
      return NextResponse.json({ error: "أدخل اسم المستخدم وكلمة المرور." }, { status: 400 });
    }

    const loginData = body as Record<string, unknown>;
    const username = (loginData.username as string).trim();
    const attempt = await reserveAttempt(request, username);
    if (attempt.blocked) return NextResponse.json({ error: THROTTLE_MESSAGE }, { status: 429 });
    const user = await prisma.users.findUnique({ where: { username } });
    const matches = await bcrypt.compare(loginData.password as string, user?.password_hash ?? DUMMY_HASH);
    let valid = !!user && user.is_active !== false && matches;
    if (valid && user!.mfa_enabled) {
      valid = !!user!.mfa_secret && (await consumeTotp(user!.id, user!.mfa_secret, loginData.totp) || await consumeRecoveryCode(user!.id, loginData.totp));
    }
    if (user) {
      await prisma.audit_log.create({ data: { user_id: user.id, action: valid ? "security.login_success" : "security.login_failure", table_name: "users", record_id: user.id } });
    }
    if (!user || !valid) {
      return NextResponse.json({ error: "بيانات الدخول غير صحيحة." }, { status: 401 });
    }

    await attempt.succeed();
    await prisma.users.update({ where: { id: user.id }, data: { last_login: new Date() } });
    await setSessionCookie({ userId: user.id, username: user.username, role: user.role, mfaVerified: user.mfa_enabled === true, tokenVersion: user.token_version });

    return NextResponse.json({
      success: true,
      mfaSetupRequired: requiresMfa(user.role) && !user.mfa_enabled,
      user: { username: user.username, fullName: user.full_name, role: user.role },
    });
  } catch {
    return NextResponse.json({ error: "تعذر إكمال تسجيل الدخول." }, { status: 500 });
  }
}
