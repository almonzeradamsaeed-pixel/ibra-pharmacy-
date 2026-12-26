import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { isSameOrigin } from "@/lib/request-security";
import { can } from "@/lib/role-policy";

// الفئة تبقى نصًا في medicines.category؛ هذا الجدول يضيف الإدارة (إضافة، إعادة تسمية، تعطيل) دون حذف.

function isMigrationMissing(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

function cleanName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  return name && name.length <= 100 ? name : null;
}

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function GET() {
  if (!await getCurrentUser()) return fail("غير مصرح", 401);
  const used = await prisma.medicines.groupBy({ by: ["category"], where: { category: { not: null } }, _count: { _all: true } });
  let rows: Array<{ name: string; is_active: boolean }> = [];
  let migrationRequired = false;
  try {
    rows = await prisma.medicine_categories.findMany({ select: { name: true, is_active: true } });
  } catch (error) {
    if (!isMigrationMissing(error)) throw error;
    migrationRequired = true;
  }
  // فئات مكتوبة على الأدوية قبل وجود الجدول تظهر أيضًا، وتُعد نشطة.
  const all = new Map(rows.map((row) => [row.name, { name: row.name, is_active: row.is_active, count: 0 }]));
  for (const item of used) {
    const name = item.category?.trim();
    if (!name) continue;
    const entry = all.get(name) ?? { name, is_active: true, count: 0 };
    entry.count += item._count._all;
    all.set(name, entry);
  }
  const categories = [...all.values()].sort((a, b) => a.name.localeCompare(b.name, "ar"));
  return NextResponse.json({ categories, migrationRequired });
}

async function nameTaken(name: string, except?: string) {
  const same = { equals: name, mode: "insensitive" as const };
  const [row, medicine] = await Promise.all([
    prisma.medicine_categories.findFirst({ where: { name: same, ...(except ? { NOT: { name: except } } : {}) }, select: { id: true } }),
    prisma.medicines.findFirst({ where: { AND: [{ category: same }, ...(except ? [{ NOT: { category: except } }] : [])] }, select: { id: true } }),
  ]);
  return Boolean(row || medicine);
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("غير مصرح", 401);
  if (!isSameOrigin(request)) return fail("طلب غير مسموح.", 403);
  if (!can(user.role, "medicine.edit")) return fail("إضافة الفئات تحتاج صلاحية صيدلي أو مدير.", 403);
  try {
    const body = await request.json() as Record<string, unknown>;
    const name = cleanName(body.name);
    if (!name) return fail("أدخل اسم الفئة (حتى 100 حرف).", 400);
    if (await nameTaken(name)) return fail("هذه الفئة موجودة من قبل.", 409);
    await prisma.$transaction([
      prisma.medicine_categories.create({ data: { name, created_by: user.id } }),
      prisma.audit_log.create({ data: { user_id: user.id, action: "medicine_category.created", table_name: "medicine_categories", new_data: { name } } }),
    ]);
    return NextResponse.json({ name }, { status: 201 });
  } catch (error) {
    if (isMigrationMissing(error)) return fail("ترحيل الفئات غير مطبق بعد.", 503);
    return fail("تعذر حفظ الفئة.", 400);
  }
}

// إعادة التسمية تغيّر نص الفئة على كل أدويتها، لذا هي والتعطيل لمدير النظام فقط.
export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("غير مصرح", 401);
  if (!isSameOrigin(request)) return fail("طلب غير مسموح.", 403);
  if (!can(user.role, "system.manage")) return fail("تعديل الفئات يحتاج صلاحية مدير النظام.", 403);
  try {
    const body = await request.json() as Record<string, unknown>;
    const name = typeof body.name === "string" ? body.name : "";
    const newName = body.new_name === undefined ? name : cleanName(body.new_name);
    const isActive = typeof body.is_active === "boolean" ? body.is_active : undefined;
    if (!name || !newName) return fail("أدخل اسم الفئة (حتى 100 حرف).", 400);
    const exists = await prisma.medicine_categories.findUnique({ where: { name }, select: { id: true } })
      ?? await prisma.medicines.findFirst({ where: { category: name }, select: { id: true } });
    if (!exists) return fail("الفئة غير موجودة.", 404);
    if (newName !== name && await nameTaken(newName, name)) return fail("يوجد فئة بهذا الاسم.", 409);
    await prisma.$transaction(async (tx) => {
      await tx.medicine_categories.upsert({
        where: { name },
        create: { name: newName, is_active: isActive ?? true, created_by: user.id },
        update: { name: newName, ...(isActive === undefined ? {} : { is_active: isActive }), updated_at: new Date() },
      });
      if (newName !== name) await tx.medicines.updateMany({ where: { category: name }, data: { category: newName, updated_at: new Date() } });
      await tx.audit_log.create({ data: { user_id: user.id, action: "medicine_category.updated", table_name: "medicine_categories", old_data: { name }, new_data: { name: newName, is_active: isActive ?? null } } });
    });
    return NextResponse.json({ name: newName });
  } catch (error) {
    if (isMigrationMissing(error)) return fail("ترحيل الفئات غير مطبق بعد.", 503);
    return fail("تعذر تعديل الفئة.", 400);
  }
}
