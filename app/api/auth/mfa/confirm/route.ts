import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { setSessionCookie } from "@/lib/session-cookie";
import { openTotpSecret, createRecoveryCodes, hashRecoveryCode, matchTotpStep } from "@/lib/mfa";
export async function POST(request: Request) {
  const user = await getCurrentUser({ allowUnverified: true });
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const account = await prisma.users.findUnique({ where: { id: user.id }, select: { mfa_pending_secret: true, mfa_enabled: true } });
    if (!account?.mfa_pending_secret || account.mfa_enabled) return NextResponse.json({ error: "ابدأ إعداد MFA أولًا." }, { status: 409 });
    const secret = openTotpSecret(account.mfa_pending_secret);
    const step = matchTotpStep(secret, body.code);
    if (step === null) return NextResponse.json({ error: "رمز المصادقة غير صحيح." }, { status: 400 });
    const recoveryCodes = createRecoveryCodes();
    await prisma.$transaction(async tx => {
      const changed = await tx.users.updateMany({ where: { id: user.id, mfa_enabled: false }, data: { mfa_secret: account.mfa_pending_secret, mfa_pending_secret: null, mfa_enabled: true, totp_last_step: step } });
      if (changed.count !== 1) throw new Error("MFA_STATE");
      await tx.mfa_recovery_codes.deleteMany({ where: { user_id: user.id } });
      await tx.mfa_recovery_codes.createMany({ data: recoveryCodes.map(code => ({ user_id: user.id, code_hash: hashRecoveryCode(code) })) });
      await tx.audit_log.create({ data: { user_id: user.id, action: "security.mfa_enabled", table_name: "users", record_id: user.id, new_data: { enabled: true } } });
    });
    await setSessionCookie({ userId: user.id, username: user.username, role: user.role, mfaVerified: true, tokenVersion: user.token_version });
    return NextResponse.json({ success: true, enabled: true, verified: true, recoveryCodes });
  } catch {
    return NextResponse.json({ error: "تعذر تفعيل المصادقة الثنائية." }, { status: 503 });
  }
}