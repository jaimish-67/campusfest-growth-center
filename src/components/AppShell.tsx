"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import React from "react";
import { AppProvider, useApp, HISTORY_START, HISTORY_END } from "./state";
import Copilot from "./Copilot";

const TABS = [
  { href: "/", label: "Overview", sub: "Measure" },
  { href: "/campaigns", label: "Campaigns", sub: "Diagnose" },
  { href: "/planner", label: "2026 Planner", sub: "Decide" },
  { href: "/execute", label: "Execute", sub: "Act" },
];
const DAY = 86400000;
const startMs = Date.parse(HISTORY_START + "T00:00:00Z");
const total = Math.round((Date.parse(HISTORY_END + "T00:00:00Z") - startMs) / DAY);
const toIdx = (d: string) => Math.round((Date.parse(d + "T00:00:00Z") - startMs) / DAY);
const toDate = (i: number) => new Date(startMs + i * DAY).toISOString().slice(0, 10);
const MARKS = [
  { d: "2025-03-15", label: "Targets revised" },
  { d: "2025-04-11", label: "Event eve" },
  { d: "2025-04-20", label: "Final" },
];

function AsOfSlider() {
  const { asOf, setAsOf } = useApp();
  const [local, setLocal] = React.useState(asOf);
  React.useEffect(() => setLocal(asOf), [asOf]);
  const label = new Date(local + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return (
    <div className="flex items-center gap-3 min-w-0">
      <div className="eyebrow whitespace-nowrap">As of</div>
      <div className="font-mono text-[12.5px] w-[92px] num">{label}</div>
      <input
        type="range" min={0} max={total} value={toIdx(local)} className="w-[180px] md:w-[260px]"
        onChange={(e) => setLocal(toDate(Number(e.target.value)))}
        onMouseUp={() => setAsOf(local)} onTouchEnd={() => setAsOf(local)} onKeyUp={() => setAsOf(local)}
        aria-label="As-of date"
      />
      <div className="hidden lg:flex gap-1">
        {MARKS.map((m) => (
          <button key={m.d} className={`btn !py-0.5 !px-2 !text-[11px] ${asOf === m.d ? "!border-accent text-accent" : ""}`} onClick={() => setAsOf(m.d)}>{m.label}</button>
        ))}
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { copilotOpen, setCopilotOpen, toastMsg } = useApp();
  return (
    <div className="flex min-h-screen">
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-[#F7F7F5]/95 backdrop-blur border-b border-line">
          <div className="px-5 pt-3 flex items-center justify-between gap-4 flex-wrap">
            <div>
              <div className="eyebrow">RISA · AI powered · CampusFest 2025 replay + 2026 plan</div>
              <div className="text-[17px] font-semibold tracking-tight">CampusFest Growth Center</div>
            </div>
            <div className="flex items-center gap-3">
              <AsOfSlider />
              {!copilotOpen && <button className="btn btn-primary" onClick={() => setCopilotOpen(true)}>Copilot</button>}
            </div>
          </div>
          <nav className="px-5 flex gap-1 mt-2">
            {TABS.map((t) => {
              const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
              return (
                <Link key={t.href} href={t.href} className={`px-3 py-2 text-[13px] border-b-2 -mb-px ${active ? "border-ink font-semibold" : "border-transparent text-mid hover:text-ink"}`}>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-mid mr-1.5">{t.sub}</span>{t.label}
                </Link>
              );
            })}
          </nav>
        </header>
        <main className="p-5 flex-1">{children}</main>
        <footer className="px-5 pb-4 eyebrow">Data: fictional CampusFest 2025 (Attendee Dataset). 2026 figures are model projections. ● data · ○ assumption</footer>
      </div>
      {copilotOpen && <Copilot />}
      {toastMsg && <div className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-ink text-white text-sm px-4 py-2 rounded shadow-lg z-50">{toastMsg}</div>}
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AppProvider>
      <Shell>{children}</Shell>
    </AppProvider>
  );
}
