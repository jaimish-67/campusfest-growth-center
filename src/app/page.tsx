"use client";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, ReferenceLine, CartesianGrid, BarChart, Bar } from "recharts";
import { useApi, useApp } from "@/components/state";
import { Card, Kpi, Loading, ErrorBox, fmtInt, fmtInr, fmtPct, Pill } from "@/components/ui";

type Kpis = {
  as_of: string; event_completed: boolean; identified: number; registrations: number; registered_people: number;
  status: Record<string, number>; unique_external_visitors: number; registered_visitors: number; walkin_visitors: number; visitors_both_days: number;
  spend_inr: number; cost_per_registration: number | null; cost_per_visitor: number | null;
  targets: { version: string; identified_goal: number; registration_goal: number; unique_external_visitors_goal: number; budget_inr: number };
  vs_target: { identified_pct: number | null; registrations_pct: number | null; visitors_pct: number | null; budget_used_pct: number | null };
  pacing: { reg_run_rate_per_day: number; registration_days_left: number; needed_regs_per_day_for_goal: number | null; projected_final_registrations: number; projected_unique_visitors: number; projection_basis: string; planned_spend_to_date: number | null; spend_vs_plan_pct: number | null; registrations_last_14d: number };
};
type Funnel = { stages: { stage: string; count: number; conv_from_prev: number | null }[]; confirmed_showup: number | null; registered_showup: number | null; not_attended_confirmed: number; walkin_visitors: number | null; unique_external_visitors: number | null; status_breakdown: Record<string, number> };
type Pt = { day: string; spend: number; identified: number; registrations: number; daily_regs: number };

