// Deterministic fallback: answers common questions straight from the metric functions. NO LLM is called here.
import { db } from "../db";
import { getKpis, getDiagnosis, getFunnel, getTimeseries, normalizeAsOf } from "../metrics";
import { listTasks } from "../crud";
import { BETS, evaluateBet } from "../rules";

export const FALLBACK_BANNER = "AI model unavailable right now. Answered directly from the data.";

export const SUPPORTED_QUESTIONS = [
  "KPIs or overview: \"KPIs\", \"how are we doing\", \"spend and budget\"",
  "Visitors: \"how many visitors\", \"how many attended\"",
  "Targets: \"are we on track\", \"visitor goal\", \"targets\"",
  "Funnel: \"funnel\", \"registrations\", \"show-up\", \"waitlisted\"",
  "Campaigns: \"compare campaigns\", \"cost per attendee\", \"worst channel\"",
  "Trend: \"registrations over time\", \"peak week\", \"daily trend\"",
  "Tasks: \"list open tasks\"",
  "Bets: \"bet tracker\", \"ICE ranking\", \"scale or stop\"",
];

export function route(q: string): string | null {
  const s = q.toLowerCase();
  if (/\b(create|add|new|make|update|cut|delete)\b/.test(s) && /\b(task|campaign|budget)\b/.test(s)) return "write";
  if (/\bbets?\b|\bice\b|bet tracker/.test(s)) return "bets";
  if (/\btasks?\b/.test(s)) return "tasks";
  if (/\bon track\b|\btargets?\b|\bgoals?\b|\bbehind\b|\bahead\b/.test(s)) return "targets";
  if (/\bcampaigns?\b|\bcompare\b|\bchannels?\b|per attendee|per registration|cost per|\bworst\b|\bbest\b|efficien/.test(s)) return "campaigns";
  if (/\bfunnel\b|\bshow.?up\b|\bregistrations?\b|\bregistered\b|\bwaitlist|\bcancel|\bconfirmed\b/.test(s)) return "funnel";
  if (/\btrend\b|\bover time\b|\bweekly\b|\bper day\b|\bdaily\b|\bpeak\b/.test(s)) return "trend";
  if (/\bvisitors?\b|\battend|\bcame\b|\bcheck.?ins?\b|\badmitted\b|\bwalk.?ins?\b/.test(s)) return "visitors";
  if (/\bkpis?\b|\boverview\b|\bsummary\b|\bspend\b|\bbudget\b|\bhow are we\b|\bhow is it going\b/.test(s)) return "kpis";
  return null;
}

const n0 = (x: number) => Math.round(x).toLocaleString("en-IN");
const inr = (x: number | null | undefined) => (x === null || x === undefined ? "—" : "₹" + n0(x));
const pct = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `${Math.round(x * 100)}%`);
const dl = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const src = (what: string, asOf: string) => `*Source: ${what}, as of ${dl(asOf)}.*`;

function unknownReply() {
  return "I can't answer that one from the data while the AI model is unavailable. Questions I can answer right now:\n" +
    SUPPORTED_QUESTIONS.map((q) => `- ${q}`).join("\n");
}

