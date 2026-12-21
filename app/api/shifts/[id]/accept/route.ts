import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const { id } = await context.params;
  const body = await request.json() as Record<string, unknown>;
  const countedCash = typeof body.counted_cash === "number" ? body.counted_cash : Number(body.counted_cash);
  const notes = typeof body.receiver_notes === "string" ? body.receiver_notes.slice(0, 2000) : null;
  if (!Number.isFinite(countedCash) || countedCash < 0) return NextResponse.json({ error: "أدخل النقد المعدود." }, { status: 400 });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const handoff = await tx.shift_handoffs.findFirst({
        where: { shift_id: id, receiving_user_id: user.id, status: "pending" },
      });
      if (!handoff) throw new Error("HANDOFF_NOT_FOUND");
      if (handoff.accepted_at) throw new Error("HANDOFF_ACCEPTED");
      const counted = new Prisma.Decimal(countedCash.toFixed(2));
      const variance = counted.minus(handoff.expected_cash);
      const accepted = await tx.shift_handoffs.update({
        where: { id: handoff.id },
        data: { status: "accepted", accepted_at: new Date(), counted_cash: counted, variance, receiver_notes: notes },
      });
      await tx.shifts.update({
        where: { id: handoff.shift_id },
        data: { status: "closed", counted_cash: counted, variance, updated_at: new Date() },
      });
      await tx.audit_log.create({
        data: { user_id: user.id, action: "shift.handoff.accepted", table_name: "shift_handoffs", record_id: handoff.id, new_data: { counted_cash: counted.toFixed(2), variance: variance.toFixed(2), receiver_notes: notes } },
      });
      return accepted;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ handoff: result });
  } catch (error) {
    if (error instanceof Error && error.message === "HANDOFF_NOT_FOUND") return NextResponse.json({ error: "لا يوجد تسليم معلق لك." }, { status: 404 });
    if (error instanceof Error && error.message === "HANDOFF_ACCEPTED") return NextResponse.json({ error: "تم تأكيد التسليم مسبقًا." }, { status: 409 });
    return NextResponse.json({ error: "تعذر تأكيد التسليم." }, { status: 400 });
  }
}