const tone = (p: number | null | undefined, expected = 1) => (p === null || p === undefined ? null : p >= expected ? "good" : p >= expected * 0.85 ? "warn" : "bad");
const short = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default function Overview() {
  const { asOf, ask } = useApp();
  const k = useApi<Kpis>(`/api/kpis?asof=${asOf}`);
  const f = useApi<Funnel>(`/api/funnel?asof=${asOf}`);
  const s = useApi<Pt[]>(`/api/overview-series?asof=${asOf}`);
  if (k.error) return <ErrorBox error={k.error} />;
  if (!k.data) return <Loading label="Loading KPIs (first load seeds the database)" />;
  const d = k.data;
  const t = d.targets;
  const budget = t.budget_inr;
  const totalDays = 89; // 15 Jan → 13 Apr inclusive
  const series = (s.data ?? []).map((p, i) => ({ ...p, plan: budget ? Math.min(budget, (budget * (i + 1)) / totalDays) : null }));
  const max = f.data ? Math.max(...f.data.stages.map((x) => x.count), 1) : 1;
  const regPace = Math.min(1, Math.max(0.05, (Date.parse(d.as_of) - Date.parse("2025-01-15")) / (Date.parse("2025-04-11") - Date.parse("2025-01-15"))));
  const gap = t.unique_external_visitors_goal - (d.event_completed ? d.unique_external_visitors : d.pacing.projected_unique_visitors);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div>
          <div className="eyebrow">Measure · as of {short(d.as_of)} 2025 · targets: {t.version}</div>
          <h1 className="text-[24px] font-semibold tracking-tight leading-tight">Are we on track to fill CampusFest?</h1>
        </div>
        <button className="btn" onClick={() => ask(d.event_completed ? "Why did we miss the visitor goal? Diagnose stage by stage." : `As of ${d.as_of}, are we on track for the visitor goal, and what should we do this week?`)}>Ask copilot to diagnose →</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Kpi label="Unique ext. visitors ●" value={d.event_completed || d.unique_external_visitors > 0 ? fmtInt(d.unique_external_visitors) : "—"}
          pct={d.vs_target.visitors_pct} tone={tone(d.vs_target.visitors_pct)}
          sub={d.unique_external_visitors > 0 ? <>Goal {fmtInt(t.unique_external_visitors_goal)} · {fmtPct(d.vs_target.visitors_pct)} · {fmtInt(d.registered_visitors)} registered + {fmtInt(d.walkin_visitors)} walk-ins</> : <>Goal {fmtInt(t.unique_external_visitors_goal)} · event on 12–13 Apr</>} />
        <Kpi label="Registered people ●" value={fmtInt(d.registered_people)} pct={d.vs_target.registrations_pct} tone={tone(d.vs_target.registrations_pct, regPace)}
          sub={<>Goal {fmtInt(t.registration_goal)} · {fmtPct(d.vs_target.registrations_pct)}</>} />
        <Kpi label="Identified people ●" value={fmtInt(d.identified)} pct={d.vs_target.identified_pct} tone={tone(d.vs_target.identified_pct, regPace)}
          sub={<>Goal {fmtInt(t.identified_goal)} · {fmtPct(d.vs_target.identified_pct)}</>} />
        <Kpi label="Spend vs budget ●" value={fmtInr(d.spend_inr)} pct={d.vs_target.budget_used_pct} tone={d.vs_target.budget_used_pct !== null && d.vs_target.budget_used_pct > 1 ? "bad" : null}
          sub={<>Budget {fmtInr(budget)} · {fmtPct(d.vs_target.budget_used_pct)} used{d.pacing.spend_vs_plan_pct !== null && !d.event_completed ? ` · ${fmtPct(d.pacing.spend_vs_plan_pct)} of linear pace` : ""}</>} />
        <Kpi label={d.event_completed ? "₹ per unique visitor ●" : "₹ per registration ●"} value={fmtInr(d.event_completed ? d.cost_per_visitor : d.cost_per_registration)}
          sub={d.event_completed ? <>{fmtInr(d.cost_per_registration)} per registration · {fmtInt(d.visitors_both_days)} came both days</> : <>{fmtInt(d.registrations)} registrations so far</>} />
      </div>

      <div className="grid lg:grid-cols-5 gap-3">
        <Card className="lg:col-span-3" eyebrow="Funnel · external people" title="Identified → registered → confirmed → attended">
          {f.error && <ErrorBox error={f.error} />}
          {f.data && (
            <div className="space-y-2.5">
              {f.data.stages.map((st, i) => (
                <div key={st.stage} className="grid grid-cols-[170px_1fr_70px] items-center gap-3">
                  <div className="text-[12.5px]">{st.stage}</div>
                  <div className="h-7 bg-[#F2F2F0] rounded-sm relative">
                    <div className="h-full rounded-sm" style={{ width: `${(st.count / max) * 100}%`, background: i === 3 ? "#2B579A" : i === 0 ? "#1F1F22" : "#6B6B70" }} />
                    <span className={`absolute left-2 top-1/2 -translate-y-1/2 text-[12px] font-semibold num ${st.count / max > 0.08 ? "text-white" : "text-ink"}`}>{fmtInt(st.count)}</span>
                  </div>
                  <div className="text-right text-[12px] num text-mid">{st.conv_from_prev === null ? "" : fmtPct(st.conv_from_prev)}</div>
                </div>
              ))}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-2 border-t border-line text-[12px]">
                <div><div className="eyebrow">Confirmed show-up</div><div className="font-semibold num">{d.event_completed ? fmtPct(f.data.confirmed_showup) : "pending"}</div></div>
                <div><div className="eyebrow">Confirmed no-shows</div><div className={`font-semibold num ${d.event_completed ? "text-stop" : ""}`}>{d.event_completed ? fmtInt(f.data.not_attended_confirmed) : "pending"}</div></div>
                <div><div className="eyebrow">Waitlisted · cancelled</div><div className="font-semibold num">{fmtInt(f.data.status_breakdown.waitlisted)} · {fmtInt(f.data.status_breakdown.cancelled)}</div></div>
                <div><div className="eyebrow">Walk-ins (no reg)</div><div className="font-semibold num">{fmtInt(f.data.walkin_visitors)}</div></div>
              </div>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-2" eyebrow={d.event_completed ? "Outcome ●" : "Projected outcome ○"} title={d.event_completed ? "Final result vs goal" : "Where we land at today's pace"}>
          <div className="grid grid-cols-2 gap-3">
            <div><div className="eyebrow">{d.event_completed ? "Unique visitors" : "Projected visitors"}</div>
              <div className="text-[28px] font-semibold num">{fmtInt(d.event_completed ? d.unique_external_visitors : d.pacing.projected_unique_visitors)}</div>
              <div className="text-[12px] text-mid">vs goal {fmtInt(t.unique_external_visitors_goal)}</div></div>
            <div><div className="eyebrow">Gap to goal</div>
              <div className={`text-[28px] font-semibold num ${gap > 0 ? "text-stop" : "text-scale"}`}>{gap > 0 ? "−" : "+"}{fmtInt(Math.abs(gap))}</div>
              <div className="text-[12px] text-mid">{fmtPct(Math.abs(gap) / t.unique_external_visitors_goal)} {gap > 0 ? "short" : "ahead"}</div></div>
          </div>
          {!d.event_completed && (
            <div className="mt-3 grid grid-cols-3 gap-2 text-[12px] border-t border-line pt-3">
              <div><div className="eyebrow">Run-rate</div><div className="font-semibold num">{d.pacing.reg_run_rate_per_day}/day</div></div>
              <div><div className="eyebrow">Needed</div><div className={`font-semibold num ${d.pacing.needed_regs_per_day_for_goal !== null && d.pacing.needed_regs_per_day_for_goal > d.pacing.reg_run_rate_per_day ? "text-stop" : "text-scale"}`}>{d.pacing.needed_regs_per_day_for_goal ?? "—"}/day</div></div>
              <div><div className="eyebrow">Proj. regs</div><div className="font-semibold num">{fmtInt(d.pacing.projected_final_registrations)}</div></div>
            </div>
          )}
          <p className="text-[11.5px] text-mid mt-3 leading-snug">{d.pacing.projection_basis}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {Object.entries(d.status).map(([k2, v]) => <Pill key={k2} kind="n/a">{k2} {fmtInt(v)}</Pill>)}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-3">
        <Card eyebrow="Pacing ●" title="Cumulative spend vs budget">
          <div className="h-[230px]">
            <ResponsiveContainer>
              <LineChart data={series} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#F0F0F2" vertical={false} />
                <XAxis dataKey="day" tickFormatter={short} tick={{ fontSize: 10, fill: "#6B6B70" }} minTickGap={30} />
                <YAxis tick={{ fontSize: 10, fill: "#6B6B70" }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} width={48} />
                <Tooltip formatter={(v) => fmtInr(Number(v))} labelFormatter={(l) => short(String(l))} />
                {budget && <ReferenceLine y={budget} stroke="#D64545" strokeDasharray="4 4" label={{ value: `Budget ${fmtInr(budget)}`, fontSize: 10, fill: "#D64545", position: "insideTopLeft" }} />}
                <Line type="monotone" dataKey="plan" name="Linear plan" stroke="#A1A1AA" strokeDasharray="3 3" dot={false} />
                <Line type="monotone" dataKey="spend" name="Actual spend" stroke="#2B579A" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card eyebrow="Pacing ●" title="Registrations: daily and cumulative vs goal">
          <div className="h-[230px]">
            <ResponsiveContainer>
              <LineChart data={series} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#F0F0F2" vertical={false} />
                <XAxis dataKey="day" tickFormatter={short} tick={{ fontSize: 10, fill: "#6B6B70" }} minTickGap={30} />
                <YAxis tick={{ fontSize: 10, fill: "#6B6B70" }} width={48} />
                <Tooltip labelFormatter={(l) => short(String(l))} />
                <ReferenceLine y={t.registration_goal} stroke="#D64545" strokeDasharray="4 4" label={{ value: `Goal ${fmtInt(t.registration_goal)}`, fontSize: 10, fill: "#D64545", position: "insideTopLeft" }} />
                <Line type="monotone" dataKey="identified" name="Identified (cum.)" stroke="#A1A1AA" dot={false} />
                <Line type="monotone" dataKey="registrations" name="Registrations (cum.)" stroke="#0A0A0A" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="h-[70px] mt-1">
            <ResponsiveContainer>
              <BarChart data={series} margin={{ top: 0, right: 10, left: 0, bottom: 0 }}>
                <XAxis dataKey="day" hide />
                <YAxis width={48} tick={{ fontSize: 9, fill: "#6B6B70" }} />
                <Tooltip labelFormatter={(l) => short(String(l))} />
                <Bar dataKey="daily_regs" name="Daily registrations" fill="#2B579A" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}
