import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { canApprove } from "@/lib/current-user";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!canApprove(user.role)) return NextResponse.json({ error: "التقييم للمدير فقط." }, { status: 403 });
  try {
    const evaluations = await prisma.staff_evaluations.findMany({ orderBy: [{ period_start: "desc" }], take: 300 });
    return NextResponse.json({ evaluations });
  } catch {
    return NextResponse.json({ evaluations: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!canApprove(user.role)) return NextResponse.json({ error: "التقييم للمدير فقط." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    const start = typeof body.period_start === "string" ? new Date(body.period_start) : null;
    const end = typeof body.period_end === "string" ? new Date(body.period_end) : null;
    const values = ["accuracy_score", "discipline_score", "inventory_score", "sales_score", "manager_bonus"].map((key) => Number(body[key] ?? 0));
    if (!userId || !start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start ||
      values.some((value, index) => !Number.isFinite(value) || value < 0 || value > ([35, 25, 20, 20, 10][index]))) {
      return NextResponse.json({ error: "بيانات التقييم خارج حدود المجالات المصرح بها." }, { status: 400 });
    }
    const [accuracy, discipline, inventory, sales, bonus] = values;
    if (body.serious_error === true) {
      const evaluation = await prisma.staff_evaluations.create({
        data: { user_id: userId, manager_id: user.id, period_start: start, period_end: end, accuracy_score: 0, discipline_score: 0, inventory_score: 0, sales_score: 0, manager_bonus: 0, total_score: 0, serious_error: true, status: "final", notes: typeof body.notes === "string" ? body.notes.slice(0, 2000) : null },
      });
      await prisma.audit_log.create({ data: { user_id: user.id, action: "staff_evaluation.serious_error", table_name: "staff_evaluations", record_id: evaluation.id, new_data: { user_id: userId, period_start: start, period_end: end } } });
      return NextResponse.json({ evaluation }, { status: 201 });
    }
    const total = accuracy + discipline + inventory + sales + bonus;
    const evaluation = await prisma.staff_evaluations.create({
      data: {
        user_id: userId,
        manager_id: user.id,
        period_start: start,
        period_end: end,
        accuracy_score: new Prisma.Decimal(accuracy.toFixed(2)),
        discipline_score: new Prisma.Decimal(discipline.toFixed(2)),
        inventory_score: new Prisma.Decimal(inventory.toFixed(2)),
        sales_score: new Prisma.Decimal(sales.toFixed(2)),
        manager_bonus: new Prisma.Decimal(bonus.toFixed(2)),
        total_score: new Prisma.Decimal(Math.min(100, total).toFixed(2)),
        status: "final",
        notes: typeof body.notes === "string" ? body.notes.slice(0, 2000) : null,
      },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "staff_evaluation.finalized", table_name: "staff_evaluations", record_id: evaluation.id, new_data: { user_id: userId, total: Math.min(100, total) } } });
    return NextResponse.json({ evaluation }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return NextResponse.json({ error: "يوجد تقييم لنفس الموظف والفترة." }, { status: 409 });
    return NextResponse.json({ error: "تعذر حفظ التقييم." }, { status: 400 });
  }
}
