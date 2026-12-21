ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "request_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "sales_request_key_key" ON "sales"("request_key") WHERE "request_key" IS NOT NULL;

ALTER TABLE "approvals" ADD COLUMN IF NOT EXISTS "request_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "approvals_request_key_key" ON "approvals"("request_key") WHERE "request_key" IS NOT NULL;

ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "request_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "expenses_request_key_key" ON "expenses"("request_key") WHERE "request_key" IS NOT NULL;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "expense_type" VARCHAR(20) NOT NULL DEFAULT 'emergency';
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "payment_method" VARCHAR(20) NOT NULL DEFAULT 'cash';
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "branch_id" UUID;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "shift_id" UUID;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "approval_id" UUID;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) NOT NULL DEFAULT 'pending';

ALTER TABLE "fund_transfers" ADD COLUMN IF NOT EXISTS "request_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "fund_transfers_request_key_key" ON "fund_transfers"("request_key") WHERE "request_key" IS NOT NULL;

ALTER TABLE "shifts" ADD COLUMN IF NOT EXISTS "opening_cash" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "shifts" ADD COLUMN IF NOT EXISTS "expense_limit" DECIMAL(12,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "reorder_settings" (
  "medicine_id" UUID NOT NULL,
  "reorder_level" INTEGER NOT NULL DEFAULT 0,
  "target_stock" INTEGER NOT NULL DEFAULT 0,
  "lead_time_days" INTEGER NOT NULL DEFAULT 7,
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "reorder_settings_pkey" PRIMARY KEY ("medicine_id"),
  CONSTRAINT "reorder_settings_medicine_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "idx_reorder_level" ON "reorder_settings"("reorder_level");

CREATE TABLE IF NOT EXISTS "shortage_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "medicine_id" UUID NOT NULL,
  "medicine_name" VARCHAR(200) NOT NULL,
  "requested_qty" INTEGER NOT NULL DEFAULT 1,
  "reported_by" UUID NOT NULL,
  "branch_id" UUID,
  "status" VARCHAR(20) NOT NULL DEFAULT 'open',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "resolved_at" TIMESTAMPTZ(6),
  CONSTRAINT "shortage_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shortage_requests_medicine_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON UPDATE NO ACTION,
  CONSTRAINT "shortage_requests_reported_by_fkey" FOREIGN KEY ("reported_by") REFERENCES "users"("id") ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "idx_shortage_status" ON "shortage_requests"("status", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_shortage_medicine" ON "shortage_requests"("medicine_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "stock_counts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "medicine_id" UUID NOT NULL,
  "inventory_id" UUID,
  "branch_id" UUID,
  "system_quantity" INTEGER NOT NULL DEFAULT 0,
  "counted_quantity" INTEGER NOT NULL DEFAULT 0,
  "variance" INTEGER NOT NULL DEFAULT 0,
  "reason" TEXT,
  "counted_by" UUID NOT NULL,
  "approval_id" UUID,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "counted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_counts_medicine_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON UPDATE NO ACTION,
  CONSTRAINT "stock_counts_inventory_fkey" FOREIGN KEY ("inventory_id") REFERENCES "inventory"("id") ON UPDATE NO ACTION,
  CONSTRAINT "stock_counts_counted_by_fkey" FOREIGN KEY ("counted_by") REFERENCES "users"("id") ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "idx_stock_counts_status" ON "stock_counts"("status", "counted_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_stock_counts_medicine" ON "stock_counts"("medicine_id", "counted_at" DESC);
