import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { createTotpSecret, sealTotpSecret, totpUri } from "@/lib/mfa";
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    if (typeof body.password !== "string" || !body.password) return NextResponse.json({ error: "أعد إدخال كلمة المرور." }, { status: 400 });
    const account = await prisma.users.findUnique({ where: { id: user.id }, select: { password_hash: true, mfa_enabled: true } });
    if (!account || !await bcrypt.compare(body.password, account.password_hash)) return NextResponse.json({ error: "كلمة المرور غير صحيحة." }, { status: 401 });
    if (account.mfa_enabled) return NextResponse.json({ error: "المصادقة الثنائية مفعّلة بالفعل." }, { status: 409 });
    const secret = createTotpSecret();
    await prisma.users.update({ where: { id: user.id }, data: { mfa_pending_secret: sealTotpSecret(secret) } });
    return NextResponse.json({ secret, otpauth_url: totpUri(secret, user.username) });
  } catch {
    return NextResponse.json({ error: "مفتاح تشفير MFA غير مهيأ على الخادم." }, { status: 503 });
  }
}