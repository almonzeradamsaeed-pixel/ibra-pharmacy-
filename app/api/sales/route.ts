import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { normalizeRole } from "@/lib/role-policy";
import { can } from "@/lib/role-policy";
import { toBaseQuantity } from "@/lib/sale-units";
import { getActiveDiscountPolicy, discountCapFraction } from "@/lib/discount-policy";
import { DISCOUNT_APPROVAL_TTL_MS, sameDiscountRequest } from "@/lib/discount-approval";
import { approvalPriority, responseDeadline } from "@/lib/approval-policy";
const auth = "\u0633\u062c\u0644 \u0627\u0644\u062f\u062e\u0648\u0644 \u0623\u0648\u0644\u0627\u064b.";
// يُرمى لإلغاء المعاملة (فلا يُخصم المخزون)، ثم يُحفظ طلب الموافقة خارجها حتى لا يُلغى معها.
class DiscountNeedsApproval extends Error {
  constructor(readonly payload: Prisma.InputJsonObject) { super("DISCOUNT_NEEDS_APPROVAL"); }
}
const missing = (e: unknown) => !!e && typeof e === "object" && "code" in e && e.code === "P2021";
function visibleSale<T extends { sale_items: Array<{ unit_cost: unknown }> }>(sale: T, role: string) {
  if (can(role, "report.view")) return sale;
  return { ...sale, sale_items: sale.sale_items.map((item) => ({ ...item, unit_cost: undefined })) };
}
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: auth }, { status: 401 });
  try {
    // غير مدير النظام يرى فروعه فقط، وتكلفة الشراء لا تظهر إلا لمن يملك صلاحية التقارير.
    const branches = normalizeRole(user.role) === "system_admin" ? null
      : (await prisma.user_branches.findMany({ where: { user_id: user.id }, select: { branch_id: true } })).map((row) => row.branch_id);
    const params = new URL(request.url).searchParams;
    // التاريخ بتوقيت الخرطوم (+02:00).
    const day = (value: string | null, time: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? new Date(`${value}T${time}+02:00`) : undefined;
    const from = day(params.get("from"), "00:00:00.000"), to = day(params.get("to"), "23:59:59.999");
    const q = params.get("q")?.trim().slice(0, 40);
    const sales = await prisma.sales.findMany({
      where: {
        ...(branches ? { branch_id: { in: branches } } : {}),
        ...(from || to ? { sold_at: { gte: from, lte: to } } : {}),
        ...(q ? { receipt_number: { contains: q, mode: "insensitive" } } : {}),
      },
      orderBy: { sold_at: "desc" },
      take: 100,
      include: { users: { select: { full_name: true } }, sale_items: { include: { medicines: { select: { name_ar: true, medicine_units: { where: { is_base_unit: true }, select: { unit_name: true } } } } } } },
    });
    return NextResponse.json({ sales: sales.map((sale) => visibleSale(sale, user.role)), ready: true });
  } catch (e) {
    if (missing(e)) return NextResponse.json({ sales: [], ready: false });
    return NextResponse.json({ error: "\u062a\u0639\u0630\u0651\u0631 \u062c\u0644\u0628 \u0627\u0644\u0645\u0628\u064a\u0639\u0627\u062a." }, { status: 503 });
  }
}
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: auth }, { status: 401 });
  if (!can(user.role, "sale.create")) return NextResponse.json({ error: "لا تملك صلاحية البيع." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const requestKey = typeof body.request_key === "string"
      ? body.request_key.trim().slice(0, 120)
      : request.headers.get("x-idempotency-key")?.trim().slice(0, 120) || null;
    if (requestKey) {
      const existing = await prisma.sales.findUnique({
        where: { request_key: requestKey },
        include: { sale_items: { include: { medicines: { select: { name_ar: true } } } } },
      });
      if (existing && existing.cashier_id !== user.id) return NextResponse.json({ error: "مفتاح الطلب مستخدم. حدّث الصفحة." }, { status: 409 });
      if (existing) return NextResponse.json({ sale: visibleSale(existing, user.role), replayed: true }, { status: 200 });
    }
    const membership = await prisma.user_branches.findFirst({
      where: { user_id: user.id },
      orderBy: [{ is_primary: "desc" }, { branch_id: "asc" }],
      select: { branch_id: true },
    });
    const shift = membership ? await prisma.shifts.findFirst({
      where: {
        branch_id: membership.branch_id,
        status: "open",
        responsible_user_id: user.id,
        starts_at: { lte: new Date() },
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
      orderBy: { starts_at: "desc" },
      select: { id: true },
    }) : null;
    if (!membership || !shift) {
      return NextResponse.json({ error: "لا توجد وردية نشطة لهذا الموظف. اطلب موافقة البيع خارج الوردية.", approval_required: true }, { status: 409 });
    }
    const raw = Array.isArray(body.items) ? body.items : [];
    const legacyPayment = typeof body.payment_method === "string" ? body.payment_method.trim() : "";
    const splitInput = Array.isArray(body.payments) ? body.payments : null;
    if (!raw.length || raw.length > 100) return NextResponse.json({ error: "\u062a\u062d\u0642\u0642 \u0645\u0646 \u0627\u0644\u0623\u0635\u0646\u0627\u0641." }, { status: 400 });
    const items = new Map<string, number>();
    for (const value of raw) {
      if (!value || typeof value !== "object") throw new Error("BAD");
      const row = value as Record<string, unknown>, id = typeof row.medicine_id === "string" ? row.medicine_id : "", qty = Number(row.quantity);
      if (!id || !Number.isSafeInteger(qty) || qty < 1 || qty > 1000) throw new Error("BAD");
      // الوحدة المختارة تُحوَّل في الخادم؛ لا نثق بمعامل يرسله المتصفح.
      let base = qty;
      const unitId = typeof row.unit_id === "string" ? row.unit_id : "";
      if (unitId) {
        const unit = await prisma.medicine_units.findFirst({ where: { id: unitId, medicine_id: id, is_active: true }, select: { factor: true } });
        const converted = unit ? toBaseQuantity(qty, unit.factor.toNumber()) : null;
        if (converted === null) throw new Error("UNIT");
        base = converted;
      }
      items.set(id, (items.get(id) ?? 0) + base);
    }
    // سقف الخصم يُحسب لكل دواء بكميته هو، حتى لا ترفع أصناف رخيصة كثيرة سقف صنف آخر إلى سقف الجملة.
    const discountPolicy = await getActiveDiscountPolicy();
    const now = new Date(), today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const sale = await prisma.$transaction(async tx => {
      const lines: Array<{ medicine_id: string; inventory_id: string; quantity: number; unit_price: Prisma.Decimal; unit_cost: Prisma.Decimal; line_total: Prisma.Decimal }> = [];
      let total = new Prisma.Decimal(0);
      for (const [medicine_id, requested] of items) {
        const med = await tx.medicines.findFirst({ where: { id: medicine_id, is_active: true }, select: { id: true } });
        if (!med) throw new Error("STOCK");
        const batches = await tx.inventory.findMany({ where: { medicine_id, quantity: { gt: 0 }, OR: [{ expiry_date: null }, { expiry_date: { gte: today } }] }, orderBy: [{ expiry_date: "asc" }, { last_updated: "asc" }] });
        batches.sort((a,b) => !a.expiry_date ? (b.expiry_date ? 1 : 0) : !b.expiry_date ? -1 : a.expiry_date.getTime()-b.expiry_date.getTime());
        let left = requested;
        for (const batch of batches) {
          if (!left) break;
          const qty = Math.min(left, batch.quantity);
          const changed = await tx.inventory.updateMany({ where: { id: batch.id, quantity: { gte: qty } }, data: { quantity: { decrement: qty }, last_updated: new Date() } });
          if (changed.count !== 1) throw new Error("STOCK");
          const unit_cost = batch.cost_price ?? new Prisma.Decimal(0), line_total = batch.selling_price.mul(qty);
          lines.push({ medicine_id, inventory_id: batch.id, quantity: qty, unit_price: batch.selling_price, unit_cost, line_total });
          total = total.plus(line_total); left -= qty;
        }
        if (left) throw new Error("STOCK");
      }
      const requestedDiscount = Number(body.discount ?? 0);
      const discountReason = typeof body.discount_reason === "string" ? body.discount_reason.trim().slice(0, 500) : "";
      if (!Number.isFinite(requestedDiscount) || requestedDiscount < 0 || requestedDiscount > total.toNumber()) throw new Error("DISCOUNT");
      const discountLimit = lines.reduce((sum, line) => {
        const profit = Prisma.Decimal.max(line.unit_price.minus(line.unit_cost).mul(line.quantity), 0);
        return sum.plus(profit.mul(discountCapFraction(discountPolicy, items.get(line.medicine_id) ?? 0)));
      }, new Prisma.Decimal(0));
      const totalCost = lines.reduce((sum, line) => sum.plus(line.unit_cost.mul(line.quantity)), new Prisma.Decimal(0));
      let approvedDiscountId: string | null = null;
      const discount = new Prisma.Decimal(requestedDiscount.toFixed(2));
      // «ق»: البيع بأقل من التكلفة يحتاج موافقة، ولو بلا خصم.
      const belowCost = lines.some((line) => line.unit_price.lt(line.unit_cost)) || total.minus(discount).lt(totalCost);
      if (discount.gt(discountLimit) || belowCost) {
        if (discount.gt(discountLimit) && !discountReason) throw new Error("DISCOUNT_REASON");
        const approvalId = typeof body.discount_approval_id === "string" ? body.discount_approval_id : "";
        const prior = approvalId ? await tx.approvals.findUnique({ where: { id: approvalId } }) : null;
        const priorData = prior?.request_data && typeof prior.request_data === "object" && !Array.isArray(prior.request_data) ? prior.request_data : null;
        const matches = !!prior && prior.action === "sale.discount" && prior.requested_by === user.id &&
          sameDiscountRequest(priorData?.payload, { discount: discount.toFixed(2), total: total.toFixed(2), lines });
        if (matches && prior.status === "rejected") throw new Error("DISCOUNT_REJECTED");
        if (matches && prior.status === "pending") throw new Error(`DISCOUNT_PENDING:${prior.id}`);
        const fresh = matches && prior.status === "approved" && !!prior.approved_by && prior.approved_by !== user.id &&
          !!prior.decided_at && Date.now() - prior.decided_at.getTime() <= DISCOUNT_APPROVAL_TTL_MS &&
          !await tx.sales.findFirst({ where: { discount_approval_id: prior.id }, select: { id: true } });
        if (!fresh) {
          throw new DiscountNeedsApproval({
            summary: `${belowCost ? "بيع بأقل من التكلفة: " : ""}اعتماد خصم ${discount.toFixed(2)} على فاتورة ${total.toFixed(2)}`,
            operation: "sale.discount",
            payload: {
              branch_id: membership.branch_id,
              requested_discount: discount.toFixed(2),
              discount_limit: discountLimit.toFixed(2),
              discount_reason: discountReason || "بيع بأقل من التكلفة",
              sale_total: total.toFixed(2),
              items: lines.map((line) => ({ medicine_id: line.medicine_id, inventory_id: line.inventory_id, quantity: line.quantity, unit_price: line.unit_price.toFixed(2) })),
            },
          });
        }
        approvedDiscountId = prior.id;
      }
      const finalTotal = total.minus(discount);
      const receipt_number = "S-" + now.toISOString().slice(0,10).replaceAll("-","") + "-" + randomUUID().slice(0,6).toUpperCase();
        const splitRows: Array<{ method: { id: string; code: string; name: string; operation_reference: boolean }; amount: Prisma.Decimal; reference: string | null }> = [];
        if (splitInput) {
          if (splitInput.length < 1 || splitInput.length > 10) throw new Error("PAYMENT");
          let paid = new Prisma.Decimal(0);
          const seen = new Set<string>();
          for (const entry of splitInput) {
            if (!entry || typeof entry !== "object") throw new Error("PAYMENT");
            const row = entry as Record<string, unknown>;
            const code = typeof row.payment_method === "string" ? row.payment_method.trim() : "";
            const amount = Number(row.amount);
            const reference = typeof row.operation_reference === "string" ? row.operation_reference.trim().slice(0,150) : "";
            if (!code || !Number.isFinite(amount) || amount <= 0) throw new Error("PAYMENT");
            const method = await tx.payment_methods.findFirst({ where: { code, is_active: true } });
            if (!method) throw new Error("PAYMENT_METHOD");
            if (method.operation_reference && !reference) throw new Error("PAYMENT_REFERENCE");
            const uniqueKey = `${method.id}:${reference}`;
            if (reference && seen.has(uniqueKey)) throw new Error("PAYMENT_REFERENCE");
            seen.add(uniqueKey);
            const decimalAmount = new Prisma.Decimal(amount.toFixed(2));
            paid = paid.plus(decimalAmount);
            splitRows.push({ method, amount: decimalAmount, reference: reference || null });
          }
          if (!paid.equals(finalTotal)) throw new Error("PAYMENT_TOTAL");
        } else {
          if (!legacyPayment) throw new Error("PAYMENT");
          const method = await tx.payment_methods.findFirst({ where: { code: legacyPayment, is_active: true } });
          if (!method) throw new Error("PAYMENT_METHOD");
          const reference = typeof body.operation_reference === "string" ? body.operation_reference.trim().slice(0,150) : "";
          if (method.operation_reference && !reference) throw new Error("PAYMENT_REFERENCE");
          splitRows.push({ method, amount: finalTotal, reference: reference || null });
        }
        const primaryMethod = splitRows[0].method.code;
        const created = await tx.sales.create({ data: { request_key: requestKey, receipt_number, cashier_id: user.id, branch_id: membership?.branch_id ?? null, shift_id: shift?.id ?? null, subtotal: total, discount, total: finalTotal, discount_reason: discount.isZero() && !approvedDiscountId ? null : discountReason || null, discount_approval_id: approvedDiscountId, payment_method: primaryMethod, payment_split: splitRows.length > 1, sale_items: { createMany: { data: lines } } }, include: { sale_items: { include: { medicines: { select: { name_ar: true } } } } } });
        await tx.sale_payments.createMany({
          data: splitRows.map((row) => ({
            sale_id: created.id,
            payment_method_id: row.method.id,
            amount: row.amount,
            operation_reference: row.reference,
            recorded_by: user.id,
          })),
        });
        await tx.audit_log.create({ data: { user_id: user.id, action: "sale.create", table_name: "sales", record_id: created.id, new_data: { receipt_number, total: total.toFixed(2), payment_split: splitRows.length > 1, payments: splitRows.map((row) => ({ method: row.method.code, amount: row.amount.toFixed(2), operation_reference: row.reference })) } } });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 });
    return NextResponse.json({ sale: visibleSale(sale, user.role) }, { status: 201 });
  } catch (e) {
    if (missing(e)) return NextResponse.json({ error: "\u0627\u0644\u0645\u0628\u064a\u0639\u0627\u062a \u062a\u0646\u062a\u0638\u0631 \u0627\u0644\u062a\u0631\u062d\u064a\u0644 \u0627\u0644\u0645\u0631\u0627\u062c\u0639.", migrationRequired: true }, { status: 503 });
    if (e instanceof Error && e.message === "STOCK") return NextResponse.json({ error: "\u0627\u0644\u0645\u062e\u0632\u0648\u0646 \u063a\u064a\u0631 \u0643\u0627\u0641\u064d \u0623\u0648 \u062a\u063a\u064a\u0651\u0631. \u062d\u062f\u0651\u062b \u0627\u0644\u0635\u0641\u062d\u0629." }, { status: 409 });
    if (e instanceof Error && e.message === "UNIT") return NextResponse.json({ error: "وحدة البيع غير صالحة لهذا الدواء. حدّث الصفحة." }, { status: 400 });
    if (e instanceof Error && e.message === "PAYMENT") return NextResponse.json({ error: "بيانات وسائل الدفع غير صالحة." }, { status: 400 });
    if (e instanceof Error && e.message === "PAYMENT_METHOD") return NextResponse.json({ error: "وسيلة الدفع غير موجودة أو غير مفعلة." }, { status: 400 });
    if (e instanceof Error && e.message === "PAYMENT_REFERENCE") return NextResponse.json({ error: "رقم العملية مطلوب ويمنع تكرار العملية داخل الوسيلة نفسها." }, { status: 409 });
    if (e instanceof Error && e.message === "PAYMENT_TOTAL") return NextResponse.json({ error: "مجموع المدفوعات يجب أن يساوي إجمالي الفاتورة." }, { status: 400 });
    if (e instanceof Error && e.message === "DISCOUNT") return NextResponse.json({ error: "قيمة الخصم غير صالحة." }, { status: 400 });
    if (e instanceof Error && e.message === "DISCOUNT_REASON") return NextResponse.json({ error: "سبب الخصم مطلوب للخصم الذي يتجاوز الحد المسموح." }, { status: 400 });
    if (e instanceof DiscountNeedsApproval) {
      try {
        const approval = await prisma.approvals.create({
          data: {
            requested_by: user.id,
            entity_type: "sale_discount",
            entity_id: randomUUID(),
            action: "sale.discount",
            status: "pending",
            priority: approvalPriority("urgent"),
            response_due_at: responseDeadline("urgent"),
            request_data: e.payload,
          },
        });
        return NextResponse.json({ approval_id: approval.id, status: "pending" }, { status: 202 });
      } catch {
        return NextResponse.json({ error: "تعذر تسجيل طلب موافقة الخصم." }, { status: 503 });
      }
    }
    if (e instanceof Error && e.message.startsWith("DISCOUNT_PENDING:")) return NextResponse.json({ approval_id: e.message.split(":")[1], status: "pending" }, { status: 202 });
    if (e instanceof Error && e.message === "DISCOUNT_REJECTED") return NextResponse.json({ error: "رفض المدير هذا الخصم." }, { status: 409 });
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return NextResponse.json({ error: "رقم العملية مكرر داخل وسيلة الدفع نفسها." }, { status: 409 });
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") return NextResponse.json({ error: "\u062a\u0639\u0627\u0631\u0636 \u062a\u0639\u062f\u064a\u0644\u0627\u062a \u0645\u062e\u0632\u0648\u0646. \u062d\u0627\u0648\u0644 \u0645\u062c\u062f\u062f\u0627\u064b." }, { status: 409 });
    return NextResponse.json({ error: "\u0641\u0634\u0644 \u062d\u0641\u0638 \u0627\u0644\u0641\u0627\u062a\u0648\u0631\u0629." }, { status: 400 });
  }
}

