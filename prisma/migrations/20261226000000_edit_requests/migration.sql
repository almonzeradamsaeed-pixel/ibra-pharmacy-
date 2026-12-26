-- طلبات التعديل: ترحيل إضافي فقط (جدول جديد)، لا يحذف ولا يعدّل أي عمود أو بيانات قائمة.
CREATE TABLE "edit_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "requested_by" UUID NOT NULL,
  "target_area" VARCHAR(20) NOT NULL CHECK ("target_area" IN ('Users', 'Settings')),
  "description" TEXT NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK ("status" IN ('Pending', 'Approved', 'Rejected', 'Applied')),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "decided_by" UUID,
  "decided_at" TIMESTAMPTZ(6),
  "applied_by" UUID,
  "applied_at" TIMESTAMPTZ(6),
  CONSTRAINT "edit_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "edit_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id"),
  CONSTRAINT "edit_requests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id"),
  CONSTRAINT "edit_requests_applied_by_fkey" FOREIGN KEY ("applied_by") REFERENCES "users"("id")
);

CREATE INDEX "idx_edit_requests_status" ON "edit_requests" ("status", "created_at" DESC);
