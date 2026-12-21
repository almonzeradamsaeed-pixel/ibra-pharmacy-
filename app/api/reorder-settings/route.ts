import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "system.manage")) return NextResponse.json({ error: "إعدادات إعادة الطلب متاحة لمدير النظام فقط." }, { status: 403 });
  try {
    const settings = await prisma.reorder_settings.findMany({
      include: { medicines: { select: { id: true, name_ar: true, name_en: true } } },
      orderBy: { reorder_level: "asc" },
    });
    return NextResponse.json({ settings });
  } catch {
    return NextResponse.json({ settings: [], migrationRequired: true }, { status: 503 });
  }
}

export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "system.manage")) return NextResponse.json({ error: "تعديل إعادة الطلب متاح لمدير النظام فقط." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const medicineId = typeof body.medicine_id === "string" ? body.medicine_id : "";
    const reorderLevel = Number(body.reorder_level);
    const targetStock = Number(body.target_stock);
    const leadTime = Number(body.lead_time_days ?? 7);
    if (!medicineId || !Number.isSafeInteger(reorderLevel) || reorderLevel < 0 ||
      !Number.isSafeInteger(targetStock) || targetStock < reorderLevel ||
      !Number.isSafeInteger(leadTime) || leadTime < 1 || leadTime > 365) {
      return NextResponse.json({ error: "بيانات إعادة الطلب غير صالحة." }, { status: 400 });
    }
    const medicine = await prisma.medicines.findUnique({ where: { id: medicineId }, select: { id: true } });
    if (!medicine) return NextResponse.json({ error: "الدواء غير موجود." }, { status: 400 });
    const setting = await prisma.reorder_settings.upsert({
      where: { medicine_id: medicineId },
      update: { reorder_level: reorderLevel, target_stock: targetStock, lead_time_days: leadTime, updated_by: user.id, updated_at: new Date() },
      create: { medicine_id: medicineId, reorder_level: reorderLevel, target_stock: targetStock, lead_time_days: leadTime, updated_by: user.id },
    });
    await prisma.audit_log.create({
      data: { user_id: user.id, action: "reorder_setting.updated", table_name: "reorder_settings", record_id: medicineId, new_data: { reorder_level: reorderLevel, target_stock: targetStock, lead_time_days: leadTime } },
    });
    return NextResponse.json({ setting });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return NextResponse.json({ error: "ترحيل إعدادات إعادة الطلب غير مطبق بعد." }, { status: 503 });
    }
    return NextResponse.json({ error: "تعذر حفظ إعداد إعادة الطلب." }, { status: 400 });
  }
}
