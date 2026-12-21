import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function escalateOverdueApprovals(now = new Date()) {
  const overdue = await prisma.approvals.findMany({
    where: { status: "pending", escalated_at: null, response_due_at: { lte: now } },
    select: { id: true, entity_id: true, entity_type: true, action: true, priority: true, requested_at: true, response_due_at: true },
    orderBy: { response_due_at: "asc" },
    take: 200,
  });

  let escalated = 0;
  for (const approval of overdue) {
    const changed = await prisma.$transaction(async (tx) => {
      const claim = await tx.approvals.updateMany({
        where: { id: approval.id, status: "pending", escalated_at: null, response_due_at: { lte: now } },
        data: { escalated_at: now },
      });
      if (claim.count !== 1) return false;
      await tx.audit_log.create({
        data: {
          action: "approval.escalated",
          table_name: "approvals",
          record_id: approval.id,
          old_data: { priority: approval.priority, response_due_at: approval.response_due_at?.toISOString() ?? null },
          new_data: {
            entity_type: approval.entity_type,
            action: approval.action,
            entity_id: approval.entity_id,
            escalated_at: now.toISOString(),
          } as Prisma.InputJsonObject,
        },
      });
      return true;
    }, { isolationLevel: "Serializable" });
    if (changed) escalated += 1;
  }
  return { scanned: overdue.length, escalated };
}
