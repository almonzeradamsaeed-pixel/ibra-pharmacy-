import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { activeDelegationFor } from "@/lib/delegation-policy";
import { toBaseCost, toBaseQuantity } from "@/lib/sale-units";
import { approvalPriority, responseDeadline } from "@/lib/approval-policy";

export async function GET() {
  if (!await getCurrentUser()) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const purchaseOrders = await prisma.purchase_orders.findMany({
    orderBy: { created_at: "desc" },
    take: 100,
    include: {
      suppliers: { select: { id: true, name: true } },
      purchase_order_items: { include: { medicines: { select: { id: true, name_ar: true } } } },
    },
  });
  return NextResponse.json({ purchaseOrders });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const membership = await prisma.user_branches.findFirst({ where: { user_id: user.id }, orderBy: [{ is_primary: "desc" }, { branch_id: "asc" }], select: { branch_id: true } });
    const delegation = !can(user.role, "purchase.create") && membership
      ? await activeDelegationFor(user.id, membership.branch_id, "purchase.create")
      : null;
    if (!can(user.role, "purchase.create") && !delegation) return NextResponse.json({ error: "لا تملك صلاحية تجهيز أوامر الشراء." }, { status: 403 });
    const supplier_id = typeof body.supplier_id === "string" ? body.supplier_id : "";
    const items = Array.isArray(body.items) ? body.items : [];
    if (!supplier_id || items.length < 1 || items.length > 100) {
      return NextResponse.json({ error: "حدد المورد وأضف صنفًا واحدًا على الأقل." }, { status: 400 });
    }
    const supplier = await prisma.suppliers.findUnique({ where: { id: supplier_id }, select: { id: true, is_active: true } });
    if (!supplier || supplier.is_active === false) return NextResponse.json({ error: "المورد غير موجود أو غير نشط." }, { status: 400 });
    const cleanItems = await Promise.all(items.map(async (item) => {
      if (!item || typeof item !== "object") throw new Error("بيانات صنف غير صالحة.");
      const row = item as Record<string, unknown>;
      const medicine_id = typeof row.medicine_id === "string" ? row.medicine_id : "";
      let quantity = Number(row.quantity);
      let unit_cost = Number(row.unit_cost);
      if (!medicine_id || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000 ||
          !Number.isFinite(unit_cost) || unit_cost <= 0 || unit_cost > 100000000) {
        throw new Error("تحقق من بيانات الأصناف.");
      }
      // عند الشراء بالعلبة/الشريط تُحفظ الكمية والتكلفة بالوحدة الأساسية.
      const unitId = typeof row.unit_id === "string" ? row.unit_id : "";
      if (unitId) {
        const unit = await prisma.medicine_units.findFirst({ where: { id: unitId, medicine_id, is_active: true }, select: { factor: true } });
        if (!unit) throw new Error("وحدة الشراء غير صالحة لهذا الدواء.");
        const factor = unit.factor.toNumber();
        const baseQuantity = toBaseQuantity(quantity, factor);
        const baseCost = toBaseCost(unit_cost, factor);
        if (baseQuantity === null || baseQuantity > 1000000) throw new Error("الكمية بالوحدة الأساسية غير صالحة.");
        if (baseCost === null) throw new Error(`تكلفة العبوة لا تنقسم على ${factor} بالقرش بالضبط. أدخل الأمر بالوحدة الأساسية أو صحح السعر.`);
        quantity = baseQuantity;
        unit_cost = baseCost;
      }
      return { medicine_id, quantity, unit_cost: new Prisma.Decimal(unit_cost.toFixed(2)) };
    }));
    const medicineIds = [...new Set(cleanItems.map((item) => item.medicine_id))];
    const found = await prisma.medicines.findMany({
      where: { id: { in: medicineIds }, is_active: true },
      select: { id: true },
    });
    if (found.length !== medicineIds.length) return NextResponse.json({ error: "يوجد دواء غير موجود أو غير نشط." }, { status: 400 });
    const total = cleanItems.reduce((sum, item) => sum.plus(item.unit_cost.mul(item.quantity)), new Prisma.Decimal(0));
    const expected = typeof body.expected_date === "string" && body.expected_date ? new Date(body.expected_date) : null;
    if (expected && Number.isNaN(expected.getTime())) return NextResponse.json({ error: "تاريخ التوريد غير صالح." }, { status: 400 });
    const priority = approvalPriority(body.priority);
    const order = await prisma.purchase_orders.create({
      data: {
        order_number: "PO-" + new Date().toISOString().slice(0, 10).replaceAll("-", "") + "-" + randomUUID().slice(0, 8).toUpperCase(),
        supplier_id,
        branch_id: membership?.branch_id ?? null,
        total_amount: total,
        expected_date: expected,
        notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null,
        created_by: user.id,
        purchase_order_items: {
          create: cleanItems.map((item) => ({
            medicine_id: item.medicine_id,
            quantity: item.quantity,
            unit_cost: item.unit_cost,
          })),
        },
      },
      include: { suppliers: { select: { name: true } }, purchase_order_items: true },
    });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "purchase_order.create", table_name: "purchase_orders", record_id: order.id, new_data: { order_number: order.order_number, total: total.toFixed(2) } },
    });
    const approval = await prisma.approvals.create({
      data: {
        requested_by: user.id,
        entity_type: "purchase_order",
        entity_id: order.id,
        action: "purchase_order.create",
        status: "pending",
        priority,
        response_due_at: responseDeadline(priority),
        request_data: {
          summary: "طلب شراء جديد",
          operation: "purchase_order.create",
          payload: { order_number: order.order_number, supplier_id, total: total.toFixed(2), items: cleanItems, delegation_id: delegation?.id ?? null },
          old_values: null,
          new_values: { status: "pending", total: total.toFixed(2) },
        },
      },
    });
    return NextResponse.json({ order, approval_id: approval.id, status: "pending" }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر إنشاء أمر الشراء." }, { status: 400 });
  }
}
