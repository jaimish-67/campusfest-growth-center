import { db, logChange } from "./db";

export class BadRequest extends Error {}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const CAMPAIGN_STATUSES = ["planned", "active", "paused", "completed", "stopped"] as const;

function str(v: unknown, field: string, max = 300, required = false): string | null {
  if (v === undefined || v === null || v === "") {
    if (required) throw new BadRequest(`${field} is required`);
    return null;
  }
  if (typeof v !== "string") throw new BadRequest(`${field} must be text`);
  const s = v.trim();
  if (required && !s) throw new BadRequest(`${field} is required`);
  if (s.length > max) throw new BadRequest(`${field} is too long (max ${max})`);
  return s;
}
function date(v: unknown, field: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !DATE_RE.test(v.slice(0, 10)) || isNaN(Date.parse(v.slice(0, 10))))
    throw new BadRequest(`${field} must be a date YYYY-MM-DD`);
  return v.slice(0, 10);
}
function int(v: unknown, field: string, { min = -1e12, max = 1e12 } = {}): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,₹\s]/g, ""));
  if (!Number.isFinite(n)) throw new BadRequest(`${field} must be a number`);
  if (n < min || n > max) throw new BadRequest(`${field} must be between ${min} and ${max}`);
  return Math.round(n);
}

// ------------------------------- Tasks ------------------------------------
export type TaskInput = {
  title?: unknown; description?: unknown; owner?: unknown; deadline?: unknown; status?: unknown; campaign_id?: unknown; source?: unknown;
};

export async function validateTask(t: TaskInput, partial = false) {
  const sql = await db();
  const out: Record<string, unknown> = {};
  if (!partial || t.title !== undefined) out.title = str(t.title, "title", 200, true);
  if (t.description !== undefined) out.description = str(t.description, "description", 2000);
  if (!partial || t.owner !== undefined) out.owner = str(t.owner, "owner", 100) ?? "Unassigned";
  if (t.deadline !== undefined) out.deadline = date(t.deadline, "deadline");
  if (!partial || t.status !== undefined) {
    const s = (str(t.status, "status") ?? "todo").toLowerCase().replace(/[\s-]/g, "_");
    if (!(TASK_STATUSES as readonly string[]).includes(s)) throw new BadRequest(`status must be one of ${TASK_STATUSES.join(", ")}`);
    out.status = s;
  }
  if (t.campaign_id !== undefined) {
    const c = str(t.campaign_id, "campaign_id", 40);
    if (c) {
      const [row] = await sql`select campaign_id from campaigns where campaign_id = ${c}`;
      if (!row) throw new BadRequest(`campaign ${c} does not exist`);
    }
    out.campaign_id = c;
  }
  if (!partial) out.source = t.source === "copilot" ? "copilot" : "manual";
  return out;
}

export async function listTasks(f: { status?: string; owner?: string; campaign_id?: string; source?: string } = {}) {
  const sql = await db();
  return sql`select t.*, to_char(t.deadline, 'YYYY-MM-DD') deadline, c.campaign_name from tasks t left join campaigns c using (campaign_id)
    where ${f.status ? sql`t.status = ${f.status}` : sql`true`}
      and ${f.owner ? sql`t.owner ilike ${"%" + f.owner + "%"}` : sql`true`}
      and ${f.campaign_id ? sql`t.campaign_id = ${f.campaign_id}` : sql`true`}
      and ${f.source ? sql`t.source = ${f.source}` : sql`true`}
    order by (t.status = 'done'), t.deadline nulls last, t.id`;
}

export async function createTask(t: TaskInput) {
  const sql = await db();
  const v = await validateTask(t);
  const cols = Object.keys(v);
  const [row] = await sql`insert into tasks ${sql(v as Record<string, string>, cols)} returning id`;
  await logChange("task", String(row.id), "create", v);
  const [full] = await sql`select t.*, to_char(t.deadline,'YYYY-MM-DD') deadline from tasks t where id = ${row.id}`;
  return full;
}

export async function updateTask(id: number, t: TaskInput) {
  const sql = await db();
  const v = await validateTask(t, true);
  if (!Object.keys(v).length) throw new BadRequest("nothing to update");
  const [row] = await sql`update tasks set ${sql(v as Record<string, string>, Object.keys(v))}, updated_at = now() where id = ${id} returning id`;
  if (!row) throw new BadRequest(`task ${id} not found`);
  await logChange("task", String(id), "update", v);
  const [full] = await sql`select t.*, to_char(t.deadline,'YYYY-MM-DD') deadline from tasks t where id = ${id}`;
  return full;
}

