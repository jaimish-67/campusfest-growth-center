"use client";
import { useEffect, useMemo, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell, LabelList } from "recharts";
import { api, useApi, useApp } from "@/components/state";
import { Card, Kpi, Loading, ErrorBox, fmtInt, fmtInr, Pill } from "@/components/ui";
import { projectOutcome, DEFAULT_ALLOCATION, CHANNELS, OTHER_BUCKETS, TOTAL_BUDGET, type Baseline, type Scenario } from "@/lib/model";
import TaskForm, { type TaskDraft } from "@/components/TaskForm";

type PlanApi = { baseline: Baseline; walkins: number; visitors: number; live: boolean; allocation: Record<string, number> };
type Bet = { key: string; name: string; indicator: string; risk: string; ice: { i: number; c: number; e: number; score: number; rank: number }; fields: { key: string; label: string }[]; values: Record<string, number | null>; verdict: string; reason: string; updated_at: string | null };
const PLAN_ID: Record<string, string> = {
  "College Partnerships": "P01", "Student Referrals": "P02", "Campus Ambassadors": "P03", "Community Groups": "P04", "Organic Search": "P05",
  "Paid Social": "P06", "Creator Partners": "P07", "Show-up Rescue": "P08", "Sponsor co-promotion": "P09", "Reserve for winners": "P10",
};

