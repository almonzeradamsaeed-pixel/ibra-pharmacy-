import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appendSecurityEvent } from "@/lib/security-audit";
import { hasServiceToken } from "@/lib/service-auth";
import { getCurrentUser } from "@/lib/current-user";
import { createDecisionRequest, type DecisionOption } from "@/lib/pdp";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!hasServiceToken(request) && !(await getCurrentUser())) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const { id } = await context.params;
  const session = await prisma.council_sessions.findUnique({ where: { id }, include: { votes: true, decision: true } });
  if (!session) return NextResponse.json({ error: "الجلسة غير موجودة." }, { status: 404 });
  if (session.decision) return NextResponse.json({ ...session.decision.packet as object, decision_id: (session.decision.packet as Record<string, unknown>).decision_id ?? session.decision.id, status: session.decision.status }, { status: 200 });
  if (session.status !== "debating") return NextResponse.json({ error: "الجلسة مغلقة." }, { status: 409 });
  if (session.votes.length === 0) return NextResponse.json({ error: "لا توجد أصوات لإنهاء الجلسة." }, { status: 409 });
  const lastRound = Math.max(...session.votes.map((vote) => vote.round));
  const votes = session.votes.filter((vote) => vote.round === lastRound);
  const candidates = Array.isArray(session.candidate_actions) ? session.candidate_actions as DecisionOption[] : [];
  const eligible = votes.filter((vote) => vote.vote === "abstain" || !candidates.length || vote.evidence_status === "verified");
  const tallies = new Map<string, { count: number; weighted: number }>();
  for (const vote of eligible) {
    if (vote.vote === "abstain") continue;
    const current = tallies.get(vote.vote) ?? { count: 0, weighted: 0 };
    current.count += 1;
    current.weighted += vote.weight.toNumber();
    tallies.set(vote.vote, current);
  }
  const ranked = [...tallies.entries()].sort((a, b) => b[1].weighted - a[1].weighted || a[0].localeCompare(b[0]));
  const totalWeight = ranked.reduce((sum, [, value]) => sum + value.weighted, 0);
  const winner = ranked[0]?.[0] ?? null;
  const runnerUp = ranked[1]?.[0] ?? null;
  const strength = winner && totalWeight ? (ranked[0][1].weighted / totalWeight) : 0;
  const threshold = Number((session.session_constraints as Record<string, unknown> | null)?.consensus_threshold ?? 0.6);
  const accepted = !!winner && strength >= threshold;
  const residual = votes.filter((vote) => vote.residual_objection || (winner && vote.vote !== winner)).map((vote) => ({ agent: vote.agent_id, objection: vote.residual_objection ?? `صوّت للخيار ${vote.vote}`, evidence_ref: (vote.evidence as Record<string, unknown> | null)?.ref ?? null, severity: vote.risk_warning ? "high" : "medium" }));
  const minority = votes.filter((vote) => vote.vote !== winner && vote.vote !== "abstain").map((vote) => `${vote.agent_id}: ${vote.reason}`).join("\n") || null;
  const options = Object.fromEntries(ranked.map(([key, value]) => [key, value]));
  let packet: Record<string, unknown> = { session_id: id, status: accepted && candidates.length ? "pending_human_approval" : "needs_review", options: candidates.map((option) => option.id), winner: accepted ? winner : null, runner_up: runnerUp, consensus_strength: Number(strength.toFixed(3)), votes_summary: { ...options, abstain: { count: votes.filter((vote) => vote.vote === "abstain").length, weighted: 0 } }, residual_objections: residual, minority_report: minority, reopen_conditions: ["أعد النقاش عند ظهور دليل جديد أو ارتفاع مخاطر التشغيل."], executable: false };
  try {
    const decision = await prisma.$transaction(async (tx) => {
      let approval = null;
      if (accepted && candidates.length) {
        const winnerOption = candidates.find((option) => option.id === winner);
        if (!winnerOption) throw new Error("الفائز لا يطابق خيارًا مصرحًا به.");
        approval = await createDecisionRequest(tx, { requestKey: `council:${session.id}`, proposal: { operation: winnerOption.operation, summary: winnerOption.label, payload: winnerOption.payload }, options: candidates, packet });
        packet = { ...packet, decision_id: approval.id };
      }
      const saved = await tx.council_decisions.create({ data: { session_id: session.id, packet: packet as never, status: accepted && candidates.length ? "pending_human_approval" : "needs_review" } });

      await appendSecurityEvent(tx, { chainId: session.id, invocationId: saved.id, eventType: "council_decision_finalized", payload: { decision_id: approval?.id ?? saved.id, winner: packet.winner, consensus_strength: packet.consensus_strength, executable: false } });
      return { saved, approval };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ ...packet, decision_id: decision.approval?.id ?? decision.saved.id, status: decision.saved.status }, { status: 201 });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر تكوين حزمة القرار." }, { status: 400 }); }
}