"use client";

import { useState } from "react";
import { api, Empty, type Notice } from "./shared";

export type Category = { name: string; is_active: boolean; count: number };

export default function CategoriesDialog({ categories, onChange, onClose, onNotice }: { categories: Category[]; onChange: () => Promise<void>; onClose: () => void; onNotice: Notice }) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ name: string; value: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (method: "POST" | "PATCH", body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api("/api/categories", { method, body: JSON.stringify(body) });
      setName("");
      setEditing(null);
      await onChange();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر حفظ الفئة.");
    } finally {
      setBusy(false);
    }
  };

  return <div role="dialog" aria-modal="true" aria-label="إدارة الفئات" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
    <div className="max-h-[85vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-[var(--surface)] p-5">
      <div><h3 className="font-bold">إدارة الفئات</h3><p className="mt-1 text-xs text-slate-400">تُستخدم الفئات لتصفية الأدوية والتقارير.</p></div>
      <form onSubmit={(event) => { event.preventDefault(); void send("POST", { name }); }} className="flex gap-2">
        <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} placeholder="اسم الفئة الجديدة" className="field"/>
        <button disabled={busy} className="primary-button">إضافة</button>
      </form>
      {categories.length === 0 ? <Empty>لا توجد فئات.</Empty> : categories.map((category) => <div key={category.name} className="flex items-center gap-3 border-t border-white/[0.07] pt-3 text-sm">
        {editing?.name === category.name ? <>
          <input value={editing.value} onChange={(event) => setEditing({ name: category.name, value: event.target.value })} maxLength={100} aria-label="الاسم الجديد" className="field flex-1"/>
          <button type="button" disabled={busy} onClick={() => void send("PATCH", { name: category.name, new_name: editing.value })} className="text-emerald-300">حفظ</button>
          <button type="button" onClick={() => setEditing(null)}>إلغاء</button>
        </> : <>
          <span className={category.is_active ? "flex-1" : "flex-1 text-slate-500 line-through"}>{category.name} <span className="text-xs text-slate-500">({category.count})</span></span>
          <button type="button" onClick={() => setEditing({ name: category.name, value: category.name })} className="text-sky-300">إعادة تسمية</button>
          <button type="button" disabled={busy} onClick={() => void send("PATCH", { name: category.name, is_active: !category.is_active })} className="text-rose-300">{category.is_active ? "تعطيل" : "تفعيل"}</button>
        </>}
      </div>)}
      <button type="button" onClick={onClose} className="w-full rounded-lg border border-white/10 px-3 py-2 text-sm">إغلاق</button>
    </div>
  </div>;
}
