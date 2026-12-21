import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canApprove, getCurrentUser } from "@/lib/current-user";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  const { id } = await context.params;
  const approval = await prisma.approvals.findUnique({ where: { id }, include: { execution_permit: true } });
  if (!approval) return NextResponse.json({ error: "القرار غير موجود." }, { status: 404 });
  const requestData = approval.request_data && typeof approval.request_data === "object" && !Array.isArray(approval.request_data) ? approval.request_data as Record<string, unknown> : {};
  const packet = requestData.packet && typeof requestData.packet === "object" ? requestData.packet as Record<string, unknown> : {};
  return NextResponse.json({
    decision_id: approval.id,
    question: typeof packet.question === "string" ? packet.question : (typeof requestData.summary === "string" ? requestData.summary : approval.action),
    action: approval.action,
    status: approval.status,
    options: Array.isArray(requestData.options) ? requestData.options : [],
    proposal: requestData,
    residual_objections: Array.isArray(packet.residual_objections) ? packet.residual_objections : [],
    minority_report: packet.minority_report ?? null,
    winner: packet.winner ?? null,
    runner_up: packet.runner_up ?? null,
    executable: false,
    permit: approval.execution_permit ? { status: approval.execution_permit.status, expires_at: approval.execution_permit.expires_at, single_use: true } : null,
    canApprove: canApprove(user.role),
    mfaRequired: true,
    mfaEnabled: user.mfa_enabled,
  });
}