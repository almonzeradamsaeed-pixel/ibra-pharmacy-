import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { prisma } from "@/lib/prisma";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "medicine.edit")) return NextResponse.json({ error: "عرض مقارنات الأسعار يحتاج صلاحية صيدلي أو مدير." }, { status: 403 });

  const { id } = await context.params;
  try {
    const comparison = await prisma.medicine_price_comparisons.findUnique({ where: { id } });
    if (!comparison) return NextResponse.json({ error: "سجل المقارنة غير موجود." }, { status: 404 });
    return NextResponse.json({ comparison });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return NextResponse.json({ error: "تحتاج ميزة حفظ المقارنات إلى تطبيق ترحيل قاعدة البيانات." }, { status: 503 });
    }
    return NextResponse.json({ error: "تعذر تحميل تفاصيل المقارنة." }, { status: 503 });
  }
}
