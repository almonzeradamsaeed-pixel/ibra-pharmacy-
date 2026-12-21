import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canApprove, getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";
import { approvalBranchIds } from "@/lib/approval-scope";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const rows = await prisma.approvals.findMany({ orderBy: { requested_at: "desc" }, take: 500 });
  const role = normalizeRole(user.role);
  let approvals = rows;
  if (role === "branch_manager") {
    const memberships = await prisma.user_branches.findMany({ where: { user_id: user.id }, select: { branch_id: true } });
    const branchIds = new Set(memberships.map((membership) => membership.branch_id));
    const resolvedBranches = await approvalBranchIds(rows);
    approvals = rows.filter((approval) => {
      const branchId = resolvedBranches.get(`${approval.action}:${approval.entity_id}`);
      return approval.requested_by === user.id || (branchId !== undefined && branchIds.has(branchId));
    });
  } else if (role !== "system_admin") {
    approvals = rows.filter((approval) => approval.requested_by === user.id);
  }
  approvals = approvals.slice(0, 100);
  return NextResponse.json({ approvals, canApprove: canApprove(user.role), mfaEnabled: user.mfa_enabled });
}

export async function PATCH() {
  return NextResponse.json({ error: "تم نقل المراجعة إلى بوابة التصريح؛ لا ينفذ هذا المسار أي تعديل." }, { status: 410 });
}