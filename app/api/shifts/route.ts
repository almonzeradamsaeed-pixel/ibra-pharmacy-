import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });

  const memberships = await prisma.user_branches.findMany({
    where: { user_id: user.id },
    select: { branch_id: true },
  });
  const branchIds = memberships.map((entry) => entry.branch_id);
  const shifts = await prisma.shifts.findMany({
    where: can(user.role, "system.manage")
      ? {}
      : can(user.role, "report.view")
        ? { branch_id: { in: branchIds } }
        : { responsible_user_id: user.id },
    orderBy: { starts_at: "desc" },
    take: 100,
  });
  const [enriched, pendingHandoffs] = await Promise.all([Promise.all(shifts.map(async (shift) => {
    const [cashPayments, expenseTotal, transfers, legacyCashSales] = await Promise.all([
      prisma.sale_payments.findMany({
        where: { sales: { shift_id: shift.id, status: "completed" }, payment_methods: { code: "cash", is_active: true } },
        select: { amount: true },
      }),
      prisma.expenses.aggregate({
        where: { shift_id: shift.id, status: "approved", payment_method: "cash" },
        _sum: { amount: true },
      }),
      prisma.fund_transfers.findMany({
        where: { shift_id: shift.id, status: "approved" },
        include: { source_method: { select: { code: true } }, destination_method: { select: { code: true } } },
      }),
      prisma.sales.aggregate({
        where: { shift_id: shift.id, status: "completed", payment_method: "cash", payment_split: false },
        _sum: { total: true },
      }),
    ]);
    const splitCash = cashPayments.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0));
    const legacyCash = splitCash.isZero() ? (legacyCashSales._sum.total ?? new Prisma.Decimal(0)) : new Prisma.Decimal(0);
    const cashSales = splitCash.plus(legacyCash);
    const cashExpenses = expenseTotal._sum.amount ?? new Prisma.Decimal(0);
    let transferNet = new Prisma.Decimal(0);
    for (const transfer of transfers) {
      if (transfer.source_method.code === "cash") transferNet = transferNet.minus(transfer.amount).minus(transfer.commission);
      if (transfer.destination_method.code === "cash") transferNet = transferNet.plus(transfer.amount);
    }
    const expectedCash = shift.opening_cash.plus(cashSales).minus(cashExpenses).plus(transferNet);
    const variance = shift.counted_cash !== null ? shift.counted_cash.minus(expectedCash) : null;
    return { ...shift, calculated_expected_cash: expectedCash, calculated_variance: variance };
  })), prisma.shift_handoffs.findMany({
    where: { receiving_user_id: user.id, status: "pending" },
    orderBy: { handed_at: "asc" },
    take: 50,
  })]);
  return NextResponse.json({ shifts: enriched, pendingHandoffs });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "shift.open")) return NextResponse.json({ error: "فتح الوردية يحتاج مدير فرع أو مدير نظام." }, { status: 403 });

  const body = await request.json() as Record<string, unknown>;
  const branchId = typeof body.branch_id === "string" ? body.branch_id : "";
  const responsibleId = typeof body.responsible_user_id === "string" ? body.responsible_user_id : "";
  const startsValue = typeof body.starts_at === "string" ? body.starts_at : "";
  const endsValue = typeof body.ends_at === "string" ? body.ends_at : "";
  const startsAt = startsValue ? new Date(startsValue) : new Date();
  const endsAt = endsValue ? new Date(endsValue) : null;
  const expectedCash = Number(body.expected_cash ?? 0);
  const openingCash = Number(body.opening_cash ?? expectedCash);
  const expenseLimit = Number(body.expense_limit ?? 0);

  if (!branchId || !responsibleId || Number.isNaN(startsAt.getTime()) || (endsAt && Number.isNaN(endsAt.getTime())) ||
      (endsAt && endsAt <= startsAt) || !Number.isFinite(expectedCash) || expectedCash < 0 ||
      !Number.isFinite(openingCash) || openingCash < 0 || !Number.isFinite(expenseLimit) || expenseLimit < 0) {
    return NextResponse.json({ error: "بيانات الوردية غير صالحة." }, { status: 400 });
  }
  const membership = await prisma.user_branches.findFirst({ where: { branch_id: branchId, user_id: user.id } });
  if (!can(user.role, "system.manage") && !membership) {
    return NextResponse.json({ error: "لا تملك صلاحية الوردية في هذا الفرع." }, { status: 403 });
  }
  const responsible = await prisma.user_branches.findFirst({ where: { branch_id: branchId, user_id: responsibleId }, select: { user_id: true } });
  if (!responsible) return NextResponse.json({ error: "الموظف المسؤول غير تابع لهذا الفرع." }, { status: 400 });

  const existing = await prisma.shifts.findFirst({
    where: {
      branch_id: branchId,
      responsible_user_id: responsibleId,
      status: { in: ["open", "handed_off"] },
      starts_at: { lt: endsAt ?? new Date("9999-12-31T23:59:59.999Z") },
      OR: [{ ends_at: null }, { ends_at: { gt: startsAt } }],
    },
  });
  if (existing) return NextResponse.json({ error: "للموظف وردية متداخلة أو لم تُغلق بعد." }, { status: 409 });

  const shift = await prisma.shifts.create({
    data: {
      branch_id: branchId,
      responsible_user_id: responsibleId,
      starts_at: startsAt,
      ends_at: endsAt,
      opening_cash: new Prisma.Decimal(openingCash.toFixed(2)),
      expense_limit: new Prisma.Decimal(expenseLimit.toFixed(2)),
      expected_cash: new Prisma.Decimal(openingCash.toFixed(2)),
      created_by: user.id,
    },
  });
  await prisma.audit_log.create({
    data: {
      user_id: user.id,
      action: "shift.open",
      table_name: "shifts",
      record_id: shift.id,
      new_data: { branch_id: branchId, responsible_user_id: responsibleId, starts_at: startsAt, ends_at: endsAt },
    },
  });
  return NextResponse.json({ shift }, { status: 201 });
}
