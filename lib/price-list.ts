import ExcelJS from "exceljs";

// قراءة قائمة أسعار مورد (CSV أو XLSX) ومطابقتها مع دليل الأدوية. لا تكتب شيئًا.

export const MAX_PRICE_ROWS = 500;

export type PriceRow = { row: number; name: string; price: number | null; currency: string; unit: string };
export type CatalogMedicine = { id: string; name_ar: string; name_en: string | null; strength: string | null; form: string | null; barcode: string | null };

const HEADERS = {
  name: ["medicine", "medicine_name", "drug", "item", "name", "name_ar", "barcode", "اسم الدواء", "اسم الصنف", "الصنف", "الدواء", "الباركود"],
  price: ["unit_price", "price", "السعر", "سعر الوحدة", "سعر"],
  currency: ["currency", "العملة"],
  unit: ["package_unit", "unit", "العبوة", "الوحدة"],
};

/** توحيد الأرقام العربية وأشكال الألف والتاء المربوطة قبل المقارنة. */
export function matchKey(value: string) {
  return toLatinDigits(value.normalize("NFKC").toLocaleLowerCase())
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[\s_()\[\]/\\,-]/g, "");
}

function toLatinDigits(value: string) {
  return value.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660)).replace(/٫/g, ".").replace(/٬/g, ",");
}

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], value = "", quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' && quoted && text[index + 1] === '"') { value += '"'; index += 1; }
    else if (character === '"') quoted = !quoted;
    else if (character === "," && !quoted) { row.push(value); value = ""; }
    else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value); rows.push(row); row = []; value = "";
    } else value += character;
  }
  if (quoted) throw new Error("ملف CSV يحتوي على علامة اقتباس غير مكتملة.");
  row.push(value); rows.push(row);
  return rows;
}

async function readTable(buffer: Buffer, fileName: string) {
  if (fileName.toLocaleLowerCase().endsWith(".csv")) return parseCsv(buffer.toString("utf8").replace(/^\uFEFF/, ""));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("الملف لا يحتوي على أوراق.");
  if (sheet.rowCount > MAX_PRICE_ROWS + 100 || sheet.columnCount > 50) throw new Error(`الحد الأقصى ${MAX_PRICE_ROWS} صف و50 عمودًا.`);
  const rows: string[][] = [];
  for (let r = 1; r <= sheet.rowCount; r += 1) {
    const cells: string[] = [];
    for (let c = 1; c <= sheet.columnCount; c += 1) cells.push(sheet.getRow(r).getCell(c).text ?? "");
    rows.push(cells);
  }
  return rows;
}

export async function readPriceList(buffer: Buffer, fileName: string): Promise<PriceRow[]> {
  const table = await readTable(buffer, fileName);
  const headers = (table[0] ?? []).map((cell) => cell.trim().toLocaleLowerCase());
  const column = (names: string[]) => headers.findIndex((header) => names.includes(header));
  const name = column(HEADERS.name), price = column(HEADERS.price), currency = column(HEADERS.currency), unit = column(HEADERS.unit);
  if (name < 0 || price < 0) throw new Error("يلزم عمود لاسم الدواء (medicine_name) وعمود للسعر (unit_price) في الصف الأول.");

  const rows: PriceRow[] = [];
  table.slice(1).forEach((cells, index) => {
    const medicine = (cells[name] ?? "").trim().slice(0, 200);
    if (!medicine) return;
    const amount = Number(toLatinDigits(cells[price] ?? "").replace(/[\s,]/g, ""));
    const rounded = Math.round(amount * 100) / 100;
    rows.push({
      row: index + 2,
      name: medicine,
      price: Number.isFinite(rounded) && rounded > 0 && rounded <= 100_000_000 ? rounded : null,
      currency: (currency >= 0 ? (cells[currency] ?? "").trim().slice(0, 10) : "") || "SDG",
      unit: unit >= 0 ? (cells[unit] ?? "").trim().slice(0, 100) : "",
    });
  });
  if (rows.length === 0) throw new Error("الملف لا يحتوي على صفوف أدوية.");
  if (rows.length > MAX_PRICE_ROWS) throw new Error(`الحد الأقصى للاستيراد ${MAX_PRICE_ROWS} صف.`);
  return rows;
}

/** مطابقة تامة فقط تُختار تلقائيًا؛ التشابه الجزئي اقتراح يقرره المستخدم. */
export function matchPriceRows(rows: PriceRow[], catalog: CatalogMedicine[]) {
  const exact = new Map<string, Set<string>>();
  const loose: Array<{ id: string; keys: string[] }> = [];
  for (const medicine of catalog) {
    const keys: string[] = [];
    for (const name of [medicine.name_ar, medicine.name_en]) {
      if (!name) continue;
      keys.push(matchKey(name));
      for (const key of [name, `${name} ${medicine.strength ?? ""}`, `${name} ${medicine.strength ?? ""} ${medicine.form ?? ""}`].map(matchKey)) {
        exact.set(key, (exact.get(key) ?? new Set()).add(medicine.id));
      }
    }
    if (medicine.barcode) exact.set(matchKey(medicine.barcode), new Set([medicine.id]));
    loose.push({ id: medicine.id, keys });
  }
  return rows.map((item) => {
    const key = matchKey(item.name);
    const found = [...(exact.get(key) ?? [])];
    if (found.length === 1) return { ...item, status: "matched" as const, medicine_id: found[0], candidates: found };
    if (found.length > 1) return { ...item, status: "ambiguous" as const, medicine_id: "", candidates: found };
    const candidates = key.length < 3 ? [] : loose.filter((entry) => entry.keys.some((name) => name.length >= 3 && (name.includes(key) || key.includes(name)))).slice(0, 5).map((entry) => entry.id);
    return { ...item, status: "not_found" as const, medicine_id: "", candidates };
  });
}
