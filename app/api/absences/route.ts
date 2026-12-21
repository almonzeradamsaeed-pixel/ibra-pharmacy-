import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";
import { randomUUID } from "node:crypto";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const rows = await prisma.manager_absences.findMany({
    where: normalizeRole(user.role) === "system_admin" ? {} : { OR: [{ user_id: user.id }, { approved_by: user.id }] },
    orderBy: { starts_at: "desc" },
    take: 100,
  });
  return NextResponse.json({ absences: rows });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const role = normalizeRole(user.role);
  if (role !== "branch_manager" && role !== "system_admin") return NextResponse.json({ error: "تسجيل غياب المدير يحتاج صلاحية مدير." }, { status: 403 });

  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "بيانات الغياب غير صالحة." }, { status: 400 }); }
  const branchId = typeof body.branch_id === "string" ? body.branch_id : "";
  const managerId = typeof body.user_id === "string" ? body.user_id : user.id;
  const startsAt = typeof body.starts_at === "string" ? new Date(body.starts_at) : new Date();
  const endsAt = typeof body.ends_at === "string" ? new Date(body.ends_at) : null;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : null;
  if (!branchId || !managerId || Number.isNaN(startsAt.getTime()) || (endsAt && endsAt <= startsAt)) {
    return NextResponse.json({ error: "بيانات الغياب غير صالحة." }, { status: 400 });
  }
  if (managerId !== user.id) return NextResponse.json({ error: "يقدم المدير طلب غيابه من حسابه الشخصي." }, { status: 403 });
  const branchMembership = await prisma.user_branches.findFirst({ where: { user_id: user.id, branch_id: branchId } });
  if (role !== "system_admin" && !branchMembership) return NextResponse.json({ error: "لا تملك صلاحية هذا الفرع." }, { status: 403 });
  const manager = await prisma.users.findUnique({ where: { id: managerId }, select: { role: true, is_active: true } });
  if (!manager || manager.is_active === false) return NextResponse.json({ error: "المستخدم غير موجود." }, { status: 404 });
  const managerRole = normalizeRole(manager.role);
  if (managerRole !== "branch_manager" && managerRole !== "system_admin") {
    return NextResponse.json({ error: "الغائب يجب أن يكون مدير فرع أو مدير نظام." }, { status: 400 });
  }

  const absence = await prisma.$transaction(async (tx) => {
    const row = await tx.manager_absences.create({
      data: { user_id: managerId, branch_id: branchId, role_at_start: managerRole, starts_at: startsAt, ends_at: endsAt, reason, status: "pending" },
    });
    const approval = await tx.approvals.create({
      data: {
        request_key: randomUUID(),
        requested_by: user.id,
        entity_type: "manager_absence",
        entity_id: row.id,
        action: "manager_absence.approve",
        status: "pending",
        request_data: {
          summary: "طلب اعتماد غياب مدير فرع",
          operation: "manager_absence.approve",
          payload: { absence_id: row.id, branch_id: branchId, starts_at: startsAt.toISOString(), ends_at: endsAt?.toISOString() ?? null, reason },
        },
      },
    });
    await tx.audit_log.create({
      data: { user_id: user.id, action: "manager_absence.requested", table_name: "manager_absences", record_id: row.id, new_data: { user_id: managerId, branch_id: branchId, starts_at: startsAt, ends_at: endsAt, reason, approval_id: approval.id } },
    });
    return { ...row, approval_id: approval.id };
  }, { isolationLevel: "Serializable" });
  return NextResponse.json({ absence }, { status: 202 });
}
