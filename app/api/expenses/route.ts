import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { randomUUID } from "node:crypto";
import { can } from "@/lib/role-policy";
import { normalizeRole } from "@/lib/role-policy";
import { approvalPriority, responseDeadline } from "@/lib/approval-policy";
export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Request failed." }, { status: 401 });
  try { return NextResponse.json({ expenses: await prisma.expenses.findMany({ orderBy: { spent_at: "desc" }, take: 100 }) }); }
  catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return NextResponse.json({ expenses: [], ready: false }); return NextResponse.json({ error: "Request failed." }, { status: 503 }); }
}
export async function POST(request: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Request failed." }, { status: 401 });
  if (!can(u.role, "expense.create")) return NextResponse.json({ error: "Request failed." }, { status: 403 });
  try {
    const b = await request.json() as Record<string, unknown>, category = typeof b.category === "string" ? b.category.trim().slice(0,100) : "", amount = Number(b.amount);
    const requestKey = typeof b.request_key === "string"
      ? b.request_key.trim().slice(0, 120)
      : request.headers.get("x-idempotency-key")?.trim().slice(0, 120) || null;
    if (requestKey) {
      const existing = await prisma.approvals.findUnique({ where: { request_key: requestKey } });
      if (existing) return NextResponse.json({ approval_id: existing.id, status: existing.status, replayed: true }, { status: 200 });
    }
    const expenseType = typeof b.expense_type === "string" && ["fixed","shift","emergency"].includes(b.expense_type) ? b.expense_type : "emergency";
    const priority = approvalPriority(b.priority);
    const paymentMethod = typeof b.payment_method === "string" ? b.payment_method.trim().slice(0,20) : "cash";
    const branchId = typeof b.branch_id === "string" ? b.branch_id : null;
    const shiftId = typeof b.shift_id === "string" ? b.shift_id : null;
    const spent_at = typeof b.spent_at === "string" && b.spent_at ? new Date(b.spent_at) : new Date();
    if (!category || !Number.isFinite(amount) || amount <= 0 || Number.isNaN(spent_at.getTime())) return NextResponse.json({ error: "بيانات المصروف غير صالحة." }, { status: 400 });
    if (expenseType === "fixed" && normalizeRole(u.role) !== "system_admin") return NextResponse.json({ error: "المصروفات الثابتة للمدير العام فقط." }, { status: 403 });
    if (expenseType === "shift" && normalizeRole(u.role) === "employee" && !shiftId) return NextResponse.json({ error: "مصروف الوردية يحتاج وردية نشطة." }, { status: 400 });
    if (expenseType === "shift" && shiftId) {
      const shift = await prisma.shifts.findUnique({ where: { id: shiftId }, select: { id: true, expense_limit: true, status: true } });
      if (!shift || shift.status !== "open") return NextResponse.json({ error: "الوردية غير نشطة." }, { status: 409 });
      const approved = await prisma.expenses.aggregate({
        where: { shift_id: shiftId, status: "approved" },
        _sum: { amount: true },
      });
      const used = Number(approved._sum.amount ?? 0);
      if (used + amount > Number(shift.expense_limit)) return NextResponse.json({ error: "يتجاوز مبلغ المصروف سقف وردية الموظف.", limitExceeded: true }, { status: 409 });
    }
    const entityId = randomUUID();
    const approval = await prisma.approvals.create({
      data: {
        request_key: requestKey,
        requested_by: u.id,
        entity_type: "expense",
        entity_id: entityId,
        action: "expense.create",
        status: "pending",
        priority,
        response_due_at: responseDeadline(priority),
        request_data: {
          summary: "طلب مصروف",
          operation: "expense.create",
          payload: { category, amount: amount.toFixed(2), spent_at: spent_at.toISOString(), description: typeof b.description === "string" ? b.description.slice(0,500) : null, expense_type: expenseType, payment_method: paymentMethod, branch_id: branchId, shift_id: shiftId },
        },
      },
    });
    await prisma.audit_log.create({ data: { user_id: u.id, action: "expense.requested", table_name: "expenses", record_id: entityId, new_data: { category, amount, approval_id: approval.id } } });
    return NextResponse.json({ approval_id: approval.id, status: "pending" }, { status: 202 });
  } catch { return NextResponse.json({ error: "Request failed." }, { status: 503 }); }
}

