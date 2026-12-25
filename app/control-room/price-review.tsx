"use client";

import { useEffect, useState } from "react";
import type { PriceRow } from "@/lib/price-review";
import { api, Empty, type Notice } from "./shared";

export default function PriceReviewPanel({ onNotice }: { onNotice: Notice }) {
  const [data, setData] = useState<{ rows: PriceRow[]; days: number } | null>(null);
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  useEffect(() => {
    api<{ rows: PriceRow[]; days: number }>("/api/price-review")
      .then(setData)
      .catch((error: unknown) => {
        setData({ rows: [], days: 30 });
        onNotice(error instanceof Error ? error.message : "تعذر جلب مراجعة الأسعار.");
      });
  }, [onNotice]);

  if (!data) return <Empty>جارٍ التحميل…</Empty>;
  const rows = onlyFlagged ? data.rows.filter((row) => row.below_cost || row.below_target) : data.rows;
  return <section className="space-y-3">
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyFlagged} onChange={(event) => setOnlyFlagged(event.target.checked)} />المحتاجة مراجعة فقط</label>
    {rows.length === 0 ? <Empty>لا توجد أصناف.</Empty> : <ul className="space-y-2">
      {rows.map((row) => <li key={row.medicine_id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
        <b>{row.name}</b>
        {row.below_cost && <span className="mr-2 text-rose-600">أقل من التكلفة</span>}
        {!row.below_cost && row.below_target && <span className="mr-2 text-amber-600">أقل من الهامش المستهدف</span>}
        <p className="mt-1 text-xs opacity-70">
          البيع: {row.selling_price} · التكلفة: {row.cost_price ?? "—"} · الربح: {row.markup_percent === null ? "—" : `${row.markup_percent}%`}
          {row.target_percent !== null && <> · المستهدف: {row.target_percent}%</>} · المباع خلال {data.days} يومًا: {row.sold}
        </p>
      </li>)}
    </ul>}
  </section>;
}
