import { getKpis, getFunnel, getDiagnosis, getTimeseries, getModelBaseline, HISTORY_START, HISTORY_END, TS_METRICS } from "../metrics";
import { projectOutcome, DEFAULT_ALLOCATION, type Scenario } from "../model";
import { listTasks, listCampaigns, validateTask, validateCampaign, TASK_STATUSES, CAMPAIGN_STATUSES } from "../crud";
import { runReadOnlySql, calc } from "./safe";
import { db } from "../db";
import { BETS, evaluateBet } from "../rules";

export type Draft = {
  draft_id: string;
  kind: "task" | "campaign_update" | "campaign_create";
  payload: Record<string, unknown>;
  campaign_id?: string;
  summary: string;
  rationale?: string;
};

export type ToolCtx = { asOf: string; drafts: Draft[] };

const asOfProp = {
  type: "string",
  description: `As-of date YYYY-MM-DD (end of day IST). Data covers ${HISTORY_START} to ${HISTORY_END}. Omit to use the dashboard's current as-of date.`,
};

export const TOOL_DECLARATIONS = [
  {
    name: "get_kpis",
    description: "Headline KPIs as of a date: identified people, registrations, status breakdown, unique external visitors (north-star), walk-ins, spend, targets in force, % of target, pacing and projected finish.",
    parametersJsonSchema: { type: "object", properties: { as_of: asOfProp } },
  },
  {
    name: "get_funnel",
    description: "Funnel identified → registered → confirmed → attended, overall or for one campaign (id like C04, or name like 'Paid Social'), with stage conversions and show-up rates.",
    parametersJsonSchema: { type: "object", properties: { as_of: asOfProp, campaign: { type: "string", description: "Campaign id or name; omit for all." } } },
  },
  {
    name: "compare_campaigns",
    description: "Per-campaign diagnosis table as of a date: spend, identified, registrations, confirmed, attended, show-up, ₹/registration, ₹/attendee, spend vs attendee share, bottleneck stage and over/under-performer flags vs the median. Optionally sorted by a metric.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        as_of: asOfProp,
        sort_by: { type: "string", enum: ["spend", "identified", "registrations", "confirmed", "attended", "showup", "confirmed_showup", "cost_per_reg", "cost_per_attendee", "reg_rate", "confirm_rate", "cost_per_identified"] },
        descending: { type: "boolean" },
      },
    },
  },
  {
    name: "get_timeseries",
    description: "Daily or weekly series (with running total) of a metric, overall or for one campaign, up to the as-of date.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        metric: { type: "string", enum: [...TS_METRICS] },
        campaign: { type: "string", description: "Campaign id or name; omit for all." },
        grain: { type: "string", enum: ["day", "week"] },
        as_of: asOfProp,
      },
      required: ["metric"],
    },
  },
  {
    name: "project_outcome",
    description: "2026 model: projected unique external visitors for a ₹ allocation (base or stretch scenario). Baseline = live 2025 data per channel. Returns per-channel attendees, marginal ₹/attendee, scale/change/stop flags, bridge from 2025 and assumptions. Any bucket not given keeps its default.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        scenario: { type: "string", enum: ["base", "stretch"] },
        allocation: {
          type: "array",
          description: `₹ per bucket; buckets not listed keep their default. Defaults: ${JSON.stringify(DEFAULT_ALLOCATION)}`,
          items: {
            type: "object",
            properties: { bucket: { type: "string", enum: Object.keys(DEFAULT_ALLOCATION) }, amount_inr: { type: "number" } },
            required: ["bucket", "amount_inr"],
          },
        },
      },
    },
  },
  {
    name: "list_tasks",
    description: "List execution tasks (title, owner, deadline, status, linked campaign, source manual/copilot).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: [...TASK_STATUSES] },
        owner: { type: "string" },
        campaign_id: { type: "string" },
        source: { type: "string", enum: ["manual", "copilot"] },
      },
    },
  },
  {
    name: "list_campaigns",
    description: "List all campaigns (2025 actual C01–C07 and 2026 plan P01+) with id, owner, budget, status, dates, spend to date and open tasks. Use this to find campaign ids.",
  },
  {
    name: "get_bet_status",
    description: "The five 2026 bets in ICE priority order (Impact × Confidence × Ease) with Scale / Change / Stop verdicts based on the leading-indicator values the team has entered (thresholds from the plan).",
  },
  {
    name: "query_sql",
    description: `Read-only SQL (single SELECT/WITH, Postgres) for questions the other tools don't cover. Max 200 rows. Allowed relations:
- campaigns(campaign_id, campaign_name, channel, owner_name, budget_inr, status, plan_year, planned_start_at, planned_end_at)
- daily_marketing(activity_id, campaign_id, activity_date date, impressions, clicks, reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr)
- people(person_id, person_type ['external','internal','staff','test'], first_seen_at, first_touch_source ['campaign','walk_in','internal_registration','event_access'], first_campaign_id)
- interactions(interaction_id, person_id, campaign_id, occurred_at, event_type ['page_visit','brochure_download','registration_start','event_question_submitted','nurture_email_sent','nurture_email_opened','nurture_email_clicked','opted_out'])
- registrations(registration_id, person_id, campaign_id, registered_at)
- registration_history(history_id, registration_id, effective_at, status ['interested','confirmed','cancelled','waitlisted'])
- checkins(event_id, person_id, registration_id, campaign_id, occurred_at, result ['admitted','denied','pending'], verification ['verified','unverified'], source ['scanner','manual'])
- targets(effective_at, identified_external_people_goal, registration_goal, unique_external_visitors_goal, marketing_budget_inr, target_version)
- event, tasks, bet_tracking
- v_registration_facts(registration_id, person_id, campaign_id, campaign_name, registered_at, days_before_event, final_status, attended bool, asked_question bool, got_nurture_email bool, clicked_nurture_email bool, opted_out bool) — external registrations, final state
- v_external_visitors(person_id, first_admit_at, days_attended, registered bool) — final unique external visitors
- functions taking a date: f_kpis(d), f_campaign_metrics(d), f_daily(d) [day, campaign_id, spend, impressions, clicks, sessions, reg_starts, identified, registrations, attended], f_registration_status(d), f_visitors(d), f_targets(d)
Timestamps are timestamptz; convert with "at time zone 'Asia/Kolkata'". Visitors must be external + admitted + verified + distinct person.`,
    parametersJsonSchema: { type: "object", properties: { sql: { type: "string" }, purpose: { type: "string" } }, required: ["sql"] },
  },
  {
    name: "calculate",
    description: "Evaluate arithmetic exactly (numbers, + - * / ^ %, parentheses, min, max, round(x,d), abs, sqrt, pow). Write numbers WITHOUT thousands separators (274000, not 2,74,000). Use for ANY derived number not returned by another tool.",
    parametersJsonSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: { label: { type: "string" }, expression: { type: "string" } }, required: ["expression"] } } },
      required: ["items"],
    },
  },
  {
    name: "propose_task",
    description: "Draft a task for the user to confirm. Nothing is saved until the user clicks Confirm in the UI. Call once per task.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string", description: "What to do and the metric/threshold it targets." },
        owner: { type: "string" },
        deadline: { type: "string", description: "YYYY-MM-DD" },
        status: { type: "string", enum: [...TASK_STATUSES] },
        campaign_id: { type: "string", description: "Linked campaign id (C01–C07 or P01+), optional." },
        rationale: { type: "string", description: "Evidence (numbers) behind the task." },
      },
      required: ["title", "owner"],
    },
  },
  {
    name: "propose_campaign_update",
    description: "Draft a campaign change (budget, owner, status, dates) or a new campaign for the user to confirm. Nothing is saved until the user clicks Confirm.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["update", "create"] },
        campaign_id: { type: "string", description: "Required for update." },
        changes: {
          type: "object",
          properties: {
            campaign_name: { type: "string" }, channel: { type: "string" }, owner_name: { type: "string" },
            budget_inr: { type: "number" }, status: { type: "string", enum: [...CAMPAIGN_STATUSES] },
            planned_start_at: { type: "string" }, planned_end_at: { type: "string" }, objective: { type: "string" },
          },
        },
        rationale: { type: "string" },
      },
      required: ["action", "changes"],
    },
  },
];

