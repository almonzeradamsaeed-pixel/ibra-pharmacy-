"use client";
import { useCallback, useEffect, useState } from "react";
import { Activity, Bot, Database, FlaskConical, Inbox, MessageCircle, Search, ShieldCheck, Sparkles } from "lucide-react";
import { api, dateLabel, Empty, Notice } from "./shared";

type Log = { id: string; agent_name: string; task_type: string | null; status: string | null; created_at: string | null; input_summary: string | null; output_data: unknown; error_message: string | null; execution_time_ms: number | null };
type Data = {
  services: { database: string; assistantConfigured: boolean; researchConfigured: boolean; whatsappConfigured: boolean; telegramConfigured: boolean };
  stats: { users: number; logs: number; pendingApprovals: number; pendingIntake: number; activeResearch: number };
  recentLogs: Log[];
};

export default function OverviewPanel({ onNotice }: { onNotice: Notice }) {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reviewResult, setReview] = useState("");
  const [selectedLog, setSelectedLog] = useState<Log | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api<Data>("/api/control-room")); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر تحميل لوحة النظام."); }
    finally { setLoading(false); }
  }, [onNotice]);
  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);
  const review = async () => {
    setBusy(true);
    try { const result = await api<{ log?: { output_data?: unknown } }>("/api/pharmadol", { method: "POST", body: JSON.stringify({ action: "system_review" }) }); const output = result.log?.output_data; const reply = output && typeof output === "object" && "reply" in output && typeof output.reply === "string" ? output.reply : "اكتملت المراجعة."; setReview(reply); onNotice("اكتملت المراجعة؛ النتيجة اقتراح للمسؤول فقط."); await load(); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر تشغيل المراجعة."); }
    finally { setBusy(false); }
  };
  const stats = data?.stats;
  const cards = [
    ["اقتراحات تنتظر اعتمادك", stats?.pendingApprovals ?? 0, ShieldCheck, "text-amber-300"],
    ["رسائل واردة للمراجعة", stats?.pendingIntake ?? 0, Inbox, "text-sky-300"],
    ["موضوعات بحث نشطة", stats?.activeResearch ?? 0, Search, "text-violet-300"],
    ["سجلات النظام", stats?.logs ?? 0, Activity, "text-emerald-300"],
  ] as const;
  return <div className="space-y-6">
    <section className="rounded-3xl border border-emerald-300/15 bg-gradient-to-bl from-emerald-400/15 via-[#10241e] to-[#0b1714] p-6 md:p-8"><div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div className="max-w-2xl"><div className="mb-3 flex items-center gap-2 text-xs font-semibold text-emerald-300"><Sparkles size={15}/> مركز تطوير Pharmadol</div><h2 className="text-2xl font-bold leading-relaxed text-white md:text-3xl">نظام يعمل بذكاء، والقرار يبقى بيدك.</h2><p className="mt-3 text-sm leading-7 text-slate-300">ناقش التحسينات، استقبل البيانات التشغيلية، واطّلع على بحث موثق. الاقتراحات تنتظر اعتماد المسؤول.</p></div><button onClick={review} disabled={busy || !data?.services.assistantConfigured} className="flex items-center justify-center gap-2 rounded-xl bg-emerald-300 px-4 py-3 text-sm font-bold text-[#062018] disabled:opacity-50"><Sparkles size={17}/>{busy ? "جارٍ التحليل…" : "مراجعة النظام بالـ AI"}</button></div></section>
    {reviewResult && <section className="rounded-2xl border border-violet-300/20 bg-violet-300/[0.05] p-5"><h3 className="mb-2 font-bold text-violet-200">نتيجة مراجعة AI</h3><p className="whitespace-pre-wrap text-sm leading-7 text-slate-200">{reviewResult}</p><p className="mt-3 text-xs text-slate-500">توصية للمراجعة فقط؛ لم يتغير أي سجل.</p></section>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([title, value, Icon, color]) => <div key={title} className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><div className="flex items-center justify-between"><span className="text-xs text-slate-400">{title}</span><Icon size={19} className={color}/></div><div className="mt-4 text-3xl font-bold text-white">{loading ? "…" : value}</div></div>)}</section>
    <section className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]"><div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><div className="mb-4 flex items-center justify-between"><h3 className="font-bold text-white">آخر نشاط للنظام</h3><span className="text-xs text-slate-500">من قاعدة البيانات</span></div><div className="space-y-2">{data?.recentLogs?.length ? data.recentLogs.map((log) => <button type="button" key={log.id} onClick={() => setSelectedLog(log)} className="flex w-full items-center gap-3 rounded-xl bg-black/15 p-3 text-right hover:bg-white/5 focus-visible:outline focus-visible:outline-emerald-300"><span className={`h-2 w-2 rounded-full ${log.status === "error" ? "bg-rose-400" : "bg-emerald-300"}`}/><div className="min-w-0 flex-1"><div className="truncate text-sm text-slate-200">{log.task_type ?? "نشاط AI"} · {log.agent_name}</div><div className="mt-1 text-[11px] text-slate-500">{dateLabel(log.created_at)}</div></div><span className="text-xs text-slate-500">{log.status ?? "—"}</span></button>) : <Empty>لا توجد سجلات بعد.</Empty>}</div></div>
      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><h3 className="mb-4 font-bold text-white">اتصال الخدمات</h3><Service icon={Database} label="قاعدة البيانات" value="متصلة" ready={data?.services.database === "connected"}/><Service icon={Bot} label="مساعد DeepSeek" value={data?.services.assistantConfigured ? "مهيأ" : "أضف المفتاح"} ready={!!data?.services.assistantConfigured}/><Service icon={FlaskConical} label="البحث بالمصادر" value={data?.services.researchConfigured ? "مهيأ" : "يحتاج مفاتيح"} ready={!!data?.services.researchConfigured}/><Service icon={MessageCircle} label="WhatsApp" value={data?.services.whatsappConfigured ? "مهيأ" : "بانتظار الإعداد"} ready={!!data?.services.whatsappConfigured}/><Service icon={MessageCircle} label="Telegram" value={data?.services.telegramConfigured ? "مهيأ" : "بانتظار الإعداد"} ready={!!data?.services.telegramConfigured}/></div>
    </section>
    {selectedLog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setSelectedLog(null)} onKeyDown={(event) => { if (event.key === "Escape") setSelectedLog(null); }} tabIndex={-1}>
      <section role="dialog" aria-modal="true" aria-labelledby="log-detail-title" onClick={(event) => event.stopPropagation()} className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#0b1714] p-5 shadow-2xl">
        <header className="mb-4 flex items-start justify-between gap-4">
          <div><h2 id="log-detail-title" className="font-bold text-white">تفاصيل سجل الذكاء الاصطناعي</h2><p className="mt-1 text-xs text-slate-400">{selectedLog.agent_name} · {selectedLog.task_type || "نشاط AI"}</p></div>
          <button type="button" onClick={() => setSelectedLog(null)} className="rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-200">إغلاق</button>
        </header>
        <div className="mb-4 grid gap-2 text-xs text-slate-400 sm:grid-cols-3"><p>الحالة: {selectedLog.status || "—"}</p><p>الوقت: {dateLabel(selectedLog.created_at)}</p><p>المدة: {selectedLog.execution_time_ms == null ? "—" : selectedLog.execution_time_ms + " ms"}</p></div>
        {selectedLog.input_summary && <section className="mb-4"><h3 className="mb-2 text-sm font-semibold text-slate-200">المدخل</h3><p className="whitespace-pre-wrap rounded-xl bg-black/20 p-3 text-sm leading-6 text-slate-300">{selectedLog.input_summary}</p></section>}
        {selectedLog.output_data != null && <section className="mb-4"><h3 className="mb-2 text-sm font-semibold text-slate-200">المخرجات</h3><pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-black/20 p-3 text-xs leading-6 text-slate-300">{JSON.stringify(selectedLog.output_data, null, 2)}</pre></section>}
        {selectedLog.error_message && <section><h3 className="mb-2 text-sm font-semibold text-rose-200">رسالة الخطأ</h3><p className="whitespace-pre-wrap rounded-xl bg-rose-950/30 p-3 text-sm text-rose-200">{selectedLog.error_message}</p></section>}
      </section>
    </div>}
  </div>;
}

function Service({ icon: Icon, label, value, ready }: { icon: typeof Activity; label: string; value: string; ready: boolean }) { return <div className="flex items-center gap-3 border-t border-white/[0.06] py-3 first:border-0"><Icon size={17} className="text-slate-500"/><span className="flex-1 text-sm text-slate-300">{label}</span><span className={`text-xs ${ready ? "text-emerald-300" : "text-amber-300"}`}>{ready ? "●" : "○"} {value}</span></div>; }


