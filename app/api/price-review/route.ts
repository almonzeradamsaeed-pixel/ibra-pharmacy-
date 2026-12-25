import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { buildPriceReview, VELOCITY_DAYS } from "@/lib/price-review";

// قراءة فقط: لا تغيّر أي سعر. التعديل يبقى عبر طلب الموافقة.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!can(user.role, "medicine.edit") && !can(user.role, "report.view")) {
    return NextResponse.json({ error: "مراجعة الأسعار للصيدلي والمدير." }, { status: 403 });
  }
  try {
    const since = new Date(Date.now() - VELOCITY_DAYS * 86_400_000);
    const [medicines, sold] = await Promise.all([
      prisma.medicines.findMany({
        where: { is_active: true },
        select: { id: true, name_ar: true, profit_margin: true, inventory: { where: { quantity: { gt: 0 } }, select: { selling_price: true, cost_price: true } } },
      }),
      prisma.sale_items.groupBy({ by: ["medicine_id"], where: { sales: { sold_at: { gte: since } } }, _sum: { quantity: true } }),
    ]);
    const soldByMedicine = new Map<string, number>(sold.map((row) => [row.medicine_id, row._sum.quantity ?? 0]));
    return NextResponse.json({ rows: buildPriceReview(medicines, soldByMedicine), days: VELOCITY_DAYS });
  } catch {
    return NextResponse.json({ error: "تعذر جلب مراجعة الأسعار." }, { status: 503 });
  }
}
