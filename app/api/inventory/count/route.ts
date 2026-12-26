import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  // قائمة فارغة بدل الرفض: من لا يملك الجرد لا يرى السجل.
  if (!can(user.role, "inventory.adjust")) return NextResponse.json({ counts: [] });
  try {
    const counts = await prisma.stock_counts.findMany({
      orderBy: { counted_at: "desc" },
      take: 100,
      include: { medicines: { select: { name_ar: true } }, inventory: { select: { batch_number: true } } },
    });
    return NextResponse.json({ counts });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return NextResponse.json({ counts: [] });
    throw error;
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "inventory.adjust")) return NextResponse.json({ error: "ليست لديك صلاحية الجرد وتعديل المخزون." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const medicineId = typeof body.medicine_id === "string" ? body.medicine_id : "";
    const inventoryId = typeof body.inventory_id === "string" ? body.inventory_id : null;
    const countedQuantity = Number(body.counted_quantity);
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
    if (!medicineId || !Number.isSafeInteger(countedQuantity) || countedQuantity < 0 || !reason) {
      return NextResponse.json({ error: "بيانات الجرد غير صالحة." }, { status: 400 });
    }

    let systemQuantity = 0;
    if (inventoryId) {
      const batch = await prisma.inventory.findFirst({
        where: { id: inventoryId, medicine_id: medicineId },
        select: { quantity: true },
      });
      if (!batch) return NextResponse.json({ error: "دفعة المخزون غير موجودة." }, { status: 400 });
      systemQuantity = batch.quantity;
    } else {
      const grouped = await prisma.inventory.aggregate({
        where: { medicine_id: medicineId },
        _sum: { quantity: true },
      });
      systemQuantity = grouped._sum.quantity ?? 0;
    }
    const variance = countedQuantity - systemQuantity;
    const approvalId = variance === 0 ? null : randomUUID();
    const count = await prisma.$transaction(async (tx) => {
      const created = await tx.stock_counts.create({
        data: {
          medicine_id: medicineId,
          inventory_id: inventoryId,
          branch_id: typeof body.branch_id === "string" ? body.branch_id : null,
          system_quantity: systemQuantity,
          counted_quantity: countedQuantity,
          variance,
          reason,
          counted_by: user.id,
          approval_id: approvalId,
          status: variance === 0 ? "approved" : "pending",
        },
      });
      await tx.audit_log.create({
        data: {
          user_id: user.id,
          action: "stock_count.recorded",
          table_name: "stock_counts",
          record_id: created.id,
          new_data: { medicine_id: medicineId, inventory_id: inventoryId, system_quantity: systemQuantity, counted_quantity: countedQuantity, variance, reason },
        },
      });
      if (variance !== 0) {
        await tx.approvals.create({
          data: {
            requested_by: user.id,
            entity_type: "stock_count",
            entity_id: created.id,
            action: "inventory.adjust",
            status: "pending",
            request_key: typeof body.request_key === "string" ? body.request_key.trim().slice(0, 120) : null,
            request_data: {
              summary: "اعتماد فرق جرد المخزون",
              operation: "inventory.adjust",
              payload: { medicine_id: medicineId, inventory_id: inventoryId, variance, reason },
            },
          },
        });
      }
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (variance === 0) return NextResponse.json({ count, status: count.status, adjustmentRequired: false });
    return NextResponse.json({ count, status: count.status, adjustmentRequired: true }, { status: 202 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return NextResponse.json({ error: "ترحيل الجرد غير مطبق بعد." }, { status: 503 });
    }
    return NextResponse.json({ error: "تعذر تسجيل الجرد." }, { status: 400 });
  }
}
