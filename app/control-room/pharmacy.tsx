"use client";

import { useCallback, useEffect, useState } from "react";
import UsersAdmin from "./users-admin";
import ReportDetails, { type ReportCard, type ReportPurchase } from "./report-details";
import CategoriesDialog, { type Category } from "./categories";
import { api, dateLabel, Empty, Notice, statusLabel } from "./shared";

type Medicine = { id: string; name_ar: string; name_en: string | null; active_ingredient: string | null; barcode: string | null; category: string | null; form: string | null; strength: string | null; medicine_units?: Array<{ id: string; unit_name: string; factor: string; is_base_unit: boolean }>; suppliers?: { id: string; name: string } | null };
type Supplier = { id: string; name: string; phone: string | null; email: string | null; _count?: { medicines: number; purchase_orders: number; supplier_quotes: number } };
type Quote = { id: string; medicine_id: string; supplier_id: string; unit_price: string; currency: string | null; package_unit: string | null; valid_until: string | null; quoted_at: string | null; medicines: { id: string; name_ar: string; strength?: string | null }; suppliers: { id: string; name: string } };
type Batch = { id: string; batch_number: string | null; quantity: number; selling_price: string; cost_price: string | null; expiry_date: string | null; location: string | null; medicines: { id: string; name_ar: string; name_en: string | null; barcode: string | null } };
type PurchaseOrder = { id: string; order_number: string; status: string; total_amount: string | null; expected_date: string | null; suppliers: { name: string }; purchase_order_items: Array<{ id: string; quantity: number; unit_cost: string; medicines: { id: string; name_ar: string } }> };
type TeamData = { users: Array<{ id: string; username: string; full_name: string; role: string; is_active: boolean | null; last_login: string | null }>; branches: Array<{ id: string; name: string; address: string | null; is_active: boolean | null; _count: { user_branches: number } }>; roles: Array<{ id: string; name: string; description: string | null }>; currentUserId?: string; canManageUsers?: boolean };
type Report = { purchases: ReportPurchase[] | null; summary: { activeMedicines: number; stockUnits: number; batchCount: number; expiringWithin30Days: number; expiredBatchCount: number; lowStockCount: number; lowStockThreshold: number; monthlyPurchaseCount: number; monthlyPurchaseTotal: string; pendingOrders: number; receivedOrders: number }; lowStock: Array<{ id: string; name_ar: string; quantity: number }>; expired: Array<{ id: string; batch_number: string | null; quantity: number; expiry_date: string | null; medicines: { name_ar: string } }>; expiring: Array<{ id: string; batch_number: string | null; quantity: number; expiry_date: string | null; medicines: { name_ar: string } }> };
export type PharmacySection = "medicines" | "inventory" | "alerts" | "prices" | "suppliers" | "orders" | "team" | "reports" | "requests";
type QuoteImport = { medicine_id: string; medicine_name: string; unit_price: number; currency: string; package_unit: string };
type PurchaseImport = { medicine_id: string; medicine_name: string; quantity: number };
type PriceComparisonSummary = { baseline_rows: number; incoming_rows: number; matched: number; inactive: number; not_found: number; ambiguous: number; duplicate_rows: number; purchase_price_differences: number; selling_price_differences: number };
type PriceComparisonItem = {
  incoming: { name: string; strength_form: string; purchase_price: number; selling_price: number; source_row: number };
  match_status: string;
  duplicate_in_file: boolean;
  system_medicine?: { id: string; name_ar: string; strength: string | null; form: string | null; is_active: boolean | null };
  system_candidates?: Array<{ id: string; name_ar: string; strength: string | null; form: string | null; is_active: boolean | null }>;
  system_inventory?: Array<{ batch_number: string | null; quantity: number; cost_price: string | null; selling_price: string | null; expiry_date: string | null }>;
  purchase_price: { incoming: number; status: string; current_values: string[] };
  selling_price: { incoming: number; status: string; current_values: string[] };
};
type PriceComparisonListItem = { id: string; source_file: string; source_sha256: string; recorded_by: string; row_counts: Record<string, number>; summary: PriceComparisonSummary; created_at: string };
type PriceComparisonDetail = PriceComparisonListItem & { source_snapshot: unknown; system_snapshot: unknown; comparison_result: PriceComparisonItem[] };

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' && quoted && text[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(value.trim());
      value = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value.trim());
      if (row.some((cell) => cell)) rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }
  row.push(value.trim());
  if (row.some((cell) => cell)) rows.push(row);
  if (quoted) throw new Error("ملف CSV يحتوي على علامة اقتباس غير مكتملة.");
  return rows;
}

function columnIndex(headers: string[], names: string[]) {
  return headers.findIndex((header) => names.includes(header.trim().toLocaleLowerCase()));
}