export default function Planner() {
  const { bump, toast, ask } = useApp();
  const plan = useApi<PlanApi>("/api/plan");
  const bets = useApi<Bet[]>("/api/bets");
  const [alloc, setAlloc] = useState<Record<string, number>>({ ...DEFAULT_ALLOCATION });
  const [scenario, setScenario] = useState<Scenario>("base");
  const [loaded, setLoaded] = useState(false);
  const [task, setTask] = useState<TaskDraft | null>(null);
  useEffect(() => {
    if (plan.data && !loaded) { setAlloc({ ...DEFAULT_ALLOCATION, ...plan.data.allocation }); setLoaded(true); }
  }, [plan.data, loaded]);
  const p = useMemo(() => projectOutcome({ allocation: alloc, scenario, baseline: plan.data?.baseline, walkins: plan.data?.walkins, baselineVisitors: plan.data?.visitors }), [alloc, scenario, plan.data]);
  if (plan.error) return <ErrorBox error={plan.error} />;
  if (!plan.data) return <Loading />;
  const bridge = p.bridge.map((b) => ({ name: b.step, base: b.kind === "delta" ? Math.min(b.cumulative, b.cumulative - b.value) : 0, value: Math.abs(b.value), raw: b.value, kind: b.kind }));
  const remaining = TOTAL_BUDGET - p.total_allocated;

  async function savePlan() {
    try { await api("/api/plan", "POST", { allocation: alloc }); toast("Saved as 2026 plan budgets (P01–P10)"); bump(); }
    catch (e) { toast((e as Error).message); }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div>
          <div className="eyebrow">Decide · 2026 plan · same ₹3,00,000 · baseline = {plan.data.live ? "live 2025 data" : "SPEC constants"}</div>
          <h1 className="text-[24px] font-semibold tracking-tight">How many people does each rupee bring in 2026?</h1>
        </div>
        <div className="flex gap-2 items-center">
          <div className="flex border border-line rounded overflow-hidden">
            {(["base", "stretch"] as Scenario[]).map((s) => (
              <button key={s} className={`px-3 py-1 text-[12.5px] ${scenario === s ? "bg-ink text-white" : "bg-white"}`} onClick={() => setScenario(s)}>{s === "base" ? "Base" : "Stretch"}</button>
            ))}
          </div>
          <button className="btn" onClick={() => setAlloc({ ...DEFAULT_ALLOCATION })}>Reset to plan</button>
          <button className="btn btn-primary" onClick={savePlan}>Save as 2026 plan</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Kpi label={`Projected visitors · ${scenario} ○`} value={fmtInt(p.total)} sub={<>vs {fmtInt(p.baseline_2025)} in 2025 ● ({p.baseline_2025 ? `${(p.total / p.baseline_2025).toFixed(2)}×` : "—"})</>} />
        <Kpi label="₹ per attendee ○" value={fmtInr(p.cost_per_attendee)} sub="Total allocated ÷ projected visitors" />
        <Kpi label="Peak day ○" value={fmtInt(p.peak_day)} tone={p.peak_day > 3000 ? "bad" : "good"} pct={p.peak_day / 3000} sub="≈0.70 × unique (2025 busiest day); venue cap 3,000/day (assumed)" />
        <Kpi label="Allocated" value={fmtInr(p.total_allocated)} tone={remaining < 0 ? "bad" : "good"} pct={p.total_allocated / TOTAL_BUDGET}
          sub={remaining < 0 ? <span className="text-stop">Over budget by {fmtInr(-remaining)}</span> : <>{fmtInr(remaining)} unallocated</>} />
        <Kpi label="Reallocation alone ○" value={`+${fmtInt(p.reallocation_mix + p.walkins - p.baseline_2025)}`} sub="Channel mix change before new levers" />
      </div>

      <div className="grid lg:grid-cols-5 gap-3">
        <Card className="lg:col-span-2" eyebrow="Budget allocation" title="Drag to reallocate ₹3L">
          <div className="space-y-2.5">
            {[...CHANNELS, ...OTHER_BUCKETS].map((k) => (
              <div key={k}>
                <div className="flex justify-between text-[12.5px]"><span>{k}</span><span className="num font-mono">{fmtInr(alloc[k])}</span></div>
                <input type="range" min={0} max={150000} step={1000} value={alloc[k]} className="w-full" onChange={(e) => setAlloc((a) => ({ ...a, [k]: Number(e.target.value) }))} />
              </div>
            ))}
          </div>
        </Card>
        <div className="lg:col-span-3 space-y-3">
          <Card eyebrow="Bridge ○" title={`2025 actual → 2026 ${scenario}`}>
            <div className="h-[250px]">
              <ResponsiveContainer>
                <BarChart data={bridge} margin={{ top: 20, right: 10, left: 0, bottom: 30 }}>
                  <CartesianGrid stroke="#F0F0F2" vertical={false} />
                  <XAxis dataKey="name" interval={0} tick={{ fontSize: 9.5, fill: "#1F1F22" }} angle={-12} textAnchor="end" height={50} />
                  <YAxis tick={{ fontSize: 10, fill: "#6B6B70" }} width={44} />
                  <Tooltip formatter={(v, n, it) => (n === "base" ? null : fmtInt(Number((it.payload as { raw: number }).raw)))} />
                  <Bar dataKey="base" stackId="a" fill="transparent" />
                  <Bar dataKey="value" stackId="a">
                    {bridge.map((b) => <Cell key={b.name} fill={b.kind === "delta" ? (b.raw >= 0 ? "#1E9E6A" : "#D64545") : b.kind === "base" ? "#6B6B70" : "#2B579A"} />)}
                    <LabelList dataKey="raw" position="top" formatter={(v) => (typeof v === "number" ? (v > 0 ? "" : "") + fmtInt(v) : "")} style={{ fontSize: 10, fill: "#1F1F22" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card eyebrow="Channel response · scale / change / stop" title="Marginal ₹ per extra attendee at this allocation">
            <table className="data">
              <thead><tr><th>Channel</th><th className="text-right">2025 ₹ ●</th><th className="text-right">2025 att. ●</th><th className="text-right">2026 ₹</th><th className="text-right">2026 att. ○</th><th className="text-right">Marginal ₹/att</th><th>Flag</th><th></th></tr></thead>
              <tbody>
                {p.channels.map((c) => (
                  <tr key={c.channel}>
                    <td>{c.channel}<div className="text-[10.5px] text-mid">e = {c.elasticity}</div></td>
                    <td className="text-right num">{fmtInr(c.spend25)}</td>
                    <td className="text-right num">{fmtInt(c.attendees25)}</td>
                    <td className="text-right num">{fmtInr(c.spend26)}</td>
                    <td className="text-right num font-semibold">{fmtInt(c.attendees26)}</td>
                    <td className="text-right num">{fmtInr(c.marginal_cost_per_attendee)}</td>
                    <td className="min-w-[260px]"><Pill kind={c.flag}>{c.flag}</Pill><div className="text-[10.5px] text-mid mt-0.5">{c.reason}</div></td>
                    <td><button className="btn !text-[11px]" onClick={() => setTask({ title: `${c.flag === "scale" ? "Scale" : c.flag === "stop" ? "Cut" : "Change"} ${c.channel} (2026)`, description: `Planner (${scenario}): ${fmtInr(c.spend26)} → ${fmtInt(c.attendees26)} attendees, marginal ${fmtInr(c.marginal_cost_per_attendee)}/att. ${c.reason}`, campaign_id: PLAN_ID[c.channel], owner: "" })}>+ Task</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="text-[11.5px] text-mid mt-2 space-y-0.5">{p.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
            <p className="text-[11.5px] text-mid mt-1">Flag rule: Scale if marginal ≤ ₹130 (each extra rupee beats 2025’s blended ₹134/visitor) and 2025 show-up ≥ 75%; Stop if marginal &gt; ₹250 (2.5× the ₹100 base target); otherwise Change.</p>
          </Card>
        </div>
      </div>

      <Card eyebrow="Bets tracker · thresholds from the plan" title="Bets ranked by ICE (Impact × Confidence × Ease). Enter leading indicators at each gate (wk 3, wk 6, T−3 wks) to get a Scale / Change / Stop call"
        right={<button className="btn" onClick={() => ask("Check the bet tracker: which bets should we scale, change or stop right now, and what tasks follow?")}>Ask copilot →</button>}>
        {bets.error && <ErrorBox error={bets.error} />}
        <div className="grid md:grid-cols-2 xl:grid-cols-5 gap-3">
          {(bets.data ?? []).map((b) => <BetCard key={b.key} bet={b} onSaved={() => { bets.reload(); }} />)}
        </div>
        <p className="text-[11.5px] text-mid mt-2">2026 is a plan: the dataset has no 2026 actuals, so verdicts show “awaiting” until the team enters numbers. Values are saved to the database.</p>
      </Card>
      <TaskForm draft={task} onClose={() => setTask(null)} />
    </div>
  );
}

function BetCard({ bet, onSaved }: { bet: Bet; onSaved: () => void }) {
  const { toast } = useApp();
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => setVals(Object.fromEntries(bet.fields.map((f) => [f.key, bet.values[f.key] === null || bet.values[f.key] === undefined ? "" : String(bet.values[f.key])]))), [bet]);
  async function save() {
    try { await api("/api/bets", "PUT", { bet_key: bet.key, values: vals }); toast(`Saved ${bet.name}`); onSaved(); }
    catch (e) { toast((e as Error).message); }
  }
  return (
    <div className="border border-line rounded p-3 bg-white">
      <div className="flex justify-between items-start gap-2"><div className="font-medium text-[13px]"><span className="font-mono text-mid mr-1">#{bet.ice.rank}</span>{bet.name}</div><Pill kind={bet.verdict}>{bet.verdict}</Pill></div>
      <div className="eyebrow mb-1">ICE {bet.ice.score} = {bet.ice.i}×{bet.ice.c}×{bet.ice.e}</div>
      <div className="text-[11px] text-mid mb-2">{bet.indicator}</div>
      <div className="space-y-1">
        {bet.fields.map((f) => (
          <label key={f.key} className="flex justify-between items-center gap-2 text-[11.5px]">
            <span className="text-mid">{f.label}</span>
            <input className="input w-[80px] text-right !py-0.5" inputMode="decimal" value={vals[f.key] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))} />
          </label>
        ))}
      </div>
      <div className="text-[11.5px] mt-2 min-h-[32px]">{bet.reason}</div>
      <div className="text-[10.5px] text-mid">Risk: {bet.risk}</div>
      <button className="btn w-full mt-2" onClick={save}>Save & evaluate</button>
    </div>
  );
}
