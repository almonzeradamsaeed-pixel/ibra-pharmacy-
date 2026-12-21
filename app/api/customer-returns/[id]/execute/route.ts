import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "return.execute")) return NextResponse.json({ error: "تنفيذ الإرجاع يحتاج صلاحية صيدلي أو مسؤول مخول." }, { status: 403 });
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "بيانات التنفيذ غير صالحة." }, { status: 400 }); }

  const disposition = typeof body.disposition === "string" ? body.disposition : "";
  const refundAmount = Number(body.refund_amount ?? 0);
  const refundMethod = typeof body.refund_method === "string" ? body.refund_method : "";
  const refundReference = typeof body.refund_reference === "string" ? body.refund_reference.slice(0, 150) : null;
  if (!["restock", "quarantine", "waste"].includes(disposition)) {
    return NextResponse.json({ error: "حدد مصير المنتج: إعادة مخزون، عزل، أو تلف." }, { status: 400 });
  }
  if (!Number.isFinite(refundAmount) || refundAmount < 0 || !refundMethod) {
    return NextResponse.json({ error: "أدخل قيمة وطريقة استرداد صحيحة." }, { status: 400 });
  }

  const row = await prisma.customer_returns.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: "طلب الإرجاع غير موجود." }, { status: 404 });
  if (row.status !== "approved") return NextResponse.json({ error: "يجب اعتماد طلب الإرجاع قبل التنفيذ." }, { status: 409 });
  if (row.requested_by === user.id) return NextResponse.json({ error: "لا ينفذ مقدم طلب الإرجاع قرار التنفيذ." }, { status: 403 });
  if (row.executed_at) return NextResponse.json({ error: "تم تنفيذ الإرجاع والاسترداد مسبقًا." }, { status: 409 });

  const old = await prisma.customer_returns.findUnique({ where: { id } });
  const approval = await prisma.approvals.create({
    data: {
      request_key: randomUUID(),
      requested_by: user.id,
      entity_type: "customer_return",
      entity_id: id,
      action: "customer_return.execute",
      status: "pending",
      request_data: {
        summary: "تنفيذ إرجاع عميل ومصير المنتج",
        operation: "customer_return.execute",
        payload: {
          return_id: id,
          disposition,
          refund_amount: refundAmount.toFixed(2),
          refund_method: refundMethod,
          refund_reference: refundReference,
        },
        old_values: old ? {
          status: old.status,
          disposition: old.disposition,
          refund_amount: old.refund_amount.toFixed(2),
        } : null,
        new_values: { disposition, refund_amount: refundAmount.toFixed(2), refund_method: refundMethod },
      } as Prisma.InputJsonObject,
    },
  });
  await prisma.customer_returns.update({ where: { id }, data: { approval_id: approval.id } });
  await prisma.audit_log.create({
    data: {
      user_id: user.id,
      action: "customer_return.execution_requested",
      table_name: "customer_returns",
      record_id: id,
      old_data: { status: row.status, disposition: row.disposition, executed_at: row.executed_at },
      new_data: { disposition, refund_amount: refundAmount, refund_method: refundMethod, refund_reference: refundReference },
    },
  });
  return NextResponse.json({ approval_id: approval.id, status: "pending" }, { status: 202 });
}
