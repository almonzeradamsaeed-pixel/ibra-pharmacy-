import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizeRole } from "@/lib/role-policy";

export async function getCurrentUser() {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.users.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, full_name: true, role: true, is_active: true, mfa_enabled: true },
  });
  return user && user.is_active !== false ? { ...user, mfa_verified: session.mfaVerified === true } : null;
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
