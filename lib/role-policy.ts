export type SystemRole = "employee" | "pharmacist" | "branch_manager" | "system_admin";

export type PharmacyAction =
  | "sale.create"
  | "expense.create"
  | "medicine.view"
  | "medicine.edit"
  | "purchase.create"
  | "purchase.approve"
  | "receipt.confirm"
  | "receipt.correct"
  | "inventory.adjust"
  | "shift.open"
  | "shift.handoff"
  | "shift.accept"
  | "return.request"
  | "return.review"
  | "return.execute"
  | "team.manage"
  | "report.view"
  | "system.manage"
  | "payment.manage"
  | "transfer.create";

const ROLE_ALIASES: Record<string, SystemRole> = {
  employee: "employee",
  cashier: "employee",
  pharmacist: "pharmacist",
  branch_manager: "branch_manager",
  manager: "branch_manager",
  supervisor: "branch_manager",
  owner: "system_admin",
  admin: "system_admin",
  system_admin: "system_admin",
};

const ROLE_PERMISSIONS: Record<SystemRole, Set<PharmacyAction>> = {
  employee: new Set(["sale.create", "expense.create", "medicine.view", "shift.handoff", "shift.accept", "return.request", "transfer.create"]),
  pharmacist: new Set(["medicine.view", "medicine.edit", "purchase.create", "inventory.adjust", "receipt.confirm", "return.review", "return.execute"]),
  branch_manager: new Set(["sale.create", "expense.create", "medicine.view", "medicine.edit", "purchase.create", "purchase.approve", "receipt.confirm", "receipt.correct", "inventory.adjust", "shift.open", "shift.handoff", "shift.accept", "return.request", "return.review", "return.execute", "team.manage", "report.view", "transfer.create"]),
  system_admin: new Set(["sale.create", "expense.create", "medicine.view", "medicine.edit", "purchase.create", "purchase.approve", "receipt.confirm", "receipt.correct", "inventory.adjust", "shift.open", "shift.handoff", "shift.accept", "return.request", "return.review", "return.execute", "team.manage", "report.view", "system.manage", "payment.manage", "transfer.create"]),
};

export function normalizeRole(role: string): SystemRole {
  return ROLE_ALIASES[role.trim().toLowerCase()] ?? "employee";
}

export function can(role: string, action: PharmacyAction): boolean {
  return ROLE_PERMISSIONS[normalizeRole(role)].has(action);
}
