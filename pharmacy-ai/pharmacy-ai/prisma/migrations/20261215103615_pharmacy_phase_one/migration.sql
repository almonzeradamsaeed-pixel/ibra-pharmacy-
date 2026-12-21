ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "branch_id" UUID;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "shift_id" UUID;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "branch_id" UUID;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "receipt_confirmed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "receipt_confirmed_by" UUID;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "receipt_confirmed_at" TIMESTAMPTZ(6);
CREATE TABLE IF NOT EXISTS "shifts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "responsible_user_id" UUID NOT NULL,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6),
  "status" VARCHAR(20) NOT NULL DEFAULT 'open',
  "opening_cash" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "expense_limit" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "expected_cash" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "counted_cash" DECIMAL(12,2),
  "variance" DECIMAL(12,2),
  "notes" TEXT,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "shifts" ADD COLUMN IF NOT EXISTS "opening_cash" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "shifts" ADD COLUMN IF NOT EXISTS "expense_limit" DECIMAL(12,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "shift_handoffs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "shift_id" UUID NOT NULL,
  "handing_user_id" UUID NOT NULL,
  "receiving_user_id" UUID NOT NULL,
  "handed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "accepted_at" TIMESTAMPTZ(6),
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "expected_cash" DECIMAL(12,2) NOT NULL,
  "counted_cash" DECIMAL(12,2),
  "variance" DECIMAL(12,2),
  "handoff_notes" TEXT,
  "receiver_notes" TEXT,
  CONSTRAINT "shift_handoffs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "uq_shift_handoff_parties" UNIQUE ("shift_id", "handing_user_id", "receiving_user_id")
);

CREATE TABLE IF NOT EXISTS "manager_absences" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "role_at_start" VARCHAR(30) NOT NULL,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6),
  "status" VARCHAR(20) NOT NULL DEFAULT 'approved',
  "reason" TEXT,
  "approved_by" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "manager_absences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "temporary_delegations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID NOT NULL,
  "absent_user_id" UUID NOT NULL,
  "delegate_id" UUID NOT NULL,
  "scope" JSONB NOT NULL,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'active',
  "created_by" UUID NOT NULL,
  "approved_by" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "reviewed_at" TIMESTAMPTZ(6),
  "review_decision" VARCHAR(30),
  "review_notes" TEXT,
  CONSTRAINT "temporary_delegations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "temporary_actions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "delegation_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "entity_type" VARCHAR(100) NOT NULL,
  "entity_id" UUID NOT NULL,
  "action" VARCHAR(100) NOT NULL,
  "old_data" JSONB,
  "new_data" JSONB NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'pending_review',
  "reviewed_by" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "review_decision" VARCHAR(30),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "temporary_actions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "receipt_corrections" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "purchase_order_id" UUID NOT NULL,
  "purchase_id" UUID,
  "inventory_id" UUID,
  "requested_by" UUID NOT NULL,
  "approved_by" UUID,
  "executed_by" UUID,
  "approval_id" UUID,
  "reason" TEXT NOT NULL,
  "old_data" JSONB NOT NULL,
  "new_data" JSONB NOT NULL,
  "inventory_effect" JSONB,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "decided_at" TIMESTAMPTZ(6),
  "executed_at" TIMESTAMPTZ(6),
  CONSTRAINT "receipt_corrections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "customer_returns" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sale_id" UUID NOT NULL,
  "sale_item_id" UUID NOT NULL,
  "medicine_id" UUID NOT NULL,
  "branch_id" UUID,
  "requested_by" UUID NOT NULL,
  "reviewed_by" UUID,
  "approved_by" UUID,
  "quantity" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "product_condition" VARCHAR(30) NOT NULL DEFAULT 'unknown',
  "disposition" VARCHAR(30),
  "refund_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "refund_method" VARCHAR(20),
  "refund_reference" VARCHAR(150),
  "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
  "approval_id" UUID,
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "decided_at" TIMESTAMPTZ(6),
  "executed_at" TIMESTAMPTZ(6),
  CONSTRAINT "customer_returns_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_shifts_branch_status" ON "shifts" ("branch_id", "status", "starts_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_shifts_responsible" ON "shifts" ("responsible_user_id", "status");
CREATE INDEX IF NOT EXISTS "idx_shift_handoff_receiver" ON "shift_handoffs" ("receiving_user_id", "status");
CREATE INDEX IF NOT EXISTS "idx_shift_handoff_shift" ON "shift_handoffs" ("shift_id", "status");
CREATE INDEX IF NOT EXISTS "idx_manager_absences_active" ON "manager_absences" ("branch_id", "status", "starts_at");
CREATE INDEX IF NOT EXISTS "idx_manager_absences_user" ON "manager_absences" ("user_id", "starts_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_delegations_active" ON "temporary_delegations" ("branch_id", "status", "starts_at");
CREATE INDEX IF NOT EXISTS "idx_delegations_delegate" ON "temporary_delegations" ("delegate_id", "status", "ends_at");
CREATE INDEX IF NOT EXISTS "idx_temporary_actions_delegation" ON "temporary_actions" ("delegation_id", "status");
CREATE INDEX IF NOT EXISTS "idx_temporary_actions_entity" ON "temporary_actions" ("entity_type", "entity_id");
CREATE INDEX IF NOT EXISTS "idx_receipt_corrections_order" ON "receipt_corrections" ("purchase_order_id", "status");
CREATE INDEX IF NOT EXISTS "idx_receipt_corrections_approval" ON "receipt_corrections" ("approval_id");
CREATE INDEX IF NOT EXISTS "idx_customer_returns_sale" ON "customer_returns" ("sale_id", "status");
CREATE INDEX IF NOT EXISTS "idx_customer_returns_medicine" ON "customer_returns" ("medicine_id", "status");
CREATE INDEX IF NOT EXISTS "idx_customer_returns_approval" ON "customer_returns" ("approval_id");
