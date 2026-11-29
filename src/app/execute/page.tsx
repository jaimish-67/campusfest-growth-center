"use client";
import { useEffect, useState } from "react";
import { api, useApi, useApp } from "@/components/state";
import { Card, Loading, ErrorBox, fmtInr, fmtInt, Pill, Modal } from "@/components/ui";
import TaskForm, { type TaskDraft } from "@/components/TaskForm";

type Camp = { campaign_id: string; campaign_name: string; channel: string | null; owner_name: string | null; budget_inr: number | null; status: string; plan_year: number; objective: string | null; notes: string | null; planned_start_at: string | null; planned_end_at: string | null; spend_to_date: number; activity_rows: number; open_tasks: number };
type Task = { id: number; title: string; description: string | null; owner: string; deadline: string | null; status: string; campaign_id: string | null; campaign_name: string | null; source: string };
type Daily = { activity_id: string; campaign_id: string; campaign_name: string; activity_date: string; impressions: number; clicks: number; reported_reach: number; landing_page_sessions: number; registration_starts: number; marketing_spend_inr: number; edited_at: string | null };
type Change = { id: number; at: string; entity: string; entity_id: string | null; action: string; detail: unknown };

const STATUSES = [["todo", "To do"], ["in_progress", "In progress"], ["blocked", "Blocked"], ["done", "Done"]] as const;

