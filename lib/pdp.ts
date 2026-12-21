import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { createPermit } from "@/lib/capabilities";
import { appendSecurityEvent } from "@/lib/security-audit";

const ALLOWED = new Set(["medicine.create", "supplier.create", "inventory.add_batch", "supplier_quote.create"]);
export type DecisionProposal = { operation: string; summary: string; payload: Record<string, unknown>; confidence?: number; sourceIntakeId?: string };
export type DecisionOption = { id: string; label: string; operation: string; payload: Record<string, unknown> };

export function validateDecisionProposal(value: DecisionProposal) {
  if (!ALLOWED.has(value.operation)) throw new Error("هذا الإجراء غير مسموح به.");
  if (!value.payload || typeof value.payload !== "object" || Array.isArray(value.payload)) throw new Error("حمولة القرار غير صالحة.");
  const bytes = Buffer.byteLength(JSON.stringify(value.payload), "utf8");
  if (bytes > 32_000) throw new Error("حمولة القرار كبيرة جدًا.");
}

export function validateOptions(options: DecisionOption[]) {
  if (!Array.isArray(options) || options.length < 1 || options.length > 8) throw new Error("خيارات القرار غير صالحة.");
  const seen = new Set<string>();
  for (const option of options) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(option.id) || seen.has(option.id)) throw new Error("معرّف خيار مكرر أو غير صالح.");
    seen.add(option.id);
    if (typeof option.label !== "string" || option.label.trim().length < 1 || option.label.length > 250) throw new Error("عنوان الخيار غير صالح.");
    validateDecisionProposal({ operation: option.operation, summary: option.label, payload: option.payload });
  }
}

export async function createDecisionRequest(tx: Prisma.TransactionClient, input: {
  requestKey: string;
  requestedBy?: string | null;
  proposal: DecisionProposal;
  options?: DecisionOption[];
  packet?: Record<string, unknown>;
}) {
  validateDecisionProposal(input.proposal);
  if (!/^[A-Za-z0-9:_-]{8,120}$/.test(input.requestKey)) throw new Error("مفتاح الطلب غير صالح.");
  const options = input.options ?? [{ id: "approve", label: input.proposal.summary, operation: input.proposal.operation, payload: input.proposal.payload }];
  validateOptions(options);
  const existing = await tx.decision_requests.findUnique({ where: { request_key: input.requestKey }, include: { approval: true } });
  if (existing?.approval) return existing.approval;
  if (existing) throw new Error("طلب القرار السابق لم يكتمل.");
  const entityId = randomUUID();
  const requestData = {
    operation: input.proposal.operation,
    summary: input.proposal.summary.slice(0, 1000),
    payload: input.proposal.payload as Prisma.InputJsonObject,
    confidence: typeof input.proposal.confidence === "number" ? Math.min(1, Math.max(0, input.proposal.confidence)) : 0,
    sourceIntakeId: input.proposal.sourceIntakeId ?? null,
    options: options.map((option) => ({ ...option, payload: option.payload as Prisma.InputJsonObject })),
    packet: input.packet ?? null,
    humanApprovalRequired: true,
    executable: false,
  } as unknown as Prisma.InputJsonObject;
  const approval = await tx.approvals.create({
    data: {
      requested_by: input.requestedBy ?? null,
      entity_type: "ai_proposal",
      entity_id: entityId,
      action: input.proposal.operation,
      status: "pending",
      request_data: requestData,
    },
  });
  await tx.decision_requests.create({
    data: {
      request_key: input.requestKey,
      request_data: requestData,
      approval_id: approval.id,
    },
  });
  await appendSecurityEvent(tx, { chainId: entityId, invocationId: approval.id, eventType: "decision_requested", actorId: input.requestedBy, payload: { action: input.proposal.operation, request_key: input.requestKey, executable: false } });
  return approval;
}

export function selectedProposal(requestData: unknown, optionId: string) {
  if (!requestData || typeof requestData !== "object" || Array.isArray(requestData)) throw new Error("بيانات القرار غير صالحة.");
  const data = requestData as Record<string, unknown>;
  const options = Array.isArray(data.options) ? data.options as Array<Record<string, unknown>> : [];
  const option = options.find((candidate) => candidate.id === optionId) ?? (optionId === "approve" && typeof data.operation === "string" && data.payload && typeof data.payload === "object" ? { id: "approve", label: data.summary ?? "approved", operation: data.operation, payload: data.payload } : undefined);
  if (!option || typeof option.operation !== "string" || !option.payload || typeof option.payload !== "object" || Array.isArray(option.payload)) {
    throw new Error("الخيار غير موجود ضمن الحزمة المعتمدة.");
  }
  const proposal = { operation: option.operation, summary: typeof option.label === "string" ? option.label : "approved", payload: option.payload as Record<string, unknown> };
  validateDecisionProposal(proposal);
  return proposal;
}

export function buildPermit(approvalId: string, proposal: DecisionProposal, approverId: string) {
  validateDecisionProposal(proposal);
  const expiresAt = new Date(Date.now() + 5 * 60_000);
  const args = { operation: proposal.operation, payload: proposal.payload };
  const permit = createPermit({ approval_id: approvalId, tool: proposal.operation, arguments: args, subject: approverId, expires_at: expiresAt });
  return { permit, expiresAt };
}