function downloadCsv(name: string, rows: string[][]) {
  const csv = "\uFEFF" + rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function priceComparisonLabel(value: string) {
  const labels: Record<string, string> = {
    matched: "مطابق",
    not_found: "غير موجود في النظام",
    ambiguous: "مطابقة متعددة",
    inactive: "دواء غير نشط",
    same: "مطابق السعر",
    changed: "اختلاف",
    varied: "أسعار دفعات متعددة",
    no_current_price: "لا يوجد سعر حالي",
    not_comparable: "غير قابل للمقارنة",
  };
  return labels[value] ?? value;
}

export default function PharmacyPanel({ onNotice, activeSection = "medicines" }: { onNotice: Notice; activeSection?: PharmacySection }) {
  const section = activeSection;
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [team, setTeam] = useState<TeamData>({ users: [], branches: [], roles: [] });
  const [report, setReport] = useState<Report | null>(null);
  const [canApprove, setCanApprove] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [unitMedicineId, setUnitMedicineId] = useState("");
  const [reportCard, setReportCard] = useState<{ card: ReportCard; title: string } | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [showCategories, setShowCategories] = useState(false);
  const [orderMedicineId, setOrderMedicineId] = useState("");
  const [expandedSupplier, setExpandedSupplier] = useState("");
  const [quoteImport, setQuoteImport] = useState<QuoteImport[]>([]);
  const [quoteFileName, setQuoteFileName] = useState("");
  const [quoteImportError, setQuoteImportError] = useState("");
  const [purchaseImport, setPurchaseImport] = useState<PurchaseImport[]>([]);
  const [purchaseFileName, setPurchaseFileName] = useState("");
  const [purchaseSupplierId, setPurchaseSupplierId] = useState("");
  const [purchaseImportError, setPurchaseImportError] = useState("");
  const [priceComparisons, setPriceComparisons] = useState<PriceComparisonListItem[]>([]);
  const [priceComparisonError, setPriceComparisonError] = useState("");
  const [priceComparisonBusy, setPriceComparisonBusy] = useState(false);
  const [selectedPriceComparison, setSelectedPriceComparison] = useState<PriceComparisonDetail | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [medicineData, supplierData, quoteData, inventoryData, orderData, teamData, reportData, approvalData] = await Promise.all([
        api<{ medicines: Medicine[] }>("/api/medicines"),
        api<{ suppliers: Supplier[] }>("/api/suppliers"),
        api<{ quotes: Quote[] }>("/api/supplier-quotes"),
        api<{ batches: Batch[] }>("/api/inventory"),
        api<{ purchaseOrders: PurchaseOrder[] }>("/api/purchase-orders"),
        api<TeamData>("/api/team"),
        api<Report>("/api/reports"),
        api<{ canApprove: boolean }>("/api/approvals"),
      ]);
      setMedicines(medicineData.medicines);
      setSuppliers(supplierData.suppliers);
      setQuotes(quoteData.quotes);
      setBatches(inventoryData.batches);
      setOrders(orderData.purchaseOrders);
      setTeam(teamData);
      setReport(reportData);
      setCanApprove(approvalData.canApprove);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تحميل بيانات الصيدلية.");
    } finally {
      setLoading(false);
    }
  }, [onNotice]);

  useEffect(() => {
    const timer = setTimeout(() => { void refresh(); }, 0);
    return () => clearTimeout(timer);
  }, [refresh]);

  const loadCategories = useCallback(async () => {
    try {
      const data = await api<{ categories: Category[] }>("/api/categories");
      setCategories(data.categories);
      // إعادة التسمية تغيّر فئة الأدوية المعروضة.
      setCategoryFilter((current) => data.categories.some((category) => category.name === current) ? current : "");
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تحميل الفئات.");
    }
  }, [onNotice]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadCategories(); }, 0);
    return () => clearTimeout(timer);
  }, [loadCategories]);

  const loadPriceComparisons = useCallback(async () => {
    try {
      const data = await api<{ comparisons: PriceComparisonListItem[] }>("/api/price-comparisons");
      setPriceComparisons(data.comparisons);
      setPriceComparisonError("");
    } catch (error) {
      setPriceComparisonError(error instanceof Error ? error.message : "تعذر تحميل سجل المقارنات.");
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void loadPriceComparisons(); }, 0);
    return () => clearTimeout(timer);
  }, [loadPriceComparisons]);

  const comparePriceWorkbook = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("workbook");
    if (!(file instanceof File)) {
      setPriceComparisonError("اختر ملف Excel قبل المقارنة.");
      return;
    }
    const upload = new FormData();
    upload.append("file", file);
    setPriceComparisonBusy(true);
    setPriceComparisonError("");
    try {
      const result = await api<{ id: string }>("/api/price-comparisons", { method: "POST", body: upload });
      form.reset();
      const detail = await api<{ comparison: PriceComparisonDetail }>(`/api/price-comparisons/${result.id}`);
      setSelectedPriceComparison(detail.comparison);
      onNotice("حُفظت لقطة المقارنة كاملة؛ لم تتغير أسعار الأدوية أو المخزون.");
      await loadPriceComparisons();
    } catch (error) {
      setPriceComparisonError(error instanceof Error ? error.message : "تعذرت مقارنة الملف وحفظها.");
    } finally {
      setPriceComparisonBusy(false);
    }
  };

  const openPriceComparison = async (id: string) => {
    try {
      const data = await api<{ comparison: PriceComparisonDetail }>(`/api/price-comparisons/${id}`);
      setSelectedPriceComparison(data.comparison);
    } catch (error) {
      setPriceComparisonError(error instanceof Error ? error.message : "تعذر فتح المقارنة.");
    }
  };

  const downloadPriceComparison = () => {
    if (!selectedPriceComparison) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(selectedPriceComparison, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `price-comparison-${selectedPriceComparison.id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const latestQuotes = quotes.filter((quote, index, list) =>
    list.findIndex((item) => item.medicine_id === quote.medicine_id && item.supplier_id === quote.supplier_id) === index);

  const values = (event: React.FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(event.currentTarget).entries());
  const submit = async (event: React.FormEvent<HTMLFormElement>, path: string, payload: Record<string, unknown>, message: string) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    try {
      await api(path, { method: "POST", body: JSON.stringify(payload) });
      form.reset();
      onNotice(message);
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر حفظ البيانات.");
    } finally {
      setBusy(false);
    }
  };

  const deactivateUnit = async (id: string) => {
    if (!window.confirm("تعطيل وحدة البيع هذه؟")) return;
    try {
      await api("/api/medicine-units", { method: "PATCH", body: JSON.stringify({ id }) });
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تعطيل الوحدة.");
    }
  };

  const matchMedicine = (value: string) => {
    const key = value.trim().toLocaleLowerCase();
    return medicines.find((medicine) => medicine.id === value.trim()) ??
      medicines.find((medicine) => medicine.barcode?.trim().toLocaleLowerCase() === key) ??
      medicines.find((medicine) => medicine.name_ar.trim().toLocaleLowerCase() === key ||
        medicine.name_en?.trim().toLocaleLowerCase() === key);
  };

  const parseQuoteFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setQuoteImport([]);
    setQuoteFileName("");
    setQuoteImportError("");
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setQuoteImportError("الحد الأقصى لحجم ملف الأسعار 2 ميغابايت.");
      return;
    }
    try {
      const rows = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
      if (rows.length < 2) throw new Error("ملف الأسعار فارغ أو لا يحتوي على صفوف بيانات.");
      const headers = rows[0].map((header) => header.trim().toLocaleLowerCase());
      const medicineColumn = columnIndex(headers, ["medicine", "medicine_id", "medicine_name", "drug", "item", "name_ar", "اسم الدواء", "اسم الصنف"]);
      const priceColumn = columnIndex(headers, ["unit_price", "price", "السعر", "سعر الوحدة"]);
      const currencyColumn = columnIndex(headers, ["currency", "العملة"]);
      const unitColumn = columnIndex(headers, ["package_unit", "unit", "العبوة", "الوحدة"]);
      if (medicineColumn < 0 || priceColumn < 0) throw new Error("يلزم عمودان في الملف: medicine_name وunit_price (أو ما يقابلهما بالعربية).");
      if (rows.length - 1 > 500) throw new Error("الحد الأقصى للاستيراد 500 صف.");
      const parsed: QuoteImport[] = [];
      for (let index = 1; index < rows.length; index += 1) {
        const cells = rows[index];
        const medicineName = cells[medicineColumn] ?? "";
        const medicine = matchMedicine(medicineName);
        const price = Number(cells[priceColumn]);
        if (!medicine || !Number.isFinite(price) || price <= 0) throw new Error(`تحقق من الدواء والسعر في الصف ${index + 1}.`);
        parsed.push({
          medicine_id: medicine.id,
          medicine_name: medicine.name_ar,
          unit_price: price,
          currency: currencyColumn >= 0 ? (cells[currencyColumn] || "SDG") : "SDG",
          package_unit: unitColumn >= 0 ? cells[unitColumn] || "" : "",
        });
      }
      setQuoteImport(parsed);
      setQuoteFileName(file.name);
    } catch (error) {
      setQuoteImportError(error instanceof Error ? error.message : "تعذر قراءة ملف الأسعار.");
    } finally {
      event.target.value = "";
    }
  };

  const importQuotes = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const supplierId = String(new FormData(event.currentTarget).get("supplier_id") ?? "");
    if (!supplierId || quoteImport.length === 0) {
      onNotice("اختر المورد وارفع ملفًا صالحًا قبل الاستيراد.");
      return;
    }
    setBusy(true);
    try {
      await api("/api/supplier-quotes", {
        method: "POST",
        body: JSON.stringify({
          source_file: quoteFileName,
          items: quoteImport.map((row) => ({
            medicine_id: row.medicine_id,
            supplier_id: supplierId,
            unit_price: row.unit_price,
            currency: row.currency,
            package_unit: row.package_unit,
          })),
        }),
      });
      setQuoteImport([]);
      setQuoteFileName("");
      onNotice(`تم استيراد ${quoteImport.length} عرضًا بعد مراجعتك.`);
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر استيراد عروض المورد.");
    } finally {
      setBusy(false);
    }
  };

  const parsePurchaseFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setPurchaseImport([]);
    setPurchaseFileName("");
    setPurchaseImportError("");
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setPurchaseImportError("الحد الأقصى لحجم قائمة المشتريات 2 ميغابايت.");
      return;
    }
    try {
      const rows = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
      if (rows.length < 2) throw new Error("قائمة المشتريات فارغة أو لا تحتوي على صفوف بيانات.");
      const headers = rows[0].map((header) => header.trim().toLocaleLowerCase());
      const medicineColumn = columnIndex(headers, ["medicine", "medicine_id", "medicine_name", "drug", "item", "name_ar", "اسم الدواء", "اسم الصنف"]);
      const quantityColumn = columnIndex(headers, ["quantity", "qty", "الكمية", "عدد"]);
      if (medicineColumn < 0 || quantityColumn < 0) throw new Error("يلزم عمودان في الملف: medicine_name وquantity (أو ما يقابلهما بالعربية).");
      if (rows.length - 1 > 100) throw new Error("الحد الأقصى لأمر الشراء الواحد 100 صنف.");
      const parsed: PurchaseImport[] = [];
      for (let index = 1; index < rows.length; index += 1) {
        const medicineName = rows[index][medicineColumn] ?? "";
        const medicine = matchMedicine(medicineName);
        const quantity = Number(rows[index][quantityColumn]);
        if (!medicine || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000) {
          throw new Error(`تحقق من الدواء والكمية في الصف ${index + 1}.`);
        }
        parsed.push({ medicine_id: medicine.id, medicine_name: medicine.name_ar, quantity });
      }
      setPurchaseImport(parsed);
      setPurchaseFileName(file.name);
    } catch (error) {
      setPurchaseImportError(error instanceof Error ? error.message : "تعذر قراءة قائمة المشتريات.");
    } finally {
      event.target.value = "";
    }
  };

  const createImportedPurchase = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!purchaseImport.length || !purchaseSupplierId) {
      onNotice("اختر المورد وارفع قائمة مشتريات صالحة.");
      return;
    }
    const items = purchaseImport.map((row) => {
      const supplierQuote = latestQuotes.find((quote) => quote.medicine_id === row.medicine_id && quote.supplier_id === purchaseSupplierId);
      return supplierQuote && (supplierQuote.currency || "SDG") === "SDG"
        ? { medicine_id: row.medicine_id, quantity: row.quantity, unit_cost: Number(supplierQuote.unit_price) }
        : null;
    });
    if (items.some((item) => item === null)) {
      onNotice("لا يوجد سعر مسجل من المورد المحدد لصنف واحد على الأقل. حدّث قائمة الأسعار أولًا.");
      return;
    }
    const cleanItems = items.filter((item): item is NonNullable<typeof item> => item !== null);
    setBusy(true);
    try {
      await api("/api/purchase-orders", {
        method: "POST",
        body: JSON.stringify({
          supplier_id: purchaseSupplierId,
          expected_date: data.get("expected_date"),
          notes: `استيراد من ${purchaseFileName} — راجع مقارنة الأسعار قبل الاعتماد.`,
          items: cleanItems,
        }),
      });
      setPurchaseImport([]);
      setPurchaseFileName("");
      onNotice("تم إنشاء أمر شراء بانتظار اعتماد المسؤول؛ لم يُعتمد الطلب ولم يتغير المخزون.");
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر إنشاء أمر الشراء.");
    } finally {
      setBusy(false);
    }
  };

  const approveOrder = async (order: PurchaseOrder, status: "approved" | "cancelled") => {
    const label = status === "approved" ? "اعتماد" : "إلغاء";
    if (!window.confirm(label + " أمر الشراء " + order.order_number + "؟")) return;
    setBusy(true);
    try {
      await api("/api/purchase-orders/" + order.id, { method: "PATCH", body: JSON.stringify({ status }) });
      onNotice(status === "approved" ? "اعتمد المسؤول أمر الشراء." : "أُلغي أمر الشراء.");
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تحديث أمر الشراء.");
    } finally {
      setBusy(false);
    }
  };

  const receiveOrder = async (event: React.FormEvent<HTMLFormElement>, order: PurchaseOrder) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const items = order.purchase_order_items.map((item) => ({
      purchase_order_item_id: item.id,
      batch_number: String(data.get("batch_" + item.id) ?? "").trim(),
      expiry_date: String(data.get("expiry_" + item.id) ?? ""),
      selling_price: Number(data.get("price_" + item.id)),
    }));
    if (items.some((item) => !item.batch_number || !Number.isFinite(item.selling_price) || item.selling_price <= 0)) {
      onNotice("أدخل رقم التشغيلة وسعر البيع لكل صنف.");
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ order_number: string }>("/api/purchase-orders/" + order.id + "/receive", {
        method: "POST",
        body: JSON.stringify({ invoice_number: data.get("invoice_number"), items }),
      });
      form.reset();
      onNotice("تم استلام الأمر " + result.order_number + " وإضافة الدفعات للمخزون.");
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر استلام أمر الشراء.");
    } finally {
      setBusy(false);
    }
  };
  return <div className="space-y-5">
    {section === "medicines" && <section className="grid gap-5 xl:grid-cols-[360px_1fr]">
      <form onSubmit={(event) => { const data = values(event); void submit(event, "/api/medicines", data, "أُرسل طلب إضافة الدواء للموافقة."); }} className="h-fit space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
        <h3 className="font-bold text-white">إضافة دواء</h3>
        <input name="name_ar" required maxLength={200} placeholder="الاسم بالعربية" className="field"/>
        <input name="name_en" maxLength={200} placeholder="الاسم بالإنجليزية" className="field"/>
        <input name="active_ingredient" maxLength={200} placeholder="المادة الفعالة" className="field"/>
        <div className="grid grid-cols-2 gap-2"><input name="form" maxLength={50} placeholder="الشكل" className="field"/><input name="strength" maxLength={50} placeholder="التركيز" className="field"/></div>
        <div className="grid grid-cols-2 gap-2"><select name="category" aria-label="الفئة" className="field"><option value="">بدون فئة</option>{categories.filter((category) => category.is_active).map((category) => <option key={category.name} value={category.name}>{category.name}</option>)}</select><input name="barcode" maxLength={100} placeholder="الباركود" className="field"/></div>
        <select name="default_supplier_id" className="field"><option value="">المورد الافتراضي (اختياري)</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>
        <button disabled={busy} className="primary-button">{busy ? "جارٍ الحفظ…" : "حفظ الدواء"}</button>
      </form>
      <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5"><h3 className="font-bold text-white">قائمة الأدوية <span className="text-xs font-normal text-slate-500">({medicines.length})</span></h3><div className="flex flex-wrap gap-2"><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} aria-label="تصفية حسب الفئة" className="field flex-1"><option value="">كل الفئات</option>{categories.map((category) => <option key={category.name} value={category.name}>{category.name}</option>)}</select><button type="button" onClick={() => setShowCategories(true)} className="rounded-lg border border-white/10 px-3 py-2 text-sm">الفئات</button></div>{loading ? <Empty>جارٍ التحميل…</Empty> : medicines.length === 0 ? <Empty>لا توجد أدوية مسجلة.</Empty> : <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="text-xs text-slate-500"><tr><th className="p-3">الدواء</th><th className="p-3">المادة الفعالة</th><th className="p-3">التركيز</th><th className="p-3">الباركود</th><th className="p-3">الفئة</th><th className="p-3">المورد</th></tr></thead><tbody>{medicines.filter((medicine) => !categoryFilter || medicine.category === categoryFilter).map((medicine) => <tr key={medicine.id} className="border-t border-white/[0.07] text-slate-200"><td className="p-3 font-semibold">{medicine.name_ar}<div className="text-xs text-slate-500">{medicine.name_en}</div></td><td className="p-3">{medicine.active_ingredient || "—"}</td><td className="p-3">{medicine.strength || "—"}</td><td className="p-3">{medicine.barcode || "—"}</td><td className="p-3">{medicine.category || "—"}</td><td className="p-3">{medicine.suppliers?.name || "—"}</td></tr>)}</tbody></table></div>}      </div>
      {showCategories && <CategoriesDialog categories={categories} onChange={async () => { await Promise.all([loadCategories(), refresh()]); }} onClose={() => setShowCategories(false)} onNotice={onNotice}/>}
      <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5 xl:col-span-2">
        <div><h3 className="font-bold text-white">وحدات البيع</h3><p className="mt-1 text-xs leading-5 text-slate-400">الوحدة الأساسية هي الوحدة التي يُحسب بها المخزون الحالي لهذا الدواء. راجع ذلك قبل إضافة علبة أو شريط: مثلًا «شريط = 10» تعني أن المخزون معدود بالحبة.</p></div>
        <form onSubmit={(event) => { const raw = values(event); void submit(event, "/api/medicine-units", { medicine_id: unitMedicineId, unit_name: raw.unit_name, factor: Number(raw.factor) }, "حُفظت وحدة البيع."); }} className="grid gap-3 md:grid-cols-4">
          <select required value={unitMedicineId} onChange={(event) => setUnitMedicineId(event.target.value)} className="field"><option value="">اختر الدواء</option>{medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name_ar}</option>)}</select>
          <input name="unit_name" required maxLength={50} placeholder="اسم الوحدة (شريط، علبة)" className="field"/>
          <input name="factor" type="number" min="2" step="1" required placeholder="كم وحدة أساسية بداخلها" className="field"/>
          <button disabled={busy} className="primary-button">إضافة الوحدة</button>
        </form>
        {medicines.find((medicine) => medicine.id === unitMedicineId)?.medicine_units?.map((unit) => <div key={unit.id} className="flex gap-3 border-t border-white/[0.07] py-2 text-sm text-slate-200"><b className="flex-1">{unit.unit_name}</b><span>= {Number(unit.factor)}</span><button type="button" onClick={() => void deactivateUnit(unit.id)} className="text-xs text-rose-300">تعطيل</button></div>)}
      </div>
      <article className="space-y-4 rounded-2xl border border-sky-300/15 bg-white/[0.035] p-5 xl:col-span-2">
        <div><h3 className="font-bold text-white">مقارنة وحفظ سجل الأسعار</h3><p className="mt-1 text-xs leading-5 text-slate-400">ارفع ملف المتابعة بصيغة XLSX. تُحفظ لقطة التبويبات الخمسة، وبيانات قاعدة النظام وقت المقارنة، والنتيجة وأعداد الصفوف. هذه العملية لا تعدّل أسعار الأدوية أو المخزون.</p></div>
        <form onSubmit={(event) => void comparePriceWorkbook(event)} className="flex flex-wrap items-end gap-3">
          <label className="min-w-64 flex-1 text-xs text-slate-400">ملف Ibra Pharmacy Price Tracker<input name="workbook" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required className="field mt-2"/></label>
          <button disabled={priceComparisonBusy} className="primary-button">{priceComparisonBusy ? "جارٍ المقارنة والحفظ…" : "مقارنة وحفظ اللقطة"}</button>
        </form>
        {priceComparisonError && <p role="alert" className="rounded-lg border border-rose-300/20 bg-rose-300/5 p-3 text-sm text-rose-200">{priceComparisonError}</p>}
        {selectedPriceComparison && <div className="space-y-4 rounded-xl border border-emerald-300/15 p-4">
          <div className="flex flex-wrap items-center gap-3"><h4 className="flex-1 font-semibold text-white">{selectedPriceComparison.source_file} · {dateLabel(selectedPriceComparison.created_at)}</h4><button type="button" onClick={downloadPriceComparison} className="rounded-lg border border-white/10 px-3 py-2 text-xs">تنزيل اللقطة الكاملة JSON</button></div>
          <div className="flex flex-wrap gap-2 text-xs">{Object.entries(selectedPriceComparison.row_counts).map(([name, count]) => <span key={name} className="rounded-full bg-white/5 px-3 py-1.5 text-slate-300">{name.replaceAll("_", " ")}: {count}</span>)}</div>
          <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-5">{[
            ["مطابق", selectedPriceComparison.summary.matched],
            ["غير موجود", selectedPriceComparison.summary.not_found],
            ["ملتبس", selectedPriceComparison.summary.ambiguous],
            ["اختلاف شراء", selectedPriceComparison.summary.purchase_price_differences],
            ["اختلاف بيع", selectedPriceComparison.summary.selling_price_differences],
          ].map(([label, count]) => <div key={String(label)} className="rounded-lg bg-white/[0.035] p-3 text-xs text-slate-400">{label}<b className="mt-1 block text-lg text-white">{count}</b></div>)}</div>
          <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-right text-xs"><thead className="text-slate-500"><tr><th className="p-2">الدواء</th><th className="p-2">الحالة</th><th className="p-2">شراء النظام ← الملف</th><th className="p-2">بيع النظام ← الملف</th><th className="p-2">دفعات النظام</th></tr></thead><tbody>{selectedPriceComparison.comparison_result.map((row, index) => <tr key={`${row.incoming.source_row}-${index}`} className="border-t border-white/[0.07] text-slate-200"><td className="p-2">{row.incoming.name} · {row.incoming.strength_form}</td><td className="p-2">{priceComparisonLabel(row.match_status)}{row.duplicate_in_file ? " · مكرر بالملف" : ""}</td><td className="p-2">{priceComparisonLabel(row.purchase_price.status)} · {row.purchase_price.current_values.join("، ") || "—"} ← {row.purchase_price.incoming}</td><td className="p-2">{priceComparisonLabel(row.selling_price.status)} · {row.selling_price.current_values.join("، ") || "—"} ← {row.selling_price.incoming}</td><td className="p-2">{row.system_inventory?.length ?? 0}</td></tr>)}</tbody></table></div>
        </div>}
        <div className="space-y-2 border-t border-white/[0.07] pt-4">
          <h4 className="text-sm font-semibold text-white">سجل المقارنات المحفوظة</h4>
          {priceComparisons.length === 0 ? <Empty>{priceComparisonError ? "تعذر تحميل السجل." : "لا توجد مقارنات محفوظة بعد."}</Empty> : priceComparisons.map((comparison) => <button key={comparison.id} type="button" onClick={() => void openPriceComparison(comparison.id)} className="flex w-full flex-wrap items-center gap-3 border-t border-white/[0.07] py-3 text-right text-xs hover:bg-white/[0.025]"><b className="min-w-48 flex-1 text-slate-200">{comparison.source_file}</b><span className="text-slate-500">{dateLabel(comparison.created_at)}</span><span className="text-slate-400">{comparison.summary.incoming_rows} صفوف جديدة · {comparison.summary.purchase_price_differences + comparison.summary.selling_price_differences} اختلافات أسعار</span></button>)}
        </div>
      </article>
    </section>}

    {section === "inventory" && <section className="grid gap-5 xl:grid-cols-[360px_1fr]">
      <form onSubmit={(event) => { const data = values(event); void submit(event, "/api/inventory", data, "أُرسل طلب إضافة التشغيلة للموافقة."); }} className="h-fit space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
        <h3 className="font-bold text-white">إضافة تشغيلة</h3>
        <select name="medicine_id" required className="field"><option value="">اختر الدواء</option>{medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name_ar}</option>)}</select>
        <input name="batch_number" required maxLength={100} placeholder="رقم التشغيلة" className="field"/>
        <div className="grid grid-cols-2 gap-2"><input name="quantity" type="number" min="1" required placeholder="الكمية" className="field"/><input name="expiry_date" type="date" className="field"/></div>
        <div className="grid grid-cols-2 gap-2"><input name="cost_price" type="number" min="0" step="0.01" placeholder="سعر التكلفة" className="field"/><input name="selling_price" type="number" min="0.01" step="0.01" required placeholder="سعر البيع" className="field"/></div>
        <input name="location" maxLength={100} placeholder="موقع التخزين" className="field"/>
        <button disabled={busy} className="primary-button">{busy ? "جارٍ الحفظ…" : "إضافة للمخزون"}</button>
      </form>
      <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5"><h3 className="font-bold text-white">دفعات المخزون <span className="text-xs font-normal text-slate-500">({batches.length})</span></h3>{loading ? <Empty>جارٍ التحميل…</Empty> : batches.length === 0 ? <Empty>لا توجد دفعات مخزون.</Empty> : <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="text-xs text-slate-500"><tr><th className="p-3">الدواء</th><th className="p-3">التشغيلة</th><th className="p-3">الكمية</th><th className="p-3">سعر البيع</th><th className="p-3">الصلاحية</th></tr></thead><tbody>{batches.map((batch) => <tr key={batch.id} className="border-t border-white/[0.07] text-slate-200"><td className="p-3 font-semibold">{batch.medicines.name_ar}</td><td className="p-3">{batch.batch_number || "—"}</td><td className="p-3">{batch.quantity}</td><td className="p-3">{batch.selling_price}</td><td className="p-3">{dateLabel(batch.expiry_date)}</td></tr>)}</tbody></table></div>}</div>
    </section>}

    {section === "suppliers" && <section className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-[360px_1fr]">
        <form onSubmit={(event) => { const data = values(event); void submit(event, "/api/suppliers", data, "أُضيف المورد."); }} className="h-fit space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
          <h3 className="font-bold text-white">إضافة مورد</h3>
          <input name="name" required maxLength={150} placeholder="اسم المورد" className="field"/>
          <input name="phone" maxLength={30} placeholder="رقم الهاتف" className="field"/>
          <input name="email" type="email" maxLength={100} placeholder="البريد الإلكتروني" className="field"/>
          <textarea name="address" rows={2} placeholder="العنوان" className="field"/>
          <button disabled={busy} className="primary-button">{busy ? "جارٍ الحفظ…" : "حفظ المورد"}</button>
        </form>
        <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
          <h3 className="mb-2 font-bold text-white">الموردون وقوائم أسعارهم</h3>
          {loading ? <Empty>جارٍ التحميل…</Empty> : suppliers.length === 0 ? <Empty>لا يوجد موردون مسجلون.</Empty> : suppliers.map((supplier) => {
            const supplierQuotes = latestQuotes.filter((quote) => quote.supplier_id === supplier.id);
            const open = expandedSupplier === supplier.id;
            return <article key={supplier.id} className="border-b border-white/[0.07] py-2">
              <button type="button" aria-expanded={open} onClick={() => setExpandedSupplier(open ? "" : supplier.id)} className="flex w-full flex-wrap items-center gap-3 py-2 text-right">
                <span className="min-w-48 flex-1"><b className="block text-white">{supplier.name}</b><span className="mt-1 block text-xs text-slate-500">{supplier.phone || "بلا هاتف"} · {supplier.email || "بلا بريد"}</span></span>
                <span className="text-xs text-slate-400">{supplier._count?.purchase_orders ?? 0} أوامر</span>
                <span className="text-xs text-slate-400">{supplierQuotes.length} عروض أسعار</span>
              </button>
              {open && <div className="space-y-2 pb-3 pr-2">
                <p className="text-xs text-slate-400">بيانات المورد: {supplier.phone || "لا يوجد هاتف"} · {supplier.email || "لا يوجد بريد"}</p>
                {supplierQuotes.length === 0 ? <p className="text-xs text-slate-500">لا توجد قائمة أسعار مسجلة.</p> : supplierQuotes.map((quote) => <div key={quote.id} className="flex flex-wrap gap-2 border-t border-white/[0.06] pt-2 text-xs"><b className="flex-1">{quote.medicines.name_ar}</b><span>{quote.package_unit || "—"}</span><strong>{quote.unit_price} {quote.currency || "SDG"}</strong><span className="text-slate-500">ساري حتى {dateLabel(quote.valid_until)}</span></div>)}
              </div>}
            </article>;
          })}
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <form onSubmit={(event) => { const data = values(event); void submit(event, "/api/supplier-quotes", data, "تم حفظ عرض السعر."); }} className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
          <h3 className="font-bold text-white">إضافة عرض سعر</h3>
          <select name="medicine_id" required className="field"><option value="">اختر الدواء</option>{medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name_ar}</option>)}</select>
          <select name="supplier_id" required className="field"><option value="">اختر المورد</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>
          <input name="unit_price" type="number" min="0.01" step="0.01" required placeholder="سعر الوحدة" className="field"/>
          <div className="grid grid-cols-2 gap-2"><select name="currency" defaultValue="SDG" className="field"><option value="SDG">جنيه سوداني (SDG)</option><option value="USD">دولار أمريكي (USD)</option><option value="EUR">يورو (EUR)</option></select><input name="package_unit" maxLength={100} placeholder="حجم/نوع العبوة" className="field"/></div>
          <input name="valid_until" type="date" className="field" aria-label="تاريخ انتهاء عرض السعر"/>
          <button disabled={busy} className="primary-button">{busy ? "جارٍ الحفظ…" : "حفظ العرض"}</button>
        </form>
        <form onSubmit={(event) => void importQuotes(event)} className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
          <h3 className="font-bold text-white">استيراد قائمة أسعار المورد</h3>
          <p className="text-xs leading-5 text-slate-400">CSV بأعمدة medicine_name وunit_price، مع currency وpackage_unit اختياريًا. تُطابق الأدوية بالاسم أو الباركود.</p>
          <select name="supplier_id" required className="field"><option value="">اختر المورد</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>
          <label className="block text-sm">ملف الأسعار<input type="file" accept=".csv,text/csv" onChange={(event) => void parseQuoteFile(event)} className="field mt-2"/></label>
          {quoteImportError && <p role="alert" className="text-sm text-rose-300">{quoteImportError}</p>}
          {quoteImport.length > 0 && <div className="max-h-48 space-y-1 overflow-auto rounded-lg border border-white/10 p-3 text-xs"><p className="mb-2 text-emerald-200">{quoteFileName} · {quoteImport.length} عرضًا جاهزًا للمراجعة</p>{quoteImport.slice(0, 10).map((row, index) => <p key={`${row.medicine_id}-${index}`}>{row.medicine_name} · {row.unit_price} {row.currency} · {row.package_unit || "—"}</p>)}{quoteImport.length > 10 && <p className="text-slate-500">و {quoteImport.length - 10} عروض أخرى…</p>}</div>}
          <button disabled={busy || quoteImport.length === 0} className="primary-button">{busy ? "جارٍ الاستيراد…" : "مراجعة واستيراد القائمة"}</button>
        </form>
      </div>

      <article className="rounded-2xl border border-white/10 bg-white/[0.035] p-5">
        <div className="mb-4 flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><h3 className="font-bold text-white">مقارنة الأسعار حسب الدواء</h3><p className="mt-1 text-xs text-slate-400">الأقل مميز داخل العملة نفسها، حتى لا تتم مقارنة عملات مختلفة مباشرة.</p></div><button type="button" onClick={() => downloadCsv("supplier-price-comparison.csv", [["medicine", "supplier", "unit_price", "currency", "package_unit"], ...latestQuotes.map((quote) => [quote.medicines.name_ar, quote.suppliers.name, quote.unit_price, quote.currency || "SDG", quote.package_unit || ""])])} className="rounded-lg border border-white/10 px-3 py-2 text-xs hover:bg-white/5">تصدير مقارنة CSV</button></div>
        {latestQuotes.length === 0 ? <Empty>أضف عروض أسعار أو استورد قائمة مورد لبدء المقارنة.</Empty> : <div className="space-y-4">{medicines.map((medicine) => {
          const medicineQuotes = latestQuotes.filter((quote) => quote.medicine_id === medicine.id);
          if (!medicineQuotes.length) return null;
          const minima = new Map<string, number>();
          for (const quote of medicineQuotes) {
            const currency = quote.currency || "SDG";
            minima.set(currency, Math.min(minima.get(currency) ?? Infinity, Number(quote.unit_price)));
          }
          const maxByCurrency = new Map<string, number>();
          for (const quote of medicineQuotes) {
            const currency = quote.currency || "SDG";
            maxByCurrency.set(currency, Math.max(maxByCurrency.get(currency) ?? 0, Number(quote.unit_price)));
          }
          return <div key={medicine.id} className="border-t border-white/[0.07] pt-3">
            <h4 className="mb-2 font-semibold text-white">{medicine.name_ar}</h4>
            <div className="space-y-2">{medicineQuotes.map((quote) => {
              const price = Number(quote.unit_price);
              const currency = quote.currency || "SDG";
              const cheapest = price === minima.get(currency);
              const width = (maxByCurrency.get(currency) ?? 0) > 0 ? Math.max(8, price / (maxByCurrency.get(currency) ?? 1) * 100) : 0;
              return <div key={quote.id} className="grid gap-2 sm:grid-cols-[minmax(100px,1fr)_minmax(90px,2fr)_auto] sm:items-center">
                <span className="text-sm text-slate-300">{quote.suppliers.name}</span>
                <span className="h-2 overflow-hidden rounded-full bg-white/5" aria-label={`مؤشر سعر ${quote.suppliers.name}`}><span className={`block h-full rounded-full ${cheapest ? "bg-emerald-300" : "bg-sky-400/70"}`} style={{ width: `${width}%` }}/></span>
                <strong className={cheapest ? "text-sm text-emerald-200" : "text-sm text-slate-300"}>{quote.unit_price} {quote.currency || "SDG"}{cheapest ? " · الأرخص" : ""}</strong>
              </div>;
            })}</div>
          </div>;
        })}</div>}
      </article>
    </section>}

    {section === "orders" && <section className="space-y-5">
      <form onSubmit={(event) => void createImportedPurchase(event)} className="space-y-4 rounded-2xl border border-sky-300/15 bg-white/[0.035] p-5">
        <div><h3 className="font-bold text-white">استيراد قائمة مشتريات ومراجعة الأسعار</h3><p className="mt-1 text-xs leading-5 text-slate-400">CSV بأعمدة medicine_name وquantity. يعرض السعر المسجل للمورد المختار مقارنة بأقل عرض بالجنيه السوداني قبل إنشاء أمر بانتظار الاعتماد.</p></div>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block text-xs text-slate-400">المورد<select value={purchaseSupplierId} onChange={(event) => setPurchaseSupplierId(event.target.value)} required className="field mt-1"><option value="">اختر المورد</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
          <label className="block text-xs text-slate-400">قائمة المشتريات<input type="file" accept=".csv,text/csv" onChange={(event) => void parsePurchaseFile(event)} className="field mt-1"/></label>
          <label className="block text-xs text-slate-400">موعد التوريد المتوقع<input name="expected_date" type="date" className="field mt-1"/></label>
        </div>
        {purchaseImportError && <p role="alert" className="text-sm text-rose-300">{purchaseImportError}</p>}
        {purchaseImport.length > 0 && <div className="space-y-3">
          <p className="text-xs text-emerald-200">{purchaseFileName} · {purchaseImport.length} صنفًا — الأسعار للمعاينة ولا يُرسل الطلب إلا بعد الضغط على الزر.</p>
          <div className="overflow-x-auto rounded-xl border border-white/10"><table className="w-full text-right text-xs"><thead className="text-slate-500"><tr><th className="p-3">الدواء</th><th className="p-3">الكمية</th><th className="p-3">سعر المورد المحدد</th><th className="p-3">أقل سعر مسجل</th><th className="p-3">الفرق للوحدة</th></tr></thead><tbody>{purchaseImport.map((row) => {
            const selectedQuote = latestQuotes.find((quote) => quote.medicine_id === row.medicine_id && quote.supplier_id === purchaseSupplierId);
            const comparable = latestQuotes.filter((quote) => quote.medicine_id === row.medicine_id && (quote.currency || "SDG") === "SDG");
            const best = comparable.reduce<Quote | null>((current, quote) => !current || Number(quote.unit_price) < Number(current.unit_price) ? quote : current, null);
            const selectedPrice = selectedQuote && (selectedQuote.currency || "SDG") === "SDG" ? Number(selectedQuote.unit_price) : null;
            return <tr key={row.medicine_id} className="border-t border-white/[0.07]"><td className="p-3 font-semibold">{row.medicine_name}</td><td className="p-3">{row.quantity}</td><td className="p-3">{selectedPrice === null ? "لا يوجد سعر SDG" : `${selectedPrice} SDG`}</td><td className="p-3">{best ? `${best.unit_price} SDG · ${best.suppliers.name}` : "لا يوجد عرض"}</td><td className="p-3">{selectedPrice !== null && best ? `${(selectedPrice - Number(best.unit_price)).toFixed(2)} SDG` : "—"}</td></tr>;
          })}</tbody></table></div>
        </div>}
        <button disabled={busy || purchaseImport.length === 0 || !purchaseSupplierId} className="primary-button">{busy ? "جارٍ إنشاء الأمر…" : "إنشاء أمر شراء بانتظار الاعتماد"}</button>
        <p className="text-xs text-slate-500">لن يُعتمد الطلب تلقائيًا ولن يتغير المخزون قبل الاعتماد والاستلام.</p>
      </form>
      <form onSubmit={(event) => { const raw = values(event); const data = { supplier_id: raw.supplier_id, expected_date: raw.expected_date, notes: raw.notes, items: [{ medicine_id: raw.medicine_id, unit_id: raw.unit_id, quantity: Number(raw.quantity), unit_cost: Number(raw.unit_cost) }] }; void submit(event, "/api/purchase-orders", data, "أُنشئ أمر الشراء بانتظار اعتماد مسؤول."); }} className="grid gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5 md:grid-cols-2 xl:grid-cols-5">
        <h3 className="font-bold text-white md:col-span-2 xl:col-span-5">إنشاء أمر شراء</h3>
        <select name="supplier_id" required className="field"><option value="">اختر المورد</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>
        <select name="medicine_id" onChange={(event) => setOrderMedicineId(event.target.value)} required className="field"><option value="">اختر الدواء</option>{medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name_ar}</option>)}</select><select key={orderMedicineId} name="unit_id" className="field" aria-label="وحدة الشراء"><option value="">الوحدة الأساسية</option>{medicines.find((medicine) => medicine.id === orderMedicineId)?.medicine_units?.filter((unit) => !unit.is_base_unit).map((unit) => <option key={unit.id} value={unit.id}>{unit.unit_name} (= {Number(unit.factor)})</option>)}</select>
        <input name="quantity" type="number" min="1" required placeholder="الكمية" className="field"/>
        <input name="unit_cost" type="number" min="0.01" step="0.01" required placeholder="تكلفة الوحدة" className="field"/>
        <input name="expected_date" type="date" className="field"/>
        <input name="notes" maxLength={2000} placeholder="ملاحظات" className="field md:col-span-2"/>
        <button disabled={busy} className="primary-button md:col-span-2">{busy ? "جارٍ الحفظ…" : "إنشاء أمر الشراء"}</button>
      </form>
      <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5"><h3 className="font-bold text-white">الأوامر</h3>{loading ? <Empty>جارٍ التحميل…</Empty> : orders.length === 0 ? <Empty>لا توجد أوامر شراء.</Empty> : orders.map((order) => <article key={order.id} className="rounded-xl border border-white/[0.07] p-4"><div className="flex flex-wrap items-center gap-2"><b className="text-white">{order.order_number}</b><span className="rounded-full bg-white/5 px-2 py-1 text-xs text-slate-300">{statusLabel(order.status)}</span><span className="mr-auto text-sm text-emerald-200">{order.total_amount ?? "0"} SDG</span></div><p className="mt-2 text-sm text-slate-300">{order.suppliers.name} · متوقع: {dateLabel(order.expected_date)}</p><ul className="mt-2 space-y-1 text-xs text-slate-400">{order.purchase_order_items.map((item) => <li key={item.id}>{item.medicines.name_ar} — {item.quantity} × {item.unit_cost}</li>)}</ul>{order.status === "approved" && canApprove && <form onSubmit={(event) => void receiveOrder(event, order)} className="mt-4 space-y-3 rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-4"><h4 className="text-sm font-bold text-white">استلام وإضافة للمخزون</h4><input name="invoice_number" maxLength={100} defaultValue={order.order_number} placeholder="رقم فاتورة المورد" className="field"/>{order.purchase_order_items.map((item) => <fieldset key={item.id} className="grid gap-2 rounded-lg border border-white/10 p-3 sm:grid-cols-3"><legend className="px-1 text-xs text-slate-300">{item.medicines.name_ar} · {item.quantity}</legend><input name={"batch_" + item.id} required maxLength={100} placeholder="رقم التشغيلة" className="field"/><input name={"expiry_" + item.id} type="date" className="field"/><input name={"price_" + item.id} required type="number" min="0.01" step="0.01" placeholder="سعر بيع الوحدة الأساسية" className="field"/></fieldset>)}<button disabled={busy} className="rounded-lg bg-emerald-300 px-4 py-2 text-sm font-bold text-[#062018]">{busy ? "جارٍ الاستلام…" : "تأكيد الاستلام"}</button></form>}{order.status === "pending" && canApprove && <div className="mt-3 flex gap-2"><button disabled={busy} onClick={() => void approveOrder(order, "approved")} className="rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-[#062018]">اعتماد</button><button disabled={busy} onClick={() => void approveOrder(order, "cancelled")} className="rounded-lg border border-rose-300/20 px-3 py-2 text-xs text-rose-200">إلغاء</button></div>}</article>)}</div>
    </section>}

    {section === "team" && <section className="grid gap-5 xl:grid-cols-2">
      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><h3 className="mb-4 font-bold text-white">المستخدمون</h3>{loading ? <Empty>جارٍ التحميل…</Empty> : team.users.length === 0 ? <Empty>لا يوجد مستخدمون.</Empty> : team.users.map((person) => <div key={person.id} className="flex items-center gap-3 border-t border-white/[0.07] py-3"><div className="min-w-0 flex-1"><b className="text-sm text-slate-100">{person.full_name}</b><p className="text-xs text-slate-500">{person.username} · {person.role}</p></div><span className={"text-xs " + (person.is_active === false ? "text-rose-300" : "text-emerald-300")}>{person.is_active === false ? "موقوف" : "نشط"}</span></div>)}</div>
      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><h3 className="mb-4 font-bold text-white">الفروع والصلاحيات</h3>{team.branches.map((branch) => <div key={branch.id} className="border-t border-white/[0.07] py-3"><b className="text-sm text-slate-100">{branch.name}</b><p className="text-xs text-slate-500">{branch.address || "لا يوجد عنوان"} · {branch._count.user_branches} مستخدمين</p></div>)}{team.branches.length === 0 && <Empty>لا توجد فروع مسجلة.</Empty>}<h4 className="mb-2 mt-5 text-sm font-semibold text-slate-300">الأدوار</h4><div className="flex flex-wrap gap-2">{team.roles.map((role) => <span key={role.id} className="rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-300">{role.name}</span>)}</div></div>
      {team.canManageUsers && <UsersAdmin users={team.users} branches={team.branches} currentUserId={team.currentUserId ?? ""} onNotice={onNotice} onChanged={refresh} />}
    </section>}

    {section === "reports" && <section className="space-y-5">{loading || !report ? <Empty>جارٍ إعداد التقارير…</Empty> : <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{([
        ["medicines", "أدوية نشطة", report.summary.activeMedicines],
        ["stock", "وحدات المخزون", report.summary.stockUnits],
        ["batches", "دفعات المخزون", report.summary.batchCount],
        ["low", "مخزون منخفض (≤ " + report.summary.lowStockThreshold + ")", report.summary.lowStockCount],
        ["expired", "دفعات منتهية", report.summary.expiredBatchCount],
        ["expiring", "تنتهي خلال 30 يومًا", report.summary.expiringWithin30Days],
        ["pending", "أوامر تنتظر الاعتماد", report.summary.pendingOrders],
        ["received", "أوامر استُلمت", report.summary.receivedOrders],
        ...(report.purchases ? [
          ["purchases", "مشتريات هذا الشهر", report.summary.monthlyPurchaseCount],
          ["purchases", "إجمالي المشتريات", report.summary.monthlyPurchaseTotal + " SDG"],
        ] : []),
      ] as Array<[ReportCard, string, string | number]>).map(([card, label, value]) => <button type="button" key={label} onClick={() => setReportCard({ card, title: label })} aria-pressed={reportCard?.title === label} className="rounded-xl border border-white/10 bg-white/[0.035] p-4 text-right hover:border-emerald-300/40 aria-pressed:border-emerald-300/60"><p className="text-xs text-slate-400">{label}</p><b className="mt-2 block text-xl text-white">{value}</b></button>)}</div>
      {reportCard && <ReportDetails {...reportCard} medicines={medicines} batches={batches} lowStock={report.lowStock} expired={report.expired} expiring={report.expiring} orders={orders} purchases={report.purchases ?? []} onClose={() => setReportCard(null)}/>}
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="rounded-2xl border border-amber-300/15 bg-white/[0.035] p-5"><h3 className="mb-3 font-bold text-white">الأدوية منخفضة المخزون</h3>{report.lowStock.length === 0 ? <Empty>لا توجد أدوية تحت حد التنبيه.</Empty> : report.lowStock.map((medicine) => <div key={medicine.id} className="flex items-center gap-3 border-t border-white/[0.07] py-3 text-sm"><b className="flex-1 text-slate-100">{medicine.name_ar}</b><span className="text-amber-200">المتبقي {medicine.quantity}</span></div>)}</div>
        <div className="rounded-2xl border border-rose-300/15 bg-white/[0.035] p-5"><h3 className="mb-3 font-bold text-white">دفعات منتهية الصلاحية</h3>{report.expired.length === 0 ? <Empty>لا توجد دفعات منتهية بكمية متبقية.</Empty> : report.expired.map((batch) => <div key={batch.id} className="flex flex-wrap gap-3 border-t border-white/[0.07] py-3 text-sm"><b className="flex-1 text-slate-100">{batch.medicines.name_ar}</b><span className="text-slate-400">تشغيلة {batch.batch_number || "—"}</span><span className="text-rose-200">{batch.quantity} · {dateLabel(batch.expiry_date)}</span></div>)}</div>
      </div>
      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><h3 className="mb-3 font-bold text-white">دفعات تقترب صلاحيتها</h3>{report.expiring.length === 0 ? <Empty>لا توجد دفعات تنتهي خلال 30 يومًا.</Empty> : report.expiring.map((batch) => <div key={batch.id} className="flex flex-wrap gap-3 border-t border-white/[0.07] py-3 text-sm"><b className="flex-1 text-slate-100">{batch.medicines.name_ar}</b><span className="text-slate-400">تشغيلة {batch.batch_number || "—"}</span><span className="text-amber-200">{batch.quantity} · {dateLabel(batch.expiry_date)}</span></div>)}</div>
      </>}</section>}
  </div>;
}

