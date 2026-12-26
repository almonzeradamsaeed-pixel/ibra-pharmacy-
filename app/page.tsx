"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell, Bot, Boxes, ClipboardList, Clock3, FileText, LogOut, Package, Palette,
  Pill, ReceiptText, RotateCcw, Settings, ShoppingCart, Sparkles, Truck, UserRound, Users, X,
} from "lucide-react";
import AiRoomPanel from "./control-room/ai-room";
import PharmacyPanel, { type PharmacySection } from "./control-room/pharmacy";
import CommercePanel, { type CommerceTab } from "./control-room/commerce";
import AlertsPanel from "./control-room/alerts";
import PriceReviewPanel from "./control-room/price-review";
import EditRequestsPanel from "./control-room/edit-requests";
import { NotificationsPanel, ProfilePanel } from "./control-room/account-panels";
import SystemSettingsPanel from "./control-room/settings";
import ThemeStudio, { isPalette, type Mode, type PaletteId } from "./control-room/theme-studio";

type Design = "modern" | "classic" | "standard";
type Section = "ai" | "pharmacy" | "operations" | "settings" | "profile" | "notifications";
type Notification = { id: string; label: string; count: number };
type UserSession = { fullName: string; aiDirectorOnly: boolean };

const t = {
  brand: "صيدلية إبراء",
  sub: "نظام إدارة الصيدلية",
  ai: "غرفة الذكاء الاصطناعي",
  ph: "إدارة الصيدلية",
  operations: "المبيعات والحسابات",
  settings: "إعدادات النظام",
  profile: "الملف الشخصي",
  notifications: "الإشعارات",
  theme: "نمط الواجهة",
  modern: "حديث",
  classic: "كلاسيكي",
  standard: "عادي",
  logout: "تسجيل الخروج",
  close: "إغلاق",
  safety: "الذكاء يقدم مقترحات فقط. لا يعدل الأسعار أو المخزون ولا يعتمد الطلبات تلقائيًا.",
  tag: "إدارة الصيدلية وغرفة واحدة لكل أدوات AI.",
};

const pharmacyItems: Array<{ id: PharmacySection; label: string; icon: typeof Package }> = [
  { id: "medicines", label: "الأدوية", icon: Pill },
  { id: "inventory", label: "المخزون", icon: Boxes },
  { id: "alerts", label: "التنبيهات واقتراح الطلب", icon: Bell },
  { id: "prices", label: "مراجعة الأسعار", icon: ClipboardList },
  { id: "suppliers", label: "الموردون والعروض", icon: Truck },
  { id: "orders", label: "أوامر الشراء", icon: ShoppingCart },
  { id: "team", label: "الفروع والموظفون", icon: Users },
  { id: "reports", label: "التقارير", icon: FileText },
  { id: "requests", label: "طلبات التعديل", icon: ClipboardList },
];

const operationItems: Array<{ id: CommerceTab; label: string; icon: typeof Package }> = [
  { id: "pos", label: "نقطة البيع", icon: ReceiptText },
  { id: "history", label: "سجل المبيعات", icon: FileText },
  { id: "accounts", label: "الحسابات", icon: ClipboardList },
  { id: "points", label: "نقاط الفريق", icon: Users },
  { id: "shifts", label: "الورديات والتسليم", icon: Clock3 },
  { id: "returns", label: "مرتجعات العملاء", icon: RotateCcw },
  { id: "export", label: "تصدير البيانات", icon: FileText },
];

