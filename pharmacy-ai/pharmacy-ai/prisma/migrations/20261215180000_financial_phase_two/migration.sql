CREATE TABLE IF NOT EXISTS "payment_methods" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "code" VARCHAR(30) NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "operation_reference" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_methods_code_key" ON "payment_methods"("code");
CREATE INDEX IF NOT EXISTS "idx_payment_methods_active" ON "payment_methods"("is_active", "sort_order");

INSERT INTO "payment_methods" ("code", "name", "operation_reference", "sort_order")
VALUES
  ('cash', 'نقدي', false, 1),
  ('card', 'بطاقة', true, 2),
  ('bankak', 'بنكك', true, 3),
  ('ocash', 'أوكاش', true, 4),
  ('fawry', 'فوري', true, 5),
  ('transfer', 'تحويل', true, 6)
ON CONFLICT ("code") DO NOTHING;

ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "payment_split" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "sale_payments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sale_id" UUID NOT NULL,
  "payment_method_id" UUID NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "operation_reference" VARCHAR(150),
  "recorded_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "sale_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sale_payments_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "sale_payments_sale_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "sale_payments_method_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON UPDATE NO ACTION,
  CONSTRAINT "sale_payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON UPDATE NO ACTION
);

CREATE INDEX IF NOT EXISTS "idx_sale_payments_sale" ON "sale_payments"("sale_id");
CREATE INDEX IF NOT EXISTS "idx_sale_payments_method" ON "sale_payments"("payment_method_id");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_sale_payment_operation" ON "sale_payments"("payment_method_id", "operation_reference")
WHERE "operation_reference" IS NOT NULL AND BTRIM("operation_reference") <> '';

CREATE TABLE IF NOT EXISTS "fund_transfers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "branch_id" UUID,
  "shift_id" UUID,
  "source_method_id" UUID NOT NULL,
  "destination_method_id" UUID NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "commission" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "operation_reference" VARCHAR(150),
  "executed_by" UUID NOT NULL,
  "approval_id" UUID,
  "status" VARCHAR(20) NOT NULL DEFAULT 'approved',
  "transferred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "fund_transfers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fund_transfers_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "fund_transfers_commission_nonneg" CHECK ("commission" >= 0),
  CONSTRAINT "fund_transfers_source_fkey" FOREIGN KEY ("source_method_id") REFERENCES "payment_methods"("id") ON UPDATE NO ACTION,
  CONSTRAINT "fund_transfers_destination_fkey" FOREIGN KEY ("destination_method_id") REFERENCES "payment_methods"("id") ON UPDATE NO ACTION,
  CONSTRAINT "fund_transfers_executed_by_fkey" FOREIGN KEY ("executed_by") REFERENCES "users"("id") ON UPDATE NO ACTION
);

CREATE INDEX IF NOT EXISTS "idx_fund_transfers_time" ON "fund_transfers"("transferred_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_fund_transfers_status" ON "fund_transfers"("status");
CREATE INDEX IF NOT EXISTS "idx_fund_transfers_source" ON "fund_transfers"("source_method_id", "transferred_at" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_fund_transfer_operation" ON "fund_transfers"("destination_method_id", "operation_reference")
WHERE "operation_reference" IS NOT NULL AND BTRIM("operation_reference") <> '';

ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "expense_type" VARCHAR(20) NOT NULL DEFAULT 'emergency';
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "payment_method" VARCHAR(20) NOT NULL DEFAULT 'cash';
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "branch_id" UUID;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "shift_id" UUID;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "approval_id" UUID;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) NOT NULL DEFAULT 'pending';
