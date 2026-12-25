"use client";

import { useCallback, useEffect, useState } from "react";
import type { StockAlert } from "@/lib/alerts";
import { api, Empty, type Notice } from "./shared";

const LABELS: Record<StockAlert["type"], string> = { expired: "منتهي الصلاحية", out: "نفد", low: "مخزون منخفض", expiring: "ينتهي قريبًا" };
const TYPES = Object.keys(LABELS) as StockAlert["type"][];

export default function AlertsPanel({ onNotice }: { onNotice: Notice }) {
  const [alerts, setAlerts] = useState<StockAlert[] | null>(null);
  const [filter, setFilter] = useState<StockAlert["type"] | "">("");

  const refresh = useCallback(async () => {
    try {
      setAlerts((await api<{ alerts: StockAlert[] }>("/api/alerts")).alerts);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر جلب التنبيهات.");
    }
  }, [onNotice]);
  useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);

  if (!alerts) return <Empty>جارٍ التحميل…</Empty>;
  const shown = filter ? alerts.filter((alert) => alert.type === filter) : alerts;
  return <section className="space-y-4">
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {TYPES.map((type) => <button key={type} onClick={() => setFilter(filter === type ? "" : type)} aria-pressed={filter === type}
        className={"rounded-2xl border bg-[var(--surface)] p-4 text-right " + (filter === type ? "border-emerald-500" : "border-[var(--border)]")}>
        <span className="block text-xs opacity-70">{LABELS[type]}</span>
        <b className="text-2xl">{alerts.filter((alert) => alert.type === type).length}</b>
      </button>)}
    </div>
    {shown.length === 0 ? <Empty>لا توجد تنبيهات.</Empty> : <ul className="space-y-2">
      {shown.map((alert, index) => <li key={alert.medicine_id + alert.type + index} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
        <b>{alert.name}</b> — {LABELS[alert.type]}
        <p className="mt-1 text-xs opacity-70">
          الكمية: {alert.quantity}
          {alert.batch && <> · التشغيلة: {alert.batch}</>}
          {alert.expiry_date && <> · الانتهاء: {alert.expiry_date}</>}
          {alert.suggested !== null && <> · اقتراح الطلب: {alert.suggested}</>}
        </p>
      </li>)}
    </ul>}
  </section>;
}
