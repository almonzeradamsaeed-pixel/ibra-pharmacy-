import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasServiceToken } from "@/lib/service-auth";
import { getCurrentUser } from "@/lib/current-user";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!hasServiceToken(request) && !(await getCurrentUser())) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const { id } = await context.params;
  const session = await prisma.council_sessions.findUnique({ where: { id }, include: { messages: { orderBy: [{ round: "asc" }, { created_at: "asc" }] }, votes: { orderBy: [{ round: "asc" }, { created_at: "asc" }] }, decision: true } });
  if (!session) return NextResponse.json({ error: "الجلسة غير موجودة." }, { status: 404 });
  return NextResponse.json({ session_id: session.id, question: session.question, status: session.status, activated_agents: session.activated_agents, rounds: session.messages.reduce((groups, message) => { const group = groups.find((item) => item.round === message.round) ?? { round: message.round, messages: [] as unknown[] }; if (!groups.includes(group)) groups.push(group); group.messages.push({ agent: message.agent_id, goal: message.goal, analysis: message.analysis, evidence: message.evidence, confidence: message.confidence?.toNumber() ?? null, objections: message.objections, recommendation: message.recommendation }); return groups; }, [] as Array<{ round: number; messages: unknown[] }>), votes: session.votes, decision: session.decision?.packet ?? null });
}