import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { calculateShiftFinancials } from "@/lib/shift-financial";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const { id } = await context.params;
  const body = await request.json() as Record<string, unknown>;
  const receivingId = typeof body.receiving_user_id === "string" ? body.receiving_user_id : "";
  const countedCash = Number(body.counted_cash);
  const notes = typeof body.notes === "string" ? body.notes.slice(0, 2000) : null;
  if (!receivingId || !Number.isFinite(countedCash) || countedCash < 0) {
    return NextResponse.json({ error: "بيانات التسليم غير صالحة." }, { status: 400 });
  }

  const shift = await prisma.shifts.findUnique({ where: { id } });
  if (!shift) return NextResponse.json({ error: "الوردية غير موجودة." }, { status: 404 });
  if (shift.responsible_user_id !== user.id || shift.status !== "open") {
    return NextResponse.json({ error: "لا تملك تسليم هذه الوردية." }, { status: 403 });
  }
  const receiverMembership = await prisma.user_branches.findFirst({ where: { branch_id: shift.branch_id, user_id: receivingId } });
  if (!receiverMembership) return NextResponse.json({ error: "المستلم غير تابع للفرع." }, { status: 400 });
  if (receivingId === user.id) return NextResponse.json({ error: "لا يمكن التسليم لنفس الموظف." }, { status: 400 });

  const counted = new Prisma.Decimal(countedCash.toFixed(2));
  const financials = await calculateShiftFinancials(shift.id);
  const variance = counted.minus(financials.expectedCash);
  const handoff = await prisma.shift_handoffs.create({
    data: {
      shift_id: shift.id,
      handing_user_id: user.id,
      receiving_user_id: receivingId,
      expected_cash: financials.expectedCash,
      counted_cash: counted,
      variance,
      handoff_notes: notes,
    },
  });
  await prisma.shifts.update({
    where: { id: shift.id },
    data: { expected_cash: financials.expectedCash, counted_cash: counted, variance, notes: notes ?? shift.notes, status: "handed_off", ends_at: shift.ends_at ?? new Date(), updated_at: new Date() },
  });
  await prisma.audit_log.create({
    data: { user_id: user.id, action: "shift.handoff.created", table_name: "shift_handoffs", record_id: handoff.id, new_data: { shift_id: shift.id, receiving_user_id: receivingId, counted_cash: counted.toFixed(2), variance: variance.toFixed(2) } },
  });
  return NextResponse.json({ handoff }, { status: 201 });
}