export async function deleteTask(id: number) {
  const sql = await db();
  const r = await sql`delete from tasks where id = ${id} returning id`;
  if (!r.length) throw new BadRequest(`task ${id} not found`);
  await logChange("task", String(id), "delete", null);
}

// ----------------------------- Campaigns ----------------------------------
export type CampaignInput = {
  campaign_name?: unknown; channel?: unknown; owner_name?: unknown; budget_inr?: unknown; status?: unknown;
  planned_start_at?: unknown; planned_end_at?: unknown; objective?: unknown; plan_year?: unknown; notes?: unknown;
};

export function validateCampaign(c: CampaignInput, partial = false) {
  const out: Record<string, unknown> = {};
  if (!partial || c.campaign_name !== undefined) out.campaign_name = str(c.campaign_name, "campaign_name", 120, true);
  if (c.channel !== undefined) out.channel = str(c.channel, "channel", 60);
  if (c.owner_name !== undefined) out.owner_name = str(c.owner_name, "owner_name", 100);
  if (c.objective !== undefined) out.objective = str(c.objective, "objective", 1000);
  if (c.notes !== undefined) out.notes = str(c.notes, "notes", 2000);
  if (c.budget_inr !== undefined) out.budget_inr = int(c.budget_inr, "budget_inr", { min: 0, max: 100000000 });
  if (!partial || c.status !== undefined) {
    const s = (str(c.status, "status") ?? "planned").toLowerCase();
    if (!(CAMPAIGN_STATUSES as readonly string[]).includes(s)) throw new BadRequest(`status must be one of ${CAMPAIGN_STATUSES.join(", ")}`);
    out.status = s;
  }
  if (c.planned_start_at !== undefined) out.planned_start_at = date(c.planned_start_at, "planned_start_at");
  if (c.planned_end_at !== undefined) out.planned_end_at = date(c.planned_end_at, "planned_end_at");
  if (out.planned_start_at && out.planned_end_at && String(out.planned_end_at) < String(out.planned_start_at))
    throw new BadRequest("planned_end_at must be on or after planned_start_at");
  if (!partial) out.plan_year = int(c.plan_year, "plan_year", { min: 2025, max: 2030 }) ?? 2026;
  return out;
}

export async function listCampaigns() {
  const sql = await db();
  return sql`select c.campaign_id, c.campaign_name, c.channel, c.owner_name, c.budget_inr, c.status, c.plan_year, c.objective, c.notes,
      to_char(c.planned_start_at at time zone 'Asia/Kolkata','YYYY-MM-DD') planned_start_at,
      to_char(c.planned_end_at at time zone 'Asia/Kolkata','YYYY-MM-DD') planned_end_at,
      (select coalesce(sum(marketing_spend_inr),0)::float8 from daily_marketing d where d.campaign_id = c.campaign_id) spend_to_date,
      (select count(*)::int from daily_marketing d where d.campaign_id = c.campaign_id) activity_rows,
      (select count(*)::int from tasks t where t.campaign_id = c.campaign_id and t.status <> 'done') open_tasks
    from campaigns c order by c.plan_year, c.campaign_id`;
}

function toTs(v: Record<string, unknown>) {
  // dates are interpreted as IST midnight
  const o = { ...v };
  for (const k of ["planned_start_at", "planned_end_at"]) if (o[k]) o[k] = `${o[k]}T00:00:00+05:30`;
  return o;
}

export async function createCampaign(c: CampaignInput) {
  const sql = await db();
  const v = toTs(validateCampaign(c));
  const [mx] = await sql`select coalesce(max(substring(campaign_id from 2)::int), 10) n from campaigns where campaign_id ~ '^P[0-9]+$'`;
  const id = "P" + String(mx.n + 1).padStart(2, "0");
  const row = { campaign_id: id, ...v };
  await sql`insert into campaigns ${sql(row as Record<string, string>, Object.keys(row))}`;
  await logChange("campaign", id, "create", row);
  return (await listCampaigns()).find((x) => x.campaign_id === id);
}

export async function updateCampaign(id: string, c: CampaignInput) {
  const sql = await db();
  const v = toTs(validateCampaign(c, true));
  if (!Object.keys(v).length) throw new BadRequest("nothing to update");
  const [before] = await sql`select * from campaigns where campaign_id = ${id}`;
  if (!before) throw new BadRequest(`campaign ${id} not found`);
  await sql`update campaigns set ${sql(v as Record<string, string>, Object.keys(v))}, updated_at = now() where campaign_id = ${id}`;
  if (v.campaign_name || v.owner_name) {
    await sql`update daily_marketing set campaign_name = coalesce(${(v.campaign_name as string) ?? null}, campaign_name),
      owner_name = coalesce(${(v.owner_name as string) ?? null}, owner_name) where campaign_id = ${id}`;
  }
  await logChange("campaign", id, "update", v);
  return (await listCampaigns()).find((x) => x.campaign_id === id);
}

