import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/current-user";
import { canApprove } from "@/lib/current-user";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const suggestions = await prisma.medicine_suggestions.findMany({ orderBy: { created_at: "desc" }, take: 300 });
    return NextResponse.json({ suggestions });
  } catch {
    return NextResponse.json({ suggestions: [], migrationRequired: true }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const name = typeof body.medicine_name === "string" ? body.medicine_name.trim().slice(0, 200) : "";
    if (!name) return NextResponse.json({ error: "اسم الدواء المقترح مطلوب." }, { status: 400 });
    const suggestion = await prisma.medicine_suggestions.create({
      data: {
        medicine_name: name,
        active_ingredient: typeof body.active_ingredient === "string" ? body.active_ingredient.trim().slice(0, 200) : null,
        suggested_by: user.id,
      },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "medicine_suggestion.created", table_name: "medicine_suggestions", record_id: suggestion.id, new_data: { medicine_name: name } } });
    return NextResponse.json({ suggestion }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "تعذر تسجيل الاقتراح." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!canApprove(user.role)) return NextResponse.json({ error: "اعتماد الاقتراح للمدير فقط." }, { status: 403 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const targetProfit = Number(body.target_profit);
    const evaluationDays = Number(body.evaluation_days ?? 60);
    if (!id || !Number.isFinite(targetProfit) || targetProfit <= 0 || !Number.isInteger(evaluationDays) || evaluationDays < 1 || evaluationDays > 365) {
      return NextResponse.json({ error: "هدف الربح ومدة التقييم غير صالحين." }, { status: 400 });
    }
    const suggestion = await prisma.medicine_suggestions.findUnique({ where: { id } });
    if (!suggestion || suggestion.status !== "pending") return NextResponse.json({ error: "الاقتراح غير موجود أو مغلق." }, { status: 404 });
    const approval = await prisma.approvals.create({
      data: {
        requested_by: suggestion.suggested_by,
        entity_type: "medicine_suggestion",
        entity_id: suggestion.id,
        action: "medicine_suggestion.approve",
        status: "pending",
        request_data: {
          summary: "اعتماد اقتراح دواء جديد",
          operation: "medicine_suggestion.approve",
          payload: { suggestion_id: suggestion.id, medicine_name: suggestion.medicine_name, target_profit: targetProfit.toFixed(2), evaluation_days: evaluationDays },
        },
      },
    });
    await prisma.audit_log.create({ data: { user_id: user.id, action: "medicine_suggestion.approval_requested", table_name: "medicine_suggestions", record_id: suggestion.id, new_data: { target_profit: targetProfit, evaluation_days: evaluationDays, approval_id: approval.id } } });
    return NextResponse.json({ approval_id: approval.id, status: "pending" }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "تعذر اعتماد الاقتراح." }, { status: 400 });
  }
}
