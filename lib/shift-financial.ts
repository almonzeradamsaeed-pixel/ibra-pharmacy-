import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function calculateShiftFinancials(shiftId: string) {
  const shift = await prisma.shifts.findUnique({ where: { id: shiftId } });
  if (!shift) throw new Error("SHIFT_NOT_FOUND");

  const [cashPayments, expenseTotal, transfers, legacyCashSales] = await Promise.all([
    prisma.sale_payments.findMany({
      where: { sales: { shift_id: shiftId, status: "completed" }, payment_methods: { code: "cash", is_active: true } },
      select: { amount: true },
    }),
    prisma.expenses.aggregate({
      where: { shift_id: shiftId, status: "approved", payment_method: "cash" },
      _sum: { amount: true },
    }),
    prisma.fund_transfers.findMany({
      where: { shift_id: shiftId, status: "approved" },
      include: { source_method: { select: { code: true } }, destination_method: { select: { code: true } } },
    }),
    prisma.sales.aggregate({
      where: { shift_id: shiftId, status: "completed", payment_method: "cash", payment_split: false },
      _sum: { total: true },
    }),
  ]);

  const splitCash = cashPayments.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0));
  const legacyCash = splitCash.isZero() ? (legacyCashSales._sum.total ?? new Prisma.Decimal(0)) : new Prisma.Decimal(0);
  const cashSales = splitCash.plus(legacyCash);
  const cashExpenses = expenseTotal._sum.amount ?? new Prisma.Decimal(0);
  let transferNet = new Prisma.Decimal(0);
  for (const transfer of transfers) {
    if (transfer.source_method.code === "cash") transferNet = transferNet.minus(transfer.amount).minus(transfer.commission);
    if (transfer.destination_method.code === "cash") transferNet = transferNet.plus(transfer.amount);
  }

  const expectedCash = shift.opening_cash.plus(cashSales).minus(cashExpenses).plus(transferNet);
  return { shift, cashSales, cashExpenses, transferNet, expectedCash };
}
