import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "report.view") && !can(user.role, "return.review")) {
    return NextResponse.json({ error: "ليست لديك صلاحية عرض مرتجعات الشركات." }, { status: 403 });
  }
  try {
    const returns = await prisma.supplier_returns.findMany({
      orderBy: { requested_at: "desc" },
      take: 300,
      include: { supplier: { select: { id: true, name: true } }, medicines: { select: { id: true, name_ar: true } } },
    });
    return NextResponse.json({ returns });
  } catch {
    return NextResponse.json({ returns: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "return.request")) return NextResponse.json({ error: "ليست لديك صلاحية طلب إرجاع للشركة." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const supplierId = typeof body.supplier_id === "string" ? body.supplier_id : "";
    const medicineId = typeof body.medicine_id === "string" ? body.medicine_id : "";
    const inventoryId = typeof body.inventory_id === "string" ? body.inventory_id : null;
    const purchaseId = typeof body.purchase_id === "string" ? body.purchase_id : null;
    const quantity = Number(body.quantity);
    const returnValue = Number(body.return_value);
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
    const batchNumber = typeof body.batch_number === "string" ? body.batch_number.trim().slice(0, 100) : null;
    if (!supplierId || !medicineId || !Number.isSafeInteger(quantity) || quantity < 1 ||
      !Number.isFinite(returnValue) || returnValue < 0 || !reason) {
      return NextResponse.json({ error: "بيانات مرتجع الشركة غير صالحة." }, { status: 400 });
    }
    const [supplier, medicine] = await Promise.all([
      prisma.suppliers.findUnique({ where: { id: supplierId }, select: { id: true, is_active: true } }),
      prisma.medicines.findUnique({ where: { id: medicineId }, select: { id: true, is_active: true } }),
    ]);
    if (!supplier || supplier.is_active === false || !medicine || medicine.is_active === false) {
      return NextResponse.json({ error: "المورد أو الدواء غير موجود أو غير نشط." }, { status: 400 });
    }
    if (inventoryId) {
      const batch = await prisma.inventory.findFirst({
        where: { id: inventoryId, medicine_id: medicineId, quantity: { gte: quantity } },
        select: { id: true },
      });
      if (!batch) return NextResponse.json({ error: "الكمية المطلوبة أكبر من دفعة المخزون المتاحة." }, { status: 400 });
    }
    const entityId = randomUUID();
    const result = await prisma.$transaction(async (tx) => {
      const supplierReturn = await tx.supplier_returns.create({
        data: {
          id: entityId,
          supplier_id: supplierId,
          medicine_id: medicineId,
          inventory_id: inventoryId,
          purchase_id: purchaseId,
          batch_number: batchNumber,
          quantity,
          reason,
          return_value: new Prisma.Decimal(returnValue.toFixed(2)),
          status: "pending",
          requested_by: user.id,
        },
      });
      const approval = await tx.approvals.create({
        data: {
          requested_by: user.id,
          entity_type: "supplier_return",
          entity_id: supplierReturn.id,
          action: "supplier_return.execute",
          status: "pending",
          request_key: typeof body.request_key === "string" ? body.request_key.trim().slice(0, 120) : null,
          request_data: {
            summary: "اعتماد إرجاع دواء إلى الشركة",
            operation: "supplier_return.execute",
            payload: { supplier_id: supplierId, medicine_id: medicineId, inventory_id: inventoryId, purchase_id: purchaseId, quantity, reason, return_value: returnValue.toFixed(2) },
          },
        },
      });
      await tx.supplier_returns.update({
        where: { id: supplierReturn.id },
        data: { approval_id: approval.id },
      });
      await tx.audit_log.create({
        data: { user_id: user.id, action: "supplier_return.requested", table_name: "supplier_returns", record_id: supplierReturn.id, new_data: { supplier_id: supplierId, medicine_id: medicineId, quantity, return_value: returnValue.toFixed(2), approval_id: approval.id } },
      });
      return { supplierReturn, approval };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ supplierReturn: result.supplierReturn, approval_id: result.approval.id, status: "pending" }, { status: 202 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return NextResponse.json({ error: "ترحيل مرتجعات الشركات غير مطبق بعد." }, { status: 503 });
    }
    return NextResponse.json({ error: "تعذر تسجيل طلب الإرجاع." }, { status: 400 });
  }
}
