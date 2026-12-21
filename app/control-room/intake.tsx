"use client";
import { useCallback, useEffect, useState } from "react";
import { ArrowDownToLine, Download, X } from "lucide-react";
import { api, dateLabel, Empty, Notice, statusLabel } from "./shared";

type Attachment = { id: string; file_name: string; content_type: string; file_size: number };
type AttachmentDraft = { fileName: string; mimeType: string; size: number; data: string };
type RecordItem = { id: string; channel: string; content: string; status: string; received_at: string | null; parsed_data: unknown; attachments: Attachment[] };

async function toBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

export default function IntakePanel({ onNotice }: { onNotice: Notice }) {
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [content, setContent] = useState("");
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [fileBusy, setFileBusy] = useState(false);
  const refresh = useCallback(async () => {
    try { const data = await api<{ records: RecordItem[] }>("/api/intake"); setRecords(data.records); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر تحميل الوارد."); }
    finally { setLoading(false); }
  }, [onNotice]);
  useEffect(() => {
    const timer = setTimeout(() => { void refresh(); }, 0);
    return () => clearTimeout(timer);
  }, [refresh]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (!content.trim() && !attachments.length) return;
    setBusy("manual");
    try { await api("/api/intake", { method: "POST", body: JSON.stringify({ content, attachments }) }); setContent(""); setAttachments([]); onNotice("حُفظ المدخل ومرفقاته للمراجعة. لم تتغير بيانات الصيدلية."); await refresh(); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر الحفظ."); }
    finally { setBusy(""); }
  };
  const addFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const selected = Array.from(input.files ?? []);
    input.value = "";
    if (!selected.length) return;
    setFileBusy(true);
    try {
      const currentTotal = attachments.reduce((total, file) => total + file.size, 0);
      if (attachments.length + selected.length > 5) throw new Error("الحد الأقصى 5 مرفقات.");
      const total = currentTotal + selected.reduce((sum, file) => sum + file.size, 0);
      if (total > 5 * 1024 * 1024) throw new Error("إجمالي المرفقات لا يتجاوز 5 ميغابايت.");
      for (const file of selected) {
        if (file.size === 0 || file.size > 2 * 1024 * 1024) throw new Error(`حجم ${file.name} غير صالح؛ الحد الأقصى 2 ميغابايت للملف.`);
        const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
        const allowed = [".csv", ".txt", ".json", ".pdf", ".png", ".jpg", ".jpeg", ".webp"];
        if (!allowed.includes(extension)) throw new Error(`نوع الملف غير مدعوم: ${file.name}.`);
      }
      const drafts: AttachmentDraft[] = [];
      let hasTextContent = Boolean(content.trim());
      for (const file of selected) {
        const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
        const mimeType = extension === ".csv" ? "text/csv" : extension === ".txt" ? "text/plain" :
          extension === ".json" ? "application/json" : extension === ".pdf" ? "application/pdf" :
            extension === ".png" ? "image/png" : extension === ".webp" ? "image/webp" : "image/jpeg";
        drafts.push({ fileName: file.name, mimeType, size: file.size, data: await toBase64(file) });
        if ([".csv", ".txt", ".json"].includes(extension) && !hasTextContent) {
          const text = await file.text();
          const extracted = `FILE: ${file.name}\n${text}`;
          if (extracted.length <= 25000) {
            setContent(extracted);
            hasTextContent = true;
          }
          else onNotice("تم إرفاق الملف، لكن حجمه النصي يتجاوز حد التحليل؛ يمكن تنزيله ومراجعته دون إرساله إلى AI.");
        }
      }
      setAttachments((current) => [...current, ...drafts]);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "تعذر تجهيز الملف.");
    } finally {
      setFileBusy(false);
    }
  };
  const analyze = async (record: RecordItem) => {
    setBusy(record.id);
    try { const result = await api<{ proposal: unknown }>(`/api/intake/${record.id}/analyze`, { method: "POST" }); onNotice(result.proposal ? "أنشأ AI اقتراحًا؛ لن ينفذ قبل موافقة مسؤول." : "تم التحليل ويحتاج المدخل مراجعة يدوية."); await refresh(); }
    catch (error) { onNotice(error instanceof Error ? error.message : "تعذر التحليل."); }
    finally { setBusy(""); }
  };
  const channel: Record<string, string> = { manual: "يدوي", whatsapp: "WhatsApp", telegram: "Telegram" };
  return <div className="space-y-5">
    <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><div className="mb-3 flex items-center gap-2"><ArrowDownToLine size={19} className="text-sky-300"/><h2 className="font-bold text-white">إدخال يدوي</h2></div><p className="mb-4 text-xs leading-6 text-slate-400">أدخل عرض مورد أو جردًا أو ملاحظة تشغيلية. تُحفظ كمسودة للمراجعة، ولا تغيّر المخزون تلقائيًا. الملفات الأصلية تبقى مرفقة؛ النص في خانة المحتوى فقط يُرسل إلى AI عند طلب التحليل.</p><form onSubmit={submit} className="space-y-3"><label className="mb-3 block text-xs text-slate-400">إرفاق CSV / TXT / JSON / PDF أو صورة<input type="file" multiple accept=".csv,.txt,.json,.pdf,.png,.jpg,.jpeg,.webp,text/csv,text/plain,application/json,application/pdf,image/png,image/jpeg,image/webp" onChange={(event) => void addFiles(event)} disabled={fileBusy} className="field mt-2"/></label><textarea value={content} onChange={(event) => setContent(event.target.value)} maxLength={25000} rows={3} placeholder="مثال: وصلت تشغيلة جديدة من… الكمية… الصلاحية…" className="w-full rounded-xl border border-white/10 bg-[#07110f] p-4 text-sm text-white outline-none placeholder:text-slate-600 focus:border-emerald-300/40"/>{attachments.length > 0 && <ul className="space-y-2">{attachments.map((file, index) => <li key={`${file.fileName}-${index}`} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs"><span className="min-w-0 flex-1 truncate">{file.fileName} · {(file.size / 1024).toFixed(0)} KB</span><button type="button" onClick={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`إزالة ${file.fileName}`} className="text-rose-300"><X size={15}/></button></li>)}</ul>}<div className="flex flex-wrap items-center justify-between gap-3"><span className="text-[11px] text-amber-300">احذف بيانات المرضى وكلمات المرور قبل الإدخال أو التحليل.</span><button disabled={(!content.trim() && attachments.length === 0) || busy === "manual" || fileBusy} className="rounded-xl bg-emerald-300 px-4 py-2.5 text-sm font-bold text-[#062018] disabled:opacity-50">{busy === "manual" ? "جارٍ الحفظ…" : "حفظ للمراجعة"}</button></div></form></section>
    <section className="rounded-2xl border border-sky-300/15 bg-white/[0.035] p-5"><h2 className="mb-3 font-bold text-white">ربط WhatsApp وTelegram</h2><div className="grid gap-3 sm:grid-cols-2"><article className="rounded-xl border border-white/[0.07] p-4"><h3 className="font-semibold text-slate-100">Telegram</h3><code dir="ltr" className="mt-2 block break-all text-xs text-sky-200">/api/webhooks/telegram</code><p className="mt-2 text-xs leading-6 text-slate-400">اضبط عنوان الاستقبال مع سر التحقق في TELEGRAM_WEBHOOK_SECRET على الخادم.</p></article><article className="rounded-xl border border-white/[0.07] p-4"><h3 className="font-semibold text-slate-100">WhatsApp Cloud API</h3><code dir="ltr" className="mt-2 block break-all text-xs text-sky-200">/api/webhooks/whatsapp</code><p className="mt-2 text-xs leading-6 text-slate-400">اضبط WHATSAPP_VERIFY_TOKEN وWHATSAPP_APP_SECRET على الخادم، ثم اشترك في إشعارات الرسائل.</p></article></div><p className="mt-3 text-[11px] leading-6 text-amber-200">استخدم رابط HTTPS عامًّا. الرسائل تصل إلى الوارد للمراجعة؛ لا تُعدّل بيانات الصيدلية تلقائيًا. للمرفقات والملفات استخدم الرفع اليدوي أعلاه.</p></section>        <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><div className="mb-4 flex items-center justify-between"><h2 className="font-bold text-white">الوارد</h2><span className="text-xs text-slate-500">يدوي · WhatsApp · Telegram</span></div>{loading ? <Empty>جارٍ التحميل…</Empty> : records.length === 0 ? <Empty>لا توجد رسائل واردة.</Empty> : <div className="space-y-3">{records.map((record) => <article key={record.id} className="rounded-xl border border-white/[0.07] bg-black/10 p-4"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-sky-300/10 px-2.5 py-1 text-[11px] text-sky-200">{channel[record.channel] ?? record.channel}</span><span className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-slate-400">{statusLabel(record.status)}</span><span className="mr-auto text-[11px] text-slate-500">{dateLabel(record.received_at)}</span></div><p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-200">{record.content}</p>{record.attachments?.length > 0 && <div className="mt-3 space-y-2 border-t border-white/[0.07] pt-3">{record.attachments.map((file) => <a key={file.id} href={`/api/intake/${record.id}/attachments/${file.id}`} className="flex items-center gap-2 text-xs text-sky-200 hover:underline"><Download size={14}/><span className="flex-1">{file.file_name} · {(file.file_size / 1024).toFixed(0)} KB</span><span>تنزيل</span></a>)}</div>}{record.parsed_data != null && <pre className="mt-3 overflow-x-auto rounded-lg bg-[#07110f] p-3 text-xs text-slate-400">{JSON.stringify(record.parsed_data, null, 2)}</pre>}<button onClick={() => analyze(record)} disabled={!!busy || ["approved", "rejected", "proposal_pending", "analyzing"].includes(record.status)} className="mt-3 rounded-lg border border-violet-300/20 px-3 py-2 text-xs text-violet-200 hover:bg-violet-300/10 disabled:opacity-40">{busy === record.id ? "جارٍ التحليل…" : "حلّل عبر DeepSeek وأنشئ اقتراحًا"}</button></article>)}</div>}</section>
  </div>;
}



