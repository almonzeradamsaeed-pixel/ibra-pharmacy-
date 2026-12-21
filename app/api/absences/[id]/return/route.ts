import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  const { id } = await context.params;
  const absence = await prisma.manager_absences.findUnique({ where: { id } });
  if (!absence) return NextResponse.json({ error: "طلب الغياب غير موجود." }, { status: 404 });
  if (absence.user_id !== user.id) return NextResponse.json({ error: "يسجل عودة المدير من حسابه الشخصي." }, { status: 403 });
  if (absence.status !== "approved") return NextResponse.json({ error: "الغياب غير معتمد أو أُنهي مسبقًا." }, { status: 409 });

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.manager_absences.update({ where: { id }, data: { status: "returned", ends_at: now } });
    await tx.temporary_delegations.updateMany({
      where: { absence_id: id, status: "active" },
      data: { status: "review_pending", ends_at: now },
    });
    await tx.audit_log.create({
      data: { user_id: user.id, action: "manager_absence.returned", table_name: "manager_absences", record_id: id, old_data: { status: absence.status, ends_at: absence.ends_at }, new_data: { status: "returned", ends_at: now.toISOString() } },
    });
  }, { isolationLevel: "Serializable" });
  return NextResponse.json({ status: "returned", review_pending: true });
}
