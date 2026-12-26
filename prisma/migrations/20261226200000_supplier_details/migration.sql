-- بيانات المورد. ترحيل إضافي فقط: أعمدة جديدة اختيارية دون حذف أو تعديل أي بيانات.
ALTER TABLE "suppliers"
  ADD COLUMN "contact_person" VARCHAR(100),
  ADD COLUMN "tax_number" VARCHAR(50),
  ADD COLUMN "license_number" VARCHAR(50),
  ADD COLUMN "payment_terms" VARCHAR(10),
  ADD COLUMN "credit_days" INTEGER;
