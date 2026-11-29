"use client";
import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useApp, api } from "./state";
import Markdown from "./Markdown";
import { Pill } from "./ui";

type Draft = { draft_id: string; kind: string; payload: Record<string, unknown>; campaign_id?: string; summary: string; rationale?: string; state?: "pending" | "saved" | "cancelled" | "error"; note?: string };
type Trace = { tool: string; args: unknown; ok: boolean; ms: number; preview: string };
type Msg = { role: "user" | "assistant"; text: string; drafts?: Draft[]; trace?: Trace[]; error?: boolean; retry?: string; fallback?: boolean };
const FALLBACK_BANNER = "AI model unavailable right now. Answered directly from the data.";

const SUGGEST = [
  "Why did we miss the visitor goal?",
  "Which channel has the worst ₹ per attendee and why?",
  "Where is the biggest leak in the funnel?",
  "What should we do in 2026 with the same ₹3L?",
  "What was the age split of attendees?",
];
const PAGE_NAMES: Record<string, string> = { "/": "Overview", "/campaigns": "Campaigns", "/planner": "2026 Planner", "/execute": "Execute" };

export default function Copilot() {
  const { asOf, setCopilotOpen, bump, pendingAsk, clearAsk, toast } = useApp();
  const path = usePathname();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [history, setHistory] = useState<unknown[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("cf_chat") || "null");
      if (s) { setMsgs(s.msgs ?? []); setHistory(s.history ?? []); setNotes(s.notes ?? []); }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("cf_chat", JSON.stringify({ msgs: msgs.slice(-60), history, notes })); } catch { /* quota */ }
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, history, notes]);

  async function send(text: string, isRetry = false) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    if (isRetry) setMsgs((m) => m.filter((x, i) => !(i === m.length - 1 && x.retry)));
    else setMsgs((m) => [...m, { role: "user", text: q }]);
    setBusy(true);
    const message = notes.length ? `${notes.join("\n")}\n\n${q}` : q;
    try {
      const r = await fetch("/api/copilot", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history, asOf, page: PAGE_NAMES[path] ?? path }),
      });
      const j = await r.json().catch(() => ({ reply: `HTTP ${r.status}`, error: "http" }));
      if (j.contents && !j.error) { setHistory(j.contents); setNotes([]); }
      const fallback = r.ok ? "No reply" : r.status === 504 ? "The request timed out. Please press Retry." : `The copilot is unavailable (HTTP ${r.status}). Please press Retry.`;
      const text = typeof j.reply === "string" && !/^HTTP \d+$/.test(j.reply) ? j.reply : fallback;
      setMsgs((m) => [...m, { role: "assistant", text, drafts: (j.drafts ?? []).map((d: Draft) => ({ ...d, state: "pending" })), trace: j.trace, error: Boolean(j.error) || !r.ok, fallback: Boolean(j.fallback), retry: (j.retryable || !r.ok) && j.error !== "missing_key" ? q : undefined }]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", text: "Network problem reaching the copilot. Please press Retry.", error: true, retry: q }]);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (pendingAsk) { send(pendingAsk); clearAsk(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAsk]);

  function setDraft(mi: number, id: string, patch: Partial<Draft>) {
    setMsgs((m) => m.map((x, i) => (i !== mi ? x : { ...x, drafts: x.drafts?.map((d) => (d.draft_id === id ? { ...d, ...patch } : d)) })));
  }
  async function confirm(mi: number, d: Draft) {
    try {
      const r = await api<{ kind: string; record: Record<string, unknown> }>("/api/copilot/confirm", "POST", { draft: d });
      const label = r.kind === "task" ? `task #${r.record.id} "${r.record.title}"` : `campaign ${r.record.campaign_id}`;
      setDraft(mi, d.draft_id, { state: "saved", note: `Saved ${label}` });
      setNotes((n) => [...n, `[UI event] The user CONFIRMED draft ${d.draft_id}: saved ${label}.`]);
      toast(`Saved ${label}`);
      bump();
    } catch (e) {
      setDraft(mi, d.draft_id, { state: "error", note: (e as Error).message });
    }
  }
  function cancel(mi: number, d: Draft) {
    setDraft(mi, d.draft_id, { state: "cancelled" });
    setNotes((n) => [...n, `[UI event] The user CANCELLED draft ${d.draft_id} (${d.summary}). Nothing was saved.`]);
  }

  return (
    <aside className="w-[400px] shrink-0 border-l border-line bg-white sticky top-0 h-screen flex flex-col">
      <div className="px-4 py-3 border-b border-line flex items-center justify-between">
        <div>
          <div className="eyebrow">AI copilot · grounded in live data</div>
          <div className="font-semibold text-[14px]">Growth Copilot</div>
        </div>
        <div className="flex gap-1">
          <button className="btn !text-[11px]" onClick={() => { setMsgs([]); setHistory([]); setNotes([]); }}>Clear</button>
          <button className="btn !text-[11px]" onClick={() => setCopilotOpen(false)}>Hide</button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-[13px]">
        {!msgs.length && (
          <div className="space-y-2">
            <p className="text-mid text-[12.5px]">Ask about funnel, channels, pacing or the 2026 plan. Answers use tool calls over the current database (as of <span className="font-mono">{asOf}</span>). I can draft tasks and campaign changes; nothing is saved until you click Confirm.</p>
            {SUGGEST.map((s) => (
              <button key={s} className="block w-full text-left btn !font-normal" onClick={() => send(s)}>{s}</button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
            {m.role === "user" ? (
              <div className="bg-ink text-white rounded-lg px-3 py-2 max-w-[85%] whitespace-pre-wrap">{m.text}</div>
            ) : (
              <div className={`rounded-lg border px-3 py-2 ${m.error ? "border-[#F2C7C7] bg-[#FBEAEA]" : "border-line bg-paper"}`}>
                {m.fallback && <div className="text-[11.5px] bg-[#FBF3DE] border border-[#F0DCA4] text-[#9A6D00] rounded px-2 py-1 mb-2">{FALLBACK_BANNER}</div>}
                <Markdown text={m.text} />
                {m.retry && i === msgs.length - 1 && (
                  <button className="btn btn-primary mt-2" disabled={busy} onClick={() => send(m.retry!, true)}>Retry</button>
                )}
                {m.drafts && m.drafts.length > 0 && (
                  <div className="mt-2 space-y-2">
                    {m.drafts.filter((d) => d.state === "pending").length > 1 && (
                      <button className="btn btn-accent w-full" onClick={() => m.drafts!.filter((d) => d.state === "pending").forEach((d) => confirm(i, d))}>
                        Confirm all {m.drafts.filter((d) => d.state === "pending").length} drafts
                      </button>
                    )}
                    {m.drafts.map((d) => (
                      <div key={d.draft_id} className="bg-white border border-[#C9D6EC] rounded p-2.5">
                        <div className="flex items-center justify-between mb-1">
                          <Pill kind="accent">{d.kind === "task" ? "Draft task" : d.kind === "campaign_create" ? "Draft campaign" : "Draft change"}</Pill>
                          {d.state !== "pending" && <Pill kind={d.state === "saved" ? "scale" : d.state === "error" ? "stop" : "n/a"}>{d.state}</Pill>}
                        </div>
                        <div className="font-medium">{d.summary}</div>
                        {d.kind === "task" && (
                          <div className="text-[11.5px] text-mid mt-1 space-y-0.5">
                            {d.payload.campaign_id ? <div>Campaign: {String(d.payload.campaign_id)}</div> : null}
                            {d.payload.description ? <div className="whitespace-pre-wrap">{String(d.payload.description)}</div> : null}
                          </div>
                        )}
                        {d.kind !== "task" && d.rationale && <div className="text-[11.5px] text-mid mt-1">{d.rationale}</div>}
                        {d.note && <div className="text-[11.5px] mt-1">{d.note}</div>}
                        {d.state === "pending" && (
                          <div className="flex gap-2 mt-2">
                            <button className="btn btn-primary" onClick={() => confirm(i, d)}>Confirm</button>
                            <button className="btn" onClick={() => cancel(i, d)}>Cancel</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {m.trace && m.trace.length > 0 && (
                  <details className="mt-2">
                    <summary className="eyebrow cursor-pointer">Tools used ({m.trace.length})</summary>
                    <ul className="mt-1 space-y-1">
                      {m.trace.map((t, k) => (
                        <li key={k} className="font-mono text-[10.5px] text-mid break-all">
                          <span className={t.ok ? "text-scale" : "text-stop"}>{t.ok ? "✓" : "✗"}</span> {t.tool}({JSON.stringify(t.args)}) · {t.ms}ms
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="eyebrow animate-pulse">Thinking · calling tools…</div>}
        <div ref={endRef} />
      </div>
      <form className="p-3 border-t border-line flex gap-2" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <textarea
          className="input flex-1 resize-none h-[60px]" placeholder="Ask the copilot…" value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
        />
        <button className="btn btn-primary self-end" disabled={busy || !input.trim()}>Send</button>
      </form>
    </aside>
  );
}
