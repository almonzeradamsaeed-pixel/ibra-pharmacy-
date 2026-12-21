import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { encrypt, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/session";
import { openTotpSecret, verifyTotp } from "@/lib/mfa";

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
    const user = await prisma.users.findUnique({ where: { username: (loginData.username as string).trim() } });
    const valid = user && user.is_active !== false
      ? await bcrypt.compare(body.password, user.password_hash)
      : false;
    const mfaValid = user && user.mfa_enabled ? (typeof loginData.totp === "string" && !!user.mfa_secret && verifyTotp(openTotpSecret(user.mfa_secret), loginData.totp)) : true;
    if (!user || !valid || !mfaValid) {
      return NextResponse.json({ error: "بيانات الدخول غير صحيحة." }, { status: 401 });
    }

    await prisma.users.update({ where: { id: user.id }, data: { last_login: new Date() } });
    const token = await encrypt({ userId: user.id, username: user.username, role: user.role, mfaVerified: user.mfa_enabled === true });
    (await cookies()).set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: SESSION_MAX_AGE,
      path: "/",
    });

    return NextResponse.json({
      success: true,
      user: { username: user.username, fullName: user.full_name, role: user.role },
    });
  } catch {
    return NextResponse.json({ error: "تعذر إكمال تسجيل الدخول." }, { status: 500 });
  }
}
