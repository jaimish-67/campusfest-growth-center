"use client";
import React from "react";

export const fmtInt = (n: number | null | undefined) => (n === null || n === undefined || !isFinite(n) ? "—" : Math.round(n).toLocaleString("en-IN"));
export const fmtInr = (n: number | null | undefined) => (n === null || n === undefined || !isFinite(n) ? "—" : "₹" + Math.round(n).toLocaleString("en-IN"));
export const fmtPct = (n: number | null | undefined, d = 0) => (n === null || n === undefined || !isFinite(n) ? "—" : (n * 100).toFixed(d) + "%");
export const fmtK = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n >= 100000 ? `₹${(n / 100000).toFixed(2)}L` : `₹${(n / 1000).toFixed(0)}k`);
export const fmtDate = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function Eyebrow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`eyebrow ${className}`}>{children}</div>;
}

export function Card({ title, eyebrow, right, children, className = "" }: { title?: React.ReactNode; eyebrow?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      {(title || eyebrow || right) && (
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
            {title && <h3 className="text-[15px] font-semibold tracking-tight mt-0.5">{title}</h3>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

const PILL: Record<string, string> = {
  scale: "bg-[#E7F5EF] text-scale border-[#BFE5D3]",
  over: "bg-[#E7F5EF] text-scale border-[#BFE5D3]",
  change: "bg-[#FBF3DE] text-[#9A6D00] border-[#F0DCA4]",
  stop: "bg-[#FBEAEA] text-stop border-[#F2C7C7]",
  under: "bg-[#FBEAEA] text-stop border-[#F2C7C7]",
  awaiting: "bg-paper text-mid border-line",
  "in-line": "bg-paper text-mid border-line",
  "n/a": "bg-paper text-mid border-line",
  dark: "bg-ink text-white border-ink",
  accent: "bg-accent-light text-accent border-[#C9D6EC]",
  copilot: "bg-accent-light text-accent border-[#C9D6EC]",
  manual: "bg-paper text-mid border-line",
};
export function Pill({ kind, children }: { kind: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-full border px-2 py-[1px] text-[10.5px] font-mono uppercase tracking-wider whitespace-nowrap ${PILL[kind] ?? PILL["n/a"]}`}>{children}</span>;
}

export function Kpi({ label, value, sub, pct, tone }: { label: string; value: string; sub?: React.ReactNode; pct?: number | null; tone?: "good" | "warn" | "bad" | null }) {
  const color = tone === "good" ? "#1E9E6A" : tone === "warn" ? "#D99A00" : tone === "bad" ? "#D64545" : "#2B579A";
  return (
    <div className="card p-4">
      <Eyebrow>{label}</Eyebrow>
      <div className="text-[26px] font-semibold tracking-tight num mt-1 leading-none">{value}</div>
      {pct !== undefined && pct !== null && (
        <div className="mt-3 h-1.5 bg-[#F0F0F2] rounded-full overflow-hidden">
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct * 100)}%`, background: color }} />
        </div>
      )}
      {sub && <div className="text-[12px] text-mid mt-2 leading-snug">{sub}</div>}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return <div className="text-mid text-sm py-8 text-center eyebrow">{label}…</div>;
}
export function ErrorBox({ error }: { error: string }) {
  return <div className="border border-[#F2C7C7] bg-[#FBEAEA] text-stop text-sm rounded p-3">{error}</div>;
}

export function Sparkline({ data, width = 90, height = 24, color = "#2B579A" }: { data: number[]; width?: number; height?: number; color?: string }) {
  if (!data.length) return <span className="text-mid">—</span>;
  const max = Math.max(...data, 1);
  const step = data.length > 1 ? width / (data.length - 1) : width;
  const pts = data.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} className="block">
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} />
    </svg>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-4" onClick={onClose}>
      <div className="card w-full max-w-lg p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-semibold">{title}</h3>
          <button className="text-mid text-lg leading-none" onClick={onClose} aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
