"use client";

import { useCallback, useEffect, useState } from "react";
import { api, Empty, Notice } from "./shared";

type UserProfile = { id: string; username: string; fullName: string; role: string };
type Notification = { id: string; label: string; count: number; section: "approvals" | "ai" };

export function ProfilePanel({ onNotice, onNameChange }: { onNotice: Notice; onNameChange: (name: string) => void }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await api<{ user: UserProfile }>("/api/auth/session");
      setUser(data.user);
      setName(data.user.fullName);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تحميل الملف الشخصي.");
    }
  }, [onNotice]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const data = await api<{ user: UserProfile }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ fullName: name }),
      });
      setUser(data.user);
      setName(data.user.fullName);
      onNameChange(data.user.fullName);
      onNotice("تم تحديث اسم الملف الشخصي.");
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر حفظ الملف الشخصي.");
    } finally {
      setBusy(false);
    }
  };

  return <section className="max-w-2xl space-y-5">
    <header className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="text-xl font-bold">الملف الشخصي</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">عدّل الاسم الظاهر المرتبط بحسابك.</p>
    </header>
    {!user ? <Empty>جارٍ تحميل الملف الشخصي…</Empty> : <form onSubmit={(event) => void save(event)} className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <label className="block text-sm">الاسم الظاهر<input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required className="field mt-2" /></label>
      <label className="block text-sm">اسم المستخدم<input value={user.username} readOnly className="field mt-2 opacity-70" /></label>
      <label className="block text-sm">الدور<input value={user.role} readOnly className="field mt-2 opacity-70" /></label>
      <button disabled={busy || name.trim() === user.fullName} className="primary-button">{busy ? "جارٍ الحفظ…" : "حفظ الملف الشخصي"}</button>
    </form>}
  </section>;
}

export function NotificationsPanel({ onNotice, onNavigate }: { onNotice: Notice; onNavigate: (section: "approvals" | "ai") => void }) {
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api<{ items: Notification[] }>("/api/notifications")
      .then((data) => { if (active) setItems(data.items); })
      .catch((error: unknown) => onNotice(error instanceof Error ? error.message : "تعذر تحميل الإشعارات."))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [onNotice]);

  return <section className="max-w-3xl space-y-4">
    <header className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="text-xl font-bold">الإشعارات</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">العناصر التي تحتاج مراجعة أو قرارًا.</p>
    </header>
    {loading ? <Empty>جارٍ تحميل الإشعارات…</Empty> : items.length === 0 ? <Empty>لا توجد عناصر معلقة حاليًا.</Empty> : items.map((item) => <button key={item.id} onClick={() => onNavigate(item.section)} className="flex w-full items-center gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-right hover:bg-[var(--soft)]">
      <span className="min-w-0 flex-1"><b className="block">{item.label}</b><span className="mt-1 block text-xs text-[var(--muted)]">اضغط للانتقال إلى قائمة المراجعة</span></span>
      <strong className="grid h-9 min-w-9 place-items-center rounded-full bg-[var(--primary)] px-2 text-sm text-white">{item.count}</strong>
    </button>)}
  </section>;
}
