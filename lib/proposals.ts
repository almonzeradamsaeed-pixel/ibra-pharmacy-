import type { Prisma } from "@prisma/client";

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("الاقتراح ليس بصيغة صالحة.");
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, max = 200) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new Error(`حقل ${label} غير صالح.`);
  }
  return value.trim();
}

function optionalText(value: unknown, max = 200): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > max) throw new Error("قيمة نصية غير صالحة.");
  return value.trim();
}

function positiveInteger(value: unknown, label: string) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > 1_000_000) {
    throw new Error(`قيمة ${label} يجب أن تكون عددًا صحيحًا موجبًا.`);
  }
  return number;
}

function positiveMoney(value: unknown, label: string) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 100_000_000) {
    throw new Error(`قيمة ${label} غير صالحة.`);
  }
  return number.toFixed(2);
}

function dateOrNull(value: unknown) {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new Error("التاريخ غير صالح.");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("التاريخ غير صالح.");
  return date;
}

export async function applyApprovedProposal(
  tx: Prisma.TransactionClient,
  approval: { entity_id: string; request_data: Prisma.JsonValue | null },
) {
  const request = asRecord(approval.request_data);
  const payload = asRecord(request.payload);
  const operation = request.operation;

  if (operation === "medicine.create") {
    const supplierId = optionalText(payload.default_supplier_id, 36);
    if (supplierId) {
      const supplier = await tx.suppliers.findUnique({ where: { id: supplierId } });
      if (!supplier) throw new Error("المورد المقترح غير موجود.");
    }
    const medicine = await tx.medicines.create({
      data: {
        id: approval.entity_id,
        name_ar: text(payload.name_ar, "اسم الدواء بالعربية"),
        name_en: optionalText(payload.name_en),
        active_ingredient: optionalText(payload.active_ingredient),
        barcode: optionalText(payload.barcode, 100),
        category: optionalText(payload.category, 100),
        form: optionalText(payload.form, 50),
        strength: optionalText(payload.strength, 50),
        default_supplier_id: supplierId,
      },
    });
    return { entity: "medicines", id: medicine.id };
  }

  if (operation === "supplier.create") {
    const supplier = await tx.suppliers.create({
      data: {
        id: approval.entity_id,
        name: text(payload.name, "اسم المورد", 150),
        phone: optionalText(payload.phone, 30),
        email: optionalText(payload.email, 100),
        address: optionalText(payload.address, 1000),
        notes: optionalText(payload.notes, 2000),
      },
    });
    return { entity: "suppliers", id: supplier.id };
  }

  if (operation === "inventory.add_batch") {
    const medicineId = text(payload.medicine_id, "الدواء", 36);
    const medicine = await tx.medicines.findUnique({ where: { id: medicineId } });
    if (!medicine || medicine.is_active === false) throw new Error("الدواء غير موجود أو غير نشط.");
    const batchNumber = text(payload.batch_number, "رقم التشغيلة", 100);
    const expiryDate = dateOrNull(payload.expiry_date);
    const duplicate = await tx.inventory.findFirst({
      where: { medicine_id: medicineId, batch_number: batchNumber, expiry_date: expiryDate },
      select: { id: true },
    });
    if (duplicate) throw new Error("هذه التشغيلة مسجلة مسبقًا؛ راجع المخزون يدويًا.");

    const inventory = await tx.inventory.create({
      data: {
        id: approval.entity_id,
        medicine_id: medicineId,
        batch_number: batchNumber,
        quantity: positiveInteger(payload.quantity, "الكمية"),
        selling_price: positiveMoney(payload.selling_price, "سعر البيع"),
        cost_price: payload.cost_price == null || payload.cost_price === ""
          ? null
          : positiveMoney(payload.cost_price, "سعر التكلفة"),
        expiry_date: expiryDate,
        location: optionalText(payload.location, 100),
        last_updated: new Date(),
      },
    });
    return { entity: "inventory", id: inventory.id };
  }

  if (operation === "supplier_quote.create") {
    const medicineId = text(payload.medicine_id, "الدواء", 36);
    const supplierId = text(payload.supplier_id, "المورد", 36);
    const [medicine, supplier] = await Promise.all([
      tx.medicines.findUnique({ where: { id: medicineId }, select: { id: true } }),
      tx.suppliers.findUnique({ where: { id: supplierId }, select: { id: true } }),
    ]);
    if (!medicine || !supplier) throw new Error("الدواء أو المورد غير موجود.");

    const quote = await tx.supplier_quotes.create({
      data: {
        id: approval.entity_id,
        medicine_id: medicineId,
        supplier_id: supplierId,
        unit_price: positiveMoney(payload.unit_price, "سعر العرض"),
        currency: optionalText(payload.currency, 10) ?? "SDG",
        package_unit: optionalText(payload.package_unit, 100),
        package_quantity: payload.package_quantity == null || payload.package_quantity === ""
          ? null
          : positiveMoney(payload.package_quantity, "كمية العبوة"),
        valid_until: dateOrNull(payload.valid_until),
        notes: optionalText(payload.notes, 2000),
      },
    });
    return { entity: "supplier_quotes", id: quote.id };
  }

  throw new Error("هذا النوع من التغييرات غير مسموح به عبر موافقات AI.");
}
