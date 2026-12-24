import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizeRole } from "@/lib/role-policy";

/** المديرون لا يصلون للبيانات قبل تفعيل MFA والدخول بها. */
export function requiresMfa(role: string) {
  const normalized = normalizeRole(role);
  return normalized === "branch_manager" || normalized === "system_admin";
}

export async function getCurrentUser(options: { allowUnverified?: boolean } = {}) {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.users.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, full_name: true, role: true, is_active: true, mfa_enabled: true, token_version: true },
  });
  if (!user || user.is_active === false || user.token_version !== (session.tokenVersion ?? 0)) return null;
  const verified = user.mfa_enabled === true && session.mfaVerified === true;
  if (requiresMfa(user.role) && !verified && !options.allowUnverified) return null;
  return { ...user, mfa_verified: session.mfaVerified === true };
}

export function canApprove(role: string) {
  const normalized = normalizeRole(role);
  if (normalized === "branch_manager" || normalized === "system_admin") return true;
  const allowed = (process.env.APPROVAL_ROLES ?? "admin,manager,owner,supervisor")
    .split(",")
    .map((value) => value.trim().toLocaleLowerCase())
    .filter(Boolean);
  return allowed.includes(role.toLocaleLowerCase());
}
