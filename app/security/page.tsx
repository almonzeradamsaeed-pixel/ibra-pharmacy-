"use client";
import { useState } from "react";

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

const field = "w-full bg-slate-950 border border-slate-700 rounded-lg px-4 py-3 text-white";
const button = "w-full bg-emerald-600 text-white font-bold py-3 rounded-lg";

export default function SecurityPage() {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [message, setMessage] = useState("");

  const run = (task: () => Promise<void>) => async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage("");
    try { await task(); } catch (error) { setMessage(error instanceof Error ? error.message : "تعذر التنفيذ."); }
  };

  return (
    <main className="min-h-screen bg-slate-950 p-4 text-white" dir="rtl">
      <div className="mx-auto max-w-md space-y-8">
        <h1 className="text-2xl font-bold">أمان الحساب</h1>
        {message && <p className="rounded-lg border border-slate-700 p-3 text-sm">{message}</p>}
        {codes.length > 0 ? (
          <section className="space-y-3">
            <p>تم التفعيل. احفظ رموز الاسترداد الآن؛ لن تظهر مرة أخرى.</p>
            <pre dir="ltr" className="rounded-lg bg-slate-900 p-4">{codes.join("\n")}</pre>
            <a href="/" className={`block text-center ${button}`}>متابعة إلى النظام</a>
          </section>
        ) : secret ? (
          <form className="space-y-3" onSubmit={run(async () => { setCodes((await post("/api/auth/mfa/confirm", { code })).recoveryCodes); })}>
            <p>أضف هذا المفتاح في تطبيق المصادقة:</p>
            <pre dir="ltr" className="break-all whitespace-pre-wrap rounded-lg bg-slate-900 p-4">{secret}</pre>
            <input className={field} inputMode="numeric" maxLength={6} placeholder="رمز التحقق" value={code} onChange={(e) => setCode(e.target.value)} required />
            <button className={button}>تأكيد</button>
          </form>
        ) : (
          <form className="space-y-3" onSubmit={run(async () => { setSecret((await post("/api/auth/mfa/setup", { password })).secret); })}>
            <h2 className="font-bold">تفعيل المصادقة الثنائية (إلزامية للمديرين)</h2>
            <input className={field} type="password" placeholder="كلمة المرور" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <button className={button}>بدء التفعيل</button>
          </form>
        )}
        <form className="space-y-3" onSubmit={run(async () => { await post("/api/auth/password", { currentPassword: current, newPassword: next }); setCurrent(""); setNext(""); setMessage("تم تغيير كلمة المرور."); })}>
          <h2 className="font-bold">تغيير كلمة المرور</h2>
          <input className={field} type="password" placeholder="الحالية" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          <input className={field} type="password" placeholder="الجديدة (12 حرفًا على الأقل)" value={next} onChange={(e) => setNext(e.target.value)} required />
          <button className={button}>تغيير</button>
        </form>
      </div>
    </main>
  );
}
