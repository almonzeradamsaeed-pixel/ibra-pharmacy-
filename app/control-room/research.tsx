"use client";
import { useCallback, useEffect, useState } from "react";
import { Clock3, FlaskConical, Plus, RefreshCw } from "lucide-react";
import { api, dateLabel, Empty, Notice, statusLabel } from "./shared";

type Run = { id: string; status: string; summary: string | null; sources: unknown; created_at: string | null; error_message: string | null };
type Topic = { id: string; title: string; query: string; cadence_hours: number; next_run_at: string | null; runs: Run[] };
export default function ResearchPanel({ onNotice }: { onNotice: Notice }) {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [configured, setConfigured] = useState(false);
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [cadence, setCadence] = useState(24);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const refresh = useCallback(async () => {
    try { const data = await api<{ topics: Topic[]; configured: boolean }>("/api/research"); setTopics(data.topics); setConfigured(data.configured); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر تحميل البحث."); }
    finally { setLoading(false); }
  }, [onNotice]);
  useEffect(() => {
    const timer = setTimeout(() => { void refresh(); }, 0);
    return () => clearTimeout(timer);
  }, [refresh]);
  const add = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy("add");
    try { await api("/api/research", { method: "POST", body: JSON.stringify({ title, query, cadence_hours: cadence }) }); setTitle(""); setQuery(""); onNotice("حُفظ الموضوع وسيبدأ البحث حسب الجدول."); await refresh(); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر حفظ الموضوع."); }
    finally { setBusy(""); }
  };
  const runNow = async (id: string) => {
    setBusy(id);
    try { await api(`/api/research/${id}/run`, { method: "POST" }); onNotice("اكتمل البحث وحُفظ الملخص وروابط المصادر."); await refresh(); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر إكمال البحث."); }
    finally { setBusy(""); }
  };
  return <div className="space-y-5">
    <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><div className="mb-3 flex items-center gap-2"><FlaskConical size={19} className="text-violet-300"/><h2 className="font-bold text-white">بحث دوري لتحسين النظام</h2></div><p className="mb-4 text-xs leading-6 text-slate-400">يبحث في الويب ثم يلخص مع روابط المصادر. الموضوع محصور في النظام والعمل، ولا يصدر قرارات طبية أو مالية.</p>{!configured && <div className="mb-4 rounded-xl bg-amber-300/[0.07] p-3 text-xs leading-6 text-amber-200">أضف TAVILY_API_KEY وDEEPSEEK_API_KEY لتفعيل البحث.</div>}<form onSubmit={add} className="grid gap-3 md:grid-cols-2"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={250} required placeholder="عنوان الموضوع: تقليل أخطاء إدخال المخزون" className="rounded-xl border border-white/10 bg-[#07110f] px-4 py-3 text-sm text-white outline-none placeholder:text-slate-600"/><select value={cadence} onChange={(e) => setCadence(Number(e.target.value))} className="rounded-xl border border-white/10 bg-[#07110f] px-4 py-3 text-sm text-white"><option value={6}>كل 6 ساعات</option><option value={12}>كل 12 ساعة</option><option value={24}>يوميًا</option><option value={72}>كل 3 أيام</option><option value={168}>أسبوعيًا</option></select><input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={500} required placeholder="عبارة البحث في الويب" className="rounded-xl border border-white/10 bg-[#07110f] px-4 py-3 text-sm text-white outline-none placeholder:text-slate-600 md:col-span-2"/><button disabled={busy === "add"} className="flex items-center justify-center gap-2 rounded-xl bg-violet-300 px-4 py-3 text-sm font-bold text-[#180c25] disabled:opacity-50 md:col-span-2"><Plus size={17}/> إضافة موضوع بحث</button></form></section>
    <section className="space-y-3">{loading ? <Empty>جارٍ تحميل الموضوعات…</Empty> : topics.length === 0 ? <Empty>أضف أول موضوع ليبدأ البحث الدوري.</Empty> : topics.map((topic) => { const latest = topic.runs?.[0]; const sources = Array.isArray(latest?.sources) ? latest.sources as Array<Record<string, unknown>> : []; return <article key={topic.id} className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-bold text-white">{topic.title}</h3><p className="mt-2 text-xs leading-6 text-slate-400">{topic.query}</p><p className="mt-2 text-[11px] text-slate-500">كل {topic.cadence_hours} ساعة · التالي: {dateLabel(topic.next_run_at)}</p></div><button onClick={() => runNow(topic.id)} disabled={!configured || !!busy} className="flex shrink-0 items-center gap-2 rounded-lg border border-violet-300/20 px-3 py-2 text-xs text-violet-200 hover:bg-violet-300/10 disabled:opacity-40"><RefreshCw size={14}/>{busy === topic.id ? "جارٍ البحث…" : "ابحث الآن"}</button></div>{latest && <div className="mt-4 border-t border-white/[0.07] pt-4"><div className="mb-2 flex items-center gap-2 text-xs text-slate-400"><Clock3 size={14}/>{statusLabel(latest.status)} · {dateLabel(latest.created_at)}</div>{latest.summary && <p className="whitespace-pre-wrap text-sm leading-7 text-slate-200">{latest.summary}</p>}{latest.error_message && <p className="text-sm text-rose-300">{latest.error_message}</p>}{sources.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{sources.map((source, index) => typeof source.url === "string" && <a key={index} href={source.url} target="_blank" rel="noreferrer" className="rounded-lg bg-white/5 px-3 py-2 text-xs text-sky-200 hover:bg-white/10">{String(source.title ?? "مصدر")}</a>)}</div>}</div>}</article>; })}</section>
  </div>;
}
