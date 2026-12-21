import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "receipt.correct")) return NextResponse.json({ error: "تنفيذ تصحيح الاستلام يحتاج مدير فرع." }, { status: 403 });
  const { id } = await context.params;
  const row = await prisma.receipt_corrections.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: "التصحيح غير موجود." }, { status: 404 });
  if (row.status !== "approved") return NextResponse.json({ error: "يجب اعتماد التصحيح قبل التنفيذ." }, { status: 409 });
  if (row.executed_at) return NextResponse.json({ error: "تم تنفيذ التصحيح مسبقًا." }, { status: 409 });
  if (row.requested_by === user.id) return NextResponse.json({ error: "لا ينفذ مقدم التصحيح اعتماده لنفسه." }, { status: 403 });

  const approval = await prisma.approvals.create({
    data: {
      request_key: randomUUID(),
      requested_by: user.id,
      entity_type: "receipt_correction",
      entity_id: id,
      action: "receipt.correction.execute",
      status: "pending",
      request_data: {
        summary: "تنفيذ تصحيح استلام مقفل",
        operation: "receipt.correction.execute",
        payload: {
          correction_id: id,
          purchase_order_id: row.purchase_order_id,
          purchase_id: row.purchase_id,
          inventory_id: row.inventory_id,
          reason: row.reason,
          old_data: row.old_data,
          new_data: row.new_data,
          inventory_effect: row.inventory_effect,
        },
        old_values: row.old_data,
        new_values: row.new_data,
      } as Prisma.InputJsonObject,
    },
  });
  await prisma.receipt_corrections.update({ where: { id }, data: { approval_id: approval.id } });
  await prisma.audit_log.create({
    data: {
      user_id: user.id,
      action: "receipt.correction.execution_requested",
      table_name: "receipt_corrections",
      record_id: id,
      old_data: row.old_data as Prisma.InputJsonObject,
      new_data: row.new_data as Prisma.InputJsonObject,
    },
  });
  return NextResponse.json({ approval_id: approval.id, status: "pending" }, { status: 202 });
}
