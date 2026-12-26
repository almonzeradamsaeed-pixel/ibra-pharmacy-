-- فئات الأدوية. ترحيل إضافي فقط: جدول جديد دون حذف أو تعديل أي بيانات أو أعمدة موجودة.
-- medicines.category يبقى نصًا كما هو.
CREATE TABLE "medicine_categories" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "name" VARCHAR(100) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by" UUID,
  "created_at" TIMESTAMPTZ(6) DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) DEFAULT now(),
  CONSTRAINT "medicine_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "medicine_categories_name_key" ON "medicine_categories" ("name");
