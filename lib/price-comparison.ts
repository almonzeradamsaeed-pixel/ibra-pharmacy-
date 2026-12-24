import ExcelJS from "exceljs";

type JsonCell = string | number | boolean | null;
type SourceRow = { row_number: number; cells: JsonCell[] };
type SheetSnapshot = { nonempty_rows: number; rows: SourceRow[] };

export type WorkbookPriceRow = {
  name: string;
  strength_form: string;
  company: string | null;
  purchase_price: number;
  selling_price: number;
  updated_at: string | null;
  matching_key: string | null;
  source_row: number;
};

export type ParsedPriceWorkbook = {
  sourceSnapshot: Record<string, SheetSnapshot>;
  rowCounts: Record<string, number>;
  baselineRows: WorkbookPriceRow[];
  incomingRows: WorkbookPriceRow[];
};

function cellValue(value: unknown): JsonCell {
  if (value == null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "object") return String(value);
  const record = value as Record<string, unknown>;
  if ("result" in record) return cellValue(record.result);
  if (Array.isArray(record.richText)) {
    return record.richText.map((item) => item && typeof item === "object" && "text" in item ? String(item.text) : "").join("");
  }
  if (typeof record.text === "string") return record.text;
  if (typeof record.formula === "string") return `=${record.formula}`;
  return JSON.stringify(value);
}

function isBlank(value: JsonCell) {
  return value == null || (typeof value === "string" && value.trim() === "");
}

function sheetSnapshot(sheet: ExcelJS.Worksheet): SheetSnapshot {
  if (sheet.rowCount > 1000 || sheet.columnCount > 30) throw new Error(`الورقة «${sheet.name}» تتجاوز حدود الحجم المسموحة.`);
  const rows: SourceRow[] = [];
  for (let rowNumber = 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const cells = Array.from({ length: sheet.columnCount }, (_, index) => cellValue(sheet.getRow(rowNumber).getCell(index + 1).value));
    if (cells.some((cell) => !isBlank(cell))) rows.push({ row_number: rowNumber, cells });
  }
  return { nonempty_rows: rows.length, rows };
}

function normalizedHeader(value: JsonCell) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\s_()（）/\\-]/g, "");
}

function column(headers: JsonCell[], aliases: string[]) {
  const expected = new Set(aliases.map(normalizedHeader));
  return headers.findIndex((header) => expected.has(normalizedHeader(header)));
}

function parsePrice(value: JsonCell, label: string, rowNumber: number, allowZero: boolean) {
  const amount = typeof value === "number" ? value : Number(String(value ?? "").replace(/[\s,]/g, ""));
  if (!Number.isFinite(amount) || amount < (allowZero ? 0 : 0.01) || amount > 100_000_000) {
    throw new Error(`سعر ${label} غير صالح في الصف ${rowNumber}.`);
  }
  return amount;
}

function parseDate(value: JsonCell) {
  if (value == null || value === "") return null;
  const date = new Date(typeof value === "boolean" ? String(value) : value);
  return Number.isNaN(date.getTime()) ? String(value).slice(0, 100) : date.toISOString();
}

