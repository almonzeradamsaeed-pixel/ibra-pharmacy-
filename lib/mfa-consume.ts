import { prisma } from "@/lib/prisma";
import { hashRecoveryCode, matchTotpStep, openTotpSecret } from "@/lib/mfa";

/** يقبل رمز TOTP مرة واحدة فقط. */
export async function consumeTotp(userId: string, sealedSecret: string, candidate: unknown) {
  const step = matchTotpStep(openTotpSecret(sealedSecret), candidate);
  if (step === null) return false;
  const changed = await prisma.users.updateMany({
    where: { id: userId, OR: [{ totp_last_step: null }, { totp_last_step: { lt: step } }] },
    data: { totp_last_step: step },
  });
  return changed.count === 1;
}

export async function consumeRecoveryCode(userId: string, candidate: unknown) {
  if (typeof candidate !== "string" || !/^[0-9a-fA-F]{16}$/.test(candidate.trim())) return false;
  const changed = await prisma.mfa_recovery_codes.updateMany({
    where: { user_id: userId, code_hash: hashRecoveryCode(candidate), used_at: null },
    data: { used_at: new Date() },
  });
  return changed.count === 1;
}
