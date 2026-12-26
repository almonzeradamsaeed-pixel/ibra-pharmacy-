"use client";

import { useState } from "react";
import { dateLabel, Empty } from "./shared";

type Quote = { id: string; medicine_id: string; supplier_id: string; unit_price: string; currency: string | null; package_unit: string | null; quoted_at: string | null; medicines: { name_ar: string; strength?: string | null }; suppliers: { name: string } };
type Medicine = { id: string; medicine_units?: Array<{ unit_name: string; factor: string }>; inventory?: Array<{ quantity: number; selling_price: string }> };

// أعمدة وترتيب شاشة Price Catalogue في الملف المضغوط. كل عرض محفوظ مرتبط بدواء.
const COLUMNS = ["صنف المورد", "المورد", "سعر المورد", "سعر البيع لديك", "الفرق", "تاريخ الاستيراد", "الحالة"];

// أعلى سعر بيع بين الدفعات المتوفرة، محوّلًا إلى وحدة العرض. null إن لم تُعرف الوحدة.
function sellingPrice(medicine: Medicine | undefined, unit: string | null) {
  const prices = (medicine?.inventory ?? []).filter((batch) => batch.quantity > 0).map((batch) => Number(batch.selling_price));
  if (prices.length === 0) return null;
  const factor = unit ? medicine?.medicine_units?.find((item) => item.unit_name === unit)?.factor : 1;
  return factor ? Math.max(...prices) * Number(factor) : null;
}

export default function PriceCatalogue({ quotes, medicines }: { quotes: Quote[]; medicines: Medicine[] }) {
  const [query, setQuery] = useState("");
  const [supplier, setSupplier] = useState("");
  const term = query.trim().toLowerCase();
  const shown = quotes.filter((quote) => (!supplier || quote.suppliers.name === supplier) && (!term || quote.medicines.name_ar.toLowerCase().includes(term)));
  return <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
    <h3 className="font-bold text-white">قائمة الأسعار <span className="text-xs font-normal text-slate-500">({shown.length})</span></h3>
    <div className="grid gap-2 sm:grid-cols-2">
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحث بالاسم…" aria-label="بحث" className="field"/>
      <select value={supplier} onChange={(event) => setSupplier(event.target.value)} aria-label="المورد" className="field"><option value="">كل الموردين</option>{[...new Set(quotes.map((quote) => quote.suppliers.name))].map((name) => <option key={name}>{name}</option>)}</select>
    </div>
    {shown.length === 0 ? <Empty>لا توجد أسعار موردين.</Empty> : <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-sm"><thead className="text-xs text-slate-500"><tr>{COLUMNS.map((title) => <th key={title} className="p-3">{title}</th>)}</tr></thead>
      <tbody>{shown.map((quote) => {
        const currency = quote.currency || "SDG";
        const selling = sellingPrice(medicines.find((medicine) => medicine.id === quote.medicine_id), quote.package_unit);
        const cost = Number(quote.unit_price);
        const difference = selling !== null && currency === "SDG" && cost > 0 ? selling - cost : null;
        return <tr key={quote.id} className="border-t border-white/[0.07] text-slate-200"><td className="p-3">{quote.medicines.name_ar} {quote.medicines.strength}</td><td className="p-3">{quote.suppliers.name}</td><td className="p-3">{cost} {currency}{quote.package_unit ? ` / ${quote.package_unit}` : ""}</td><td className="p-3">{selling === null ? "—" : `${+selling.toFixed(2)} SDG`}</td><td className={"p-3 " + (difference === null ? "" : difference >= 0 ? "text-emerald-300" : "text-rose-300")}>{difference === null ? "—" : `${difference >= 0 ? "+" : ""}${+difference.toFixed(2)} (${Math.round(difference / cost * 100)}%)`}</td><td className="p-3">{dateLabel(quote.quoted_at)}</td><td className="p-3">مرتبط</td></tr>;
      })}</tbody></table></div>}
  </div>;
}
