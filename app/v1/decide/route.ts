import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasServiceToken } from "@/lib/service-auth";
import { createDecisionRequest, type DecisionProposal } from "@/lib/pdp";

export async function POST(request: Request) {
  if (!hasServiceToken(request)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "صيغة الطلب غير صحيحة." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "بيانات القرار غير صالحة." }, { status: 400 });
  const data = body as Record<string, unknown>;
  if (typeof data.request_id !== "string" || !/^[A-Za-z0-9:_-]{8,120}$/.test(data.request_id) || !data.proposal || typeof data.proposal !== "object" || Array.isArray(data.proposal)) {
    return NextResponse.json({ error: "أرسل request_id والاقتراح." }, { status: 400 });
  }
  const prior = await prisma.decision_requests.findUnique({ where: { request_key: data.request_id }, include: { approval: true } });
  if (prior?.approval) return NextResponse.json({ decision_id: prior.approval.id, approval_id: prior.approval.id, status: prior.verdict, executable: false }, { status: 200 });
  try {
    const approval = await prisma.$transaction((tx) => createDecisionRequest(tx, {
      requestKey: data.request_id as string,
      proposal: data.proposal as DecisionProposal,
    }));
    return NextResponse.json({ decision_id: approval.id, approval_id: approval.id, status: "pending_human_approval", executable: false }, { status: 202 });
  } catch (error) {
    const known = await prisma.decision_requests.findUnique({ where: { request_key: data.request_id }, include: { approval: true } }).catch(() => null);
    if (known?.approval) return NextResponse.json({ decision_id: known.approval.id, approval_id: known.approval.id, status: known.verdict, executable: false }, { status: 200 });
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر حفظ القرار." }, { status: 400 });
  }
}