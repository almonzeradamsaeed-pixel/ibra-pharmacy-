import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, canApprove } from "@/lib/current-user";
import { callAI, hasConfiguredAiProviders, SYSTEM_ROOM_PROMPT } from "@/lib/ai";


export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const [userCount, logsCount, pendingApprovals, recentLogs] = await Promise.all([
      prisma.users.count({ where: { is_active: true } }),
      prisma.ai_logs.count(),
      prisma.approvals.count({ where: { status: "pending" } }),
      prisma.ai_logs.findMany({ take: 8, orderBy: { created_at: "desc" } }),
    ]);
    return NextResponse.json({
      success: true,
      stats: { totalUsers: userCount, totalLogs: logsCount, pendingApprovals },
      logs: recentLogs,
      assistantConfigured: hasConfiguredAiProviders(),
      canApprove: canApprove(user.role),
    });
  } catch {
    return NextResponse.json({ success: false, error: "تعذر قراءة سجلات النظام." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!hasConfiguredAiProviders()) {
    return NextResponse.json({ success: false, error: "المساعد غير مهيأ." }, { status: 503 });
  }

  const started = Date.now();
  const idempotencyKey = request.headers.get("x-idempotency-key")?.slice(0, 120);
  try {
    if (idempotencyKey) {
      const existing = await prisma.ai_logs.findFirst({
        where: { input_summary: `idempotency:${idempotencyKey}` },
      });
      if (existing) return NextResponse.json({ success: true, log: existing, deduped: true });
    }
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [recentErrors, recentTaskCount, pendingApprovals] = await Promise.all([
      prisma.ai_logs.findMany({
        where: { status: "error" },
        orderBy: { created_at: "desc" },
        take: 5,
        select: { agent_name: true, task_type: true, created_at: true },
      }),
      prisma.ai_logs.count({ where: { created_at: { gte: weekAgo } } }),
      prisma.approvals.count({ where: { status: "pending" } }),
    ]);
    const result = await callAI([
      { role: "system", content: SYSTEM_ROOM_PROMPT },
      { role: "user", content: JSON.stringify({
        instruction: "راجع هذه المؤشرات فقط. اقترح تحسينًا تشغيليًا واحدًا قابلًا لمراجعة الإنسان. لا تدّع فحص الشيفرة أو قواعد البيانات أو خدمات غير موجودة في المؤشرات. لا تنفذ تغييرات.",
        metrics: {
          aiTasksLast7Days: recentTaskCount,
          pendingApprovals,
          recentErrors: recentErrors.map((item) => ({
            agent: item.agent_name,
            task: item.task_type,
            at: item.created_at,
          })),
        },
      }) },
    ], 900, request.headers.get("x-ai-provider"));
    const log = await prisma.ai_logs.create({
      data: {
        agent_name: "AI Router",
        task_type: "system_review",
        input_summary: idempotencyKey ? `idempotency:${idempotencyKey}` : "مراجعة جاهزية النظام",
        output_data: { reply: result, humanApprovalRequired: true },
        status: "success",
        execution_time_ms: Date.now() - started,
      },
    });
    return NextResponse.json({ success: true, log });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "Unknown error";
    const diagnostic = raw
      .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[database URL]")
      .replace(/(api[_-]?key|authorization|bearer)\s*[:=]?\s*[^\s,;]+/gi, "$1 [redacted]")
      .slice(0, 400);
    console.error("[pharmadol] system review failed:", diagnostic);
    return NextResponse.json({
      success: false,
      error: process.env.NODE_ENV === "development" ? diagnostic : "تعذر تشغيل مراجعة النظام.",
    }, { status: 502 });
  }
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!canApprove(user.role)) return NextResponse.json({ error: "صلاحية المسؤول مطلوبة." }, { status: 403 });

  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || !("id" in body) || typeof body.id !== "string" ||
        !("status" in body) || !["success", "error", "pending"].includes(String(body.status))) {
      return NextResponse.json({ success: false, error: "بيانات التحديث غير صالحة." }, { status: 400 });
    }
    const log = await prisma.ai_logs.update({
      where: { id: body.id },
      data: { status: String(body.status) },
    });
    return NextResponse.json({ success: true, log });
  } catch {
    return NextResponse.json({ success: false, error: "تعذر تحديث السجل." }, { status: 400 });
  }
}


