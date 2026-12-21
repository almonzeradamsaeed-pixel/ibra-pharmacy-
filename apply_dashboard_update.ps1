$ErrorActionPreference = "Stop"

Write-Host "Updating app/page.tsx (clickable logs + approval detail modal)..."

@'
"use client";

import React, { useState, useEffect } from "react";
import {
  LayoutDashboard, Bot, Settings, Database, Activity, Cpu,
  BrainCircuit, ShieldCheck, Key, Terminal, ArrowRight, Play,
  Plus, Info, X
} from "lucide-react";

// 1. استعادة القائمة الكاملة للوكلاء
const initialAgents = [
  { id: 1, name: "Gemini", role: "Vision & Logic", status: "Online", latency: "120ms", color: "text-blue-400" },
  { id: 2, name: "DeepSeek", role: "Code Generation", status: "Online", latency: "80ms", color: "text-purple-400" },
  { id: 3, name: "ChatGPT (GPT-4)", role: "Content & Text", status: "Online", latency: "150ms", color: "text-emerald-400" },
  { id: 4, name: "Ollama (Local)", role: "Offline Processing", status: "Offline", latency: "-", color: "text-orange-400" },
  { id: 5, name: "OpenRouter", role: "API Router", status: "Online", latency: "95ms", color: "text-rose-400" },
];

// 2. إضافة تفاصيل "السبب" لطلبات الموافقة
const initialApprovals = [
  {
    id: 101,
    agent: "DeepSeek",
    action: "Update Schema: Add 'Inventory' table",
    reason: "لاحظت نقصاً في تتبع كميات الأدوية. أقترح إضافة جدول مخزون لتفادي نفاد الأدوية.",
    date: "Today, 10:30 AM"
  },
  {
    id: 102,
    agent: "Gemini",
    action: "Optimize page.tsx performance",
    reason: "تحليل الأداء أظهر بطء في تحميل لوحة التحكم. أقترح ضغط الصور واستخدام React Memo.",
    date: "Yesterday, 04:15 PM"
  },
];

export default function PharmadolAILab() {
  const [activeTab, setActiveTab] = useState("dashboard");

  return (
    <div className="flex h-screen bg-slate-950 text-slate-200 font-sans" dir="ltr">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col">
        <div className="p-6 flex items-center gap-3 border-b border-slate-800">
          <BrainCircuit className="w-8 h-8 text-emerald-400" />
          <h1 className="text-xl font-bold tracking-wider text-white">Pharmadol AI</h1>
        </div>

        <nav className="flex-1 p-4 space-y-2">
          <NavItem icon={<LayoutDashboard size={20} />} label="Dashboard" active={activeTab === "dashboard"} onClick={() => setActiveTab("dashboard")} />
          <NavItem icon={<Bot size={20} />} label="AI Agents" active={activeTab === "agents"} onClick={() => setActiveTab("agents")} />
          <NavItem icon={<ShieldCheck size={20} />} label="Approvals" active={activeTab === "approvals"} onClick={() => setActiveTab("approvals")} />
          <NavItem icon={<Settings size={20} />} label="Settings & Keys" active={activeTab === "settings"} onClick={() => setActiveTab("settings")} />
        </nav>

        <div className="p-4 border-t border-slate-800">
          <div className="flex items-center gap-3 bg-slate-800 p-3 rounded-lg">
            <Database className="text-blue-400" size={20} />
            <div>
              <p className="text-sm font-medium">Neon DB</p>
              <p className="text-xs text-emerald-400">Connected</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-8">
        {activeTab === "dashboard" && <DashboardView goToApprovals={() => setActiveTab("approvals")} />}
        {activeTab === "agents" && <AgentsView />}
        {activeTab === "approvals" && <ApprovalsView />}
        {activeTab === "settings" && <SettingsView />}
      </main>
    </div>
  );
}

