"use client";

import { useCallback, useEffect, useState } from "react";
import { api, dateLabel, type Notice } from "./shared";

type Item = { id: string; quantity: number; unit_price: string; line_total: string; medicines: { name_ar: string; medicine_units: Array<{ unit_name: string }> } };
type Sale = { id: string; receipt_number: string; sold_at: string; subtotal: string; discount: string; total: string; payment_method: string; payment_split: boolean; status: string; users: { full_name: string }; sale_items: Item[] };

const money = (value: string | number) => Number(value || 0).toLocaleString("ar") + " SDG";
const STATUS: Record<string, string> = { completed: "مكتملة" };
const PAYMENT: Record<string, string> = { cash: "نقدًا" };
// أعمدة وترتيب شاشة Sales History في الملف المضغوط.
const COLUMNS = ["التاريخ والوقت", "الفاتورة", "الكاشير", "الأصناف", "الضريبة", "الإجمالي", "الدفع", "الحالة", "إجراءات"];

export default function SalesHistory({ onNotice }: { onNotice: Notice }) {
  const [filter, setFilter] = useState({ from: "", to: "", q: "" });
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [selected, setSelected] = useState<Sale | null>(null);

  const load = useCallback(async (query: string) => {
    try { setSales((await api<{ sales: Sale[] }>("/api/sales" + query)).sales); }
    catch (failure) { setSales([]); onNotice(failure instanceof Error ? failure.message : "تعذر جلب المبيعات."); }
  }, [onNotice]);
  useEffect(() => { void Promise.resolve().then(() => load("")); }, [load]);

  const search = (event: React.FormEvent) => {
    event.preventDefault();
    setSelected(null);
    void load("?" + new URLSearchParams(filter));
  };
  const payment = (sale: Sale) => sale.payment_split ? "مقسّم" : PAYMENT[sale.payment_method] ?? sale.payment_method;

  return <div className="space-y-4">
    <form onSubmit={search} className="grid gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:grid-cols-4">
      <label className="text-xs">من<input type="date" value={filter.from} onChange={(event) => setFilter({ ...filter, from: event.target.value })} className="field mt-1"/></label>
      <label className="text-xs">إلى<input type="date" value={filter.to} onChange={(event) => setFilter({ ...filter, to: event.target.value })} className="field mt-1"/></label>
      <label className="text-xs">رقم الفاتورة<input value={filter.q} onChange={(event) => setFilter({ ...filter, q: event.target.value })} className="field mt-1"/></label>
      <button className="primary-button self-end">بحث</button>
    </form>
    {selected && <article className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex gap-3"><h3 className="flex-1 font-bold">فاتورة {selected.receipt_number}</h3><button type="button" onClick={() => setSelected(null)} className="text-sm">إغلاق</button></div>
      <table className="mt-3 w-full text-right text-sm"><thead><tr>{["الدواء", "الوحدة", "الكمية", "سعر الوحدة", "الإجمالي"].map((title) => <th key={title} className="p-2">{title}</th>)}</tr></thead>
        <tbody>{selected.sale_items.map((item) => <tr key={item.id} className="border-t"><td className="p-2">{item.medicines.name_ar}</td><td className="p-2">{item.medicines.medicine_units[0]?.unit_name ?? "الأساسية"}</td><td className="p-2">{item.quantity}</td><td className="p-2">{money(item.unit_price)}</td><td className="p-2">{money(item.line_total)}</td></tr>)}</tbody></table>
      <p className="mt-3 text-sm">المجموع {money(selected.subtotal)} · الخصم {money(selected.discount)} · <b>الإجمالي {money(selected.total)}</b></p>
    </article>}
    <article className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      {sales === null ? <p>جارٍ التحميل…</p> : sales.length === 0 ? <p className="text-sm opacity-70">لا توجد مبيعات.</p> : <table className="w-full whitespace-nowrap text-right text-sm">
        <thead><tr>{COLUMNS.map((title) => <th key={title} className="p-2">{title}</th>)}</tr></thead>
        <tbody>{sales.map((sale) => <tr key={sale.id} className="border-t"><td className="p-2">{dateLabel(sale.sold_at)}</td><td className="p-2">{sale.receipt_number}</td><td className="p-2">{sale.users.full_name}</td><td className="p-2">{sale.sale_items.length}</td><td className="p-2">—</td><td className="p-2">{money(sale.total)}</td><td className="p-2">{payment(sale)}</td><td className="p-2">{STATUS[sale.status] ?? sale.status}</td><td className="p-2"><button type="button" onClick={() => setSelected(sale)} className="text-sky-600">عرض</button></td></tr>)}</tbody>
      </table>}
      <p className="mt-3 text-xs opacity-60">يعرض آخر 100 فاتورة ضمن البحث.</p>
    </article>
  </div>;
}