export async function deterministicAnswer(message: string, asOfIn?: unknown): Promise<{ reply: string; intent: string }> {
  const { asOf } = normalizeAsOf(asOfIn);
  const intent = route(message);
  const sql = await db();
  switch (intent) {
    case "write":
      return { intent, reply: "Creating or changing tasks and campaigns needs the AI model, which is unavailable right now. You can make the change on the Execute page, and the copilot can draft it again once the model is back." };
    case "kpis": {
      const k = await getKpis(asOf);
      return { intent, reply: [
        `**Unique external visitors:** ${k.unique_external_visitors ? n0(k.unique_external_visitors) : "none yet (event is 12–13 Apr 2025)"} vs goal ${n0(k.targets.unique_external_visitors_goal)} (${pct(k.vs_target.visitors_pct)}).`,
        `**Registered people:** ${n0(k.registered_people)} vs goal ${n0(k.targets.registration_goal)} (${pct(k.vs_target.registrations_pct)}).`,
        `**Identified people:** ${n0(k.identified)} vs goal ${n0(k.targets.identified_goal)} (${pct(k.vs_target.identified_pct)}).`,
        `**Spend:** ${inr(k.spend_inr)} of ${inr(k.targets.budget_inr)} budget (${pct(k.vs_target.budget_used_pct)}).`,
        src(`KPI totals (f_kpis) and the "${k.targets.version}" targets`, asOf),
      ].join("\n") };
    }
    case "visitors": {
      const [v] = await sql`select count(*)::int n, count(*) filter (where registered)::int reg,
        count(*) filter (where not registered)::int walk, count(*) filter (where days_attended >= 2)::int both from f_visitors(${asOf}::date)`;
      const k = await getKpis(asOf);
      if (!v.n) return { intent, reply: `No verified admissions yet as of ${dl(asOf)}. The event runs 12–13 Apr 2025.\n\n${src("check-in data (f_visitors)", asOf)}` };
      return { intent, reply: [
        `**Unique external visitors:** ${n0(v.n)} (${n0(v.reg)} registered + ${n0(v.walk)} walk-ins). Goal: ${n0(k.targets.unique_external_visitors_goal)} (${pct(v.n / k.targets.unique_external_visitors_goal)}).`,
        `${n0(v.both)} people came on both days.`,
        src("verified admitted check-ins (f_visitors)", asOf),
      ].join("\n") };
    }
    case "targets": {
      const k = await getKpis(asOf);
      const t = k.targets;
      const lines = [`Targets in force: **${t.version}** (goal ${n0(t.unique_external_visitors_goal)} visitors, ${n0(t.registration_goal)} registrations, ${n0(t.identified_goal)} identified, ${inr(t.budget_inr)} budget).`];
      if (k.event_completed) {
        const gap = k.unique_external_visitors - t.unique_external_visitors_goal;
        lines.push(`**Final:** ${n0(k.unique_external_visitors)} unique visitors, ${gap < 0 ? `${n0(-gap)} short` : `${n0(gap)} ahead`} of goal (${pct(k.vs_target.visitors_pct)}).`);
      } else {
        lines.push(`**Projection (○ assumption):** about ${n0(k.pacing.projected_unique_visitors)} visitors against a goal of ${n0(t.unique_external_visitors_goal)}. It uses the trailing 14-day registration rate (${k.pacing.reg_run_rate_per_day}/day) and 0.69 attendees per registration.`);
        lines.push(`Registrations needed per day to hit the registration goal: ${k.pacing.needed_regs_per_day_for_goal ?? "—"} (current run rate ${k.pacing.reg_run_rate_per_day}).`);
      }
      lines.push(src("KPI totals (f_kpis) and targets (f_targets)", asOf));
      return { intent, reply: lines.join("\n") };
    }
    case "funnel": {
      const f = await getFunnel(asOf);
      if ("error" in f) return { intent, reply: String(f.error) };
      const st = await sql`select status, count(*)::int n from f_registration_status(${asOf}::date) group by status order by status`;
      const s = Object.fromEntries(st.map((r) => [r.status, r.n]));
      const [a] = await sql`select (select count(*)::int from f_visitors(${asOf}::date)) visitors`;
      const [ident] = await sql`select count(*)::int n from people where person_type='external' and first_touch_source='campaign' and first_seen_at < ((${asOf}::date + 1)::timestamp at time zone 'Asia/Kolkata')`;
      return { intent, reply: [
        `**Funnel (external people):** identified ${n0(ident.n)} → registered ${n0(f.stages[1].count)} (${pct(f.stages[1].conv_from_prev)}) → confirmed ${n0(f.stages[2].count)} → attended ${n0(f.stages[3].count)}.`,
        `Registration status now: confirmed ${n0(s.confirmed ?? 0)}, waitlisted ${n0(s.waitlisted ?? 0)}, cancelled ${n0(s.cancelled ?? 0)}, interested ${n0(s.interested ?? 0)}.`,
        `Confirmed show-up: ${pct(f.confirmed_showup)}. Visitors so far: ${n0(a.visitors)}.`,
        src("registration status (f_registration_status) and campaign funnel (f_campaign_metrics)", asOf),
      ].join("\n") };
    }
    case "campaigns": {
      const d = await getDiagnosis(asOf);
      const key = d.event_completed ? "cost_per_attendee" : "cost_per_reg";
      const rows = d.rows.filter((r) => r.spend > 0 || r.registrations > 0).sort((a, b) => Number(a[key] ?? Infinity) - Number(b[key] ?? Infinity));
      const lines = rows.map((r) => `- **${r.campaign_name}** (${r.campaign_id}): ${inr(r.spend)} spend, ${n0(r.registrations)} registrations, ${d.event_completed ? `${n0(r.attended)} attended, ${inr(r.cost_per_attendee)}/attendee, show-up ${pct(r.showup)}` : `${inr(r.cost_per_reg)}/registration`}${r.performance === "under" ? " (under-performer)" : r.performance === "over" ? " (over-performer)" : ""}`);
      return { intent, reply: [
        `Campaigns ranked by ${d.event_completed ? "₹ per attendee" : "₹ per registration"}, best first:`,
        ...lines,
        `Median ${d.event_completed ? "₹/attendee" : "₹/registration"}: ${inr(d.medians[key] ?? null)}. Over-performers are ≤0.75× median, under-performers ≥1.5× median.`,
        src("per-campaign metrics (f_campaign_metrics)", asOf),
      ].join("\n") };
    }
    case "trend": {
      const ts = await getTimeseries({ metric: "registrations", grain: "week", asOf });
      if ("error" in ts && ts.error) return { intent, reply: String(ts.error) };
      const series = (ts as { series: { period: string; value: number }[]; total: number }).series;
      if (!series.length) return { intent, reply: "No registrations yet as of this date." };
      const peak = series.reduce((a, b) => (b.value > a.value ? b : a));
      return { intent, reply: [
        `**Peak registration week:** week of ${dl(peak.period)} with ${n0(peak.value)} registrations.`,
        `Weekly registrations (weeks start Monday):`,
        ...series.map((p) => `- ${dl(p.period)}: ${n0(p.value)}`),
        src("daily registrations rolled up by week (f_daily)", asOf),
      ].join("\n") };
    }
    case "tasks": {
      const rows = await listTasks({});
      const open = rows.filter((t) => t.status !== "done");
      if (!rows.length) return { intent, reply: "There are no tasks on the board yet." };
      return { intent, reply: [
        `**${open.length} open tasks** (${rows.length - open.length} done):`,
        ...open.slice(0, 15).map((t) => `- ${t.title} · ${t.owner}${t.deadline ? ` · due ${t.deadline}` : ""} · ${t.status}`),
        "*Source: the task board (tasks table), current state.*",
      ].join("\n") };
    }
    case "bets": {
      const rows = await sql`select bet_key, values from bet_tracking`;
      return { intent, reply: [
        "Bets in ICE order (Impact × Confidence × Ease):",
        ...BETS.map((b) => {
          const vals = (rows.find((r) => r.bet_key === b.key)?.values ?? {}) as Record<string, unknown>;
          const v = evaluateBet(b.key, vals);
          return `- #${b.ice.rank} **${b.name}** (ICE ${b.ice.score}): ${v.verdict}. ${v.reason}`;
        }),
        "*Source: bet tracker values saved in the database, against the thresholds in the plan.*",
      ].join("\n") };
    }
  }
  return { intent: "unknown", reply: unknownReply() };
}