export default function Execute() {
  const [tab, setTab] = useState<"tasks" | "campaigns" | "data">("tasks");
  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div>
          <div className="eyebrow">Act · every change is saved to the database and flows into the analytics immediately</div>
          <h1 className="text-[24px] font-semibold tracking-tight">Execution board</h1>
        </div>
        <div className="flex border border-line rounded overflow-hidden">
          {([["tasks", "Tasks"], ["campaigns", "Campaigns"], ["data", "Data editor"]] as const).map(([k, l]) => (
            <button key={k} className={`px-3 py-1.5 text-[12.5px] ${tab === k ? "bg-ink text-white" : "bg-white"}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
      </div>
      {tab === "tasks" && <Tasks />}
      {tab === "campaigns" && <Campaigns />}
      {tab === "data" && <DataEditor />}
      <Admin />
    </div>
  );
}

function Tasks() {
  const { bump, toast } = useApp();
  const { data, error } = useApi<Task[]>("/api/tasks");
  const [edit, setEdit] = useState<TaskDraft | null>(null);
  const [filter, setFilter] = useState("");
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const rows = data.filter((t) => !filter || `${t.title} ${t.owner} ${t.campaign_name ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  const today = new Date().toISOString().slice(0, 10);
  async function move(t: Task, status: string) {
    try { await api(`/api/tasks/${t.id}`, "PATCH", { status }); bump(); } catch (e) { toast((e as Error).message); }
  }
  async function del(t: Task) {
    if (!confirm(`Delete task #${t.id} "${t.title}"?`)) return;
    try { await api(`/api/tasks/${t.id}`, "DELETE"); toast("Task deleted"); bump(); } catch (e) { toast((e as Error).message); }
  }
  return (
    <Card eyebrow={`Tasks · ${data.length} total · ${data.filter((t) => t.source === "copilot").length} from copilot`} title="Owner, deadline, status, linked campaign"
      right={<div className="flex gap-2"><input className="input" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} /><button className="btn btn-primary" onClick={() => setEdit({ status: "todo" })}>+ New task</button></div>}>
      <div className="grid md:grid-cols-4 gap-3">
        {STATUSES.map(([s, label]) => (
          <div key={s} className="bg-paper rounded border border-line p-2 min-h-[160px]">
            <div className="eyebrow mb-2">{label} · {rows.filter((t) => t.status === s).length}</div>
            <div className="space-y-2">
              {rows.filter((t) => t.status === s).map((t) => (
                <div key={t.id} className="bg-white border border-line rounded p-2 text-[12.5px]">
                  <div className="flex justify-between gap-2"><button className="font-medium text-left hover:text-accent" onClick={() => setEdit(t)}>{t.title}</button><Pill kind={t.source}>{t.source}</Pill></div>
                  <div className="text-[11.5px] text-mid mt-1">{t.owner}{t.deadline ? <> · <span className={t.deadline < today && t.status !== "done" ? "text-stop" : ""}>due {t.deadline}</span></> : ""}</div>
                  {t.campaign_name && <div className="text-[11px] text-mid">{t.campaign_id} · {t.campaign_name}</div>}
                  <div className="flex gap-1 mt-1.5 flex-wrap">
                    <select className="input !py-0 !text-[11px]" value={t.status} onChange={(e) => move(t, e.target.value)}>
                      {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                    <button className="btn !py-0 !text-[11px]" onClick={() => setEdit(t)}>Edit</button>
                    <button className="btn btn-danger !py-0 !text-[11px]" onClick={() => del(t)}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <TaskForm draft={edit} onClose={() => setEdit(null)} />
    </Card>
  );
}

function Campaigns() {
  const { bump, toast } = useApp();
  const { data, error } = useApi<Camp[]>("/api/campaigns");
  const [edit, setEdit] = useState<Partial<Camp> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  async function save() {
    if (!edit) return;
    setErr(null);
    const payload = { campaign_name: edit.campaign_name, channel: edit.channel ?? null, owner_name: edit.owner_name ?? null, budget_inr: edit.budget_inr === null || edit.budget_inr === undefined || String(edit.budget_inr) === "" ? null : Number(edit.budget_inr), status: edit.status, planned_start_at: edit.planned_start_at || null, planned_end_at: edit.planned_end_at || null, objective: edit.objective ?? null };
    try {
      if (edit.campaign_id) await api(`/api/campaigns/${edit.campaign_id}`, "PATCH", payload);
      else await api("/api/campaigns", "POST", { ...payload, plan_year: 2026 });
      toast("Campaign saved"); setEdit(null); bump();
    } catch (e) { setErr((e as Error).message); }
  }
  async function del(c: Camp) {
    if (!confirm(`Delete campaign ${c.campaign_id} ${c.campaign_name}?`)) return;
    try { await api(`/api/campaigns/${c.campaign_id}`, "DELETE"); toast("Campaign deleted"); bump(); } catch (e) { toast((e as Error).message); }
  }
  const plan26 = data.filter((c) => c.plan_year >= 2026);
  return (
    <Card eyebrow={`Campaigns · 2026 plan budget ${fmtInr(plan26.reduce((s, c) => s + Number(c.budget_inr ?? 0), 0))} of ₹3,00,000`} title="2025 actual (C01–C07) and 2026 plan (P01+)"
      right={<button className="btn btn-primary" onClick={() => setEdit({ status: "planned", plan_year: 2026 })}>+ New campaign</button>}>
      <div className="overflow-x-auto">
        <table className="data">
          <thead><tr><th>ID</th><th>Campaign</th><th>Owner</th><th className="text-right">Budget</th><th className="text-right">Spend to date ●</th><th>Status</th><th>Dates</th><th className="text-right">Open tasks</th><th></th></tr></thead>
          <tbody>
            {data.map((c) => (
              <tr key={c.campaign_id}>
                <td className="font-mono text-[11.5px]">{c.campaign_id}</td>
                <td><div className="font-medium">{c.campaign_name}</div><div className="text-[11px] text-mid max-w-[320px]">{c.objective}</div></td>
                <td>{c.owner_name ?? "—"}</td>
                <td className="text-right num">{fmtInr(c.budget_inr)}</td>
                <td className="text-right num">{c.activity_rows ? fmtInr(c.spend_to_date) : "—"}</td>
                <td><Pill kind={c.status === "active" || c.status === "planned" ? "accent" : c.status === "stopped" ? "stop" : c.status === "paused" ? "change" : "n/a"}>{c.status}</Pill></td>
                <td className="text-[11.5px] whitespace-nowrap">{c.planned_start_at ?? "—"} → {c.planned_end_at ?? "—"}</td>
                <td className="text-right num">{c.open_tasks}</td>
                <td className="whitespace-nowrap"><button className="btn !text-[11px]" onClick={() => { setErr(null); setEdit(c); }}>Edit</button> <button className="btn btn-danger !text-[11px]" onClick={() => del(c)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.campaign_id ? `Edit ${edit.campaign_id}` : "New 2026 campaign"}>
        {edit && (
          <div className="space-y-2 text-[13px]">
            <label className="block"><span className="eyebrow">Name</span><input className="input w-full" value={edit.campaign_name ?? ""} onChange={(e) => setEdit({ ...edit, campaign_name: e.target.value })} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="eyebrow">Owner</span><input className="input w-full" value={edit.owner_name ?? ""} onChange={(e) => setEdit({ ...edit, owner_name: e.target.value })} /></label>
              <label className="block"><span className="eyebrow">Budget ₹</span><input className="input w-full" inputMode="numeric" value={edit.budget_inr ?? ""} onChange={(e) => setEdit({ ...edit, budget_inr: e.target.value === "" ? null : (e.target.value as unknown as number) })} /></label>
              <label className="block"><span className="eyebrow">Status</span>
                <select className="input w-full" value={edit.status ?? "planned"} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                  {["planned", "active", "paused", "completed", "stopped"].map((s) => <option key={s}>{s}</option>)}
                </select></label>
              <label className="block"><span className="eyebrow">Channel</span><input className="input w-full" value={edit.channel ?? ""} onChange={(e) => setEdit({ ...edit, channel: e.target.value })} /></label>
              <label className="block"><span className="eyebrow">Start</span><input type="date" className="input w-full" value={edit.planned_start_at ?? ""} onChange={(e) => setEdit({ ...edit, planned_start_at: e.target.value })} /></label>
              <label className="block"><span className="eyebrow">End</span><input type="date" className="input w-full" value={edit.planned_end_at ?? ""} onChange={(e) => setEdit({ ...edit, planned_end_at: e.target.value })} /></label>
            </div>
            <label className="block"><span className="eyebrow">Objective</span><textarea className="input w-full h-16" value={edit.objective ?? ""} onChange={(e) => setEdit({ ...edit, objective: e.target.value })} /></label>
            {err && <div className="text-stop text-[12px]">{err}</div>}
            <div className="flex justify-end gap-2"><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" onClick={save} disabled={!edit.campaign_name?.trim()}>Save</button></div>
          </div>
        )}
      </Modal>
    </Card>
  );
}

const NUM_COLS: [keyof Daily, string][] = [["marketing_spend_inr", "Spend ₹"], ["registration_starts", "Reg starts"], ["landing_page_sessions", "Sessions"], ["clicks", "Clicks"], ["impressions", "Impressions"]];

function DataEditor() {
  const { bump, toast } = useApp();
  const camps = useApi<Camp[]>("/api/campaigns");
  const [cid, setCid] = useState("C02");
  const { data, error, reload } = useApi<Daily[]>(`/api/daily?campaign_id=${cid}&limit=200`);
  const [rows, setRows] = useState<Daily[]>([]);
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [add, setAdd] = useState({ activity_date: "2025-04-10", marketing_spend_inr: "", registration_starts: "" });
  useEffect(() => { if (data) { setRows(data); setDirty({}); } }, [data]);
  async function saveRow(r: Daily) {
    try {
      await api(`/api/daily/${encodeURIComponent(r.activity_id)}`, "PATCH", Object.fromEntries(NUM_COLS.map(([k]) => [k, r[k]])));
      setDirty((d) => ({ ...d, [r.activity_id]: false })); toast(`Saved ${r.activity_id}`); bump();
    } catch (e) { toast((e as Error).message); }
  }
  async function delRow(r: Daily) {
    if (!confirm(`Delete row ${r.activity_id}?`)) return;
    try { await api(`/api/daily/${encodeURIComponent(r.activity_id)}`, "DELETE"); toast("Row deleted"); bump(); reload(); } catch (e) { toast((e as Error).message); }
  }
  async function addRow() {
    try { await api("/api/daily", "POST", { campaign_id: cid, ...add }); toast("Row added"); bump(); reload(); } catch (e) { toast((e as Error).message); }
  }
  const total = rows.reduce((s, r) => s + Number(r.marketing_spend_inr || 0), 0);
  return (
    <Card eyebrow="Daily Marketing · working copy (original kept untouched)" title="Edit spend and funnel counts per day"
      right={<select className="input" value={cid} onChange={(e) => setCid(e.target.value)}>{(camps.data ?? []).map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_id} · {c.campaign_name}</option>)}</select>}>
      {error && <ErrorBox error={error} />}
      <div className="flex flex-wrap gap-2 items-end mb-3 text-[12px]">
        <div className="eyebrow mr-2">Add row</div>
        <input type="date" className="input" value={add.activity_date} onChange={(e) => setAdd({ ...add, activity_date: e.target.value })} />
        <input className="input w-[110px]" placeholder="Spend ₹" value={add.marketing_spend_inr} onChange={(e) => setAdd({ ...add, marketing_spend_inr: e.target.value })} />
        <input className="input w-[110px]" placeholder="Reg starts" value={add.registration_starts} onChange={(e) => setAdd({ ...add, registration_starts: e.target.value })} />
        <button className="btn" onClick={addRow}>Add</button>
        <div className="ml-auto text-mid">{rows.length} rows · spend total {fmtInr(total)}</div>
      </div>
      {!data ? <Loading /> : (
        <div className="overflow-auto max-h-[520px]">
          <table className="data">
            <thead className="sticky top-0 bg-white"><tr><th>Date</th><th>Activity ID</th>{NUM_COLS.map(([, l]) => <th key={l} className="text-right">{l}</th>)}<th></th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.activity_id}>
                  <td className="font-mono text-[11.5px]">{r.activity_date}</td>
                  <td className="font-mono text-[10.5px] text-mid">{r.activity_id}{r.edited_at && <span className="ml-1 text-accent">edited</span>}</td>
                  {NUM_COLS.map(([k]) => (
                    <td key={k} className="text-right">
                      <input className="input w-[96px] text-right !py-0.5 num" value={String(r[k] ?? "")}
                        onChange={(e) => { const v = e.target.value; setRows((rs) => rs.map((x, j) => (j === i ? { ...x, [k]: v } : x))); setDirty((d) => ({ ...d, [r.activity_id]: true })); }} />
                    </td>
                  ))}
                  <td className="whitespace-nowrap">
                    <button className={`btn !py-0.5 !text-[11px] ${dirty[r.activity_id] ? "btn-accent" : ""}`} disabled={!dirty[r.activity_id]} onClick={() => saveRow(r)}>Save</button>{" "}
                    <button className="btn btn-danger !py-0.5 !text-[11px]" onClick={() => delRow(r)}>×</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11.5px] text-mid mt-2">Negative spend = vendor credit (allowed). After saving, Overview, Campaigns, Planner baseline and the copilot all read the new numbers.</p>
    </Card>
  );
}

function Admin() {
  const { bump, toast } = useApp();
  const ch = useApi<Change[]>("/api/changes");
  const [busy, setBusy] = useState(false);
  async function reset(keep: boolean) {
    if (!confirm(keep ? "Reset all data to the original source, keeping tasks?" : "Reset ALL data (including tasks) to the original source?")) return;
    setBusy(true);
    try { await api("/api/admin/reset", "POST", { keep_tasks: keep }); toast("Reset to original data"); bump(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card eyebrow="Admin · audit trail" title="Recent saved changes"
      right={<div className="flex gap-2"><button className="btn" disabled={busy} onClick={() => reset(true)}>Reset data (keep tasks)</button><button className="btn btn-danger" disabled={busy} onClick={() => reset(false)}>Reset to original data</button></div>}>
      <ul className="text-[12px] space-y-1 max-h-[180px] overflow-auto">
        {(ch.data ?? []).map((c) => (
          <li key={c.id} className="font-mono text-[11px] text-mid"><span className="text-ink">{new Date(c.at).toLocaleString("en-IN")}</span> · {c.entity} {c.entity_id ?? ""} · {c.action} · {JSON.stringify(c.detail)?.slice(0, 140)}</li>
        ))}
        {ch.data && !ch.data.length && <li className="text-mid">No changes yet.</li>}
      </ul>
      <p className="text-[11px] text-mid mt-2">{fmtInt(ch.data?.length ?? 0)} most recent shown. Raw source tables (raw_*) are never modified; reset rebuilds the working copy from them.</p>
    </Card>
  );
}
