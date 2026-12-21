import { prisma } from "@/lib/prisma";
import type { PharmacyAction } from "@/lib/role-policy";

const DELEGATABLE: Partial<Record<PharmacyAction, string>> = {
  "medicine.edit": "medicine.edit",
  "purchase.create": "purchase.create",
};

export async function activeDelegationFor(userId: string, branchId: string, action: PharmacyAction) {
  const operation = DELEGATABLE[action];
  if (!operation) return null;
  const now = new Date();
  const rows = await prisma.temporary_delegations.findMany({
    where: {
      delegate_id: userId,
      branch_id: branchId,
      status: "active",
      starts_at: { lte: now },
      ends_at: { gt: now },
      absence: {
        is: {
          status: "approved",
          starts_at: { lte: now },
          OR: [{ ends_at: null }, { ends_at: { gt: now } }],
        },
      },
    },
    orderBy: { ends_at: "asc" },
  });
  return rows.find((row) => {
    const scope = row.scope && typeof row.scope === "object" && !Array.isArray(row.scope)
      ? row.scope as Record<string, unknown>
      : {};
    return Array.isArray(scope.operations) && scope.operations.includes(operation);
  }) ?? null;
}
