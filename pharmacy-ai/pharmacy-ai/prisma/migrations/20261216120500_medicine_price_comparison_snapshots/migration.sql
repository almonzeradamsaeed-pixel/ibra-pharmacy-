CREATE TABLE IF NOT EXISTS "medicine_price_comparisons" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "source_file" VARCHAR(255) NOT NULL,
  "source_sha256" CHAR(64) NOT NULL,
  "recorded_by" UUID NOT NULL,
  "row_counts" JSONB NOT NULL,
  "source_snapshot" JSONB NOT NULL,
  "system_snapshot" JSONB NOT NULL,
  "comparison_result" JSONB NOT NULL,
  "summary" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "medicine_price_comparisons_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_medicine_price_comparisons_created"
  ON "medicine_price_comparisons" ("created_at" DESC);

CREATE INDEX IF NOT EXISTS "idx_medicine_price_comparisons_user_created"
  ON "medicine_price_comparisons" ("recorded_by", "created_at" DESC);
