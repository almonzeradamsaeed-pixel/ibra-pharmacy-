import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/current-user";
import { can } from "@/lib/role-policy";
import { isSameOrigin } from "@/lib/request-security";
import { medicineMatchKey, parsePriceWorkbook, type WorkbookPriceRow } from "@/lib/price-comparison";
import { prisma } from "@/lib/prisma";

function priceString(value: { toString(): string } | null) {
  if (value == null) return null;
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed.toFixed(2) : null;
}

function priceStatus(incoming: number, currentValues: Array<string | null>) {
  const values = [...new Set(currentValues.filter((value): value is string => value !== null))];
  if (values.length === 0) return { status: "no_current_price", values };
  if (values.length > 1) return { status: "varied", values };
  return { status: Number(values[0]) === incoming ? "same" : "changed", values };
}

function rowKey(row: WorkbookPriceRow) {
  return medicineMatchKey(row.name, row.strength_form);
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!can(user.role, "medicine.edit")) return NextResponse.json({ error: "عرض مقارنات الأسعار يحتاج صلاحية صيدلي أو مدير." }, { status: 403 });

  try {
    const comparisons = await prisma.medicine_price_comparisons.findMany({
      orderBy: { created_at: "desc" },
      take: 50,
      select: { id: true, source_file: true, source_sha256: true, recorded_by: true, row_counts: true, summary: true, created_at: true },
    });
    return NextResponse.json({ comparisons });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return NextResponse.json({ error: "تحتاج ميزة حفظ المقارنات إلى تطبيق ترحيل قاعدة البيانات." }, { status: 503 });
    }
    return NextResponse.json({ error: "تعذر تحميل سجل مقارنات الأسعار." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "سجل الدخول أولاً." }, { status: 401 });
  if (!isSameOrigin(request)) return NextResponse.json({ error: "مصدر الطلب غير موثوق." }, { status: 403 });
  if (!can(user.role, "medicine.edit")) return NextResponse.json({ error: "رفع مقارنة الأسعار يحتاج صلاحية صيدلي أو مدير." }, { status: 403 });

  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 1 || file.size > 5 * 1024 * 1024 || !file.name.toLocaleLowerCase().endsWith(".xlsx")) {
      return NextResponse.json({ error: "ارفع ملف Excel بصيغة .xlsx لا يتجاوز حجمه 5 ميغابايت." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = await parsePriceWorkbook(buffer);
    const sourceFile = file.name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 255);
    const sourceHash = createHash("sha256").update(buffer).digest("hex");

    const saved = await prisma.$transaction(async (tx) => {
      const catalog = await tx.medicines.findMany({
        take: 10001,
        orderBy: { id: "asc" },
        select: { id: true, name_ar: true, strength: true, form: true, is_active: true },
      });
      if (catalog.length > 10000) throw new Error("يتجاوز دليل الأدوية حد المقارنة الآمن البالغ 10000 سجل.");

      const medicineIds = [...new Set(catalog.map((medicine) => medicine.id))];
      const batches = medicineIds.length
        ? await tx.inventory.findMany({
            where: { medicine_id: { in: medicineIds }, quantity: { gt: 0 } },
            select: { medicine_id: true, batch_number: true, quantity: true, cost_price: true, selling_price: true, expiry_date: true },
          })
        : [];
      const batchesByMedicine = new Map<string, typeof batches>();
      for (const batch of batches) {
        const existing = batchesByMedicine.get(batch.medicine_id) ?? [];
        existing.push(batch);
        batchesByMedicine.set(batch.medicine_id, existing);
      }

      const catalogByKey = new Map<string, typeof catalog>();
      for (const medicine of catalog) {
        const key = medicineMatchKey(medicine.name_ar, `${medicine.strength ?? ""} ${medicine.form ?? ""}`);
        const matches = catalogByKey.get(key) ?? [];
        matches.push(medicine);
        catalogByKey.set(key, matches);
      }

      const duplicateKeys = new Set<string>();
      const seenKeys = new Set<string>();
      for (const row of parsed.incomingRows) {
        const key = rowKey(row);
        if (seenKeys.has(key)) duplicateKeys.add(key);
        seenKeys.add(key);
      }

      const comparisonItems = parsed.incomingRows.map((row) => {
        const key = rowKey(row);
        const matches = catalogByKey.get(key) ?? [];
        if (matches.length !== 1) {
          return {
            incoming: row,
            match_status: matches.length === 0 ? "not_found" : "ambiguous",
            duplicate_in_file: duplicateKeys.has(key),
            system_candidates: matches.map((medicine) => ({ id: medicine.id, name_ar: medicine.name_ar, strength: medicine.strength, form: medicine.form, is_active: medicine.is_active })),
            purchase_price: { incoming: row.purchase_price, status: "not_comparable", current_values: [] as string[] },
            selling_price: { incoming: row.selling_price, status: "not_comparable", current_values: [] as string[] },
          };
        }

        const medicine = matches[0];
        const inventory = batchesByMedicine.get(medicine.id) ?? [];
        const purchase = priceStatus(row.purchase_price, inventory.map((batch) => priceString(batch.cost_price)));
        const selling = priceStatus(row.selling_price, inventory.map((batch) => priceString(batch.selling_price)));
        return {
          incoming: row,
          match_status: medicine.is_active === false ? "inactive" : "matched",
          duplicate_in_file: duplicateKeys.has(key),
          system_medicine: { id: medicine.id, name_ar: medicine.name_ar, strength: medicine.strength, form: medicine.form, is_active: medicine.is_active },
          system_inventory: inventory.map((batch) => ({
            batch_number: batch.batch_number,
            quantity: batch.quantity,
            cost_price: priceString(batch.cost_price),
            selling_price: priceString(batch.selling_price),
            expiry_date: batch.expiry_date?.toISOString() ?? null,
          })),
          purchase_price: { incoming: row.purchase_price, status: purchase.status, current_values: purchase.values },
          selling_price: { incoming: row.selling_price, status: selling.status, current_values: selling.values },
        };
      });

      const summary = {
        baseline_rows: parsed.baselineRows.length,
        incoming_rows: parsed.incomingRows.length,
        matched: comparisonItems.filter((item) => item.match_status === "matched").length,
        inactive: comparisonItems.filter((item) => item.match_status === "inactive").length,
        not_found: comparisonItems.filter((item) => item.match_status === "not_found").length,
        ambiguous: comparisonItems.filter((item) => item.match_status === "ambiguous").length,
        duplicate_rows: comparisonItems.filter((item) => item.duplicate_in_file).length,
        purchase_price_differences: comparisonItems.filter((item) => item.purchase_price.status === "changed" || item.purchase_price.status === "varied").length,
        selling_price_differences: comparisonItems.filter((item) => item.selling_price.status === "changed" || item.selling_price.status === "varied").length,
      };
      const rowCounts = {
        ...parsed.rowCounts,
        database_catalog_rows: catalog.length,
        database_inventory_batches: batches.length,
      };
      const sourceSnapshot = {
        sheets: parsed.sourceSnapshot,
        parsed_rows: { baseline: parsed.baselineRows, incoming: parsed.incomingRows },
      };
      const comparison = await tx.medicine_price_comparisons.create({
        data: {
          source_file: sourceFile,
          source_sha256: sourceHash,
          recorded_by: user.id,
          row_counts: rowCounts as Prisma.InputJsonObject,
          source_snapshot: sourceSnapshot as Prisma.InputJsonObject,
          system_snapshot: { catalog_rows: catalog.length, inventory_batches: batches.length, matched_rows: comparisonItems } as Prisma.InputJsonObject,
          comparison_result: comparisonItems as Prisma.InputJsonArray,
          summary: summary as Prisma.InputJsonObject,
        },
      });
      await tx.audit_log.create({
        data: {
          user_id: user.id,
          action: "medicine_price_comparison.saved",
          table_name: "medicine_price_comparisons",
          record_id: comparison.id,
          new_data: { source_file: sourceFile, source_sha256: sourceHash, row_counts: rowCounts, summary },
        },
      });
      return { comparison, summary, rowCounts, comparisonItems };
    }, { isolationLevel: "RepeatableRead" });

    return NextResponse.json({
      id: saved.comparison.id,
      source_file: saved.comparison.source_file,
      source_sha256: saved.comparison.source_sha256,
      created_at: saved.comparison.created_at,
      summary: saved.summary,
      row_counts: saved.rowCounts,
      comparison_result: saved.comparisonItems,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return NextResponse.json({ error: "ترحيل سجل المقارنات غير مطبق بعد." }, { status: 503 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذرت مقارنة ملف الأسعار وحفظها." }, { status: 400 });
  }
}
