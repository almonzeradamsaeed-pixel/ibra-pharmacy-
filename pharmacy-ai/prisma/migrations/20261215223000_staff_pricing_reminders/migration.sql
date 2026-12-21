ALTER TABLE "medicines" ADD COLUMN IF NOT EXISTS "profit_margin" DECIMAL(5,2) DEFAULT 0;
ALTER TABLE "medicines" ADD COLUMN IF NOT EXISTS "manual_price_allowed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "medicines" ADD COLUMN IF NOT EXISTS "reorder_level" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "discount_reason" VARCHAR(500);
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "discount_approval_id" UUID;

CREATE TABLE IF NOT EXISTS "staff_evaluations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "manager_id" UUID NOT NULL,
  "period_start" DATE NOT NULL,
  "period_end" DATE NOT NULL,
  "accuracy_score" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "discipline_score" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "inventory_score" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "sales_score" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "manager_bonus" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "total_score" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "serious_error" BOOLEAN NOT NULL DEFAULT false,
  "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "staff_evaluations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "uq_staff_evaluation_period" UNIQUE ("user_id","period_start","period_end")
);
CREATE INDEX IF NOT EXISTS "idx_staff_evaluation_period" ON "staff_evaluations"("period_start","period_end");

CREATE TABLE IF NOT EXISTS "evaluation_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "evaluation_id" UUID NOT NULL,
  "event_type" VARCHAR(30) NOT NULL,
  "points" DECIMAL(5,2) NOT NULL,
  "reason" TEXT NOT NULL,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "evaluation_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "evaluation_events_evaluation_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "staff_evaluations"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "idx_evaluation_events_evaluation" ON "evaluation_events"("evaluation_id","created_at");

CREATE TABLE IF NOT EXISTS "evaluation_appeals" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "evaluation_id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "manager_decision" TEXT,
  "decided_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "evaluation_appeals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "evaluation_appeals_evaluation_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "staff_evaluations"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX IF NOT EXISTS "idx_evaluation_appeals" ON "evaluation_appeals"("evaluation_id","status");

CREATE TABLE IF NOT EXISTS "medicine_suggestions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "medicine_name" VARCHAR(200) NOT NULL,
  "active_ingredient" VARCHAR(200),
  "suggested_by" UUID NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "target_profit" DECIMAL(12,2),
  "evaluation_days" INTEGER NOT NULL DEFAULT 60,
  "evaluation_end" DATE,
  "approved_by" UUID,
  "approval_id" UUID,
  "result_profit" DECIMAL(12,2),
  "bonus_awarded" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "medicine_suggestions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "idx_medicine_suggestions_status" ON "medicine_suggestions"("status","created_at" DESC);

CREATE TABLE IF NOT EXISTS "outside_shift_sales" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sale_id" UUID NOT NULL,
  "seller_id" UUID NOT NULL,
  "confirmer_id" UUID,
  "branch_id" UUID,
  "shift_id" UUID,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "wholesale" BOOLEAN NOT NULL DEFAULT false,
  "wholesale_profit_share" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "confirmed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "outside_shift_sales_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "uq_outside_shift_sale" UNIQUE ("sale_id")
);
CREATE INDEX IF NOT EXISTS "idx_outside_shift_status" ON "outside_shift_sales"("status","created_at" DESC);

CREATE TABLE IF NOT EXISTS "patient_reminder_consent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "patient_key" VARCHAR(100) NOT NULL,
  "channel" VARCHAR(20) NOT NULL,
  "contact_ref" VARCHAR(200) NOT NULL,
  "consented" BOOLEAN NOT NULL DEFAULT false,
  "consented_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  "next_reminder_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "patient_reminder_consent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "uq_patient_consent_channel" UNIQUE ("patient_key","channel")
);
CREATE INDEX IF NOT EXISTS "idx_patient_reminder_due" ON "patient_reminder_consent"("consented","next_reminder_at");

CREATE TABLE IF NOT EXISTS "backup_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "backup_type" VARCHAR(20) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "location" TEXT,
  "checksum" VARCHAR(128),
  "restore_tested" BOOLEAN NOT NULL DEFAULT false,
  "restored_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "backup_records_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "idx_backup_records_status" ON "backup_records"("status","created_at" DESC);
