"use client";

import { useState } from "react";
import { dateLabel, Empty } from "./shared";

export type ListMedicine = {
  id: string; name_ar: string; name_en: string | null; active_ingredient: string | null; barcode: string | null; category: string | null;
  form: string | null; strength: string | null; reorder_level?: number; suppliers?: { name: string } | null;
  medicine_units?: Array<{ id: string; unit_name: string; factor: string; is_base_unit: boolean }>;
  inventory?: Array<{ quantity: number; selling_price: string }>;
};
type ListBatch = { id: string; batch_number: string | null; quantity: number; selling_price: string; cost_price: string | null; expiry_date: string | null; medicines: { id: string } };

// إجمالي كل الدفعات (ومنها منتهية الصلاحية)، وأسعار الدفعات المتوفرة.
function stockOf(medicine: ListMedicine) {
  return (medicine.inventory ?? []).reduce((total, batch) => total + batch.quantity, 0);
}
function pricesOf(medicine: ListMedicine) {
  return [...new Set((medicine.inventory ?? []).filter((batch) => batch.quantity > 0).map((batch) => Number(batch.selling_price)))].sort((a, b) => a - b);
}
function range(prices: number[], factor = 1) {
  if (prices.length === 0) return "—";
  const low = +(prices[0] * factor).toFixed(2), high = +(prices[prices.length - 1] * factor).toFixed(2);
  return low === high ? String(low) : `${low} – ${high}`;
}
function levelOf(medicine: ListMedicine) {
  const stock = stockOf(medicine);
  return stock === 0 ? "out" : stock <= (medicine.reorder_level ?? 0) ? "low" : "in";
}
const LEVELS = { out: ["نفد", "text-rose-300"], low: ["مخزون منخفض", "text-amber-300"], in: ["متوفر", "text-emerald-300"] } as const;
// أعمدة وترتيب شاشة Medicines في الملف المضغوط.
const COLUMNS = ["الدواء", "الباركود", "الفئة", "سعر البيع", "المخزون", "الحالة", "إجراءات"];

function Grid({ columns, rows, empty }: { columns: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="text-xs text-slate-500"><tr>{columns.map((title) => <th key={title} className="p-3">{title}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index} className="border-t border-white/[0.07] text-slate-200">{row.map((cell, column) => <td key={column} className="p-3">{cell}</td>)}</tr>)}</tbody></table></div>;
}

export default function MedicineList({ medicines, batches, categoryFilter }: { medicines: ListMedicine[]; batches: ListBatch[]; categoryFilter: string }) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const selected = medicines.find((medicine) => medicine.id === selectedId);

  if (selected) {
    const own = batches.filter((batch) => batch.medicines.id === selected.id);
    return <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="flex-1"><h4 className="font-bold text-white">{selected.name_ar} {selected.strength}</h4>
          <p className="text-xs text-slate-400">{selected.form || "—"} · {selected.category || "بدون فئة"} · المادة الفعالة: {selected.active_ingredient || "—"} · المورد: {selected.suppliers?.name || "—"}</p></div>
        <button type="button" onClick={() => setSelectedId("")} className="rounded-lg border border-white/10 px-3 py-2 text-sm">رجوع للأدوية</button>
      </div>
      <h4 className="text-sm font-bold text-white">الوحدات والأسعار</h4>
      <Grid columns={["الوحدة", "سعر البيع", "تحتوي"]} empty="لا توجد وحدات بيع مسجلة." rows={(selected.medicine_units ?? []).map((unit) => [unit.unit_name, range(pricesOf(selected), Number(unit.factor)), Number(unit.factor)])}/>
      <h4 className="text-sm font-bold text-white">الدفعات</h4>
      <Grid columns={["التشغيلة", "الصلاحية", "الكمية", "سعر التكلفة"]} empty="لا توجد دفعات لهذا الدواء." rows={own.map((batch) => [batch.batch_number || "—", dateLabel(batch.expiry_date), batch.quantity, batch.cost_price ?? "—"])}/>
    </div>;
  }

  const term = query.trim().toLowerCase();
  const shown = medicines.filter((medicine) =>
    (!categoryFilter || medicine.category === categoryFilter) &&
    (!level || levelOf(medicine) === level) &&
    (!term || [medicine.name_ar, medicine.name_en, medicine.barcode].some((value) => value?.toLowerCase().includes(term))));
  return <div className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-2">
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث عن دواء…" aria-label="بحث" className="field"/>
      <select value={level} onChange={(event) => setLevel(event.target.value)} aria-label="مستوى المخزون" className="field"><option value="">كل مستويات المخزون</option><option value="low">مخزون منخفض</option><option value="out">نفد</option></select>
    </div>
    <Grid columns={COLUMNS} empty="لا توجد أدوية مطابقة." rows={shown.map((medicine) => [
      <span key="name" className="font-semibold">{medicine.name_ar} <span className="font-normal text-slate-500">{medicine.strength}</span><span className="block text-xs font-normal text-slate-500">{medicine.name_en}</span></span>,
      medicine.barcode || "—",
      medicine.category || "—",
      range(pricesOf(medicine)),
      stockOf(medicine),
      <span key="level" className={LEVELS[levelOf(medicine)][1]}>{LEVELS[levelOf(medicine)][0]}</span>,
      <button key="view" type="button" onClick={() => setSelectedId(medicine.id)} className="underline">عرض</button>,
    ])}/>
  </div>;
}
