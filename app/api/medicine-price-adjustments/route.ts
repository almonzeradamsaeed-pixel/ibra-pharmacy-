import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { activeDelegationFor } from "@/lib/delegation-policy";
import { approvalPriority, responseDeadline } from "@/lib/approval-policy";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const medicineId = typeof body.medicine_id === "string" ? body.medicine_id : "";
    const newPrice = Number(body.new_price);
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : "";
    if (!medicineId || !Number.isFinite(newPrice) || newPrice <= 0 || !reason) return NextResponse.json({ error: "بيانات تعديل السعر غير صالحة." }, { status: 400 });
    const membership = await prisma.user_branches.findFirst({ where: { user_id: user.id }, orderBy: [{ is_primary: "desc" }, { branch_id: "asc" }], select: { branch_id: true } });
    const delegation = !can(user.role, "medicine.edit") && membership
      ? await activeDelegationFor(user.id, membership.branch_id, "medicine.edit")
      : null;
    if (!can(user.role, "medicine.edit") && !delegation) return NextResponse.json({ error: "تعديل السعر يحتاج صلاحية الصيدلي أو المدير." }, { status: 403 });
    const medicine = await prisma.medicines.findUnique({ where: { id: medicineId }, select: { id: true, is_active: true, manual_price_allowed: true } });
    if (!medicine || medicine.is_active === false) return NextResponse.json({ error: "الدواء غير موجود أو غير نشط." }, { status: 400 });
    if (medicine.manual_price_allowed !== true) return NextResponse.json({ error: "تغيير السعر اليدوي غير مفعل لهذا الدواء." }, { status: 409 });
    const priority = approvalPriority(body.priority);
    const entityId = randomUUID();
    const approval = await prisma.approvals.create({
      data: {
        requested_by: user.id,
        entity_type: "price_adjustment",
        entity_id: entityId,
        action: "medicine.price_adjust",
        status: "pending",
        priority,
        response_due_at: responseDeadline(priority),
        request_data: {
          summary: "طلب تعديل سعر دواء",
          operation: "medicine.price_adjust",
          payload: { medicine_id: medicineId, new_price: newPrice.toFixed(2), reason, delegation_id: delegation?.id ?? null },
        },
      },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "medicine_price.requested", table_name: "medicines", record_id: medicineId, new_data: { new_price: newPrice.toFixed(2), reason, approval_id: approval.id } } });
    return NextResponse.json({ approval_id: approval.id, status: "pending" }, { status: 202 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return NextResponse.json({ error: "ترحيل حقول التسعير غير مطبق بعد." }, { status: 503 });
    return NextResponse.json({ error: "تعذر تقديم تعديل السعر." }, { status: 400 });
  }
}