function parsePriceRows(snapshot: SheetSnapshot, sheetName: string): WorkbookPriceRow[] {
  const headerRow = snapshot.rows.find((row) =>
    row.row_number <= 20 && column(row.cells, ["اسم الدواء", "medicine_name", "drug"]) >= 0);
  if (!headerRow) throw new Error(`تعذر العثور على عناوين الأعمدة في ورقة «${sheetName}».`);
  const headers = headerRow.cells;
  const indexes = {
    name: column(headers, ["اسم الدواء", "medicine_name", "drug"]),
    strengthForm: column(headers, ["التركيز / الشكل", "التركيز والشكل", "strength_form"]),
    company: column(headers, ["الشركة", "company", "manufacturer"]),
    purchase: column(headers, ["سعر الشراء", "purchase_price", "cost_price"]),
    selling: column(headers, ["سعر البيع", "selling_price", "sale_price"]),
    updated: column(headers, ["تاريخ التحديث", "updated_at", "date"]),
    key: column(headers, ["مفتاح المطابقة (تلقائي)", "matching_key", "match_key"]),
  };
  if (indexes.name < 0 || indexes.strengthForm < 0 || indexes.purchase < 0 || indexes.selling < 0) {
    throw new Error(`ورقة «${sheetName}» يجب أن تحتوي اسم الدواء والتركيز/الشكل وسعري الشراء والبيع.`);
  }

  const rows: WorkbookPriceRow[] = [];
  for (const row of snapshot.rows) {
    if (row.row_number <= headerRow.row_number || row.cells.every(isBlank)) continue;
    if (rows.length >= 500) throw new Error(`الحد الأقصى في ورقة «${sheetName}» هو 500 دواء.`);
    const name = String(row.cells[indexes.name] ?? "").trim();
    const strengthForm = String(row.cells[indexes.strengthForm] ?? "").trim();
    if (!name && !strengthForm) continue;
    if (!name || !strengthForm) throw new Error(`اسم الدواء أو التركيز/الشكل مفقود في ورقة «${sheetName}»، الصف ${row.row_number}.`);
    rows.push({
      name,
      strength_form: strengthForm,
      company: indexes.company >= 0 ? String(row.cells[indexes.company] ?? "").trim() || null : null,
      purchase_price: parsePrice(row.cells[indexes.purchase], "الشراء", row.row_number, true),
      selling_price: parsePrice(row.cells[indexes.selling], "البيع", row.row_number, false),
      updated_at: indexes.updated >= 0 ? parseDate(row.cells[indexes.updated]) : null,
      matching_key: indexes.key >= 0 ? String(row.cells[indexes.key] ?? "").trim() || null : null,
      source_row: row.row_number,
    });
  }
  return rows;
}

export async function parsePriceWorkbook(buffer: Buffer): Promise<ParsedPriceWorkbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const requiredNames = ["تعليمات", "الأساسي", "الجديد", "المقارنة", "المحذوف"];
  const sourceSnapshot: Record<string, SheetSnapshot> = {};
  let totalNonemptyRows = 0;
  for (const name of requiredNames) {
    const sheet = workbook.getWorksheet(name);
    if (!sheet) throw new Error(`الورقة «${name}» غير موجودة في الملف.`);
    const snapshot = sheetSnapshot(sheet);
    sourceSnapshot[name] = snapshot;
    totalNonemptyRows += snapshot.nonempty_rows;
  }
  if (totalNonemptyRows > 1500) throw new Error("إجمالي صفوف الملف يتجاوز الحد المسموح.");

  const baselineRows = parsePriceRows(sourceSnapshot["الأساسي"], "الأساسي");
  const incomingRows = parsePriceRows(sourceSnapshot["الجديد"], "الجديد");
  if (incomingRows.length === 0) throw new Error("ورقة «الجديد» لا تحتوي أدوية للمقارنة.");
  const rowCounts = {
    تعليمات: sourceSnapshot["تعليمات"].nonempty_rows,
    أساسي: baselineRows.length,
    جديد: incomingRows.length,
    مقارنة: Math.max(0, sourceSnapshot["المقارنة"].nonempty_rows - 1),
    محذوف: Math.max(0, sourceSnapshot["المحذوف"].nonempty_rows - 1),
    إجمالي_الصفوف_غير_الفارغة: totalNonemptyRows,
  };

  return { sourceSnapshot, rowCounts, baselineRows, incomingRows };
}

export function normalizeMedicinePart(value: string) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\s_()（）/\\-]/g, "");
}

export function medicineMatchKey(name: string, strengthForm: string) {
  return `${normalizeMedicinePart(name)}|${normalizeMedicinePart(strengthForm)}`;
}
