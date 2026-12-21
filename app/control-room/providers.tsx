"use client";
import {useEffect,useState} from "react";
import {Check,Cpu,Server,Wifi} from "lucide-react";
import {api,Empty,Notice} from "./shared";
type Provider={id:string;name:string;configured:boolean;model:string;local:boolean};
type Data={providers:Provider[];defaultProvider:string};
const names:Record<string,string>={gemini:"Gemini",groq:"Groq",ollama:"Ollama",openrouter:"OpenRouter",deepseek:"DeepSeek"};
const order=["gemini","groq","ollama","openrouter","deepseek"];
const copy={
 header:"\u0627\u062E\u062A\u064A\u0627\u0631 \u0645\u0646\u0641\u0630 AI",
 description:"\u0627\u0644\u062A\u0644\u0642\u0627\u0626\u064A \u064A\u0628\u062F\u0623 \u0628\u0640 Gemini \u062B\u0645 Groq \u0648\u0627\u0644\u0628\u062F\u0627\u0626\u0644 \u0627\u0644\u0645\u0647\u064A\u0623\u0629 \u0639\u0646\u062F \u062A\u0639\u0630\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644.",
 provider:"\u0627\u0644\u0645\u0632\u0648\u062F \u0627\u0644\u0645\u0641\u0636\u0644",
 auto:"\u062A\u0644\u0642\u0627\u0626\u064A \u0645\u0639 \u0627\u0644\u0627\u062D\u062A\u064A\u0627\u0637",
 keys:"\u0645\u0641\u0627\u062A\u064A\u062D \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u062A\u0628\u0642\u0649 \u0641\u064A .env \u0639\u0644\u0649 \u0627\u0644\u062E\u0627\u062F\u0645\u060C \u0648\u0644\u0627 \u064A\u0631\u0633\u0644\u0647\u0627 \u0627\u0644\u0645\u062A\u0635\u0641\u062D.",
 loading:"\u062C\u0627\u0631\u064D \u0641\u062D\u0635 \u0627\u0644\u0645\u0646\u0627\u0641\u0630...",
 local:"\u0645\u062D\u0644\u064A",
 cloud:"\u0633\u062D\u0627\u0628\u064A",
 ready:"\u0645\u0647\u064A\u0623",
 missing:"\u064A\u062D\u062A\u0627\u062C \u0645\u0641\u062A\u0627\u062D\u0627\u064B",
 selected:"\u0627\u0644\u0645\u062D\u062F\u062F",
 addKey:"\u0644\u0625\u0636\u0627\u0641\u0629 \u0645\u0641\u062A\u0627\u062D: \u0636\u0639\u0647 \u0641\u064A .env \u062B\u0645 \u0623\u0639\u062F \u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u062E\u0627\u062F\u0645."
};
export default function ProvidersPanel({onNotice}:{onNotice:Notice}){
 const[data,setData]=useState<Data|null>(null),[selected,setSelected]=useState("auto"),[loading,setLoading]=useState(true);
 useEffect(()=>{let alive=true;const stored=localStorage.getItem("pharmadol.ai.provider");if(stored)setSelected(stored);
  api<Data>("/api/ai/providers").then(result=>{if(!alive)return;setData(result);const choice=stored||result.defaultProvider||"auto";if(choice!=="auto"&&!result.providers.some(p=>p.id===choice&&p.configured)){setSelected("auto");localStorage.setItem("pharmadol.ai.provider","auto");}else setSelected(choice);})
  .catch(e=>{if(alive)onNotice(e instanceof Error?e.message:"Provider status unavailable");}).finally(()=>{if(alive)setLoading(false);});
  return()=>{alive=false;};
 },[onNotice]);
 const choose=(v:string)=>{if(v!=="auto"&&!data?.providers.some(p=>p.id===v&&p.configured))return;setSelected(v);localStorage.setItem("pharmadol.ai.provider",v);onNotice("\u062A\u0645 \u062D\u0641\u0638 \u0627\u0644\u062E\u064A\u0627\u0631. \u0645\u0641\u0627\u062A\u064A\u062D \u0627\u0644\u0645\u0632\u0648\u062F\u064A\u0646 \u062A\u0628\u0642\u0649 \u0641\u064A \u0627\u0644\u062E\u0627\u062F\u0645.");};
 const list=[...(data?.providers||[])].sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));
 return <div className="space-y-5">
  <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
   <div className="flex flex-wrap items-start justify-between gap-4">
    <div><h3 className="mb-2 flex items-center gap-2 font-bold"><Cpu size={18}/>{copy.header}</h3><p className="max-w-2xl text-sm leading-7 opacity-70">{copy.description}</p></div>
    <label className="grid gap-1 text-xs"><span>{copy.provider}</span><select value={selected} onChange={e=>choose(e.target.value)} className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5"><option value="auto">{copy.auto}</option>{list.filter(p=>p.configured).map(p=><option key={p.id} value={p.id}>{names[p.id]||p.name}</option>)}</select></label>
   </div>
   <p className="mt-4 rounded-xl bg-emerald-500/10 p-3 text-xs leading-6">{copy.keys}</p>
  </section>
  <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{loading?<Empty>{copy.loading}</Empty>:list.map(p=>{const Icon=p.local?Server:Wifi;return <article key={p.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"><div className="flex items-start gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--soft)] text-[var(--primary)]"><Icon size={18}/></span><div className="min-w-0 flex-1"><h4 className="font-bold">{names[p.id]||p.name}</h4><p className="text-xs opacity-60">{p.local?copy.local:copy.cloud}</p></div><span className={"rounded-full px-2 py-1 text-[10px] "+(p.configured?"bg-emerald-500/10 text-emerald-700":"bg-amber-500/10 text-amber-700")}>{p.configured?copy.ready:copy.missing}</span></div><p className="mt-4 text-xs opacity-70">Model: <code dir="ltr">{p.model}</code></p>{selected===p.id&&<p className="mt-2 flex items-center gap-1 text-xs text-[var(--primary)]"><Check size={14}/>{copy.selected}</p>}</article>;})}</section>
  <p className="text-xs leading-6 opacity-65">{copy.addKey}</p>
 </div>;
}