function NavItem({ icon, label, active, onClick }: { icon: React.ReactNode, label: string, active: boolean, onClick: () => void }) {
  return (
    <button onClick={onClick} className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${active ? "bg-emerald-500/10 text-emerald-400 font-medium" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"}`}>
      {icon} {label}
    </button>
  );
}

// --- نافذة تفاصيل السجل (Modal) ---
function LogDetailModal({ log, onClose }: { log: any, onClose: () => void }) {
  if (!log) return null;

  const statusColor = log.status === "error" ? "text-rose-400" : "text-emerald-400";
  const statusBg = log.status === "error" ? "bg-rose-500/10 border-rose-500/30" : "bg-emerald-500/10 border-emerald-500/30";

  let replyText = "";
  if (log.output_data) {
    if (typeof log.output_data === "string") {
      replyText = log.output_data;
    } else if (log.output_data.reply) {
      replyText = log.output_data.reply;
    } else if (log.output_data.error) {
      replyText = log.output_data.error;
    } else {
      replyText = JSON.stringify(log.output_data, null, 2);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-slate-900 border border-slate-700 rounded-xl max-w-2xl w-full max-h-[80vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center p-5 border-b border-slate-800">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <Activity size={18} className="text-emerald-400" /> تفاصيل السجل
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X size={22} />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-4">
            <DetailField label="الوكيل (Agent)" value={log.agent_name} />
            <DetailField label="نوع المهمة" value={log.task_type} />
            <DetailField
              label="الحالة"
              value={<span className={`px-2 py-0.5 rounded border text-xs ${statusBg} ${statusColor}`}>{log.status}</span>}
            />
            <DetailField label="الوقت المستغرق" value={`${log.execution_time_ms} ms`} />
            <DetailField label="تاريخ التنفيذ" value={log.created_at ? new Date(log.created_at).toLocaleString("ar-EG") : "-"} />
            <DetailField label="رقم السجل" value={`#${log.id}`} />
          </div>

          {log.input_summary && (
            <DetailField label="ملخص المدخل (Input)" value={log.input_summary} block />
          )}

          <div>
            <p className="text-slate-400 text-xs mb-2">الرد الكامل من الذكاء الاصطناعي (Output)</p>
            <div className="bg-slate-950 border border-slate-800 rounded-lg p-4 whitespace-pre-wrap text-slate-200 font-mono text-xs leading-relaxed">
              {replyText || "لا توجد تفاصيل مسجلة لهذا السجل."}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DetailField({ label, value, block }: { label: string, value: React.ReactNode, block?: boolean }) {
  return (
    <div className={block ? "col-span-2" : ""}>
      <p className="text-slate-500 text-xs mb-1">{label}</p>
      <p className="text-slate-200">{value}</p>
    </div>
  );
}

// --- 1. لوحة التحكم ---
function DashboardView({ goToApprovals }: { goToApprovals: () => void }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isSimulating, setIsSimulating] = useState(false);
  const [selectedLog, setSelectedLog] = useState<any>(null);

  const fetchData = () => {
    setLoading(true);
    fetch("/api/pharmadol")
      .then((res) => res.json())
      .then((resData) => {
        if (resData.success) setData(resData);
        setLoading(false);
      });
  };

  useEffect(() => { fetchData(); }, []);

  const simulateAI = async () => {
    setIsSimulating(true);
    await fetch("/api/pharmadol", { method: "POST" });
    await fetchData();
    setIsSimulating(false);
  };

  if (loading && !data) return <div className="text-slate-400 p-8 animate-pulse">Connecting to Database...</div>;

  return (
    <div className="space-y-6">
      <header className="flex justify-between items-center mb-8">
        <div>
          <h2 className="text-2xl font-bold text-white">Dashboard</h2>
          <p className="text-slate-400 text-sm mt-1">Pharmadol Development Environment</p>
        </div>
        <button onClick={simulateAI} disabled={isSimulating} className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg font-medium transition-colors disabled:opacity-50">
          <Play size={18} /> {isSimulating ? "جاري التشغيل..." : "محاكاة تشغيل وكيل"}
        </button>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <StatCard title="Total Users (DB)" value={data?.stats?.totalUsers?.toString() || "0"} icon={<Cpu className="text-blue-400" size={24} />} />
        <StatCard title="Pending Approvals" value="2" icon={<ShieldCheck className="text-amber-400" size={24} />} onClick={goToApprovals} />
        <StatCard title="AI Logs (DB)" value={data?.stats?.totalLogs?.toString() || "0"} icon={<Activity className="text-emerald-400" size={24} />} />
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6">
        <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
          <Terminal size={18} className="text-slate-400" /> Real Database Logs
          <span className="text-xs text-slate-500 font-normal">(اضغط على أي سطر لعرض التفاصيل)</span>
        </h3>
        <div className="space-y-1 font-mono text-sm text-slate-400">
          {data?.logs?.length > 0 ? data.logs.map((log: any) => (
              <button
                key={log.id}
                onClick={() => setSelectedLog(log)}
                className="w-full text-left border-b border-slate-800/50 py-2 hover:bg-slate-800/40 rounded px-2 transition-colors flex items-center justify-between gap-2"
              >
                <span>
                  <span className={log.status === "error" ? "text-rose-400" : "text-emerald-400"}>[{log.status.toUpperCase()}]</span>{" "}
                  {log.agent_name} - {log.task_type} <span className="text-slate-500">({log.execution_time_ms}ms)</span>
                </span>
                <Info size={14} className="text-slate-500 shrink-0" />
              </button>
          )) : <p><span className="text-amber-400">[EMPTY]</span> اضغط على زر المحاكاة لإنشاء سجل!</p>}
        </div>
      </div>

      <LogDetailModal log={selectedLog} onClose={() => setSelectedLog(null)} />
    </div>
  );
}

// --- 2. صفحة الوكلاء (مع خيار الإضافة) ---
function AgentsView() {
  const [agents, setAgents] = useState(initialAgents);
  const [isAdding, setIsAdding] = useState(false);
  const [newAgentName, setNewAgentName] = useState("");

  const handleAddAgent = () => {
    if (!newAgentName) return;
    const newAgent = {
      id: Date.now(),
      name: newAgentName,
      role: "Custom Agent",
      status: "Online",
      latency: "0ms",
      color: "text-cyan-400"
    };
    setAgents([...agents, newAgent]);
    setNewAgentName("");
    setIsAdding(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold text-white">AI Agents List</h2>
        <button onClick={() => setIsAdding(true)} className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg font-medium">
          <Plus size={18} /> إضافة وكيل جديد
        </button>
      </div>

      {isAdding && (
        <div className="bg-slate-800 p-4 rounded-xl flex items-center gap-4 border border-slate-700">
          <input
            type="text"
            placeholder="اسم الوكيل (مثال: Claude 3)"
            value={newAgentName}
            onChange={(e) => setNewAgentName(e.target.value)}
            className="bg-slate-900 border border-slate-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500 flex-1"
          />
          <button onClick={handleAddAgent} className="bg-emerald-600 px-4 py-2 rounded-lg text-white font-medium">حفظ</button>
          <button onClick={() => setIsAdding(false)} className="text-slate-400 hover:text-white"><X size={24} /></button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {agents.map((agent) => (
          <div key={agent.id} className="bg-slate-900 border border-slate-800 rounded-xl p-5 hover:border-slate-700 transition-colors">
            <div className="flex justify-between items-start mb-4">
              <div className="flex items-center gap-3">
                <Bot className={agent.color} size={28} />
                <div>
                  <h3 className="font-bold text-white">{agent.name}</h3>
                  <p className="text-xs text-slate-400">{agent.role}</p>
                </div>
              </div>
              <span className={`px-2 py-1 rounded text-xs font-medium ${agent.status === "Online" ? "bg-emerald-500/10 text-emerald-400" : "bg-rose-500/10 text-rose-400"}`}>
                {agent.status}
              </span>
            </div>
            <div className="flex justify-between text-sm text-slate-400 border-t border-slate-800 pt-4">
              <span>Latency: {agent.latency}</span>
              <button className="text-blue-400 hover:text-blue-300 flex items-center gap-1">Configure <ArrowRight size={14} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// --- 3. صفحة الموافقات (مع التفاصيل والسبب) ---
function ApprovalsView() {
  const [expandedRow, setExpandedRow] = useState<number | null>(null);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-slate-800/50 text-slate-300 text-sm">
            <th className="p-4 font-medium w-16">ID</th>
            <th className="p-4 font-medium">Agent</th>
            <th className="p-4 font-medium">Proposed Action</th>
            <th className="p-4 font-medium text-center">Details</th>
            <th className="p-4 font-medium">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {initialApprovals.map((req) => (
            <React.Fragment key={req.id}>
              <tr className="hover:bg-slate-800/30 transition-colors">
                <td className="p-4 text-slate-400">#{req.id}</td>
                <td className="p-4 text-white font-medium">{req.agent}</td>
                <td className="p-4 text-slate-300">{req.action}</td>
                <td className="p-4 text-center">
                  <button
                    onClick={() => setExpandedRow(expandedRow === req.id ? null : req.id)}
                    className="p-2 bg-slate-800 rounded-full hover:bg-slate-700 text-blue-400"
                  >
                    <Info size={18} />
                  </button>
                </td>
                <td className="p-4 flex gap-2">
                  <button className="px-3 py-1 bg-emerald-500/10 text-emerald-400 rounded hover:bg-emerald-500/20">Approve</button>
                  <button className="px-3 py-1 bg-rose-500/10 text-rose-400 rounded hover:bg-rose-500/20">Reject</button>
                </td>
              </tr>
              {expandedRow === req.id && (
                <tr className="bg-slate-800/50">
                  <td colSpan={5} className="p-4 text-sm text-slate-300 border-l-4 border-blue-500">
                    <strong className="text-white block mb-1">لماذا يطلب الوكيل هذا التعديل؟</strong>
                    {req.reason}
                    <span className="block mt-2 text-xs text-slate-500">Requested on: {req.date}</span>
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SettingsView() {
  return (
    <div className="max-w-2xl bg-slate-900 border border-slate-800 rounded-xl p-6">
      <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
        <Key size={18} className="text-amber-400" /> API Keys Configuration
      </h3>
      <div className="space-y-4">
        <InputField label="Gemini API Key" placeholder="AIzaSy..." />
        <InputField label="DeepSeek API Key" placeholder="sk-..." />
        <button className="mt-4 bg-emerald-600 text-white px-6 py-2 rounded-lg font-medium hover:bg-emerald-500">Save Configuration</button>
      </div>
    </div>
  );
}

function StatCard({ title, value, icon, onClick }: { title: string, value: string, icon: React.ReactNode, onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={`bg-slate-900 border border-slate-800 rounded-xl p-6 flex items-center justify-between ${onClick ? "cursor-pointer hover:border-slate-600 transition-colors" : ""}`}
    >
      <div>
        <p className="text-slate-400 text-sm mb-1">{title}</p>
        <h3 className="text-2xl font-bold text-white">{value}</h3>
      </div>
      <div className="bg-slate-800 p-3 rounded-lg">{icon}</div>
    </div>
  );
}

function InputField({ label, placeholder }: { label: string, placeholder: string }) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-300 mb-1">{label}</label>
      <input type="password" placeholder={placeholder} className="w-full bg-slate-950 border border-slate-700 rounded-lg px-4 py-2 text-slate-200 focus:outline-none focus:border-emerald-500" />
    </div>
  );
}
'@ | Set-Content -Path "app/page.tsx" -Encoding utf8

Write-Host "Done. Restart the dev server:"
Write-Host "   npm run dev"
