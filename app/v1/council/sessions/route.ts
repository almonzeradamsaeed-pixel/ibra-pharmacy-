import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasServiceToken } from "@/lib/service-auth";
import { getCurrentUser } from "@/lib/current-user";
import { validateOptions, type DecisionOption } from "@/lib/pdp";
import { selectAiAgents } from "@/lib/ai-agents";

export async function POST(request: Request) {
  if (!hasServiceToken(request) && !(await getCurrentUser())) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "صيغة الطلب غير صحيحة." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "بيانات الجلسة غير صالحة." }, { status: 400 });
  const data = body as Record<string, unknown>;
  if (typeof data.question !== "string" || data.question.trim().length < 4 || data.question.length > 2000) return NextResponse.json({ error: "السؤال مطلوب وبحد أقصى 2000 حرف." }, { status: 400 });
  const constraints = data.constraints && typeof data.constraints === "object" && !Array.isArray(data.constraints) ? data.constraints as Record<string, unknown> : {};
  if (Array.isArray(constraints.forced_agents) && constraints.forced_agents.length > 0) return NextResponse.json({ error: "التفعيل اليدوي للوكلاء غير مسموح؛ التفعيل يُحسب من شروط النظام." }, { status: 400 });
  const maxRounds = Number.isInteger(constraints.max_rounds) ? Math.max(1, Math.min(5, Number(constraints.max_rounds))) : 3;
  const thresholdValue = Number(constraints.consensus_threshold);
  const threshold = Number.isFinite(thresholdValue) ? Math.max(0.5, Math.min(0.9, thresholdValue)) : 0.6;
  const context = data.session_context && typeof data.session_context === "object" && !Array.isArray(data.session_context) ? data.session_context as Record<string, unknown> : {};
  const activated = selectAiAgents(data.question, context);
  const candidates = Array.isArray(data.candidate_actions) ? data.candidate_actions as DecisionOption[] : [];
  try { if (candidates.length) validateOptions(candidates); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "خيارات غير صالحة." }, { status: 400 }); }
  const session = await prisma.council_sessions.create({
    data: {
      question: data.question.trim(),
      session_context: context as Prisma.InputJsonObject,
      session_constraints: { max_rounds: maxRounds, consensus_threshold: threshold },
      candidate_actions: candidates.length ? candidates as never : undefined,
      activated_agents: activated,
    },
  });
  return NextResponse.json({ session_id: session.id, status: session.status, activated_agents: activated, debate_log_ref: `/v1/council/sessions/${session.id}/log` }, { status: 202 });
}