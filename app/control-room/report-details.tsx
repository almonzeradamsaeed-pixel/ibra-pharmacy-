"use client";

import { dateLabel, Empty } from "./shared";

export type ReportCard = "medicines" | "stock" | "batches" | "low" | "expired" | "expiring" | "pending" | "received" | "purchases";

export type ReportPurchase = { id: string; purchase_date: string; invoice_number: string | null; quantity: number; total_price: string | null; medicines: { name_ar: string }; suppliers: { name: string } };

type Batch = { id: string; batch_number: string | null; quantity: number; expiry_date: string | null; medicines: { name_ar: string } };

type Props = {
  card: ReportCard;
  title: string;
  medicines: Array<{ id: string; name_ar: string; strength: string | null; category: string | null }>;
  batches: Batch[];
  lowStock: Array<{ id: string; name_ar: string; quantity: number }>;
  expired: Batch[];
  expiring: Batch[];
  orders: Array<{ id: string; order_number: string; status: string; total_amount: string | null; suppliers: { name: string } }>;
  purchases: ReportPurchase[];
  onClose: () => void;
};

// سجلات الرقم المختار. القوائم محدودة من الخادم، لذا يُعرض عدد الصفوف المحمّلة.
export default function ReportDetails({ card, title, medicines, batches, lowStock, expired, expiring, orders, purchases, onClose }: Props) {
  const batchRows = (list: Batch[]) => list.map((batch) => ({ id: batch.id, name: batch.medicines.name_ar, note: "تشغيلة " + (batch.batch_number || "—"), value: batch.quantity + " · " + dateLabel(batch.expiry_date) }));
  const orderRows = (status: string) => orders.filter((order) => order.status === status).map((order) => ({ id: order.id, name: order.order_number, note: order.suppliers.name, value: (order.total_amount ?? "—") + " SDG" }));
  const rows = {
    medicines: () => medicines.map((medicine) => ({ id: medicine.id, name: medicine.name_ar, note: medicine.category || "—", value: medicine.strength || "—" })),
    stock: () => batchRows(batches.filter((batch) => batch.quantity > 0)),
    batches: () => batchRows(batches),
    low: () => lowStock.map((medicine) => ({ id: medicine.id, name: medicine.name_ar, note: "", value: "المتبقي " + medicine.quantity })),
    expired: () => batchRows(expired),
    expiring: () => batchRows(expiring),
    pending: () => orderRows("pending"),
    received: () => orderRows("received"),
    purchases: () => purchases.map((purchase) => ({ id: purchase.id, name: purchase.medicines.name_ar, note: purchase.suppliers.name + " · " + (purchase.invoice_number || "—") + " · " + dateLabel(purchase.purchase_date), value: purchase.quantity + " · " + (purchase.total_price ?? "—") + " SDG" })),
  }[card]();

  return <div className="rounded-2xl border border-emerald-300/20 bg-white/[0.035] p-5">
    <div className="mb-3 flex items-center gap-3"><h3 className="flex-1 font-bold text-white">{title} <span className="text-xs font-normal text-slate-500">(المعروض {rows.length})</span></h3><button type="button" onClick={onClose} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs">إغلاق</button></div>
    {rows.length === 0 ? <Empty>لا توجد سجلات.</Empty> : <div className="max-h-96 overflow-y-auto">{rows.map((row) => <div key={row.id} className="flex flex-wrap gap-3 border-t border-white/[0.07] py-3 text-sm"><b className="flex-1 text-slate-100">{row.name}</b><span className="text-slate-400">{row.note}</span><span className="text-emerald-200">{row.value}</span></div>)}</div>}
  </div>;
}
