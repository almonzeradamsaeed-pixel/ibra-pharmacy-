"use client";

import { useState } from "react";
import { Empty, statusLabel } from "./shared";

type Row = { id: string; order_number: string; status: string; total_amount: string | null; order_date?: string; suppliers: { name: string } };

// أعمدة وترتيب شاشة Purchases في الملف المضغوط.
const COLUMNS = ["الرقم", "تاريخ الفاتورة", "المورد", "فاتورة المورد", "الحالة", "الإجمالي", "إجراءات"];
const day = (value?: string) => value?.slice(0, 10) ?? "";

export default function OrdersTable({ orders, onSelect }: { orders: Row[]; onSelect: (id: string) => void }) {
  const [filter, setFilter] = useState({ q: "", status: "", supplier: "", from: "", to: "" });
  const set = (key: keyof typeof filter) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilter({ ...filter, [key]: event.target.value });
  const term = filter.q.trim().toLowerCase();
  const shown = orders.filter((order) =>
    (!term || order.order_number.toLowerCase().includes(term) || order.suppliers.name.toLowerCase().includes(term)) &&
    (!filter.status || order.status === filter.status) &&
    (!filter.supplier || order.suppliers.name === filter.supplier) &&
    (!filter.from || day(order.order_date) >= filter.from) &&
    (!filter.to || day(order.order_date) <= filter.to));
  return <div className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-5">
      <input value={filter.q} onChange={set("q")} placeholder="ابحث بالرقم أو المورد…" aria-label="بحث" className="field"/>
      <select value={filter.status} onChange={set("status")} aria-label="الحالة" className="field"><option value="">كل الحالات</option>{[...new Set(orders.map((order) => order.status))].map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select>
      <select value={filter.supplier} onChange={set("supplier")} aria-label="المورد" className="field"><option value="">كل الموردين</option>{[...new Set(orders.map((order) => order.suppliers.name))].map((name) => <option key={name}>{name}</option>)}</select>
      <input type="date" value={filter.from} onChange={set("from")} aria-label="من تاريخ" className="field"/>
      <input type="date" value={filter.to} onChange={set("to")} aria-label="إلى تاريخ" className="field"/>
    </div>
    {shown.length === 0 ? <Empty>لا توجد مشتريات مطابقة.</Empty> : <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-sm"><thead className="text-xs text-slate-500"><tr>{COLUMNS.map((title) => <th key={title} className="p-3">{title}</th>)}</tr></thead>
      <tbody>{shown.map((order) => <tr key={order.id} className="border-t border-white/[0.07] text-slate-200"><td className="p-3">{order.order_number}</td><td className="p-3">{day(order.order_date) || "—"}</td><td className="p-3">{order.suppliers.name}</td><td className="p-3">—</td><td className="p-3">{statusLabel(order.status)}</td><td className="p-3">{order.total_amount ?? "0"} SDG</td><td className="p-3"><button type="button" onClick={() => onSelect(order.id)} className="underline">عرض</button></td></tr>)}</tbody></table></div>}
  </div>;
}
