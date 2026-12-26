"use client";

import { useEffect, useState } from "react";
import { api, dateLabel, Empty, statusLabel, type Notice } from "./shared";

type Count = { id: string; variance: number; reason: string | null; status: string; counted_at: string; medicines: { name_ar: string }; inventory: { batch_number: string | null } | null };

export default function CountHistory({ reload, onNotice }: { reload: unknown; onNotice: Notice }) {
  const [counts, setCounts] = useState<Count[]>([]);
  useEffect(() => {
    api<{ counts: Count[] }>("/api/inventory/count").then((data) => setCounts(data.counts)).catch((error) => onNotice(error instanceof Error ? error.message : "تعذر جلب سجل الجرد."));
  }, [reload, onNotice]);
  // أعمدة وترتيب شاشة Stock Adjustments في الملف المضغوط، مع حالة الاعتماد.
  return <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-5 xl:col-span-2">
    <h3 className="font-bold text-white">سجل التسويات <span className="text-xs font-normal text-slate-500">(آخر {counts.length})</span></h3>
    {counts.length === 0 ? <Empty>لا توجد تسويات بعد.</Empty> : <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="text-xs text-slate-500"><tr>{["التاريخ والوقت", "الدواء", "التشغيلة", "الفرق", "السبب", "الحالة"].map((title) => <th key={title} className="p-3">{title}</th>)}</tr></thead>
      <tbody>{counts.map((count) => <tr key={count.id} className="border-t border-white/[0.07] text-slate-200"><td className="p-3">{dateLabel(count.counted_at)}</td><td className="p-3">{count.medicines.name_ar}</td><td className="p-3">{count.inventory?.batch_number || "—"}</td><td className={"p-3 " + (count.variance < 0 ? "text-rose-300" : "text-emerald-300")} dir="ltr">{count.variance > 0 ? "+" : ""}{count.variance}</td><td className="p-3">{count.reason || "—"}</td><td className="p-3">{statusLabel(count.status)}</td></tr>)}</tbody></table></div>}
  </div>;
}
