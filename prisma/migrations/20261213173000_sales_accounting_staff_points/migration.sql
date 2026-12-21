CREATE TABLE "sales" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "receipt_number" VARCHAR(40) NOT NULL,
  "sold_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "cashier_id" UUID NOT NULL,
  "subtotal" DECIMAL(12,2) NOT NULL,
  "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(12,2) NOT NULL,
  "payment_method" VARCHAR(20) NOT NULL DEFAULT 'cash',
  "status" VARCHAR(20) NOT NULL DEFAULT 'completed',
  CONSTRAINT "sales_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_subtotal_nonneg" CHECK ("subtotal" >= 0),
  CONSTRAINT "sales_discount_nonneg" CHECK ("discount" >= 0),
  CONSTRAINT "sales_total_nonneg" CHECK ("total" >= 0),
  CONSTRAINT "sales_discount_le_subtotal" CHECK ("discount" <= "subtotal"),
  CONSTRAINT "sales_payment_method_check" CHECK ("payment_method" IN ('cash','card','transfer','bankak','ocash','fawry')),
  CONSTRAINT "sales_status_check" CHECK ("status" IN ('completed','void','refunded'))
);
CREATE UNIQUE INDEX "sales_receipt_number_key" ON "sales"("receipt_number");
CREATE INDEX "idx_sales_sold_at" ON "sales"("sold_at" DESC);
ALTER TABLE "sales" ADD CONSTRAINT "sales_cashier_id_fkey" FOREIGN KEY ("cashier_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE "sale_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sale_id" UUID NOT NULL,
  "medicine_id" UUID NOT NULL,
  "inventory_id" UUID NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price" DECIMAL(12,2) NOT NULL,
  "unit_cost" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(12,2) NOT NULL,
  CONSTRAINT "sale_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sale_items_quantity_positive" CHECK ("quantity" > 0),
  CONSTRAINT "sale_items_unit_price_nonneg" CHECK ("unit_price" >= 0),
  CONSTRAINT "sale_items_unit_cost_nonneg" CHECK ("unit_cost" >= 0),
  CONSTRAINT "sale_items_line_total_nonneg" CHECK ("line_total" >= 0)
);
CREATE INDEX "idx_sale_items_sale" ON "sale_items"("sale_id");
CREATE INDEX "idx_sale_items_medicine" ON "sale_items"("medicine_id");
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "medicines"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_inventory_id_fkey" FOREIGN KEY ("inventory_id") REFERENCES "inventory"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE "expenses" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "category" VARCHAR(100) NOT NULL,
  "description" VARCHAR(500),
  "amount" DECIMAL(12,2) NOT NULL,
  "spent_at" DATE NOT NULL DEFAULT CURRENT_DATE,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "expenses_amount_positive" CHECK ("amount" > 0)
);
CREATE INDEX "idx_expenses_spent_at" ON "expenses"("spent_at" DESC);
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE "staff_points" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "awarded_by" UUID NOT NULL,
  "points" INTEGER NOT NULL,
  "reason" VARCHAR(300) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_points_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_points_points_range" CHECK ("points" BETWEEN 1 AND 5000)
);
CREATE INDEX "idx_staff_points_user_date" ON "staff_points"("user_id","created_at" DESC);
ALTER TABLE "staff_points" ADD CONSTRAINT "staff_points_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "staff_points" ADD CONSTRAINT "staff_points_awarded_by_fkey" FOREIGN KEY ("awarded_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