export default function HomePage() {
  const router = useRouter();
  const [section, setSection] = useState<Section>("ai");
  const [pharmacySection, setPharmacySection] = useState<PharmacySection>("medicines");
  const [commerceTab, setCommerceTab] = useState<CommerceTab>("pos");
  const [aiArea, setAiArea] = useState<"workspace" | "intake" | "approvals" | "research" | "providers">("workspace");
  const [design, setDesign] = useState<Design>("classic");
  const [palette, setPalette] = useState<PaletteId>("emerald-gold");
  const [mode, setMode] = useState<Mode>("light");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<UserSession>({ fullName: "", aiDirectorOnly: false });
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const loadNotifications = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications");
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "تعذر تحميل الإشعارات.");
      setNotifications(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "تعذر تحميل الإشعارات.");
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const saved = localStorage.getItem("pharmadol.design");
      if (saved === "modern" || saved === "classic" || saved === "standard") setDesign(saved);
      const savedPalette = localStorage.getItem("pharmadol.palette");
      if (isPalette(savedPalette)) setPalette(savedPalette);
      const savedMode = localStorage.getItem("pharmadol.mode");
      if (savedMode === "light" || savedMode === "dark") setMode(savedMode);
      else if (window.matchMedia("(prefers-color-scheme: dark)").matches) setMode("dark");
      void fetch("/api/auth/session")
        .then(async (response) => {
          if (!response.ok) throw new Error("تعذر التحقق من الحساب.");
          return response.json();
        })
        .then((data) => {
          const current = data?.user;
          const admin = current?.aiDirectorOnly === true;
          setSession({ fullName: typeof current?.fullName === "string" ? current.fullName : "", aiDirectorOnly: admin });
          if (!admin) setSection("pharmacy");
          void loadNotifications();
        })
        .catch((error: unknown) => {
          setSection("pharmacy");
          setNotice(error instanceof Error ? error.message : "تعذر تحميل بيانات الحساب.");
        });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loadNotifications]);

  const changeDesign = (value: Design) => {
    setDesign(value);
    localStorage.setItem("pharmadol.design", value);
  };
  const changePalette = (value: PaletteId) => {
    setPalette(value);
    localStorage.setItem("pharmadol.palette", value);
  };
  const changeMode = (value: Mode) => {
    setMode(value);
    localStorage.setItem("pharmadol.mode", value);
  };
  const logout = async () => {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };
  const selectPharmacy = (value: PharmacySection) => {
    setPharmacySection(value);
    setSection("pharmacy");
  };
  const selectOperations = (value: CommerceTab) => {
    setCommerceTab(value);
    setSection("operations");
  };
  const goToNotification = (target: "approvals" | "ai") => {
    setSection("ai");
    setAiArea(target === "approvals" ? "approvals" : "intake");
  };
  const totalNotifications = notifications.reduce((total, item) => total + item.count, 0);
  const sectionTitle = section === "pharmacy"
    ? pharmacyItems.find((item) => item.id === pharmacySection)?.label
    : section === "operations"
      ? operationItems.find((item) => item.id === commerceTab)?.label
      : section === "ai" ? t.ai
        : section === "settings" ? t.settings
          : section === "profile" ? t.profile : t.notifications;

  const navButton = (target: Section, label: string, Icon: typeof Package, active: boolean, onClick: () => void, badge = 0) =>
    <button key={target + label} onClick={onClick} className={"nav-item " + (active ? "nav-item-active" : "")}>
      <Icon size={18}/><span className="flex-1">{label}</span>{badge > 0 && <strong className="grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] text-white">{badge}</strong>}{active && <i className="nav-active-dot"/>}
    </button>;

  return <div dir="rtl" data-design={design} data-palette={palette} data-mode={mode} className="pharmadol-app flex min-h-screen">
    <aside className="app-sidebar hidden p-4 md:flex">
      <div className="mb-6 flex items-center gap-3 border-b border-white/10 px-2 pb-5">
        <div className="brand-mark grid h-11 w-11 place-items-center rounded-2xl text-white"><Sparkles size={22}/></div>
        <div><b className="block">{t.brand}</b><span className="text-xs opacity-70">{session.fullName || t.sub}</span></div>
      </div>
      <div className="mb-5 rounded-xl border border-emerald-300/20 bg-emerald-300/10 p-3 text-xs leading-6">
        <div className="mb-1 flex items-center gap-2 font-bold"><Palette size={15}/>{t.theme}</div>
        <p className="opacity-75">{t.tag}</p>
      </div>
      <nav className="space-y-1">
        {session.aiDirectorOnly && navButton("ai", t.ai, Bot, section === "ai", () => { setSection("ai"); setAiArea("workspace"); })}
        {navButton("pharmacy", t.ph, Package, section === "pharmacy", () => setSection("pharmacy"))}
        {section === "pharmacy" && <div className="mb-2 mr-5 space-y-1 border-r border-white/10 pr-2">{pharmacyItems.map((item) => navButton("pharmacy", item.label, item.icon, pharmacySection === item.id, () => selectPharmacy(item.id)))}</div>}
        {navButton("operations", t.operations, ReceiptText, section === "operations", () => setSection("operations"))}
        {section === "operations" && <div className="mb-2 mr-5 space-y-1 border-r border-white/10 pr-2">{operationItems.map((item) => navButton("operations", item.label, item.icon, commerceTab === item.id, () => selectOperations(item.id)))}</div>}
        {session.aiDirectorOnly && navButton("settings", t.settings, Settings, section === "settings", () => setSection("settings"))}
        {navButton("notifications", t.notifications, Bell, section === "notifications", () => { setSection("notifications"); void loadNotifications(); }, totalNotifications)}
        {navButton("profile", t.profile, UserRound, section === "profile", () => setSection("profile"))}
      </nav>
      <button onClick={logout} disabled={busy} className="mt-auto flex items-center gap-3 rounded-xl px-3 py-3 text-sm opacity-70 hover:bg-white/10"><LogOut size={17}/>{t.logout}</button>
    </aside>
    <main className="min-w-0 flex-1">
      <header className="topbar">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold">{sectionTitle}</h1>
          <p className="hidden text-xs opacity-60 sm:block">{t.tag}</p>
          <nav className="mt-3 flex gap-2 overflow-x-auto md:hidden">
            {session.aiDirectorOnly && <button onClick={() => { setSection("ai"); setAiArea("workspace"); }} className={"shrink-0 rounded-xl px-3 py-2 text-xs " + (section === "ai" ? "nav-item-active" : "nav-item")}>{t.ai}</button>}
            <button onClick={() => setSection("pharmacy")} className={"shrink-0 rounded-xl px-3 py-2 text-xs " + (section === "pharmacy" ? "nav-item-active" : "nav-item")}>{t.ph}</button>
            <button onClick={() => setSection("operations")} className={"shrink-0 rounded-xl px-3 py-2 text-xs " + (section === "operations" ? "nav-item-active" : "nav-item")}>{t.operations}</button>
            {session.aiDirectorOnly && <button onClick={() => setSection("settings")} className={"shrink-0 rounded-xl px-3 py-2 text-xs " + (section === "settings" ? "nav-item-active" : "nav-item")}>{t.settings}</button>}
            <button onClick={() => { setSection("notifications"); void loadNotifications(); }} className={"shrink-0 rounded-xl px-3 py-2 text-xs " + (section === "notifications" ? "nav-item-active" : "nav-item")}>{t.notifications}</button>
            <button onClick={() => setSection("profile")} className={"shrink-0 rounded-xl px-3 py-2 text-xs " + (section === "profile" ? "nav-item-active" : "nav-item")}>{t.profile}</button>
          </nav>
          {(section === "pharmacy" || section === "operations") && <nav className="mt-2 flex gap-2 overflow-x-auto md:hidden">
            {(section === "pharmacy" ? pharmacyItems : operationItems).map((item) => <button key={item.id} onClick={() => section === "pharmacy" ? selectPharmacy(item.id as PharmacySection) : selectOperations(item.id as CommerceTab)} className={"shrink-0 rounded-xl px-3 py-2 text-xs " + ((section === "pharmacy" ? pharmacySection : commerceTab) === item.id ? "nav-item-active" : "nav-item")}>{item.label}</button>)}
          </nav>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button onClick={() => { setSection("notifications"); void loadNotifications(); }} aria-label={t.notifications} className="relative rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2">
            <Bell size={17}/>{totalNotifications > 0 && <span className="absolute -left-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] text-white">{totalNotifications}</span>}
          </button>
          <label className="flex items-center gap-2 text-xs"><Palette size={16}/><span className="hidden sm:inline">{t.theme}</span><select aria-label={t.theme} value={design} onChange={(event) => changeDesign(event.target.value as Design)} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--foreground)]"><option value="modern">{t.modern}</option><option value="classic">{t.classic}</option><option value="standard">{t.standard}</option></select><ThemeStudio design={design} palette={palette} mode={mode} onDesign={changeDesign} onPalette={changePalette} onMode={changeMode}/></label>
        </div>
      </header>
      <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-7">
        <div className="flex items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-300/10 p-4 text-sm"><span className="mt-0.5 font-bold text-amber-600">!</span><p className="leading-6">{t.safety}</p></div>
        {notice && <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-300/10 px-4 py-3 text-sm"><span>{notice}</span><button onClick={() => setNotice("")} aria-label={t.close}><X size={16}/></button></div>}
        {section === "ai" && session.aiDirectorOnly && <AiRoomPanel key={aiArea} onNotice={setNotice} initialArea={aiArea}/>}
        {section === "pharmacy" && (pharmacySection === "alerts" ? <AlertsPanel onNotice={setNotice}/> : pharmacySection === "prices" ? <PriceReviewPanel onNotice={setNotice}/> : pharmacySection === "requests" ? <EditRequestsPanel onNotice={setNotice}/> : <PharmacyPanel onNotice={setNotice} activeSection={pharmacySection}/>)}
        {section === "operations" && <CommercePanel onNotice={setNotice} activeTab={commerceTab}/>}
        {section === "settings" && session.aiDirectorOnly && <SystemSettingsPanel onNotice={setNotice}/>}
        {section === "profile" && <ProfilePanel onNotice={setNotice} onNameChange={(fullName) => setSession((current) => ({ ...current, fullName }))}/>}
        {section === "notifications" && <NotificationsPanel onNotice={setNotice} onNavigate={goToNotification}/>}
      </div>
    </main>
  </div>;
}
