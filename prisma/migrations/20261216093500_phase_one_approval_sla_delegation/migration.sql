ALTER TABLE "approvals"
  ADD COLUMN IF NOT EXISTS "priority" VARCHAR(30) NOT NULL DEFAULT 'routine',
  ADD COLUMN IF NOT EXISTS "response_due_at" TIMESTAMPTZ(6) DEFAULT (now() + interval '48 hours'),
  ADD COLUMN IF NOT EXISTS "escalated_at" TIMESTAMPTZ(6);

UPDATE "approvals"
SET "response_due_at" = COALESCE("requested_at", now()) + interval '48 hours'
WHERE "response_due_at" IS NULL;

CREATE INDEX IF NOT EXISTS "idx_approvals_escalation"
  ON "approvals" ("status", "response_due_at", "escalated_at");

ALTER TABLE "temporary_delegations"
  ADD COLUMN IF NOT EXISTS "absence_id" UUID;

CREATE INDEX IF NOT EXISTS "idx_delegations_absence"
  ON "temporary_delegations" ("absence_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'temporary_delegations_absence_id_fkey'
  ) THEN
    ALTER TABLE "temporary_delegations"
      ADD CONSTRAINT "temporary_delegations_absence_id_fkey"
      FOREIGN KEY ("absence_id") REFERENCES "manager_absences"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;
END $$;
