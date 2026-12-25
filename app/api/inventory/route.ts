import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { randomUUID } from "node:crypto";
import { approvalPriority, responseDeadline } from "@/lib/approval-policy";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const term = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100);
  const batches = await prisma.inventory.findMany({
    where: term ? { medicines: { name_ar: { contains: term, mode: "insensitive" } } } : {},
    include: { medicines: { select: { id: true, name_ar: true, name_en: true, barcode: true } } },
    orderBy: [{ expiry_date: "asc" }, { last_updated: "desc" }],
    take: 300,
  });
  // تكلفة الشراء لمن يملك تعديل الأدوية أو التقارير فقط.
  const showCost = can(user.role, "medicine.edit") || can(user.role, "report.view");
  return NextResponse.json({ batches: showCost ? batches : batches.map((batch) => ({ ...batch, cost_price: null })) });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    if (!can(user.role, "inventory.adjust")) return NextResponse.json({ error: "إضافة التشغيلة تتطلب صلاحية تعديل المخزون." }, { status: 403 });
    const medicine_id = typeof body.medicine_id === "string" ? body.medicine_id : "";
    const batch_number = typeof body.batch_number === "string" ? body.batch_number.trim() : "";
    const quantity = Number(body.quantity);
    const selling_price = Number(body.selling_price);
    const cost_price = body.cost_price == null || body.cost_price === "" ? null : Number(body.cost_price);
    const expiry = body.expiry_date ? new Date(String(body.expiry_date)) : null;
    if (!medicine_id || !batch_number || batch_number.length > 100 ||
        !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000 ||
        !Number.isFinite(selling_price) || selling_price <= 0 ||
        (cost_price != null && (!Number.isFinite(cost_price) || cost_price < 0)) ||
        (expiry && Number.isNaN(expiry.getTime()))) {
      return NextResponse.json({ error: "تحقق من الدواء ورقم التشغيلة والكمية والأسعار والصلاحية." }, { status: 400 });
    }
    const medicine = await prisma.medicines.findUnique({ where: { id: medicine_id }, select: { id: true, is_active: true } });
    if (!medicine || medicine.is_active === false) return NextResponse.json({ error: "الدواء غير موجود أو غير نشط." }, { status: 400 });
    const requestKey = typeof body.request_key === "string" ? body.request_key.trim().slice(0, 120) : null;
    if (requestKey) {
      const prior = await prisma.approvals.findUnique({ where: { request_key: requestKey } });
      if (prior) return NextResponse.json({ approval_id: prior.id, status: prior.status, replayed: true }, { status: 200 });
    }
    const entityId = randomUUID();
    const priority = approvalPriority(body.priority);
    const approval = await prisma.approvals.create({
      data: {
        request_key: requestKey,
        requested_by: user.id,
        entity_type: "inventory_change",
        entity_id: entityId,
        action: "inventory.add_batch",
        status: "pending",
        priority,
        response_due_at: responseDeadline(priority),
        request_data: {
          summary: "طلب إضافة تشغيلة للمخزون",
          operation: "inventory.add_batch",
          payload: {
            medicine_id,
            batch_number,
            quantity,
            selling_price,
            cost_price,
            expiry_date: expiry?.toISOString() ?? null,
            location: typeof body.location === "string" && body.location.trim() ? body.location.trim().slice(0, 100) : null,
          },
          old_values: null,
          new_values: { medicine_id, batch_number, quantity, selling_price, cost_price, expiry_date: expiry?.toISOString() ?? null },
        },
      },
    });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "inventory.create.requested", table_name: "inventory", record_id: entityId, new_data: { approval_id: approval.id, medicine_id, batch_number } },
    });
    return NextResponse.json({ approval_id: approval.id, status: "pending" }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "تعذر إضافة التشغيلة؛ قد يكون رقمها مسجلًا." }, { status: 400 });
  }
}
