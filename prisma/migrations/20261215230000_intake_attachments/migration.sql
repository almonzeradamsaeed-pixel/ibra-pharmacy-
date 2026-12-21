CREATE TABLE "intake_attachments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "intake_id" UUID NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "content_type" VARCHAR(100) NOT NULL,
    "file_size" INTEGER NOT NULL,
    "file_data" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intake_attachments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_intake_attachments_record" ON "intake_attachments"("intake_id");

ALTER TABLE "intake_attachments"
ADD CONSTRAINT "intake_attachments_intake_id_fkey"
FOREIGN KEY ("intake_id") REFERENCES "intake_records"("id")
ON DELETE CASCADE ON UPDATE NO ACTION;