function toAllocation(a: unknown): Record<string, number> {
  if (Array.isArray(a)) {
    const out: Record<string, number> = {};
    for (const it of a as { bucket?: string; amount_inr?: number; amount?: number }[]) {
      const k = Object.keys(DEFAULT_ALLOCATION).find((x) => x.toLowerCase() === String(it?.bucket ?? "").toLowerCase());
      const v = Number(it?.amount_inr ?? it?.amount);
      if (k && Number.isFinite(v)) out[k] = v;
    }
    return out;
  }
  return a && typeof a === "object" ? (a as Record<string, number>) : {};
}

const pick = <T extends Record<string, unknown>>(o: T, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
const rnd = (x: unknown, d = 3) => (typeof x === "number" ? Math.round(x * 10 ** d) / 10 ** d : x);

export async function runTool(name: string, args: Record<string, unknown>, ctx: ToolCtx): Promise<unknown> {
  const asOf = (args.as_of as string) || ctx.asOf;
  switch (name) {
    case "get_kpis":
      return getKpis(asOf);
    case "get_funnel":
      return getFunnel(asOf, (args.campaign as string) || null);
    case "compare_campaigns": {
      const d = await getDiagnosis(asOf);
      let rows = d.rows.map((r) => {
        const o: Record<string, unknown> = pick(r as unknown as Record<string, unknown>, [
          "campaign_id", "campaign_name", "owner_name", "spend", "identified", "registrations", "confirmed", "cancelled", "waitlisted",
          "attended", "reg_rate", "confirm_rate", "showup", "confirmed_showup", "cost_per_identified", "cost_per_reg", "cost_per_attendee",
          "spend_share", "attendee_share", "bottleneck", "performance", "flags", "clicks", "sessions", "reg_starts",
        ]);
        for (const k of Object.keys(o)) o[k] = rnd(o[k]);
        return o;
      });
      const sb = args.sort_by as string | undefined;
      if (sb) rows = rows.sort((a, b) => (((args.descending ?? true) ? -1 : 1) * ((Number(a[sb] ?? -Infinity)) - Number(b[sb] ?? -Infinity))));
      return { as_of: d.as_of, event_completed: d.event_completed, efficiency_basis: d.efficiency_basis, medians: d.medians, rules: d.rules, rows };
    }
    case "get_timeseries":
      return getTimeseries({ metric: args.metric as string, campaign: (args.campaign as string) || null, grain: (args.grain as string) || "week", asOf });
    case "project_outcome": {
      const b = await getModelBaseline();
      const p = projectOutcome({
        scenario: (args.scenario as Scenario) || "base",
        allocation: toAllocation(args.allocation),
        baseline: b.baseline, walkins: b.walkins, baselineVisitors: b.visitors,
      });
      return {
        ...p,
        channels: p.channels.map((c) => ({ ...c, attendees26: Math.round(c.attendees26), marginal_cost_per_attendee: rnd(c.marginal_cost_per_attendee, 0), avg_cost_per_attendee: rnd(c.avg_cost_per_attendee, 0) })),
        total: Math.round(p.total), reallocation_mix: Math.round(p.reallocation_mix), showup_lift: Math.round(p.showup_lift),
        sponsor: Math.round(p.sponsor), reserve: Math.round(p.reserve), cost_per_attendee: Math.round(p.cost_per_attendee), peak_day: Math.round(p.peak_day),
        bridge: p.bridge.map((s) => ({ ...s, value: Math.round(s.value), cumulative: Math.round(s.cumulative) })),
        baseline_source: b.live ? "live 2025 data from the database" : "SPEC fallback constants",
      };
    }
    case "list_tasks": {
      const rows = await listTasks(args as Record<string, string>);
      return { count: rows.length, tasks: rows.map((t) => pick(t, ["id", "title", "owner", "deadline", "status", "campaign_id", "campaign_name", "source", "description"])) };
    }
    case "list_campaigns":
      return { campaigns: await listCampaigns() };
    case "get_bet_status": {
      const sql = await db();
      const rows = await sql`select bet_key, values from bet_tracking`;
      return {
        bets: BETS.map((b) => {
          const vals = (rows.find((r) => r.bet_key === b.key)?.values ?? {}) as Record<string, unknown>;
          return { rank: b.ice.rank, bet: b.name, ice_score: b.ice.score, ice: `${b.ice.i}×${b.ice.c}×${b.ice.e}`, indicator: b.indicator, values: vals, ...evaluateBet(b.key, vals) };
        }),
        note: "Values are entered by the team on the Planner page (2026 is simulated; no 2026 actuals exist in the dataset).",
      };
    }
    case "query_sql":
      return runReadOnlySql(String(args.sql ?? ""));
    case "calculate": {
      const items = Array.isArray(args.items) ? (args.items as { label?: string; expression: string }[]) : [];
      return {
        results: items.slice(0, 30).map((it) => {
          try { return { label: it.label, expression: it.expression, value: Math.round(calc(String(it.expression)) * 1e6) / 1e6 }; }
          catch (e) { return { label: it.label, expression: it.expression, error: (e as Error).message }; }
        }),
      };
    }
    case "propose_task": {
      const payload = await validateTask({
        title: args.title, description: [args.description, args.rationale ? `Evidence: ${args.rationale}` : null].filter(Boolean).join("\n\n") || undefined,
        owner: args.owner, deadline: args.deadline, status: args.status ?? "todo", campaign_id: args.campaign_id || undefined, source: "copilot",
      });
      const draft: Draft = {
        draft_id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        kind: "task", payload, summary: `Task: ${payload.title} — ${payload.owner}${payload.deadline ? `, due ${payload.deadline}` : ""}`,
        rationale: args.rationale as string | undefined,
      };
      ctx.drafts.push(draft);
      return { status: "DRAFT_SHOWN_TO_USER_NOT_SAVED", draft_id: draft.draft_id, draft: payload, instruction: "Tell the user to review and click Confirm on the card. Do not claim it was created." };
    }
    case "propose_campaign_update": {
      const action = args.action === "create" ? "create" : "update";
      const changes = (args.changes ?? {}) as Record<string, unknown>;
      let summary = "";
      let campaign_id: string | undefined;
      let payload: Record<string, unknown>;
      if (action === "update") {
        campaign_id = String(args.campaign_id ?? "");
        const sql = await db();
        const [c] = await sql`select campaign_id, campaign_name, owner_name, budget_inr, status from campaigns where campaign_id = ${campaign_id}`;
        if (!c) return { error: `Campaign "${campaign_id}" not found. Call list_campaigns for valid ids.` };
        payload = validateCampaign(changes, true);
        if (!Object.keys(payload).length) return { error: "No valid changes given." };
        summary = `Update ${c.campaign_id} ${c.campaign_name}: ` + Object.entries(payload).map(([k, v]) => `${k} ${String((c as Record<string, unknown>)[k] ?? "—")} → ${String(v)}`).join("; ");
      } else {
        payload = validateCampaign(changes);
        summary = `New campaign: ${payload.campaign_name}${payload.budget_inr ? `, ₹${payload.budget_inr}` : ""}${payload.owner_name ? `, owner ${payload.owner_name}` : ""}`;
      }
      const draft: Draft = {
        draft_id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        kind: action === "create" ? "campaign_create" : "campaign_update", payload, campaign_id, summary, rationale: args.rationale as string | undefined,
      };
      ctx.drafts.push(draft);
      return { status: "DRAFT_SHOWN_TO_USER_NOT_SAVED", draft_id: draft.draft_id, summary, instruction: "Ask the user to click Confirm on the card. Do not claim it was saved." };
    }
  }
  return { error: `Unknown tool ${name}` };
}
