import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const rows = await prisma.temporary_delegations.findMany({
    where: normalizeRole(user.role) === "system_admin" ? {} : { OR: [{ absent_user_id: user.id }, { delegate_id: user.id }, { created_by: user.id }] },
    orderBy: { created_at: "desc" },
    take: 100,
  });
  const actions = rows.length
    ? await prisma.temporary_actions.findMany({ where: { delegation_id: { in: rows.map((row) => row.id) } }, orderBy: { created_at: "desc" } })
    : [];
  return NextResponse.json({
    delegations: rows.map((row) => ({ ...row, temporary_actions: actions.filter((action) => action.delegation_id === row.id) })),
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const role = normalizeRole(user.role);
  if (role !== "branch_manager" && role !== "system_admin") {
    return NextResponse.json({ error: "إنشاء التفويض يحتاج مديرًا مخولاً." }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "بيانات التفويض غير صالحة." }, { status: 400 }); }
  const branchId = typeof body.branch_id === "string" ? body.branch_id : "";
  const absentUserId = typeof body.absent_user_id === "string" ? body.absent_user_id : "";
  const delegateId = typeof body.delegate_id === "string" ? body.delegate_id : "";
  const startsAt = typeof body.starts_at === "string" ? new Date(body.starts_at) : new Date();
  const endsAt = typeof body.ends_at === "string" ? new Date(body.ends_at) : null;
  if (!branchId || !absentUserId || !delegateId || absentUserId === delegateId || !endsAt || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
    return NextResponse.json({ error: "بيانات التفويض غير مكتملة أو النطاق الزمني غير صالح." }, { status: 400 });
  }
  if (endsAt.getTime() - startsAt.getTime() > 30 * 24 * 60 * 60_000) {
    return NextResponse.json({ error: "مدة التفويض لا يمكن أن تتجاوز 30 يومًا." }, { status: 400 });
  }
  if (role !== "system_admin" && !await prisma.user_branches.findFirst({ where: { user_id: user.id, branch_id: branchId } })) {
    return NextResponse.json({ error: "لا تملك صلاحية التفويض في هذا الفرع." }, { status: 403 });
  }
  const absence = await prisma.manager_absences.findFirst({
    where: { branch_id: branchId, user_id: absentUserId, status: "approved", starts_at: { lte: startsAt }, OR: [{ ends_at: null }, { ends_at: { gte: startsAt } }] },
  });
  if (!absence) return NextResponse.json({ error: "لا يوجد غياب معتمد صالح للتفويض." }, { status: 409 });
  if (absence.ends_at && endsAt > absence.ends_at) return NextResponse.json({ error: "تنتهي مدة التفويض بعد انتهاء الغياب المعتمد." }, { status: 400 });
  const [delegate, membership] = await Promise.all([
    prisma.users.findUnique({ where: { id: delegateId }, select: { is_active: true, role: true } }),
    prisma.user_branches.findFirst({ where: { user_id: delegateId, branch_id: branchId } }),
  ]);
  if (!delegate || delegate.is_active === false || !membership) {
    return NextResponse.json({ error: "المفوّض إليه يجب أن يكون مستخدمًا نشطًا تابعًا للفرع." }, { status: 400 });
  }
  const existing = await prisma.temporary_delegations.findFirst({
    where: { branch_id: branchId, absent_user_id: absentUserId, status: "active", ends_at: { gt: new Date() } },
  });
  if (existing) return NextResponse.json({ error: "يوجد تفويض نشط لهذا المدير." }, { status: 409 });

  const delegation = await prisma.temporary_delegations.create({
    data: {
      absence_id: absence.id,
      branch_id: branchId,
      absent_user_id: absentUserId,
      delegate_id: delegateId,
      scope: { operations: ["medicine.edit", "purchase.create"], excluded: ["inventory.adjust", "customer_return.execute"] },
      starts_at: startsAt,
      ends_at: endsAt,
      created_by: user.id,
      approved_by: user.id,
      status: "active",
    },
  });
  await prisma.audit_log.create({
    data: { user_id: user.id, action: "temporary_delegation.created", table_name: "temporary_delegations", record_id: delegation.id, new_data: { absent_user_id: absentUserId, delegate_id: delegateId, branch_id: branchId, starts_at: startsAt, ends_at: endsAt, scope: ["medicine.edit", "purchase.create"] } },
  });
  return NextResponse.json({ delegation }, { status: 201 });
}
