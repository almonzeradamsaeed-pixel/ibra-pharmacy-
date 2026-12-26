"use client";

import { useState } from "react";
import { readImage } from "@/lib/image-ocr";
import { api, type Notice } from "./shared";

type Row = { row: number; name: string; price: number | null; currency: string; unit: string; status: "matched" | "ambiguous" | "not_found"; medicine_id: string; candidates: string[] };
type Preview = { file_name: string; rows: Row[]; names: Record<string, string>; stock: Record<string, { quantity: number; cost: string | null; selling: string | null }> };

export default function PriceListImport({ suppliers, medicines, onImported, onNotice }: { suppliers: Array<{ id: string; name: string }>; medicines: Array<{ id: string; name_ar: string }>; onImported: () => Promise<void>; onNotice: Notice }) {
  const [supplierId, setSupplierId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [requested, setRequested] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ocr, setOcr] = useState<{ name: string; url: string; text: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const ready = preview?.rows.filter((row) => row.medicine_id && row.price !== null) ?? [];

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await work(); } catch (failure) { setError(failure instanceof Error ? failure.message : "تعذر إكمال الطلب."); } finally { setBusy(false); }
  };

  const analyze = async (file: File) => {
    const body = new FormData();
    body.set("file", file);
    setPreview(await api<Preview>("/api/price-list", { method: "POST", body }));
  };

  const read = (file: File | undefined) => {
    setPreview(null);
    setRequested([]);
    if (ocr) URL.revokeObjectURL(ocr.url);
    setOcr(null);
    if (!file) return;
    void run(async () => {
      if (!file.type.startsWith("image/")) return analyze(file);
      if (file.size > 10 * 1024 * 1024) throw new Error("حجم الصورة أكبر من 10 ميغابايت.");
      setProgress(0);
      try {
        const text = await readImage(file, setProgress);
        setOcr({ name: file.name, url: URL.createObjectURL(file), text });
      } finally { setProgress(null); }
    });
  };

  // النص المصحح يمر بنفس فحص ملف CSV في الخادم.
  const matchOcr = () => void run(async () => {
    if (!ocr) return;
    setPreview(null);
    setRequested([]);
    await analyze(new File([ocr.text], ocr.name.replace(/\.[^.]*$/, "") + ".csv", { type: "text/csv" }));
  });

  const choose = (rowNumber: number, medicineId: string) => setPreview((current) => current && { ...current, rows: current.rows.map((row) => row.row === rowNumber ? { ...row, medicine_id: medicineId } : row) });

  // طلب إضافة دواء فقط: بلا سعر ولا مخزون، ويمر بالموافقة.
  const requestMedicine = (row: Row) => void run(async () => {
    await api("/api/medicines", { method: "POST", body: JSON.stringify({ name_ar: row.name, default_supplier_id: supplierId || null }) });
    setRequested((current) => [...current, row.row]);
    onNotice("أُرسل طلب إضافة الدواء للموافقة. أعد رفع الملف بعد اعتماده.");
  });

  const approve = (event: React.FormEvent) => {
    event.preventDefault();
    if (!preview || !supplierId || ready.length === 0) return;
    void run(async () => {
      await api("/api/supplier-quotes", { method: "POST", body: JSON.stringify({ source_file: preview.file_name, items: ready.map((row) => ({ medicine_id: row.medicine_id, supplier_id: supplierId, unit_price: row.price, currency: row.currency, package_unit: row.unit })) }) });
      onNotice(`تم استيراد ${ready.length} عرضًا بعد مراجعتك.`);
      setPreview(null);
      await onImported();
    });
  };

  return <form onSubmit={approve} className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
    <h3 className="font-bold text-white">استيراد قائمة أسعار المورد</h3>
    <p className="text-xs leading-5 text-slate-400">ملف CSV أو Excel أو PDF نصي أو صورة واضحة للقائمة، بعناوين أعمدة: medicine_name وunit_price، مع currency وpackage_unit اختياريًا. لا يُحفظ شيء قبل مراجعتك.</p>
    <select value={supplierId} onChange={(event) => setSupplierId(event.target.value)} required aria-label="المورد" className="field"><option value="">اختر المورد</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>
    <label className="block text-sm">ملف الأسعار<input type="file" accept=".csv,.xlsx,.pdf,image/png,image/jpeg,image/webp" disabled={busy} onChange={(event) => { read(event.target.files?.[0]); event.target.value = ""; }} className="field mt-2"/></label>
    {progress !== null && <p role="status" className="text-xs text-sky-300">جارٍ قراءة الصورة… {progress}% (أول مرة تحتاج تنزيل ملفات القراءة)</p>}
    {ocr && <div className="space-y-2">
      <p className="text-xs text-amber-200">راجع النص مع الصورة، خصوصًا الأرقام. كل سطر: الصنف ثم السعر، تفصلهما فاصلة.</p>
      <img src={ocr.url} alt="صورة قائمة الأسعار" className="max-h-64 w-full rounded-lg object-contain"/>
      <textarea value={ocr.text} onChange={(event) => { setOcr({ ...ocr, text: event.target.value }); setPreview(null); }} dir="auto" rows={8} aria-label="النص المستخرج من الصورة" className="field font-mono text-xs"/>
      <button type="button" disabled={busy} onClick={matchOcr} className="text-sm text-sky-300">مطابقة النص مع الأدوية</button>
    </div>}
    {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    {preview && <>
      <p className="text-xs text-emerald-200">{preview.file_name} · {preview.rows.length} صفًا · جاهز {ready.length} · يحتاج مراجعة {preview.rows.length - ready.length}</p>
      <div className="max-h-96 space-y-2 overflow-y-auto">{preview.rows.map((row) => <div key={row.row} className="space-y-2 rounded-lg border border-white/10 p-3 text-xs">
        <div className="flex gap-2"><b className="flex-1">{row.name}</b><span className={row.price === null ? "text-rose-300" : ""}>{row.price === null ? "سعر غير صالح" : `${row.price} ${row.currency}`}</span></div>
        <select value={row.medicine_id} onChange={(event) => choose(row.row, event.target.value)} aria-label={"مطابقة " + row.name} className="field">
          <option value="">{row.status === "ambiguous" ? "أكثر من تطابق — اختر" : row.status === "not_found" ? "غير مطابق — تخطِّ أو اختر" : "تخطِّ هذا الصف"}</option>
          {row.candidates.length > 0 && <optgroup label="مقترح">{row.candidates.map((id) => <option key={id} value={id}>{preview.names[id]}</option>)}</optgroup>}
          <optgroup label="كل الأدوية">{medicines.filter((medicine) => !row.candidates.includes(medicine.id)).map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name_ar}</option>)}</optgroup>
        </select>
        {row.medicine_id && <p className="text-slate-400">{preview.stock[row.medicine_id] ? `المخزون ${preview.stock[row.medicine_id].quantity} · آخر تكلفة ${preview.stock[row.medicine_id].cost ?? "—"} · سعر البيع ${preview.stock[row.medicine_id].selling ?? "—"} (للوحدة الأساسية)` : "لا يوجد رصيد في المخزون"}{row.unit && ` · سعر المورد لكل ${row.unit}`}</p>}
        {row.status === "not_found" && !row.medicine_id && (requested.includes(row.row) ? <p className="text-amber-200">طلب الإضافة بانتظار الموافقة.</p> : <button type="button" disabled={busy} onClick={() => requestMedicine(row)} className="text-sky-300">طلب إضافة دواء جديد (دون مخزون)</button>)}
      </div>)}</div>
    </>}
    <button disabled={busy || !supplierId || ready.length === 0} className="primary-button">{busy ? "جارٍ التنفيذ…" : `اعتماد واستيراد (${ready.length})`}</button>
  </form>;
}
