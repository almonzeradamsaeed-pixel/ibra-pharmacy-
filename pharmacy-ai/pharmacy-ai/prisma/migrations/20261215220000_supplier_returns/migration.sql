CREATE TABLE IF NOT EXISTS "supplier_returns" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "supplier_id" UUID NOT NULL,
  "medicine_id" UUID NOT NULL,
  "inventory_id" UUID,
  "purchase_id" UUID,
  "batch_number" VARCHAR(100),
  "quantity" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "return_value" DECIMAL(12,2) NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
  "requested_by" UUID NOT NULL,
  "approved_by" UUID,
  "approval_id" UUID,
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "decided_at" TIMESTAMPTZ(6),
  CONSTRAINT "supplier_returns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supplier_returns_quantity_positive" CHECK ("quantity" > 0),
  CONSTRAINT "supplier_returns_value_nonnegative" CHECK ("return_value" >= 0),
  CONSTRAINT "supplier_returns_supplier_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON UPDATE NO ACTION,
  CONSTRAINT "supplier_returns_medicine_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON UPDATE NO ACTION,
  CONSTRAINT "supplier_returns_inventory_fkey" FOREIGN KEY ("inventory_id") REFERENCES "inventory"("id") ON UPDATE NO ACTION,
  CONSTRAINT "supplier_returns_purchase_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON UPDATE NO ACTION,
  CONSTRAINT "supplier_returns_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "idx_supplier_returns_supplier" ON "supplier_returns"("supplier_id", "status");
CREATE INDEX IF NOT EXISTS "idx_supplier_returns_medicine" ON "supplier_returns"("medicine_id", "status");
CREATE INDEX IF NOT EXISTS "idx_supplier_returns_status" ON "supplier_returns"("status", "requested_at" DESC);
