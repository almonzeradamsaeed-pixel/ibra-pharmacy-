-- وحدات بيع الدواء (حبة/شريط/علبة). ترحيل إضافي فقط: إنشاء جدول جديد دون حذف أو تعديل أي بيانات أو أعمدة موجودة.
CREATE TABLE "medicine_units" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "medicine_id" UUID NOT NULL,
  "unit_name" VARCHAR(50) NOT NULL,
  "factor" DECIMAL(12,3) NOT NULL DEFAULT 1,
  "is_base_unit" BOOLEAN NOT NULL DEFAULT false,
  "barcode" VARCHAR(100),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by" UUID,
  "created_at" TIMESTAMPTZ(6) DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) DEFAULT now(),
  CONSTRAINT "medicine_units_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medicine_units_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE CASCADE,
  CONSTRAINT "medicine_units_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id")
);

CREATE UNIQUE INDEX "medicine_units_medicine_id_unit_name_key" ON "medicine_units" ("medicine_id", "unit_name");
CREATE INDEX "idx_medicine_units_medicine" ON "medicine_units" ("medicine_id");
