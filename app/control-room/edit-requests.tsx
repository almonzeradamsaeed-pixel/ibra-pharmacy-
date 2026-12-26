"use client";

import { useCallback, useEffect, useState } from "react";
import { api, dateLabel, Empty, type Notice } from "./shared";

type Row = { id: string; target_area: "Users" | "Settings"; description: string; status: string; created_at: string; requester: { full_name: string } };
type Data = { canReview: boolean; canApply: boolean; requests: Row[] };

const AREA = { Users: "المستخدمون", Settings: "الإعدادات" };
const STATUS: Record<string, string> = { Pending: "قيد المراجعة", Approved: "مُعتمد", Rejected: "مرفوض", Applied: "طُبّق" };

export default function EditRequestsPanel({ onNotice }: { onNotice: Notice }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api<Data>("/api/edit-requests")
    .then(setData)
    .catch((error: unknown) => {
      setData({ canReview: false, canApply: false, requests: [] });
      onNotice(error instanceof Error ? error.message : "تعذر جلب طلبات التعديل.");
    }), [onNotice]);

  useEffect(() => { void load(); }, [load]);

  const send = async (method: "POST" | "PATCH", body: Record<string, unknown>, message: string) => {
    setBusy(true);
    try {
      await api("/api/edit-requests", { method, body: JSON.stringify(body) });
      onNotice(message);
      return true;
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تنفيذ الطلب.");
      return false;
    } finally {
      await load();
      setBusy(false);
    }
  };

  const create = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await send("POST", Object.fromEntries(new FormData(form).entries()), "أُرسل الطلب للمدير.")) form.reset();
  };

  if (!data) return <Empty>جارٍ التحميل…</Empty>;
  return <section className="space-y-3">
    {!data.canReview && <form onSubmit={(event) => void create(event)} className="max-w-xl space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <p className="text-sm opacity-70">المستخدمون والإعدادات للمديرين فقط. اكتب التعديل المطلوب وسيراجعه المدير.</p>
      <select name="targetArea" className="field"><option value="Users">المستخدمون</option><option value="Settings">الإعدادات</option></select>
      <textarea name="description" required maxLength={1000} rows={3} placeholder="ما التعديل المطلوب؟" className="field" />
      <button disabled={busy} className="primary-button">إرسال الطلب</button>
    </form>}
    {data.requests.length === 0 ? <Empty>لا توجد طلبات.</Empty> : <ul className="space-y-2">
      {data.requests.map((row) => <li key={row.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
        <div className="flex justify-between gap-3"><b>{AREA[row.target_area]}</b><span>{STATUS[row.status] ?? row.status}</span></div>
        <p className="mt-1">{row.description}</p>
        <p className="mt-1 text-xs opacity-60">{row.requester.full_name} · {dateLabel(row.created_at)}</p>
        {data.canReview && row.status === "Pending" && <div className="mt-3 flex gap-2">
          <button disabled={busy} onClick={() => void send("PATCH", { id: row.id, status: "Approved" }, "اعتُمد الطلب.")} className="primary-button">موافقة</button>
          <button disabled={busy} onClick={() => void send("PATCH", { id: row.id, status: "Rejected" }, "رُفض الطلب.")} className="rounded-xl border border-[var(--border)] px-4 py-2">رفض</button>
        </div>}
        {data.canApply && row.status === "Approved" && <button disabled={busy} onClick={() => void send("PATCH", { id: row.id, status: "Applied" }, "سُجّل تطبيق التعديل.")} className="mt-3 rounded-xl border border-[var(--border)] px-4 py-2">تأكيد تطبيق التعديل</button>}
      </li>)}
    </ul>}
  </section>;
}
