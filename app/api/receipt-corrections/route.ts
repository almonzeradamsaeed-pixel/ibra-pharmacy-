import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { approvalPriority, responseDeadline } from "@/lib/approval-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const rows = await prisma.receipt_corrections.findMany({ orderBy: { requested_at: "desc" }, take: 100 });
  return NextResponse.json({ corrections: rows });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "receipt.correct")) return NextResponse.json({ error: "تصحيح الاستلام المقفل يحتاج مدير فرع." }, { status: 403 });

  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "بيانات التصحيح غير صالحة." }, { status: 400 }); }
  const purchaseOrderId = typeof body.purchase_order_id === "string" ? body.purchase_order_id : "";
  const purchaseId = typeof body.purchase_id === "string" ? body.purchase_id : null;
  const inventoryId = typeof body.inventory_id === "string" ? body.inventory_id : null;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
  const priority = approvalPriority(body.priority);
  const oldData = body.old_data && typeof body.old_data === "object" ? body.old_data : null;
  const newData = body.new_data && typeof body.new_data === "object" ? body.new_data : null;
  if (!purchaseOrderId || !reason || !oldData || !newData) return NextResponse.json({ error: "أدخل سبب التصحيح والقيم القديمة والجديدة." }, { status: 400 });

  const order = await prisma.purchase_orders.findUnique({
    where: { id: purchaseOrderId },
    include: { purchase_order_items: true },
  });
  if (!order) return NextResponse.json({ error: "أمر الشراء غير موجود." }, { status: 404 });
  if (!order.receipt_confirmed) return NextResponse.json({ error: "لا يمكن تصحيح أمر لم يؤكد استلامه نهائيًا." }, { status: 409 });

  const result = await prisma.$transaction(async (tx) => {
    const correction = await tx.receipt_corrections.create({
      data: {
        purchase_order_id: purchaseOrderId,
        purchase_id: purchaseId,
        inventory_id: inventoryId,
        requested_by: user.id,
        reason,
        old_data: oldData as Prisma.InputJsonObject,
        new_data: newData as Prisma.InputJsonObject,
        status: "pending",
      },
    });
    const approval = await tx.approvals.create({
      data: {
        requested_by: user.id,
        entity_type: "receipt_correction",
        entity_id: correction.id,
        action: "receipt.correction",
        status: "pending",
        priority,
        response_due_at: responseDeadline(priority),
        request_data: {
          summary: "تصحيح استلام مقفل",
          operation: "receipt.correction",
          payload: { purchase_order_id: purchaseOrderId, purchase_id: purchaseId, inventory_id: inventoryId, reason, old_data: oldData, new_data: newData },
          old_values: oldData,
          new_values: newData,
        } as Prisma.InputJsonObject,
      },
    });
    await tx.receipt_corrections.update({ where: { id: correction.id }, data: { approval_id: approval.id } });
    await tx.audit_log.create({
      data: {
        user_id: user.id,
        action: "receipt.correction.requested",
        table_name: "receipt_corrections",
        record_id: correction.id,
        old_data: oldData as Prisma.InputJsonObject,
        new_data: newData as Prisma.InputJsonObject,
      },
    });
    return { correction, approval_id: approval.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  return NextResponse.json(result, { status: 201 });
}
