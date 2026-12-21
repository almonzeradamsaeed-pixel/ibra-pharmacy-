import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasServiceToken } from "@/lib/service-auth";
import { verifyEvidence } from "@/lib/evidence";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!hasServiceToken(request)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const { id } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "صيغة الطلب غير صحيحة." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "التصويت غير صالح." }, { status: 400 });
  const data = body as Record<string, unknown>;
  if (typeof data.agent_id !== "string" || typeof data.vote !== "string" || typeof data.reason !== "string" || data.reason.length > 4000) return NextResponse.json({ error: "بيانات التصويت غير صالحة." }, { status: 400 });
  const session = await prisma.council_sessions.findUnique({ where: { id } });
  if (!session || session.status !== "debating") return NextResponse.json({ error: "الجلسة غير موجودة أو مغلقة." }, { status: 404 });
  const activated = Array.isArray(session.activated_agents) ? session.activated_agents as Array<Record<string, unknown>> : [];
  if (!activated.some((agent) => agent.agent_id === data.agent_id)) return NextResponse.json({ error: "هذا الوكيل غير مفعّل في الجلسة." }, { status: 403 });
  const constraints = session.session_constraints as Record<string, unknown> | null;
  const round = Number(data.round ?? 1), maxRounds = Number(constraints?.max_rounds ?? 3);
  if (!Number.isInteger(round) || round < 1 || round > maxRounds) return NextResponse.json({ error: "رقم الجولة خارج الحد المسموح." }, { status: 400 });
  const candidates = Array.isArray(session.candidate_actions) ? session.candidate_actions as Array<Record<string, unknown>> : [];
  if (data.vote !== "abstain" && candidates.length && !candidates.some((option) => option.id === data.vote)) return NextResponse.json({ error: "التصويت يجب أن يختار خيارًا معروضًا." }, { status: 400 });
  if (data.vote !== "abstain" && candidates.length && !data.evidence) return NextResponse.json({ error: "يلزم دليل قبل التصويت على إجراء." }, { status: 400 });
  const evidenceResult = data.evidence ? await verifyEvidence(data.evidence) : null;
  const evidenceStatus = !data.evidence ? "not_required" : evidenceResult?.verified ? "verified" : "rejected";
  const weight = data.vote === "abstain" || evidenceStatus === "verified" || !candidates.length ? 1 : 0;
  try {
    const vote = await prisma.council_votes.create({ data: { session_id: id, round, agent_id: data.agent_id, vote: data.vote, reason: data.reason.trim(), risk_warning: typeof data.risk_warning === "string" ? data.risk_warning.slice(0, 1000) : null, evidence: data.evidence ? { ...(data.evidence as Record<string, unknown>), verified: evidenceStatus === "verified", verification_checks: evidenceResult?.checks ?? [] } as never : undefined, confidence: typeof data.confidence === "number" && Number.isFinite(data.confidence) ? Math.min(1, Math.max(0, data.confidence)) : null, residual_objection: typeof data.residual_objection === "string" ? data.residual_objection.slice(0, 2000) : null, evidence_status: evidenceStatus, weight } });
    return NextResponse.json({ vote_recorded: true, vote_id: vote.id, weight_applied: weight, evidence_status: evidenceStatus }, { status: 200 });
  } catch { return NextResponse.json({ error: "يوجد تصويت مسجل لهذا الوكيل في الجولة." }, { status: 409 }); }
}