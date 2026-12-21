ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "request_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "sales_request_key_key" ON "sales"("request_key") WHERE "request_key" IS NOT NULL;

ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "request_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "expenses_request_key_key" ON "expenses"("request_key") WHERE "request_key" IS NOT NULL;

ALTER TABLE "fund_transfers" ADD COLUMN IF NOT EXISTS "request_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "fund_transfers_request_key_key" ON "fund_transfers"("request_key") WHERE "request_key" IS NOT NULL;

ALTER TABLE "shifts" ADD COLUMN IF NOT EXISTS "opening_cash" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "shifts" ADD COLUMN IF NOT EXISTS "expense_limit" DECIMAL(12,2) NOT NULL DEFAULT 0;

ALTER TABLE "approvals" ADD COLUMN IF NOT EXISTS "request_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "approvals_request_key_key" ON "approvals"("request_key") WHERE "request_key" IS NOT NULL;