export async function deleteCampaign(id: string) {
  const sql = await db();
  const [c] = await sql`select (select count(*)::int from daily_marketing where campaign_id = ${id}) dm,
    (select count(*)::int from registrations where campaign_id = ${id}) regs,
    (select count(*)::int from people where first_campaign_id = ${id}) ppl`;
  if (c.dm || c.regs || c.ppl)
    throw new BadRequest(`Campaign ${id} has recorded activity (${c.dm} spend rows, ${c.regs} registrations, ${c.ppl} people) and cannot be deleted — set its status to "stopped" instead.`);
  const r = await sql`delete from campaigns where campaign_id = ${id} returning campaign_id`;
  if (!r.length) throw new BadRequest(`campaign ${id} not found`);
  await logChange("campaign", id, "delete", null);
}

// --------------------------- Daily Marketing ------------------------------
export async function listDaily(f: { campaign_id?: string; from?: string; to?: string; limit?: number }) {
  const sql = await db();
  return sql`select activity_id, campaign_id, campaign_name, to_char(activity_date,'YYYY-MM-DD') activity_date, impressions, clicks,
      reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform, edited_at
    from daily_marketing
    where ${f.campaign_id ? sql`campaign_id = ${f.campaign_id}` : sql`true`}
      and ${f.from && DATE_RE.test(f.from) ? sql`activity_date >= ${f.from}::date` : sql`true`}
      and ${f.to && DATE_RE.test(f.to) ? sql`activity_date <= ${f.to}::date` : sql`true`}
    order by activity_date desc, campaign_id limit ${Math.min(f.limit ?? 500, 1000)}`;
}

const DAILY_NUM = ["impressions", "clicks", "reported_reach", "landing_page_sessions", "registration_starts", "marketing_spend_inr"] as const;

export async function updateDaily(id: string, body: Record<string, unknown>) {
  const sql = await db();
  const v: Record<string, number> = {};
  for (const k of DAILY_NUM) {
    if (body[k] !== undefined) {
      const n = int(body[k], k, { min: k === "marketing_spend_inr" ? -10000000 : 0, max: 100000000 });
      if (n === null) throw new BadRequest(`${k} cannot be empty`);
      v[k] = n;
    }
  }
  if (!Object.keys(v).length) throw new BadRequest("nothing to update");
  const [row] = await sql`update daily_marketing set ${sql(v, Object.keys(v))}, edited_at = now() where activity_id = ${id} returning activity_id`;
  if (!row) throw new BadRequest(`row ${id} not found`);
  await logChange("daily_marketing", id, "update", v);
  return row;
}

export async function createDaily(body: Record<string, unknown>) {
  const sql = await db();
  const campaign_id = str(body.campaign_id, "campaign_id", 40, true)!;
  const activity_date = date(body.activity_date, "activity_date");
  if (!activity_date) throw new BadRequest("activity_date is required");
  const [c] = await sql`select campaign_id, campaign_name, owner_name, owner_id from campaigns where campaign_id = ${campaign_id}`;
  if (!c) throw new BadRequest(`campaign ${campaign_id} not found`);
  const v: Record<string, unknown> = {
    activity_id: `AD-${campaign_id}-${activity_date.replace(/-/g, "")}-M${Date.now().toString(36)}`,
    campaign_id, campaign_name: c.campaign_name, owner_name: c.owner_name, owner_id: c.owner_id, activity_date,
    platform: "manual entry", edited_at: new Date().toISOString(),
  };
  for (const k of DAILY_NUM) v[k] = int(body[k], k, { min: k === "marketing_spend_inr" ? -10000000 : 0, max: 100000000 }) ?? 0;
  await sql`insert into daily_marketing ${sql(v as Record<string, string>, Object.keys(v))}`;
  await logChange("daily_marketing", String(v.activity_id), "create", v);
  return v;
}

export async function deleteDaily(id: string) {
  const sql = await db();
  const r = await sql`delete from daily_marketing where activity_id = ${id} returning activity_id`;
  if (!r.length) throw new BadRequest(`row ${id} not found`);
  await logChange("daily_marketing", id, "delete", null);
}

export async function recentChanges(limit = 15) {
  const sql = await db();
  return sql`select id, at, entity, entity_id, action, detail from change_log order by id desc limit ${limit}`;
}
