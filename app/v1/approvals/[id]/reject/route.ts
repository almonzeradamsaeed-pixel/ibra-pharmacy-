import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appendSecurityEvent } from "@/lib/security-audit";
import { canApprove, getCurrentUser } from "@/lib/current-user";
import { openTotpSecret, verifyTotp } from "@/lib/mfa";
import { isSameOrigin } from "@/lib/request-security";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "مصدر الطلب غير موثوق." }, { status: 403 });
  if (!canApprove(user.role) || !user.mfa_enabled) return NextResponse.json({ error: "صلاحية الاعتماد والمصادقة الثنائية مطلوبة." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "صيغة الطلب غير صحيحة." }, { status: 400 }); }
  const data = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const account = await prisma.users.findUnique({ where: { id: user.id }, select: { mfa_secret: true } });
  try { if (!account?.mfa_secret || !verifyTotp(openTotpSecret(account.mfa_secret), data.totp)) return NextResponse.json({ error: "رمز المصادقة الثنائية غير صحيح." }, { status: 401 }); }
  catch { return NextResponse.json({ error: "تعذر التحقق من المصادقة الثنائية." }, { status: 503 }); }
  const { id } = await context.params;
  const approval = await prisma.approvals.findUnique({ where: { id } });
  if (!approval) return NextResponse.json({ error: "الطلب غير موجود." }, { status: 404 });
  if (approval.status !== "pending") return NextResponse.json({ error: "تم اتخاذ قرار بهذا الطلب مسبقًا." }, { status: 409 });
  if (approval.requested_by === user.id) return NextResponse.json({ error: "يجب أن يراجع الطلب شخص غير مقدّمه." }, { status: 403 });
  const reason = typeof data.reason === "string" ? data.reason.slice(0, 2000) : "رفض المسؤول الاقتراح.";
  try {
    const result = await prisma.$transaction(async (tx) => {
      const changed = await tx.approvals.updateMany({ where: { id, status: "pending" }, data: { status: "rejected", approved_by: user.id, decided_at: new Date(), decision_data: { decision: "rejected", reason, note: typeof data.note === "string" ? data.note.slice(0, 1000) : null, permit_created: false } } });
      if (changed.count !== 1) throw new Error("تم تحديث الطلب مسبقًا.");
      const requestData = approval.request_data && typeof approval.request_data === "object" && !Array.isArray(approval.request_data) ? approval.request_data as Record<string, unknown> : {};
      if (typeof requestData.sourceIntakeId === "string") await tx.intake_records.updateMany({ where: { id: requestData.sourceIntakeId }, data: { status: "rejected", reviewed_by: user.id, reviewed_at: new Date() } });
      const restart = data.action === "restart_debate" || data.action === "revote_only";
      const packet = requestData.packet && typeof requestData.packet === "object" ? requestData.packet as Record<string, unknown> : {};
      let newSessionId: string | null = null;
      if (restart && typeof packet.session_id === "string") {
        const old = await tx.council_sessions.findUnique({ where: { id: packet.session_id } });
        if (old) {
          const next = await tx.council_sessions.create({ data: { question: `${old.question}\nملاحظة المراجع: ${reason}`, session_context: old.session_context && typeof old.session_context === "object" && !Array.isArray(old.session_context) ? old.session_context as Prisma.InputJsonObject : undefined, session_constraints: old.session_constraints && typeof old.session_constraints === "object" && !Array.isArray(old.session_constraints) ? old.session_constraints as Prisma.InputJsonObject : undefined, candidate_actions: old.candidate_actions && typeof old.candidate_actions === "object" && !Array.isArray(old.candidate_actions) ? old.candidate_actions as Prisma.InputJsonValue : undefined, activated_agents: old.activated_agents as unknown as Prisma.InputJsonValue } });
          newSessionId = next.id;
        }
      }

      await appendSecurityEvent(tx, { chainId: approval.entity_id, invocationId: approval.id, eventType: "human_rejection", actorId: user.id, payload: { reason, permit_created: false, new_session_id: newSessionId } });
      return { status: "rejected", permit_created: false, new_session_id: newSessionId };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json(result);
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر رفض الاقتراح." }, { status: 409 }); }
}