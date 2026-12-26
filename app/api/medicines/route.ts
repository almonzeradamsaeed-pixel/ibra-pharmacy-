import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { randomUUID } from "node:crypto";
import { approvalPriority, responseDeadline } from "@/lib/approval-policy";

function optionalText(value: unknown, max: number) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > max) throw new Error("حقل نصي غير صالح.");
  return value.trim();
}

export async function GET(request: Request) {
  if (!await getCurrentUser()) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const term = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100);
  const where = {
    is_active: true,
    ...(term ? { OR: [
      { name_ar: { contains: term, mode: "insensitive" as const } },
      { name_en: { contains: term, mode: "insensitive" as const } },
      { barcode: { contains: term, mode: "insensitive" as const } },
    ] } : {}),
  };
  try {
    const medicines = await prisma.medicines.findMany({
      where,
      orderBy: { name_ar: "asc" },
      take: 200,
      include: {
        suppliers: { select: { id: true, name: true } },
        // وحدات البيع (حبة/شريط/علبة): يُضاف تدريجيًا، لذا قد لا يكون ترحيل الجدول مطبقًا بعد على كل بيئة.
        medicine_units: { where: { is_active: true }, orderBy: { factor: "asc" } },
        inventory: { select: { quantity: true, selling_price: true } },
      },
    });
    return NextResponse.json({ medicines });
  } catch (error) {
    // الجدول الجديد (medicine_units) قد لا يكون مُرحَّلاً بعد في هذه البيئة؛ لا نكسر صفحة الأدوية بسببه.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      const medicines = await prisma.medicines.findMany({
        where,
        orderBy: { name_ar: "asc" },
        take: 200,
        include: { suppliers: { select: { id: true, name: true } }, inventory: { select: { quantity: true, selling_price: true } } },
      });
      return NextResponse.json({ medicines, unitsMigrationPending: true });
    }
    throw error;
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    if (!can(user.role, "medicine.edit")) return NextResponse.json({ error: "تقديم بيانات دوائية يحتاج صلاحية صيدلي أو مدير." }, { status: 403 });
    const name_ar = typeof body.name_ar === "string" ? body.name_ar.trim() : "";
    if (!name_ar || name_ar.length > 200) return NextResponse.json({ error: "أدخل اسم الدواء بالعربية." }, { status: 400 });
    const supplierId = optionalText(body.default_supplier_id, 36);
    if (supplierId && !await prisma.suppliers.findUnique({ where: { id: supplierId }, select: { id: true } })) {
      return NextResponse.json({ error: "المورد المحدد غير موجود." }, { status: 400 });
    }
    const category = optionalText(body.category, 100);
    if (category) {
      // قبل تطبيق ترحيل الفئات يبقى الحقل نصًا حرًا كما كان.
      const row = await prisma.medicine_categories.findUnique({ where: { name: category }, select: { is_active: true } }).catch((error) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return null;
        throw error;
      });
      if (row && !row.is_active) return NextResponse.json({ error: "هذه الفئة معطلة." }, { status: 400 });
    }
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
        entity_type: "medicine_change",
        entity_id: entityId,
        action: "medicine.create",
        status: "pending",
        priority,
        response_due_at: responseDeadline(priority),
        request_data: {
          summary: "طلب إضافة دواء",
          operation: "medicine.create",
          payload: {
            name_ar,
            name_en: optionalText(body.name_en, 200),
            active_ingredient: optionalText(body.active_ingredient, 200),
            barcode: optionalText(body.barcode, 100),
            category,
            form: optionalText(body.form, 50),
            strength: optionalText(body.strength, 50),
            default_supplier_id: supplierId,
          },
          old_values: null,
          new_values: { name_ar, name_en: body.name_en ?? null, active_ingredient: body.active_ingredient ?? null },
        },
      },
    });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "medicine.create.requested", table_name: "medicines", record_id: entityId, new_data: { name_ar, approval_id: approval.id } },
    });
    return NextResponse.json({ approval_id: approval.id, status: "pending" }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "تعذر حفظ الدواء؛ تحقق من الباركود والحقول." }, { status: 400 });
  }
}
