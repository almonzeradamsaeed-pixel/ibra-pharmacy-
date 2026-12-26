import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";

const LOW_STOCK_THRESHOLD = 10;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  // أرقام المشتريات تكشف التكلفة: للمديرين فقط.
  const seesCost = can(user.role, "report.view");
  try {
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const limit = new Date(today);
    limit.setUTCDate(limit.getUTCDate() + 30);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [medicines, stock, groupedStock, expiring, expired, expiringCount, expiredCount, monthlyPurchases, pendingOrders, receivedOrders] = await Promise.all([
      prisma.medicines.findMany({ where: { is_active: true }, select: { id: true, name_ar: true } }),
      prisma.inventory.aggregate({ _sum: { quantity: true }, _count: { _all: true } }),
      prisma.inventory.groupBy({ by: ["medicine_id"], where: { quantity: { gt: 0 }, OR: [{ expiry_date: null }, { expiry_date: { gte: today } }] }, _sum: { quantity: true } }),
      prisma.inventory.findMany({
        where: { quantity: { gt: 0 }, expiry_date: { gte: today, lte: limit } },
        orderBy: { expiry_date: "asc" }, take: 100,
        include: { medicines: { select: { name_ar: true } } }
      }),
      prisma.inventory.findMany({
        where: { quantity: { gt: 0 }, expiry_date: { lt: today } },
        orderBy: { expiry_date: "asc" }, take: 100,
        include: { medicines: { select: { name_ar: true } } }
      }),
      prisma.inventory.count({ where: { quantity: { gt: 0 }, expiry_date: { gte: today, lte: limit } } }),
      prisma.inventory.count({ where: { quantity: { gt: 0 }, expiry_date: { lt: today } } }),
      prisma.purchases.aggregate({
        where: { purchase_date: { gte: monthStart } },
        _sum: { total_price: true }, _count: { _all: true }
      }),
      prisma.purchase_orders.count({ where: { status: "pending" } }),
      prisma.purchase_orders.count({ where: { status: "received" } })
    ]);
    const totals = new Map(groupedStock.map(row => [row.medicine_id, row._sum.quantity ?? 0]));
    const lowStock = medicines
      .map(medicine => ({ ...medicine, quantity: totals.get(medicine.id) ?? 0 }))
      .filter(medicine => medicine.quantity <= LOW_STOCK_THRESHOLD)
      .sort((a, b) => a.quantity - b.quantity || a.name_ar.localeCompare(b.name_ar, "ar"));

    const purchases = seesCost ? await prisma.purchases.findMany({
      where: { purchase_date: { gte: monthStart } },
      orderBy: { purchase_date: "desc" }, take: 100,
      select: { id: true, purchase_date: true, invoice_number: true, quantity: true, total_price: true, medicines: { select: { name_ar: true } }, suppliers: { select: { name: true } } },
    }) : null;

    return NextResponse.json({
      purchases,
      summary: {
        activeMedicines: medicines.length,
        stockUnits: stock._sum.quantity ?? 0,
        batchCount: stock._count._all,
        expiringWithin30Days: expiringCount,
        expiredBatchCount: expiredCount,
        lowStockCount: lowStock.length,
        lowStockThreshold: LOW_STOCK_THRESHOLD,
        monthlyPurchaseCount: seesCost ? monthlyPurchases._count._all : null,
        monthlyPurchaseTotal: seesCost ? monthlyPurchases._sum.total_price?.toString() ?? "0" : null,
        pendingOrders,
        receivedOrders
      },
      lowStock,
      expired,
      expiring
    });
  } catch {
    return NextResponse.json({ error: "تعذر تجهيز التقارير." }, { status: 503 });
  }
}
