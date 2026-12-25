"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, KeyRound, ShieldCheck, X } from "lucide-react";
import { api, dateLabel, Empty, Notice, statusLabel } from "./shared";

type Option = { id: string; label: string; operation: string; payload?: unknown };
type Proposal = { id: string; action: string; status: string | null; request_data: unknown; decision_data?: unknown; requested_at: string | null };
type MfaSetup = { secret: string; otpauth_url: string };
export default function ApprovalsPanel({ onNotice }: { onNotice: Notice }) {
  const [items, setItems] = useState<Proposal[]>([]);
  const [allowed, setAllowed] = useState(false);
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [setupCode, setSetupCode] = useState("");
  const [setupBusy, setSetupBusy] = useState(false);
  const refresh = useCallback(async () => {
    try { const data = await api<{ approvals: Proposal[]; canApprove: boolean; mfaEnabled: boolean }>("/api/approvals"); setItems(data.approvals); setAllowed(data.canApprove); setMfaEnabled(data.mfaEnabled); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر تحميل الموافقات."); }
    finally { setLoading(false); }
  }, [onNotice]);
  useEffect(() => {
    const timer = setTimeout(() => { void refresh(); }, 0);
    return () => clearTimeout(timer);
  }, [refresh]);
  const beginMfa = async () => {
    const password = window.prompt("أدخل كلمة المرور لإعداد المصادقة الثنائية:");
    if (!password) return;
    setSetupBusy(true);
    try { const data = await api<MfaSetup>("/api/auth/mfa/setup", { method: "POST", body: JSON.stringify({ password }) }); setSetup(data); setSetupCode(""); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر بدء إعداد MFA."); }
    finally { setSetupBusy(false); }
  };
  const confirmMfa = async () => {
    setSetupBusy(true);
    try { await api("/api/auth/mfa/confirm", { method: "POST", body: JSON.stringify({ code: setupCode }) }); setSetup(null); setSetupCode(""); setMfaEnabled(true); onNotice("تم تفعيل المصادقة الثنائية. استخدم رمزًا جديدًا عند كل اعتماد."); await refresh(); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر تأكيد رمز MFA."); }
    finally { setSetupBusy(false); }
  };
  const decide = async (item: Proposal, decision: "approve" | "reject", option?: Option) => {
    const data = item.request_data && typeof item.request_data === "object" ? item.request_data as Record<string, unknown> : {};
    const summary = typeof data.summary === "string" ? data.summary : item.action;
    const confirmation = decision === "approve" ? `إصدار تصريح قصير الصلاحية للخيار «${option?.label ?? summary}»؟\nلن ينفّذ هذا الزر التغيير؛ سيستهلكه عامل التنفيذ الداخلي بعد التحقق.` : `رفض الاقتراح؟ لن يصدر أي تصريح.`;
    if (!window.confirm(confirmation)) return;
    const totp = window.prompt("أدخل رمز المصادقة الثنائية الحالي للمسؤول:");
    if (!totp) return;
    setBusy(item.id);
    try {
      if (decision === "approve") await api(`/v1/approvals/${item.id}/approve/${encodeURIComponent(option?.id ?? "approve")}`, { method: "POST", body: JSON.stringify({ totp, approval_note: "اعتماد بشري من غرفة الموافقات" }) });
      else await api(`/v1/approvals/${item.id}/reject`, { method: "POST", body: JSON.stringify({ totp, reason: "رفض بشري من غرفة الموافقات", action: "restart_debate" }) });
      onNotice(decision === "approve" ? "صدر تصريح أحادي الاستخدام لخمس دقائق؛ التنفيذ الداخلي سيسجل إيصالًا." : "رُفض القرار ولم يصدر تصريح.");
      await refresh();
    } catch (error) { onNotice(error instanceof Error ? error.message : "تعذر حفظ القرار."); }
    finally { setBusy(""); }
  };
  const labels: Record<string, string> = { "medicine.create": "إضافة دواء", "supplier.create": "إضافة مورد", "inventory.add_batch": "إضافة تشغيلة للمخزون", "supplier_quote.create": "تسجيل عرض مورد", "sale.discount": "خصم على فاتورة" };
  return <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="font-bold text-white">المراجعة والتصاريح</h2><p className="mt-1 text-xs text-slate-500">الاعتماد يصدر تصريحًا؛ حوض التنفيذ الداخلي يتحقق منه قبل التغيير.</p></div><span className={`rounded-full px-3 py-1 text-xs ${allowed && mfaEnabled ? "bg-emerald-300/10 text-emerald-200" : "bg-amber-300/10 text-amber-200"}`}>{!allowed ? "المشاهدة فقط" : mfaEnabled ? "MFA مفعّل" : "يلزم إعداد MFA"}</span></div>
    {allowed && !mfaEnabled && <div className="mb-4 rounded-xl border border-amber-500/25 bg-amber-300/10 p-4"><div className="flex items-start gap-3"><ShieldCheck size={19} className="mt-0.5 text-amber-700"/><div className="flex-1"><b className="text-sm">حماية الموافقات برمز ثنائي</b><p className="mt-1 text-xs leading-6 text-slate-500">لن تتاح أزرار الاعتماد قبل تفعيل تطبيق المصادقة. يُطلب رمز حديث عند كل قرار.</p><button onClick={beginMfa} disabled={setupBusy} className="mt-2 inline-flex items-center gap-2 rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><KeyRound size={14}/>{setupBusy ? "جارٍ الإعداد…" : "إعداد المصادقة الثنائية"}</button></div></div>
      {setup && <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3"><p className="text-xs leading-6">أضف السر التالي يدويًا إلى تطبيق المصادقة ثم أدخل الرمز الظاهر. يظهر السر هنا أثناء الإعداد فقط.</p><code dir="ltr" className="my-2 block select-all rounded bg-[var(--soft)] p-2 text-center text-sm font-bold tracking-[.2em]">{setup.secret}</code><label className="block text-xs">رمز التطبيق<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={setupCode} onChange={(event) => setSetupCode(event.target.value.replace(/\D/g, ""))} className="field mt-2" placeholder="000000"/></label><button onClick={confirmMfa} disabled={setupBusy || setupCode.length !== 6} className="mt-3 rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">تأكيد وتفعيل</button></div>}
    </div>}
    {loading ? <Empty>جارٍ التحميل…</Empty> : items.length === 0 ? <Empty>لا توجد قرارات معلقة. الاقتراحات المعتمدة بشريًا تمر عبر تصريح قصير ثم حوض التنفيذ.</Empty> : <div className="space-y-3">{items.map((item) => { const data = item.request_data && typeof item.request_data === "object" ? item.request_data as Record<string, unknown> : {}; const decision = item.decision_data && typeof item.decision_data === "object" ? item.decision_data as Record<string, unknown> : {}; const packet = data.packet && typeof data.packet === "object" ? data.packet as Record<string, unknown> : {}; const fallback: Option[] = [{ id: "approve", label: typeof data.summary === "string" ? data.summary : item.action, operation: typeof data.operation === "string" ? data.operation : item.action, payload: data.payload }]; const options = Array.isArray(data.options) && data.options.length ? data.options as Option[] : fallback; const objections = Array.isArray(packet.residual_objections) ? packet.residual_objections : []; return <article key={item.id} className="rounded-xl border border-amber-300/15 bg-amber-300/[0.035] p-4">
      {objections.length > 0 && <div className="mb-3 rounded-lg border border-rose-500/20 bg-rose-500/5 p-3"><b className="text-xs text-rose-700">اعتراضات متبقية — اقرأها قبل القرار</b><ul className="mt-2 space-y-1 text-xs leading-5">{objections.map((entry, index) => { const row = entry && typeof entry === "object" ? entry as Record<string, unknown> : {}; return <li key={index}>• {String(row.agent ?? "مراجع")}: {String(row.objection ?? "اعتراض مسجل")} <span className="opacity-60">({String(row.severity ?? "مراجعة")})</span></li>; })}</ul></div>}
      {typeof packet.minority_report === "string" && <div className="mb-3 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3"><b className="text-xs">تقرير الأقلية</b><p className="mt-1 text-xs leading-5">{packet.minority_report}</p></div>}
      <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-amber-300/10 px-2.5 py-1 text-xs text-amber-200">{labels[item.action] ?? item.action}</span><span className="text-[11px] text-slate-500">{dateLabel(item.requested_at)}</span><span className="mr-auto text-xs text-slate-400">ثقة AI: {typeof data.confidence === "number" ? `${Math.round(data.confidence * 100)}%` : "غير محددة"}</span></div>
      <h3 className="mt-3 font-semibold text-white">{typeof data.summary === "string" ? data.summary : "اقتراح يحتاج مراجعة"}</h3><p className="mt-2 text-xs text-slate-500">الفائز: {String(packet.winner ?? "—")} · التالي: {String(packet.runner_up ?? "—")} · الحزمة غير قابلة للتنفيذ بذاتها.</p>
      <pre className="mt-3 max-h-56 overflow-auto rounded-lg bg-[#07110f] p-3 text-xs leading-6 text-slate-400">{JSON.stringify(data.payload ?? options.map(({ id, label, operation, payload }) => ({ id, label, operation, payload })), null, 2)}</pre>
      {item.status === "pending" && <div className="mt-4 flex flex-wrap gap-2">{options.map((option) => <button key={option.id} onClick={() => decide(item, "approve", option)} disabled={!allowed || !mfaEnabled || !!busy} className="flex items-center gap-2 rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-[#062018] disabled:opacity-40"><Check size={15}/> إصدار تصريح: {option.label}</button>)}<button onClick={() => decide(item, "reject")} disabled={!allowed || !mfaEnabled || !!busy} className="flex items-center gap-2 rounded-lg border border-rose-300/20 px-3 py-2 text-xs text-rose-200 disabled:opacity-40"><X size={15}/> رفض بلا تصريح</button></div>}
      <div className="mt-3 text-[11px] text-slate-500">الحالة: {statusLabel(item.status)}{decision.execution_status === "queued" ? " · تصريح صدر، ينتظر دورة حوض التنفيذ" : decision.execution_status === "executed" ? ` · نُفّذ وإيصال ${String(decision.receipt_id ?? "")}` : decision.execution_status === "failed" ? " · لم ينجح التنفيذ؛ راجع سجل الإيصال" : ""}</div>
    </article>; })}</div>}
  </section>;
}