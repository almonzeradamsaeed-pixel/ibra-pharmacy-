import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appendSecurityEvent } from "@/lib/security-audit";
import { canApprove, getCurrentUser } from "@/lib/current-user";
import { openTotpSecret, verifyTotp } from "@/lib/mfa";
import { buildPermit, selectedProposal } from "@/lib/pdp";
import { createPermit } from "@/lib/capabilities";
import { isSameOrigin } from "@/lib/request-security";
import { isSupportedApprovalOperation } from "@/lib/approval-policy";
import { normalizeRole } from "@/lib/role-policy";
import { approvalBranchId } from "@/lib/approval-scope";

export async function POST(request: Request, context: { params: Promise<{ id: string; option: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "مصدر الطلب غير موثوق." }, { status: 403 });
  if (!canApprove(user.role)) return NextResponse.json({ error: "تحتاج صلاحية اعتماد." }, { status: 403 });
  if (!user.mfa_enabled) return NextResponse.json({ error: "فعّل المصادقة الثنائية قبل إصدار أي تصريح." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "صيغة الطلب غير صحيحة." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "بيانات الاعتماد غير صالحة." }, { status: 400 });
  const data = body as Record<string, unknown>;
  const storedUser = await prisma.users.findUnique({ where: { id: user.id }, select: { mfa_secret: true } });
  try {
    if (!storedUser?.mfa_secret || !verifyTotp(openTotpSecret(storedUser.mfa_secret), data.totp)) return NextResponse.json({ error: "رمز المصادقة الثنائية غير صحيح أو انتهت صلاحيته." }, { status: 401 });
  } catch { return NextResponse.json({ error: "تعذر التحقق من المصادقة الثنائية." }, { status: 503 }); }
  const { id, option } = await context.params;
  const approval = await prisma.approvals.findUnique({ where: { id } });
  if (!approval) return NextResponse.json({ error: "الطلب غير موجود." }, { status: 404 });
  if (approval.status !== "pending" || (approval.expires_at && approval.expires_at <= new Date())) return NextResponse.json({ error: "الطلب مغلق أو منتهي الصلاحية." }, { status: 409 });
  if (approval.requested_by === user.id) return NextResponse.json({ error: "يجب أن يعتمد الطلب شخص غير مقدّمه." }, { status: 403 });
  if (normalizeRole(user.role) === "branch_manager") {
    const branchId = await approvalBranchId(approval);
    if (!branchId) return NextResponse.json({ error: "هذا الطلب عام أو خارج نطاق فرعي؛ اعتماد مدير النظام مطلوب." }, { status: 403 });
    const membership = await prisma.user_branches.findFirst({ where: { user_id: user.id, branch_id: branchId }, select: { user_id: true } });
    if (!membership) return NextResponse.json({ error: "لا تملك صلاحية اعتماد طلبات هذا الفرع." }, { status: 403 });
  }
  if (approval.entity_type !== "ai_proposal") {
    const requestData = approval.request_data && typeof approval.request_data === "object" && !Array.isArray(approval.request_data)
      ? approval.request_data as Record<string, unknown>
      : {};
    const operation = typeof requestData.operation === "string" ? requestData.operation : approval.action;
    const payload = requestData.payload && typeof requestData.payload === "object" && !Array.isArray(requestData.payload)
      ? requestData.payload as Record<string, unknown>
      : {};
    if (!isSupportedApprovalOperation(operation)) return NextResponse.json({ error: "هذا الإجراء غير مدعوم للموافقة والتنفيذ." }, { status: 400 });
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    const permit = createPermit({
      approval_id: approval.id,
      tool: operation,
      arguments: { operation, payload },
      subject: user.id,
      expires_at: expiresAt,
    });
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.approvals.updateMany({
        where: { id: approval.id, status: "pending", OR: [{ expires_at: null }, { expires_at: { gt: new Date() } }] },
        data: {
          status: "approved",
          approved_by: user.id,
          decided_at: new Date(),
          decision_data: {
            decision: "approved",
            approval_note: typeof data.approval_note === "string" ? data.approval_note.slice(0, 1000) : null,
            execution_status: "queued",
            option,
            permit_id: permit.permit_id,
            digest: permit.digest,
          } as Prisma.InputJsonObject,
        },
      });
      if (claimed.count !== 1) throw new Error("اتُّخذ قرار آخر أو انتهت صلاحية الطلب.");
      await tx.execution_permits.create({
        data: {
          approval_id: approval.id,
          permit_id: permit.permit_id,
          digest: permit.digest,
          tool: permit.tool,
          arguments: permit.arguments as Prisma.InputJsonObject,
          scope: permit.scope as Prisma.InputJsonObject,
          subject: user.id,
          delegated_to: permit.delegated_to,
          signature: permit.signature,
          single_use: true,
          status: "issued",
          expires_at: expiresAt,
        },
      });
      await appendSecurityEvent(tx, {
        chainId: approval.entity_id,
        invocationId: approval.id,
        eventType: "human_approval_recorded",
        actorId: user.id,
        payload: { entity_type: approval.entity_type, action: approval.action, approved: true },
      });
      return { approval_id: approval.id, status: "approved", permit_id: permit.permit_id, tool: operation, expires_at: expiresAt, execution_status: "queued" };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json(result, { status: 201 });
  }
  try {
    const proposal = selectedProposal(approval.request_data, decodeURIComponent(option));
    const { permit, expiresAt } = buildPermit(approval.id, proposal, user.id);
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.approvals.updateMany({ where: { id: approval.id, status: "pending", OR: [{ expires_at: null }, { expires_at: { gt: new Date() } }] }, data: { status: "approved", approved_by: user.id, decided_at: new Date(), decision_data: { decision: "approved", option: decodeURIComponent(option), approval_note: typeof data.approval_note === "string" ? data.approval_note.slice(0, 1000) : null, conditions: Array.isArray(data.conditions) ? data.conditions.slice(0, 10) : [], permit_id: permit.permit_id, digest: permit.digest, execution_status: "queued" } as Prisma.InputJsonObject } });
      if (claimed.count !== 1) throw new Error("اتُّخذ قرار آخر أو انتهت صلاحية الطلب.");
      await tx.execution_permits.create({ data: { approval_id: approval.id, permit_id: permit.permit_id, digest: permit.digest, tool: permit.tool, arguments: permit.arguments as Prisma.InputJsonObject, scope: permit.scope as Prisma.InputJsonObject, subject: user.id, delegated_to: permit.delegated_to, signature: permit.signature, single_use: true, status: "issued", expires_at: expiresAt } });

      await appendSecurityEvent(tx, { chainId: approval.entity_id, invocationId: approval.id, eventType: "human_approval_permit_issued", actorId: user.id, payload: { option: decodeURIComponent(option), permit_id: permit.permit_id, digest: permit.digest, expires_at: expiresAt.toISOString() } });
      return { approval_id: approval.id, status: "approved", permit_id: permit.permit_id, digest: permit.digest, tool: permit.tool, expires_at: permit.expires_at, single_use: true, execution_status: "queued" };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const message = error instanceof Prisma.PrismaClientKnownRequestError ? "تعذر إصدار التصريح؛ راجع حالة الطلب." : error instanceof Error ? error.message : "تعذر إصدار التصريح.";
    return NextResponse.json({ error: message }, { status: 409 });
  }
}