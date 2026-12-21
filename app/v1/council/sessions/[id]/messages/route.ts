import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasServiceToken } from "@/lib/service-auth";
import { verifyEvidence } from "@/lib/evidence";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!hasServiceToken(request)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const { id } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "صيغة الطلب غير صحيحة." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "الرسالة غير صالحة." }, { status: 400 });
  const data = body as Record<string, unknown>;
  if (typeof data.agent_id !== "string" || typeof data.analysis !== "string" || data.analysis.trim().length < 1 || data.analysis.length > 10000) return NextResponse.json({ error: "الوكيل أو نص التحليل غير صالح." }, { status: 400 });
  const session = await prisma.council_sessions.findUnique({ where: { id } });
  if (!session || session.status !== "debating") return NextResponse.json({ error: "الجلسة غير موجودة أو مغلقة." }, { status: 404 });
  const activated = Array.isArray(session.activated_agents) ? session.activated_agents as Array<Record<string, unknown>> : [];
  if (!activated.some((agent) => agent.agent_id === data.agent_id)) return NextResponse.json({ error: "هذا الوكيل غير مفعّل في الجلسة." }, { status: 403 });
  const maxRounds = Number((session.session_constraints as Record<string, unknown> | null)?.max_rounds ?? 3);
  const round = Number(data.round ?? 1);
  if (!Number.isInteger(round) || round < 1 || round > maxRounds) return NextResponse.json({ error: "رقم الجولة خارج الحد المسموح." }, { status: 400 });
  const evidenceResults = Array.isArray(data.evidence) ? await Promise.all(data.evidence.map(verifyEvidence)) : [];
  const evidence = Array.isArray(data.evidence) ? data.evidence.map((item, index) => ({ ...(item as Record<string, unknown>), verified: evidenceResults[index]?.verified === true, verification_checks: evidenceResults[index]?.checks ?? [] })) : [];
  try {
    const message = await prisma.council_messages.create({ data: { session_id: id, round, agent_id: data.agent_id, goal: typeof data.goal === "string" ? data.goal.slice(0, 500) : null, analysis: data.analysis.trim(), evidence: evidence as never, confidence: typeof data.confidence === "number" && Number.isFinite(data.confidence) ? Math.min(1, Math.max(0, data.confidence)) : null, objections: Array.isArray(data.objections) ? data.objections.slice(0, 20) as never : [], recommendation: typeof data.recommendation === "string" ? data.recommendation.slice(0, 100) : null } });
    return NextResponse.json({ message_id: message.id, evidence_status: evidenceResults.every((result) => result.verified) ? "verified" : "partially_verified" }, { status: 201 });
  } catch { return NextResponse.json({ error: "تعذر تسجيل رسالة المجلس." }, { status: 400 }); }
}