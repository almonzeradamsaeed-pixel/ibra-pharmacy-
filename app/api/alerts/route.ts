import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { buildAlerts } from "@/lib/alerts";

// قراءة فقط: تنبيهات الصلاحية والنقص واقتراح كمية الطلب. لا تنشئ طلب شراء.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const medicines = await prisma.medicines.findMany({
      where: { is_active: true },
      select: {
        id: true, name_ar: true, reorder_level: true,
        reorder_settings: { select: { reorder_level: true, target_stock: true } },
        inventory: { select: { batch_number: true, quantity: true, expiry_date: true } },
      },
    });
    return NextResponse.json({ alerts: buildAlerts(medicines, new Date()) });
  } catch {
    return NextResponse.json({ error: "تعذر جلب التنبيهات." }, { status: 503 });
  }
}
