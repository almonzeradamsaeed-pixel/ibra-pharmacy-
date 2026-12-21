import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canApprove, getCurrentUser } from "@/lib/current-user";

type ReceiptInput = { purchase_order_item_id: string; batch_number: string; expiry_date: string | null; selling_price: number };

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!canApprove(user.role)) return NextResponse.json({ error: "استلام الشراء يحتاج مسؤولاً مخولاً." }, { status: 403 });
  const { id } = await context.params;
  try {
    const body = await request.json() as Record<string, unknown>;
    const invoice = typeof body.invoice_number === "string" ? body.invoice_number.trim().slice(0, 100) : "";
    const rows = Array.isArray(body.items) ? body.items : [];
    const order = await prisma.purchase_orders.findUnique({
      where: { id },
      include: { purchase_order_items: true }
    });
    if (!order) return NextResponse.json({ error: "أمر الشراء غير موجود." }, { status: 404 });
    if (order.receipt_confirmed) return NextResponse.json({ error: "تم تأكيد استلام أمر الشراء وإقفاله؛ اطلب تصحيحًا معتمدًا." }, { status: 409 });
    if (order.status !== "approved") return NextResponse.json({ error: "اعتمد أمر الشراء قبل استلامه، ولا يمكن استلامه مرتين." }, { status: 409 });
    if (rows.length !== order.purchase_order_items.length) return NextResponse.json({ error: "أدخل بيانات كل صنف في الأمر." }, { status: 400 });

    const input = new Map<string, ReceiptInput>();
    for (const value of rows) {
      if (!value || typeof value !== "object") throw new Error("RECEIPT_DATA");
      const row = value as Record<string, unknown>;
      const itemId = typeof row.purchase_order_item_id === "string" ? row.purchase_order_item_id : "";
      const batch = typeof row.batch_number === "string" ? row.batch_number.trim().slice(0, 100) : "";
      const price = Number(row.selling_price);
      const expiryValue = typeof row.expiry_date === "string" ? row.expiry_date : "";
      const expiry = expiryValue ? new Date(expiryValue + "T00:00:00.000Z") : null;
      if (!itemId || !batch || !Number.isFinite(price) || price <= 0 || price > 100000000 || (expiry && Number.isNaN(expiry.getTime())) || input.has(itemId)) {
        throw new Error("RECEIPT_DATA");
      }
      input.set(itemId, { purchase_order_item_id: itemId, batch_number: batch, expiry_date: expiryValue || null, selling_price: price });
    }
    if (input.size !== order.purchase_order_items.length || order.purchase_order_items.some(item => !input.has(item.id))) {
      return NextResponse.json({ error: "بيانات الاستلام لا تطابق أصناف الأمر." }, { status: 400 });
    }

    const result = await prisma.$transaction(async tx => {
      const claim = await tx.purchase_orders.updateMany({
        where: { id, status: "approved" },
        data: { status: "receiving", updated_at: new Date() }
      });
      if (claim.count !== 1) throw new Error("ORDER_STATE");

      let receivedLines = 0;
      for (const item of order.purchase_order_items) {
        const detail = input.get(item.id)!;
        const expiry_date = detail.expiry_date ? new Date(detail.expiry_date + "T00:00:00.000Z") : null;
        const cost = new Prisma.Decimal(item.unit_cost);
        const existing = await tx.inventory.findFirst({
          where: { medicine_id: item.medicine_id, batch_number: detail.batch_number, expiry_date }
        });
        if (existing) {
          const nextQuantity = existing.quantity + item.quantity;
          const oldCost = existing.cost_price ?? cost;
          const weightedCost = oldCost.mul(existing.quantity).plus(cost.mul(item.quantity)).div(nextQuantity).toDecimalPlaces(2);
          await tx.inventory.update({
            where: { id: existing.id },
            data: { quantity: { increment: item.quantity }, cost_price: weightedCost, last_updated: new Date() }
          });
        } else {
          await tx.inventory.create({
            data: {
              medicine_id: item.medicine_id,
              batch_number: detail.batch_number,
              quantity: item.quantity,
              selling_price: detail.selling_price.toFixed(2),
              cost_price: cost,
              expiry_date,
              last_updated: new Date()
            }
          });
        }
        await tx.purchases.create({
          data: {
            medicine_id: item.medicine_id,
            supplier_id: order.supplier_id,
            invoice_number: invoice || order.order_number,
            quantity: item.quantity,
            unit_price: cost,
            total_price: cost.mul(item.quantity),
            batch_number: detail.batch_number,
            expiry_date,
            created_by: user.id
          }
        });
        receivedLines++;
      }

      await tx.purchase_orders.update({
        where: { id },
        data: {
          status: "received",
          receipt_confirmed: true,
          receipt_confirmed_by: user.id,
          receipt_confirmed_at: new Date(),
          updated_at: new Date()
        }
      });
      await tx.audit_log.create({
        data: {
          user_id: user.id,
          action: "purchase_order.received",
          table_name: "purchase_orders",
          record_id: id,
          new_data: { order_number: order.order_number, invoice_number: invoice || order.order_number, received_lines: receivedLines }
        }
      });
      return { order_number: order.order_number, received_lines: receivedLines };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });

    return NextResponse.json({ success: true, status: "received", ...result });
  } catch (error) {
    if (error instanceof Error && error.message === "ORDER_STATE") {
      return NextResponse.json({ error: "استُلم الأمر بالفعل أو تغيرت حالته." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "RECEIPT_DATA") {
      return NextResponse.json({ error: "أدخل رقم تشغيلة وسعر بيع صحيحين لكل صنف." }, { status: 400 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2002")) {
      return NextResponse.json({ error: "تعارض استلام أو دفعة مسجلة؛ حدّث الصفحة وراجع المخزون." }, { status: 409 });
    }
    return NextResponse.json({ error: "تعذر استلام أمر الشراء، لم تُحفظ أجزاء منه." }, { status: 400 });
  }
}
