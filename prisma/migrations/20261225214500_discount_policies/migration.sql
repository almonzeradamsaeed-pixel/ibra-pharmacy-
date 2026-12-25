-- سقف خصم الجملة/التجزئة: ترحيل إضافي فقط (جدول جديد)، لا يحذف أو يعدّل أي عمود أو بيانات قائمة.
-- بلا صف: يستمر التطبيق بالسلوك القديم تمامًا (سقف تجزئة 40٪ فقط)، لأن الكود يرجع لنفس القيم كافتراضي.
CREATE TABLE "discount_policies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "retail_discount_cap_percent" DECIMAL(5,2) NOT NULL DEFAULT 40,
  "bulk_min_quantity" INTEGER NOT NULL DEFAULT 50,
  "bulk_discount_cap_percent" DECIMAL(5,2) NOT NULL DEFAULT 55,
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) DEFAULT now(),
  CONSTRAINT "discount_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "discount_policies_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id")
);

CREATE INDEX "idx_discount_policies_updated" ON "discount_policies" ("updated_at" DESC);
