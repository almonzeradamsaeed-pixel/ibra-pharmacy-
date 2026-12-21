import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { approvalPriority, responseDeadline } from "@/lib/approval-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const rows = await prisma.customer_returns.findMany({ orderBy: { requested_at: "desc" }, take: 100 });
  return NextResponse.json({ returns: rows });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "return.request")) return NextResponse.json({ error: "لا تملك صلاحية طلب الإرجاع." }, { status: 403 });

  const policyDays = Number(process.env.CUSTOMER_RETURN_DAYS);
  if (!Number.isSafeInteger(policyDays) || policyDays < 0) {
    return NextResponse.json({ error: "سياسة مدة الإرجاع لم تعتمد بعد." }, { status: 503 });
  }
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "بيانات الطلب غير صالحة." }, { status: 400 }); }
  const saleId = typeof body.sale_id === "string" ? body.sale_id : "";
  const saleItemId = typeof body.sale_item_id === "string" ? body.sale_item_id : "";
  const quantity = Number(body.quantity);
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : "";
  const condition = typeof body.product_condition === "string" ? body.product_condition : "unknown";
  const priority = approvalPriority(body.priority);
  if (!saleId || !saleItemId || !Number.isSafeInteger(quantity) || quantity < 1 || !reason) {
    return NextResponse.json({ error: "بيانات الإرجاع غير كاملة." }, { status: 400 });
  }

  const sale = await prisma.sales.findUnique({
    where: { id: saleId },
    include: { sale_items: true },
  });
  if (!sale) return NextResponse.json({ error: "فاتورة البيع غير موجودة." }, { status: 404 });
  const cutoff = new Date(sale.sold_at);
  cutoff.setDate(cutoff.getDate() + policyDays);
  if (cutoff < new Date()) return NextResponse.json({ error: "انتهت مدة الإرجاع المسموح بها." }, { status: 409 });
  const item = sale.sale_items.find((entry) => entry.id === saleItemId);
  if (!item) return NextResponse.json({ error: "الصنف غير تابع لفاتورة البيع الأصلية." }, { status: 400 });
  const previous = await prisma.customer_returns.aggregate({
    where: { sale_item_id: saleItemId, status: { in: ["approved", "executed", "refunded"] } },
    _sum: { quantity: true },
  });
  const remaining = item.quantity - (previous._sum.quantity ?? 0);
  if (quantity > remaining) return NextResponse.json({ error: "الكمية المطلوبة تتجاوز الكمية المتاحة للإرجاع.", remaining }, { status: 409 });

  const result = await prisma.$transaction(async (tx) => {
    const returnId = randomUUID();
    const row = await tx.customer_returns.create({
      data: {
        id: returnId,
        sale_id: saleId,
        sale_item_id: saleItemId,
        medicine_id: item.medicine_id,
        branch_id: sale.branch_id,
        requested_by: user.id,
        quantity,
        reason,
        product_condition: condition,
        status: "pending",
      },
    });
    const approval = await tx.approvals.create({
      data: {
        requested_by: user.id,
        entity_type: "customer_return",
        entity_id: row.id,
        action: "customer_return.request",
        status: "pending",
        priority,
        response_due_at: responseDeadline(priority),
        request_data: {
          summary: "طلب إرجاع عميل",
          operation: "customer_return.request",
          payload: { sale_id: saleId, sale_item_id: saleItemId, quantity, reason, product_condition: condition },
          old_values: { sold_quantity: item.quantity, previously_returned: previous._sum.quantity ?? 0 },
          new_values: { return_quantity: quantity, remaining_quantity: remaining - quantity },
        } as Prisma.InputJsonObject,
      },
    });
    await tx.customer_returns.update({ where: { id: row.id }, data: { approval_id: approval.id } });
    await tx.audit_log.create({
      data: {
        user_id: user.id,
        action: "customer_return.requested",
        table_name: "customer_returns",
        record_id: row.id,
        old_data: { sold_quantity: item.quantity, previously_returned: previous._sum.quantity ?? 0 },
        new_data: { return_quantity: quantity, remaining_quantity: remaining - quantity, reason, product_condition: condition },
      },
    });
    return { return: row, approval_id: approval.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  return NextResponse.json(result, { status: 201 });
}
