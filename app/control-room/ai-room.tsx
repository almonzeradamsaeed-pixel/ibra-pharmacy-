"use client";
import {useState} from "react";
import {Cpu,Inbox,MessageCircle,Search,ShieldCheck} from "lucide-react";
import {Notice} from "./shared";
import OverviewPanel from "./overview";
import DiscussionPanel from "./discussion";
import IntakePanel from "./intake";
import ApprovalsPanel from "./approvals";
import ResearchPanel from "./research";
import ProvidersPanel from "./providers";
type Area="workspace"|"intake"|"approvals"|"research"|"providers";
const tabs=[
{id:"workspace",label:"\u0627\u0644\u0645\u0644\u062E\u0635 \u0648\u0627\u0644\u0646\u0642\u0627\u0634",icon:MessageCircle},
{id:"intake",label:"\u0627\u0644\u0648\u0627\u0631\u062F \u0648\u0627\u0644\u0645\u0644\u0641\u0627\u062A",icon:Inbox},
{id:"approvals",label:"\u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0627\u062A",icon:ShieldCheck},
{id:"research",label:"\u0627\u0644\u0628\u062D\u062B \u0627\u0644\u0645\u0633\u062A\u0645\u0631",icon:Search},
{id:"providers",label:"\u0645\u0646\u0627\u0641\u0630 AI",icon:Cpu},
] as const;
const copy={
 center:"\u0645\u0631\u0643\u0632 \u0627\u0644\u0639\u0645\u0644 \u0627\u0644\u0630\u0643\u064A",
 title:"\u063A\u0631\u0641\u0629 \u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064A",
 description:"\u0627\u0644\u0646\u0642\u0627\u0634 \u0648\u0627\u0644\u0648\u0627\u0631\u062F \u0648\u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0627\u062A \u0648\u0627\u0644\u0628\u062D\u062B \u0648\u0645\u0646\u0627\u0641\u0630 \u0627\u0644\u0630\u0643\u0627\u0621 \u0643\u0644\u0647\u0627 \u0647\u0646\u0627\u060C \u0648\u0643\u0644 \u062A\u063A\u064A\u064A\u0631 \u064A\u0646\u062A\u0638\u0631 \u0645\u0648\u0627\u0641\u0642\u0629 \u0628\u0634\u0631\u064A\u0629.",
 nav:"\u062E\u064A\u0627\u0631\u0627\u062A \u063A\u0631\u0641\u0629 AI"
};
export default function AiRoomPanel({onNotice,initialArea="workspace"}:{onNotice:Notice;initialArea?:Area}){
 const[area,setArea]=useState<Area>(initialArea);
 return <section className="space-y-5">
  <header className="rounded-2xl border border-emerald-300/20 bg-gradient-to-bl from-emerald-400/10 to-transparent p-5"><p className="mb-2 text-xs font-bold text-emerald-700">{copy.center}</p><h2 className="text-2xl font-bold">{copy.title}</h2><p className="mt-2 max-w-3xl text-sm leading-7 opacity-70">{copy.description}</p></header>
  <nav aria-label={copy.nav} className="flex gap-2 overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2">{tabs.map(tab=>{const Icon=tab.icon;const active=area===tab.id;return <button key={tab.id} onClick={()=>setArea(tab.id)} aria-pressed={active} className={"flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold "+(active?"bg-[var(--primary)] text-white":"text-[var(--muted)] hover:bg-[var(--soft)]")}><Icon size={15}/>{tab.label}</button>;})}</nav>
  {area==="workspace"&&<><OverviewPanel onNotice={onNotice}/><DiscussionPanel onNotice={onNotice}/></>}
  {area==="intake"&&<IntakePanel onNotice={onNotice}/>}
  {area==="approvals"&&<ApprovalsPanel onNotice={onNotice}/>}
  {area==="research"&&<ResearchPanel onNotice={onNotice}/>}
  {area==="providers"&&<ProvidersPanel onNotice={onNotice}/>}
 </section>;
}
