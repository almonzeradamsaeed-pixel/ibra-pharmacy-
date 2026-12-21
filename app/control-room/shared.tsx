import type { ReactNode } from "react";

export type Notice = (message: string) => void;

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  if (typeof FormData !== "undefined" && init?.body instanceof FormData) {
    headers.delete("Content-Type");
  } else {
    headers.set("Content-Type", "application/json");
  }
  if (typeof window !== "undefined") {
    const provider = window.localStorage.getItem("pharmadol.ai.provider");
    if (provider && provider !== "auto") headers.set("x-ai-provider", provider);
  }
  const response = await fetch(path, { ...init, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "تعذر إكمال الطلب.");
  return data as T;
}

export function dateLabel(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ar");
}

export function statusLabel(value: string | null | undefined) {
  const labels: Record<string, string> = {
    pending: "قيد المراجعة", analyzing: "جارٍ التحليل", proposal_pending: "بانتظار الموافقة", needs_review: "مراجعة يدوية",
    approved: "مُعتمد", receiving: "جارٍ الاستلام", received: "تم الاستلام", rejected: "مرفوض", success: "ناجح", error: "تعذر", running: "يعمل", completed: "اكتمل",
  };
  return labels[value ?? ""] ?? value ?? "—";
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-slate-500">{children}</div>;
}


