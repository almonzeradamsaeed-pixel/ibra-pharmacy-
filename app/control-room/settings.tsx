"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { api, Empty, Notice } from "./shared";

type Medicine = { id: string; name_ar: string; name_en: string | null };
type Setting = {
  medicine_id: string;
  reorder_level: number;
  target_stock: number;
  lead_time_days: number;
  medicines: Medicine;
};

export default function SystemSettingsPanel({ onNotice }: { onNotice: Notice }) {
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [settings, setSettings] = useState<Setting[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [medicineData, settingData] = await Promise.all([
        api<{ medicines: Medicine[] }>("/api/medicines"),
        api<{ settings: Setting[] }>("/api/reorder-settings"),
      ]);
      setMedicines(medicineData.medicines);
      setSettings(settingData.settings);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تحميل إعدادات النظام.");
    } finally {
      setLoading(false);
    }
  }, [onNotice]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const rows = useMemo(() => medicines
    .filter((medicine) => `${medicine.name_ar} ${medicine.name_en ?? ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .map((medicine) => ({
      medicine,
      setting: settings.find((item) => item.medicine_id === medicine.id),
    })), [medicines, query, settings]);

  const save = async (event: React.FormEvent<HTMLFormElement>, medicine: Medicine) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(medicine.id);
    try {
      await api("/api/reorder-settings", {
        method: "PUT",
        body: JSON.stringify({
          medicine_id: medicine.id,
          reorder_level: Number(form.get("reorder_level")),
          target_stock: Number(form.get("target_stock")),
          lead_time_days: Number(form.get("lead_time_days")),
        }),
      });
      onNotice(`تم تحديث إعداد إعادة الطلب: ${medicine.name_ar}.`);
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر حفظ الإعداد.");
    } finally {
      setBusy("");
    }
  };

  return <section className="space-y-5">
    <header className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="text-xl font-bold">إعدادات النظام</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">إعدادات إعادة الطلب محصورة بمدير النظام، وتُسجل كل التغييرات للمراجعة.</p>
    </header>
    <label className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4">
      <Search size={17} className="text-[var(--muted)]" />
      <span className="sr-only">ابحث عن دواء أو إعداد</span>
      <input value={query} onChange={(event) => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent py-3 outline-none" placeholder="ابحث عن إعداد أو دواء…" />
    </label>
    {loading ? <Empty>جارٍ تحميل الإعدادات…</Empty> : rows.length === 0 ? <Empty>لا توجد نتائج مطابقة.</Empty> : <div className="space-y-3">
      {rows.map(({ medicine, setting }) => <form key={medicine.id} onSubmit={(event) => void save(event, medicine)} className="grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 md:grid-cols-[minmax(0,1fr)_130px_130px_130px_auto] md:items-end">
        <div><h3 className="font-semibold">{medicine.name_ar}</h3>{medicine.name_en && <p className="mt-1 text-xs text-[var(--muted)]">{medicine.name_en}</p>}</div>
        <label className="text-xs text-[var(--muted)]">حد إعادة الطلب<input name="reorder_level" type="number" min="0" step="1" required defaultValue={setting?.reorder_level ?? 0} className="field mt-1" /></label>
        <label className="text-xs text-[var(--muted)]">المخزون المستهدف<input name="target_stock" type="number" min="0" step="1" required defaultValue={setting?.target_stock ?? 0} className="field mt-1" /></label>
        <label className="text-xs text-[var(--muted)]">مهلة التوريد (يوم)<input name="lead_time_days" type="number" min="1" max="365" required defaultValue={setting?.lead_time_days ?? 7} className="field mt-1" /></label>
        <button disabled={busy === medicine.id} className="primary-button">{busy === medicine.id ? "جارٍ الحفظ…" : "حفظ"}</button>
      </form>)}
    </div>}
  </section>;
}
