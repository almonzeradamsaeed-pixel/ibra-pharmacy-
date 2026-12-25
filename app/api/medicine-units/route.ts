import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

// وحدات بيع الدواء (حبة/شريط/علبة...). الكميات في المخزون والمبيعات والمشتريات تبقى بالوحدة الأساسية؛
// هذا الجدول يصف فقط العلاقة بين وحدات البيع وتلك الوحدة الأساسية (factor = عدد الوحدة الأساسية داخل وحدة البيع).

function isMigrationMissing(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const medicineId = new URL(request.url).searchParams.get("medicine_id")?.trim();
  try {
    const units = await prisma.medicine_units.findMany({
      where: {
        is_active: true,
        ...(medicineId ? { medicine_id: medicineId } : {}),
      },
      orderBy: [{ medicine_id: "asc" }, { factor: "asc" }],
    });
    return NextResponse.json({ units });
  } catch (error) {
    if (isMigrationMissing(error)) return NextResponse.json({ units: [], migrationRequired: true }, { status: 503 });
    return NextResponse.json({ error: "تعذر جلب وحدات البيع." }, { status: 400 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "medicine.edit")) {
    return NextResponse.json({ error: "إضافة وحدات البيع تحتاج صلاحية صيدلي أو مدير." }, { status: 403 });
  }
  try {
    const body = await request.json() as Record<string, unknown>;
    const medicineId = typeof body.medicine_id === "string" ? body.medicine_id.trim() : "";
    const unitName = typeof body.unit_name === "string" ? body.unit_name.trim() : "";
    const isBaseUnit = body.is_base_unit === true;
    const factor = isBaseUnit ? 1 : Number(body.factor);
    const barcode = typeof body.barcode === "string" && body.barcode.trim() ? body.barcode.trim().slice(0, 100) : null;

    if (!medicineId) return NextResponse.json({ error: "حدد الدواء." }, { status: 400 });
    if (!unitName || unitName.length > 50) return NextResponse.json({ error: "أدخل اسم وحدة البيع (حبة، شريط، علبة...)." }, { status: 400 });
    if (!Number.isSafeInteger(factor) || factor < 1 || factor > 100000) {
      return NextResponse.json({ error: "عدد الوحدة الأساسية داخل وحدة البيع يجب أن يكون عددًا صحيحًا من 1 فأكثر." }, { status: 400 });
    }

    const medicine = await prisma.medicines.findUnique({ where: { id: medicineId }, select: { id: true } });
    if (!medicine) return NextResponse.json({ error: "الدواء غير موجود." }, { status: 400 });

    if (isBaseUnit) {
      const existingBase = await prisma.medicine_units.findFirst({
        where: { medicine_id: medicineId, is_base_unit: true, is_active: true },
        select: { id: true, unit_name: true },
      });
      if (existingBase) {
        return NextResponse.json({ error: `هذا الدواء لديه بالفعل وحدة أساسية (${existingBase.unit_name}).` }, { status: 400 });
      }
    }

    // الوحدة المعطلة بالاسم نفسه يُعاد تفعيلها بالقيم الجديدة (الاسم فريد لكل دواء).
    const inactive = await prisma.medicine_units.findFirst({
      where: { medicine_id: medicineId, unit_name: unitName, is_active: false },
      select: { id: true },
    });
    const data = { factor, is_base_unit: isBaseUnit, barcode };
    const unit = inactive
      ? await prisma.medicine_units.update({ where: { id: inactive.id }, data: { ...data, is_active: true, updated_at: new Date() } })
      : await prisma.medicine_units.create({ data: { ...data, medicine_id: medicineId, unit_name: unitName, created_by: user.id } });

    await prisma.audit_log.create({
      data: { user_id: user.id, action: "medicine_unit.created", table_name: "medicine_units", record_id: unit.id, new_data: { medicine_id: medicineId, unit_name: unitName, factor } },
    });

    return NextResponse.json({ unit }, { status: 201 });
  } catch (error) {
    if (isMigrationMissing(error)) return NextResponse.json({ error: "ترحيل وحدات البيع غير مطبق بعد." }, { status: 503 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "هذه الوحدة مضافة لهذا الدواء من قبل." }, { status: 400 });
    }
    return NextResponse.json({ error: "تعذر حفظ وحدة البيع." }, { status: 400 });
  }
}

// تعطيل وحدة أُدخلت خطأً (بلا حذف). الفواتير السابقة محفوظة بالوحدة الأساسية فلا تتأثر.
export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "medicine.edit")) return NextResponse.json({ error: "تعطيل وحدات البيع يحتاج صلاحية صيدلي أو مدير." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "حدد الوحدة." }, { status: 400 });
    const unit = await prisma.medicine_units.update({ where: { id }, data: { is_active: false, updated_at: new Date() } });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "medicine_unit.deactivated", table_name: "medicine_units", record_id: unit.id, new_data: { medicine_id: unit.medicine_id, unit_name: unit.unit_name } },
    });
    return NextResponse.json({ unit });
  } catch (error) {
    if (isMigrationMissing(error)) return NextResponse.json({ error: "ترحيل وحدات البيع غير مطبق بعد." }, { status: 503 });
    return NextResponse.json({ error: "تعذر تعطيل وحدة البيع." }, { status: 400 });
  }
}
