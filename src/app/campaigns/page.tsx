"use client";
import { Fragment, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, ReferenceLine, CartesianGrid, Cell, LineChart, Line } from "recharts";
import { useApi, useApp } from "@/components/state";
import { Card, Loading, ErrorBox, fmtInt, fmtInr, fmtPct, Pill, Sparkline } from "@/components/ui";
import TaskForm, { type TaskDraft } from "@/components/TaskForm";

type Row = {
  campaign_id: string; campaign_name: string; owner_name: string; spend: number; identified: number; registrations: number; confirmed: number;
  waitlisted: number; cancelled: number; attended: number; reg_rate: number | null; confirm_rate: number | null; showup: number | null; confirmed_showup: number | null;
  cost_per_reg: number | null; cost_per_attendee: number | null; spend_share: number | null; attendee_share: number | null;
  bottleneck: string | null; performance: string; flags: string[]; weekly_regs: number[]; clicks: number; sessions: number; reg_starts: number; impressions: number;
};
type Diag = { as_of: string; event_completed: boolean; medians: Record<string, number | null>; rows: Row[]; efficiency_basis: string; rules: string };
type TS = { series: { period: string; value: number; cumulative: number }[] };

export default function Campaigns() {
  const { asOf, ask } = useApp();
  const { data, error } = useApi<Diag>(`/api/diagnosis?asof=${asOf}`);
  const [sel, setSel] = useState<string | null>(null);
  const [metric, setMetric] = useState("registrations");
  const [task, setTask] = useState<TaskDraft | null>(null);
  const ts = useApi<TS>(sel ? `/api/timeseries?asof=${asOf}&metric=${metric}&grain=week&campaign=${sel}` : null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const rows = data.rows.filter((r) => r.registrations > 0 || r.spend > 0);
  const effKey = data.event_completed ? "cost_per_attendee" : "cost_per_reg";
  const med = data.medians[effKey];
  const chart = [...rows].sort((a, b) => Number(a[effKey] ?? 0) - Number(b[effKey] ?? 0)).map((r) => ({ name: r.campaign_name, v: r[effKey], perf: r.performance }));
  const selRow = rows.find((r) => r.campaign_id === sel);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div>
          <div className="eyebrow">Diagnose · as of {data.as_of} · efficiency basis: {data.efficiency_basis}</div>
          <h1 className="text-[24px] font-semibold tracking-tight">Which channels convert people who actually show up?</h1>
        </div>
        <button className="btn" onClick={() => ask("Compare all campaigns: which should we scale, change or stop, and why? Cite ₹/attendee and show-up.")}>Ask copilot →</button>
      </div>

      <Card eyebrow="Per-channel diagnosis ●" title="Stage conversions, cost and flags (vs cross-channel median)">
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th>Campaign</th><th className="text-right">Spend</th><th className="text-right">Identified</th><th className="text-right">Regs</th>
                <th className="text-right">Confirmed</th><th className="text-right">Attended</th><th className="text-right">ID→Reg</th><th className="text-right">Reg→Conf</th>
                <th className="text-right">Show-up</th><th className="text-right">₹/reg</th><th className="text-right">₹/attendee</th><th className="text-right">Spend / att. share</th>
                <th>Weekly regs</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.campaign_id}>
                <tr className={`[&>td]:border-b-0 ${sel === r.campaign_id ? "bg-accent-light" : ""}`}>
                  <td className="whitespace-nowrap"><button className="text-left" onClick={() => setSel(r.campaign_id === sel ? null : r.campaign_id)}><div className="font-medium hover:text-accent">{r.campaign_name}</div><div className="text-[11px] text-mid">{r.campaign_id} · {r.owner_name}</div></button></td>
                  <td className="text-right num">{fmtInr(r.spend)}</td>
                  <td className="text-right num">{fmtInt(r.identified)}</td>
                  <td className="text-right num">{fmtInt(r.registrations)}</td>
                  <td className="text-right num">{fmtInt(r.confirmed)}</td>
                  <td className="text-right num">{data.event_completed ? fmtInt(r.attended) : "—"}</td>
                  <td className="text-right num">{fmtPct(r.reg_rate)}</td>
                  <td className="text-right num">{fmtPct(r.confirm_rate)}</td>
                  <td className={`text-right num ${r.showup !== null && data.medians.showup !== null && r.showup < (data.medians.showup ?? 0) - 0.1 ? "text-stop font-semibold" : ""}`}>{fmtPct(r.showup)}</td>
                  <td className="text-right num">{fmtInr(r.cost_per_reg)}</td>
                  <td className="text-right num font-semibold">{fmtInr(r.cost_per_attendee)}</td>
                  <td className="text-right num whitespace-nowrap">{fmtPct(r.spend_share)} / {fmtPct(r.attendee_share)}</td>
                  <td><Sparkline data={r.weekly_regs} /></td>
                </tr>
                <tr key={r.campaign_id + "-d"} className={sel === r.campaign_id ? "bg-accent-light" : ""}>
                  <td colSpan={13} className="!pt-0 !pb-2.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
                      <Pill kind={r.performance}>{r.performance === "over" ? "Over-performer" : r.performance === "under" ? "Under-performer" : r.performance}</Pill>
                      <span><span className="eyebrow mr-1">Bottleneck</span>{r.bottleneck}</span>
                      {r.flags.map((f) => <span key={f} className="text-mid">· {f}</span>)}
                      <button className="btn !py-0 !text-[11px] ml-auto" onClick={() => setTask({
                        title: r.performance === "under" ? `Fix or cut ${r.campaign_name}` : r.performance === "over" ? `Scale ${r.campaign_name}` : `Improve ${r.bottleneck?.split(" (")[0] ?? "conversion"} in ${r.campaign_name}`,
                        description: [`Evidence (as of ${data.as_of}): ${fmtInr(r.spend)} spend, ${fmtInt(r.registrations)} regs, ${fmtInr(r.cost_per_reg)}/reg${data.event_completed ? `, ${fmtInr(r.cost_per_attendee)}/attendee, show-up ${fmtPct(r.showup)}` : ""}.`, `Bottleneck: ${r.bottleneck}.`, ...r.flags].join("\n"),
                        owner: r.owner_name, campaign_id: r.campaign_id,
                      })}>+ Task from this insight</button>
                    </div>
                  </td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11.5px] text-mid mt-2">Rules: {data.rules} Medians — ₹/reg {fmtInr(data.medians.cost_per_reg)}, ₹/attendee {fmtInr(data.medians.cost_per_attendee)}, show-up {fmtPct(data.medians.showup)}. Attribution: identified by first campaign; regs and attendance by registration campaign. Click a campaign for its trend.</p>
      </Card>

      <div className="grid lg:grid-cols-2 gap-3">
        <Card eyebrow="Efficiency ●" title={`${data.event_completed ? "₹ per attendee" : "₹ per registration"} by channel (dashed = median)`}>
          <div className="h-[260px]">
            <ResponsiveContainer>
              <BarChart data={chart} layout="vertical" margin={{ left: 20, right: 30 }}>
                <CartesianGrid stroke="#F0F0F2" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: "#6B6B70" }} tickFormatter={(v) => `₹${v}`} />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: "#1F1F22" }} />
                <Tooltip formatter={(v) => fmtInr(Number(v))} />
                {med && <ReferenceLine x={med} stroke="#0A0A0A" strokeDasharray="4 4" />}
                <Bar dataKey="v" name={data.event_completed ? "₹/attendee" : "₹/registration"}>
                  {chart.map((c) => <Cell key={c.name} fill={c.perf === "under" ? "#D64545" : c.perf === "over" ? "#1E9E6A" : "#6B6B70"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card eyebrow={selRow ? `${selRow.campaign_id} · weekly trend ●` : "Trend"} title={selRow ? selRow.campaign_name : "Select a campaign in the table"}
          right={selRow && (
            <select className="input" value={metric} onChange={(e) => setMetric(e.target.value)}>
              {["registrations", "spend", "identified", "attended", "sessions", "reg_starts", "clicks", "impressions"].map((m) => <option key={m}>{m}</option>)}
            </select>
          )}>
          {!selRow && <p className="text-mid text-sm">Click a campaign name to see its weekly series up to the as-of date.</p>}
          {selRow && ts.data && (
            <div className="h-[230px]">
              <ResponsiveContainer>
                <LineChart data={ts.data.series} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#F0F0F2" vertical={false} />
                  <XAxis dataKey="period" tick={{ fontSize: 10, fill: "#6B6B70" }} />
                  <YAxis tick={{ fontSize: 10, fill: "#6B6B70" }} width={48} />
                  <Tooltip />
                  <Line dataKey="value" name={`${metric} / week`} stroke="#2B579A" strokeWidth={2} dot={{ r: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {selRow && (
            <div className="flex gap-2 mt-2">
              <button className="btn" onClick={() => ask(`Diagnose ${selRow.campaign_name} (${selRow.campaign_id}) as of ${data.as_of}: funnel, trend, cost, and what to do.`)}>Ask copilot about {selRow.campaign_name}</button>
            </div>
          )}
        </Card>
      </div>
      <TaskForm draft={task} onClose={() => setTask(null)} />
    </div>
  );
}
