export type ApprovalPriority = "urgent" | "important" | "important_urgent" | "routine";

const EXECUTABLE_OPERATIONS = new Set([
  "medicine.create",
  "supplier.create",
  "inventory.add_batch",
  "supplier_quote.create",
  "medicine.price_adjust",
  "medicine_suggestion.approve",
  "expense.create",
  "fund_transfer.create",
  "purchase_order.create",
  "customer_return.request",
  "receipt.correction",
  "manager_absence.approve",
  "receipt.correction.execute",
  "customer_return.execute",
  "supplier_return.execute",
  "inventory.adjust",
  "sale.discount",
]);

const RESPONSE_SLA_MS: Record<ApprovalPriority, number> = {
  urgent: 2 * 60 * 60_000,
  important: 24 * 60 * 60_000,
  important_urgent: 30 * 60_000,
  routine: 48 * 60 * 60_000,
};

export function isSupportedApprovalOperation(value: unknown): value is string {
  return typeof value === "string" && EXECUTABLE_OPERATIONS.has(value);
}

export function approvalPriority(value: unknown): ApprovalPriority {
  return value === "urgent" || value === "important" || value === "important_urgent" || value === "routine"
    ? value
    : "routine";
}

export function responseDeadline(priority: ApprovalPriority, now = new Date()) {
  return new Date(now.getTime() + RESPONSE_SLA_MS[priority]);
}
