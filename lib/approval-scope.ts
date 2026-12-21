import { prisma } from "@/lib/prisma";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

type ApprovalScopeRecord = {
  action: string;
  entity_type: string;
  entity_id: string;
  request_data: unknown;
};

function key(approval: ApprovalScopeRecord) {
  return `${approval.action}:${approval.entity_id}`;
}

export async function approvalBranchIds(approvals: ApprovalScopeRecord[]) {
  const result = new Map<string, string>();
  const purchaseOrderIds: string[] = [];
  const returnIds: string[] = [];
  const correctionIds: string[] = [];
  const countIds: string[] = [];
  for (const approval of approvals) {
    const payload = record(record(approval.request_data).payload);
    if (typeof payload.branch_id === "string") result.set(key(approval), payload.branch_id);
    else if (approval.action === "purchase_order.create") purchaseOrderIds.push(approval.entity_id);
    else if (approval.action === "customer_return.request" || approval.action === "customer_return.execute") returnIds.push(approval.entity_id);
    else if (approval.action === "receipt.correction" || approval.action === "receipt.correction.execute") correctionIds.push(approval.entity_id);
    else if (approval.action === "inventory.adjust") countIds.push(approval.entity_id);
  }

  const [orders, returns, corrections, counts] = await Promise.all([
    purchaseOrderIds.length ? prisma.purchase_orders.findMany({ where: { id: { in: purchaseOrderIds } }, select: { id: true, branch_id: true } }) : [],
    returnIds.length ? prisma.customer_returns.findMany({ where: { id: { in: returnIds } }, select: { id: true, branch_id: true } }) : [],
    correctionIds.length ? prisma.receipt_corrections.findMany({ where: { id: { in: correctionIds } }, select: { id: true, purchase_order_id: true } }) : [],
    countIds.length ? prisma.stock_counts.findMany({ where: { id: { in: countIds } }, select: { id: true, branch_id: true } }) : [],
  ]);
  for (const order of orders) if (order.branch_id) result.set(`purchase_order.create:${order.id}`, order.branch_id);
  for (const row of returns) if (row.branch_id) {
    result.set(`customer_return.request:${row.id}`, row.branch_id);
    result.set(`customer_return.execute:${row.id}`, row.branch_id);
  }
  for (const row of counts) if (row.branch_id) result.set(`inventory.adjust:${row.id}`, row.branch_id);
  if (corrections.length) {
    const orderIds = [...new Set(corrections.map((row) => row.purchase_order_id))];
    const orderBranches = await prisma.purchase_orders.findMany({ where: { id: { in: orderIds } }, select: { id: true, branch_id: true } });
    const branchByOrder = new Map(orderBranches.map((row) => [row.id, row.branch_id]));
    for (const correction of corrections) {
      const branchId = branchByOrder.get(correction.purchase_order_id);
      if (branchId) {
        result.set(`receipt.correction:${correction.id}`, branchId);
        result.set(`receipt.correction.execute:${correction.id}`, branchId);
      }
    }
  }
  return result;
}

export async function approvalBranchId(approval: ApprovalScopeRecord) {
  return (await approvalBranchIds([approval])).get(key(approval)) ?? null;
}
