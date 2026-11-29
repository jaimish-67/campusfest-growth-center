import type { Sql } from "postgres";
import { db } from "./db";
import { CHANNELS, SPEC_BASELINE, type Baseline, type Channel } from "./model";

export const HISTORY_START = "2025-01-15";
export const HISTORY_END = "2025-04-20";
export const EVENT_START = "2025-04-12";
export const EVENT_END = "2025-04-13";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeAsOf(v: unknown): { asOf: string; clamped: boolean; requested: string | null } {
  const s = typeof v === "string" && DATE_RE.test(v) ? v : null;
  if (!s) return { asOf: HISTORY_END, clamped: false, requested: null };
  if (s < HISTORY_START) return { asOf: HISTORY_START, clamped: true, requested: s };
  if (s > HISTORY_END) return { asOf: HISTORY_END, clamped: true, requested: s };
  return { asOf: s, clamped: false, requested: s };
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
function median(xs: (number | null)[]): number | null {
  const v = xs.filter((x): x is number => x !== null && isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}
function addDays(a: string, n: number) {
  return new Date(Date.parse(a + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
}

export type Kpis = Awaited<ReturnType<typeof getKpis>>;

export async function getKpis(asOfIn?: unknown, sqlIn?: Sql) {
  const sql = sqlIn ?? (await db());
  const { asOf, clamped, requested } = normalizeAsOf(asOfIn);
  const [k] = await sql`select * from f_kpis(${asOf}::date)`;
  const eventDone = asOf >= EVENT_END;
  // registration run-rate over the trailing 14 days (no future data used)
  const from = addDays(asOf, -13);
  const [rr] = await sql`select count(*)::int n from registrations r join people p on p.person_id=r.person_id and p.person_type='external'
    where r.registered_at >= cf_cutoff(${from}::date - 1) and r.registered_at < cf_cutoff(${asOf}::date)`;
  const runRate = rr.n / 14;
  const regDaysLeft = Math.max(0, daysBetween(asOf, addDays(EVENT_START, -1)));
  const projectedRegs = k.registrations + runRate * regDaysLeft;
  const ATTEND_PER_REG = 0.69; // ○ assumption: 2025 final registered show-up (1,925 / 2,800)
  const WALKINS = 125; // ○ assumption: 2025 walk-ins
  const projectedVisitors = eventDone ? k.visitors : projectedRegs * ATTEND_PER_REG + WALKINS;
  const neededPerDay = k.registration_goal && regDaysLeft > 0 ? Math.max(0, (k.registration_goal - k.registrations) / regDaysLeft) : null;
  // spend pacing: linear plan from history start to event end against the budget in force
  const totalDays = daysBetween(HISTORY_START, EVENT_END) + 1;
  const elapsed = Math.min(totalDays, daysBetween(HISTORY_START, asOf) + 1);
  const plannedSpendToDate = k.budget_inr ? (k.budget_inr * elapsed) / totalDays : null;
  return {
    as_of: asOf,
    as_of_note: clamped
      ? `Requested date ${requested} is outside the data (records cover ${HISTORY_START} to ${HISTORY_END}); clamped to ${asOf}.`
      : null,
    event_completed: eventDone,
    identified: k.identified,
    registrations: k.registrations,
    registered_people: k.registered_people,
    status: { confirmed: k.confirmed, cancelled: k.cancelled, waitlisted: k.waitlisted, interested: k.interested },
    unique_external_visitors: k.visitors,
    registered_visitors: k.registered_visitors,
    walkin_visitors: k.walkin_visitors,
    visitors_both_days: k.both_days,
    spend_inr: k.spend,
    cost_per_registration: ratio(k.spend, k.registrations),
    cost_per_visitor: ratio(k.spend, k.visitors),
    targets: {
      version: k.target_version,
      identified_goal: k.identified_goal,
      registration_goal: k.registration_goal,
      unique_external_visitors_goal: k.visitor_goal,
      budget_inr: k.budget_inr,
    },
    vs_target: {
      identified_pct: ratio(k.identified, k.identified_goal),
      registrations_pct: ratio(k.registered_people, k.registration_goal),
      visitors_pct: ratio(k.visitors, k.visitor_goal),
      budget_used_pct: ratio(k.spend, k.budget_inr),
    },
    pacing: {
      registrations_last_14d: rr.n,
      reg_run_rate_per_day: r1(runRate),
      registration_days_left: regDaysLeft,
      needed_regs_per_day_for_goal: neededPerDay === null ? null : r1(neededPerDay),
      projected_final_registrations: Math.round(projectedRegs),
      projected_unique_visitors: Math.round(projectedVisitors),
      projection_basis: eventDone
        ? "● Actual: event is over, this is the measured count."
        : `○ Projection: trailing-14-day run-rate (${r1(runRate)}/day) × ${regDaysLeft} days left, × ${ATTEND_PER_REG} attendees per registration (2025 final, assumption) + ${WALKINS} walk-ins (assumption).`,
      planned_spend_to_date: plannedSpendToDate,
      spend_vs_plan_pct: plannedSpendToDate ? ratio(k.spend, plannedSpendToDate) : null,
    },
  };
}

export async function getFunnel(asOfIn?: unknown, campaign?: string | null, sqlIn?: Sql) {
  const sql = sqlIn ?? (await db());
  const { asOf, clamped, requested } = normalizeAsOf(asOfIn);
  const rows = await sql`select * from f_campaign_metrics(${asOf}::date)`;
  let scope = [...rows];
  let label = "All campaigns";
  if (campaign) {
    const q = campaign.toLowerCase();
    const exact = rows.filter((r) => r.campaign_id.toLowerCase() === q || r.campaign_name.toLowerCase() === q || (r.channel ?? "").toLowerCase() === q);
    scope = exact.length ? exact : rows.filter((r) => r.campaign_name.toLowerCase().includes(q));
    if (!scope.length) return { error: `No campaign matches "${campaign}". Known: ${rows.map((r) => `${r.campaign_id} ${r.campaign_name}`).join(", ")}` };
    label = scope.map((r) => r.campaign_name).join(", ");
  }
  const sum = (k: string) => scope.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const identified = sum("identified"), registrations = sum("registrations"), confirmed = sum("confirmed");
  const attended = sum("attended"), confirmedAttended = sum("confirmed_attended");
  let walkins: number | null = null;
  let visitors: number | null = null;
  if (!campaign) {
    const [k] = await sql`select visitors, walkin_visitors from f_kpis(${asOf}::date)`;
    walkins = k.walkin_visitors;
    visitors = k.visitors;
  }
  return {
    as_of: asOf,
    as_of_note: clamped ? `Requested ${requested} is outside ${HISTORY_START}..${HISTORY_END}; clamped.` : null,
    scope: label,
    stages: [
      { stage: "Identified", count: identified, conv_from_prev: null },
      { stage: "Registered", count: registrations, conv_from_prev: ratio(registrations, identified) },
      { stage: "Confirmed (current status)", count: confirmed, conv_from_prev: ratio(confirmed, registrations) },
      { stage: "Attended (registered)", count: attended, conv_from_prev: ratio(attended, registrations) },
    ],
    confirmed_showup: ratio(confirmedAttended, confirmed),
    registered_showup: ratio(attended, registrations),
    not_attended_confirmed: confirmed - confirmedAttended,
    status_breakdown: { confirmed, cancelled: sum("cancelled"), waitlisted: sum("waitlisted"), interested: sum("interested") },
    walkin_visitors: walkins,
    unique_external_visitors: visitors,
    spend_inr: sum("spend"),
    note: "Identified uses people.first_campaign_id; registrations/attendance use the registration's campaign_id. Walk-ins have no campaign.",
  };
}

export type DiagRow = {
  campaign_id: string; campaign_name: string; channel: string; owner_name: string; status: string; plan_year: number;
  spend: number; impressions: number; clicks: number; sessions: number; reg_starts: number; identified: number;
  registrations: number; confirmed: number; cancelled: number; waitlisted: number; interested: number; attended: number;
  confirmed_attended: number; reg_rate: number | null; confirm_rate: number | null; showup: number | null;
  confirmed_showup: number | null; cost_per_identified: number | null; cost_per_reg: number | null; cost_per_attendee: number | null;
  spend_share: number | null; attendee_share: number | null; ctr: number | null; start_per_session: number | null;
  bottleneck: string | null; performance: "over" | "under" | "in-line" | "n/a"; flags: string[]; weekly_regs: number[];
};

export async function getDiagnosis(asOfIn?: unknown, sqlIn?: Sql) {
  const sql = sqlIn ?? (await db());
  const { asOf } = normalizeAsOf(asOfIn);
  const rows = await sql`select * from f_campaign_metrics(${asOf}::date)`;
  const daily = await sql`select date_trunc('week', day)::date wk, campaign_id, sum(registrations)::int regs
    from f_daily(${asOf}::date) group by 1,2 order by 1`;
  const totalSpend = rows.reduce((s, r) => s + r.spend, 0);
  const totalAtt = rows.reduce((s, r) => s + r.attended, 0);
  const eventDone = asOf >= EVENT_END;
  const out: DiagRow[] = rows.map((r) => ({
    ...(r as unknown as DiagRow),
    reg_rate: ratio(r.registrations, r.identified),
    confirm_rate: ratio(r.confirmed, r.registrations),
    showup: eventDone ? ratio(r.attended, r.registrations) : null,
    confirmed_showup: eventDone ? ratio(r.confirmed_attended, r.confirmed) : null,
    cost_per_identified: ratio(r.spend, r.identified),
    cost_per_reg: ratio(r.spend, r.registrations),
    cost_per_attendee: eventDone ? ratio(r.spend, r.attended) : null,
    spend_share: ratio(r.spend, totalSpend),
    attendee_share: eventDone ? ratio(r.attended, totalAtt) : null,
    ctr: ratio(r.clicks, r.impressions),
    start_per_session: ratio(r.reg_starts, r.sessions),
    bottleneck: null,
    performance: "n/a",
    flags: [],
    weekly_regs: daily.filter((d) => d.campaign_id === r.campaign_id).map((d) => d.regs),
  }));
  const active = out.filter((r) => r.registrations > 0 || r.spend > 0);
  const med = {
    reg_rate: median(active.map((r) => r.reg_rate)),
    confirm_rate: median(active.map((r) => r.confirm_rate)),
    showup: median(active.map((r) => r.showup)),
    cost_per_reg: median(active.map((r) => r.cost_per_reg)),
    cost_per_attendee: median(active.map((r) => r.cost_per_attendee)),
  };
  for (const r of active) {
    const stages: [string, number | null, number | null][] = [
      ["Identified → Registered", r.reg_rate, med.reg_rate],
      ["Registered → Confirmed", r.confirm_rate, med.confirm_rate],
    ];
    if (eventDone) stages.push(["Registered → Attended (show-up)", r.showup, med.showup]);
    let worst: [string, number] | null = null;
    for (const [name, v, m] of stages) {
      if (v === null || m === null || m === 0) continue;
      const rel = v / m;
      if (!worst || rel < worst[1]) worst = [name, rel];
    }
    r.bottleneck = worst && worst[1] < 0.95 ? `${worst[0]} (${Math.round((worst[1] - 1) * 100)}% vs median)` : "None (all stages ≥ 95% of median)";
    const eff = eventDone ? r.cost_per_attendee : r.cost_per_reg;
    const effMed = eventDone ? med.cost_per_attendee : med.cost_per_reg;
    const effName = eventDone ? "₹/attendee" : "₹/registration";
    if (eff !== null && effMed) {
      if (eff <= effMed * 0.75) { r.performance = "over"; r.flags.push(`Over-performer: ${effName} ₹${Math.round(eff)} ≤ 0.75× median ₹${Math.round(effMed)}`); }
      else if (eff >= effMed * 1.5) { r.performance = "under"; r.flags.push(`Under-performer: ${effName} ₹${Math.round(eff)} ≥ 1.5× median ₹${Math.round(effMed)}`); }
      else r.performance = "in-line";
    }
    if (eventDone && r.showup !== null && med.showup !== null && r.showup < med.showup - 0.1)
      r.flags.push(`Show-up leak: ${(r.showup * 100).toFixed(0)}% vs median ${(med.showup * 100).toFixed(0)}%`);
    if (r.spend_share !== null && r.attendee_share !== null && r.spend_share > r.attendee_share * 1.5)
      r.flags.push(`Spend share ${(r.spend_share * 100).toFixed(0)}% vs attendee share ${(r.attendee_share * 100).toFixed(0)}%`);
    if (r.waitlisted > 0 && eventDone) r.flags.push(`${r.waitlisted} waitlisted never admitted`);
  }
  return {
    as_of: asOf, event_completed: eventDone, medians: med, rows: out,
    efficiency_basis: eventDone ? "₹/attendee (event completed)" : "₹/registration (event not yet held at this as-of date)",
    rules: "Over-performer: efficiency ≤ 0.75× median; under-performer: ≥ 1.5× median. Bottleneck: stage conversion furthest below the cross-channel median (flagged if < 95% of median).",
  };
}

export const TS_METRICS = ["spend", "registrations", "identified", "attended", "impressions", "clicks", "sessions", "reg_starts"] as const;

export async function getTimeseries(opts: { metric?: string; campaign?: string | null; grain?: string; asOf?: unknown; cumulative?: boolean }, sqlIn?: Sql) {
  const sql = sqlIn ?? (await db());
  const { asOf } = normalizeAsOf(opts.asOf);
  const metric = (TS_METRICS as readonly string[]).includes(opts.metric ?? "") ? opts.metric! : null;
  if (!metric) return { error: `Unknown metric "${opts.metric}". Use one of: ${TS_METRICS.join(", ")}` };
  const grain = opts.grain === "week" ? "week" : "day";
  let campIds: string[] | null = null;
  if (opts.campaign) {
    const q = opts.campaign.toLowerCase();
    const cs = await sql`select campaign_id, campaign_name from campaigns`;
    campIds = cs.filter((c) => c.campaign_id.toLowerCase() === q || c.campaign_name.toLowerCase().includes(q)).map((c) => c.campaign_id);
    if (!campIds.length) return { error: `No campaign matches "${opts.campaign}".` };
  }
  const rows = await sql`select ${grain === "week" ? sql`date_trunc('week', day)::date` : sql`day`} as period,
      sum(${sql(metric)})::float8 v
    from f_daily(${asOf}::date) where ${campIds ? sql`campaign_id = any(${campIds}::text[])` : sql`true`}
    group by 1 order by 1`;
  let cum = 0;
  const series = rows.map((r) => {
    cum += r.v;
    return { period: (r.period instanceof Date ? r.period.toISOString() : String(r.period)).slice(0, 10), value: r.v, cumulative: cum };
  });
  return { as_of: asOf, metric, grain, campaign: opts.campaign ?? "all", total: cum, series: opts.cumulative === false ? series.map(({ period, value }) => ({ period, value })) : series,
    note: grain === "week" ? "Weeks start on Monday." : undefined };
}

/** Daily cumulative series for the overview (spend, identified, registrations, attended). */
export async function getOverviewSeries(asOfIn?: unknown) {
  const sql = await db();
  const { asOf } = normalizeAsOf(asOfIn);
  const rows = await sql`select day, sum(spend)::float8 spend, sum(identified)::int identified, sum(registrations)::int registrations
    from f_daily(${asOf}::date) group by 1 order by 1`;
  let s = 0, i = 0, g = 0;
  return rows.map((r) => {
    s += r.spend; i += r.identified; g += r.registrations;
    return { day: (r.day instanceof Date ? r.day.toISOString() : String(r.day)).slice(0, 10), spend: s, identified: i, registrations: g, daily_regs: r.registrations, daily_spend: r.spend };
  });
}

/** Live 2025 baseline for the 2026 model (spend, registered attendees, show-up per channel + walk-ins). */
export async function getModelBaseline(sqlIn?: Sql): Promise<{ baseline: Baseline; walkins: number; visitors: number; live: boolean }> {
  try {
    const sql = sqlIn ?? (await db());
    const rows = await sql`select * from f_campaign_metrics(${HISTORY_END}::date) where plan_year = 2025`;
    const [k] = await sql`select visitors, walkin_visitors from f_kpis(${HISTORY_END}::date)`;
    const baseline = { ...SPEC_BASELINE } as Baseline;
    for (const ch of CHANNELS) {
      const r = rows.find((x) => x.campaign_name === ch);
      if (r) baseline[ch as Channel] = { spend: r.spend, attendees: r.attended, showup: r.registrations ? r.attended / r.registrations : 0 };
    }
    return { baseline, walkins: k.walkin_visitors, visitors: k.visitors, live: true };
  } catch {
    return { baseline: SPEC_BASELINE, walkins: 125, visitors: 2050, live: false };
  }
}
