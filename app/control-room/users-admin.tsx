"use client";

import { useState } from "react";
import { api, Notice } from "./shared";

type Person = { id: string; username: string; full_name: string; is_active: boolean | null };
type Branch = { id: string; name: string };

const ROLES = [["employee", "موظف / كاشير"], ["pharmacist", "صيدلي"], ["branch_manager", "مدير فرع"], ["system_admin", "مدير النظام"]];

/** إدارة المستخدمين لمدير النظام؛ الصلاحية تُفرض في /api/users. */
export default function UsersAdmin({ users, branches, currentUserId, onNotice, onChanged }: { users: Person[]; branches: Branch[]; currentUserId: string; onNotice: Notice; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [targetId, setTargetId] = useState("");
  const target = users.find((person) => person.id === targetId);

  const run = async (method: "POST" | "PATCH", body: Record<string, unknown>, message: string) => {
    setBusy(true);
    try {
      await api("/api/users", { method, body: JSON.stringify(body) });
      onNotice(message);
      await onChanged();
      return true;
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تنفيذ العملية.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const create = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await run("POST", Object.fromEntries(new FormData(form).entries()), "أُنشئ المستخدم.")) form.reset();
  };

  const resetPassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password") ?? "");
    if (await run("PATCH", { id: targetId, password }, "تغيرت كلمة المرور وأُلغيت جلساته.")) form.reset();
  };

  return <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.035] p-5 xl:col-span-2">
    <h3 className="font-bold text-white">إدارة المستخدمين</h3>
    <form onSubmit={(event) => void create(event)} className="grid gap-3 md:grid-cols-3">
      <input name="username" required minLength={3} maxLength={50} pattern="[A-Za-z0-9._\-]+" autoComplete="off" placeholder="اسم الدخول (إنجليزي)" className="field" />
      <input name="fullName" required maxLength={100} placeholder="الاسم الكامل" className="field" />
      <input name="password" type="password" required minLength={12} autoComplete="new-password" placeholder="كلمة المرور (12 حرفًا على الأقل)" className="field" />
      <select name="role" required className="field">{ROLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <select name="branchId" className="field"><option value="">بلا فرع</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
      <button disabled={busy} className="primary-button">إنشاء مستخدم</button>
    </form>
    <div className="space-y-3 border-t border-white/[0.07] pt-4">
      <select value={targetId} onChange={(event) => setTargetId(event.target.value)} className="field"><option value="">اختر مستخدمًا لتعديله</option>{users.filter((person) => person.id !== currentUserId).map((person) => <option key={person.id} value={person.id}>{person.full_name} ({person.username})</option>)}</select>
      {target && <>
        <form key={target.id} onSubmit={(event) => void resetPassword(event)} className="flex flex-wrap gap-3">
          <input name="password" type="password" required minLength={12} autoComplete="new-password" placeholder="كلمة مرور جديدة" className="field flex-1" />
          <button disabled={busy} className="primary-button">تغيير كلمة المرور</button>
        </form>
        <div className="flex gap-4 text-sm">
          <button type="button" disabled={busy} onClick={() => { if (window.confirm(`${target.is_active === false ? "تفعيل" : "إيقاف"} حساب ${target.full_name}؟`)) void run("PATCH", { id: target.id, isActive: target.is_active === false }, "تم تحديث حالة الحساب."); }} className="text-rose-300">{target.is_active === false ? "تفعيل الحساب" : "إيقاف الحساب"}</button>
          <button type="button" disabled={busy} onClick={() => { if (window.confirm(`إعادة ضبط المصادقة الثنائية لـ ${target.full_name}؟`)) void run("PATCH", { id: target.id, resetMfa: true }, "أُعيد ضبط المصادقة الثنائية."); }} className="text-slate-300">إعادة ضبط المصادقة الثنائية</button>
        </div>
      </>}
    </div>
  </div>;
}
