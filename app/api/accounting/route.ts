import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
export async function GET() {
  if (!await getCurrentUser()) return NextResponse.json({ error: "\u0633\u062c\u0644 \u0627\u0644\u062f\u062e\u0648\u0644 \u0623\u0648\u0644\u0627\u064b." }, { status: 401 });
  const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), 1), startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const purchases = await prisma.purchases.aggregate({ where: { purchase_date: { gte: start } }, _sum: { total_price: true }, _count: { _all: true } });
  let expenseTotal = 0, expenseCount = 0, expensesReady = true;
  try { const e = await prisma.expenses.aggregate({ where: { spent_at: { gte: startDate } }, _sum: { amount: true }, _count: { _all: true } }); expenseTotal = Number(e._sum.amount ?? 0); expenseCount = e._count._all; } catch { expensesReady = false; }
  let salesTotal = new Prisma.Decimal(0), salesCount = 0, margin = 0, salesReady = true;
  try { const rows = await prisma.sales.findMany({ where: { sold_at: { gte: start }, status: "completed" }, select: { total: true, sale_items: { select: { quantity: true, unit_price: true, unit_cost: true } } } }); salesCount = rows.length; for (const s of rows) { salesTotal = salesTotal.plus(s.total); for (const i of s.sale_items) margin += (Number(i.unit_price)-Number(i.unit_cost))*i.quantity; } } catch { salesReady = false; }
  return NextResponse.json({ summary: { month: start.toISOString().slice(0,7), salesTotal: salesTotal.toFixed(2), salesCount, purchasesTotal: purchases._sum.total_price?.toString() ?? "0", purchaseCount: purchases._count._all, expensesTotal: expenseTotal.toFixed(2), expenseCount, grossProfit: margin.toFixed(2), netAfterExpenses: (margin-expenseTotal).toFixed(2), salesReady, expensesReady } });
}
