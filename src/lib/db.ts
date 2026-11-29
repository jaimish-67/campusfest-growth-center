import postgres, { type Sql } from "postgres";
import { SCHEMA_VERSION, SHEETS, DEDUPE_KEY, rawTableDDL, WORKING_DDL, FUNCTIONS_SQL } from "./schema";
import { PLAN_2026_CAMPAIGNS } from "./model";

type G = { __sql?: Sql; __ready?: Promise<void> | null };
const g = globalThis as unknown as G;

export function getSql(): Sql {
  if (!g.__sql) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Add a Postgres (e.g. Neon) connection string.");
    const local = /localhost|127\.0\.0\.1/.test(url);
    g.__sql = postgres(cleanUrl(url), {
      max: local ? 10 : 3,
      idle_timeout: 20,
      connect_timeout: 15,
      prepare: false, // safe with Neon's pooled (pgbouncer) endpoint
      ssl: local ? false : "require",
      onnotice: () => {},
      types: {
        // return bigint / numeric as JS numbers (all values here are well within 2^53)
        bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
        numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
      },
    });
  }
  return g.__sql;
}

/** Strip libpq-only params (sslmode, channel_binding) that postgres.js would forward as server settings. SSL is set explicitly. */
function cleanUrl(url: string) {
  try {
    const u = new URL(url);
    for (const k of ["sslmode", "channel_binding", "sslrootcert", "pgbouncer", "connect_timeout"]) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

/** Status for /api/health. Never exposes secrets. */
export async function dbStatus() {
  try {
    const sql = getSql();
    const s = await status(sql);
    return { db: "ok", seeded: s.seeded && s.version === SCHEMA_VERSION, schema_version: s.version ?? null };
  } catch (e) {
    const msg = (e as Error).message.replace(/postgres(ql)?:\/\/[^\s]+/gi, "<redacted-url>");
    return { db: `error: ${msg}`, seeded: false, schema_version: null };
  }
}

/** Ensures schema exists and the DB is seeded. Safe to call on every request. */
export async function ensureReady(): Promise<Sql> {
  const sql = getSql();
  if (!g.__ready) {
    g.__ready = init(sql).catch((e) => {
      g.__ready = null;
      throw e;
    });
  }
  await g.__ready;
  return sql;
}

/** Ready-to-use client (schema + seed guaranteed). */
export async function db(): Promise<Sql> {
  return ensureReady();
}

async function status(sql: Sql) {
  await sql`create table if not exists meta (key text primary key, value text)`;
  const rows = await sql<{ key: string; value: string }[]>`select key, value from meta`;
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { seeded: m.seeded === "yes", version: m.schema_version };
}

async function init(sql: Sql) {
  const s = await status(sql);
  if (s.seeded && s.version === SCHEMA_VERSION) return;
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(778899)`;
    const s2 = await status(tx as unknown as Sql);
    if (s2.seeded && s2.version === SCHEMA_VERSION) return;
    await tx.unsafe(rawTableDDL());
    const rawCount = await tx`select count(*)::int n from raw_people`;
    if (rawCount[0].n === 0) await loadRaw(tx as unknown as Sql);
    await tx.unsafe(WORKING_DDL);
    await createFunctions(tx as unknown as Sql);
    if (!s2.seeded) await copyRawToWorking(tx as unknown as Sql, false);
    await tx`insert into meta values ('seeded','yes') on conflict (key) do update set value = excluded.value`;
    await tx`insert into meta values ('schema_version', ${SCHEMA_VERSION}) on conflict (key) do update set value = excluded.value`;
    await tx`insert into meta values ('seeded_at', ${new Date().toISOString()}) on conflict (key) do nothing`;
  });
}

async function createFunctions(sql: Sql) {
  await sql.unsafe(`
    drop view if exists v_registration_facts, v_external_visitors, v_external_people cascade;
    drop function if exists f_kpis(date), f_campaign_metrics(date), f_daily(date), f_registration_status(date),
      f_visitors(date), f_targets(date) cascade;`);
  await sql.unsafe(FUNCTIONS_SQL);
}

type SeedJson = Record<string, { columns: string[]; rows: unknown[][] }>;

async function loadRaw(sql: Sql) {
  const seed = (await import("../data/seed.json")).default as unknown as SeedJson;
  for (const [sheet, def] of Object.entries(SHEETS)) {
    const data = seed[sheet];
    if (!data) throw new Error(`Sheet missing from seed: ${sheet}`);
    const cols = def.cols.map((c) => c[0]);
    const idx = cols.map((c) => data.columns.indexOf(c));
    if (idx.some((i) => i < 0)) throw new Error(`Column mismatch in sheet ${sheet}`);
    const objs = data.rows.map((r) => Object.fromEntries(cols.map((c, j) => [c, r[idx[j]] as string | number | boolean | null])));
    for (let i = 0; i < objs.length; i += 1000) {
      const chunk = objs.slice(i, i + 1000);
      await sql`insert into ${sql("raw_" + def.table)} ${sql(chunk, cols)}`;
    }
  }
}

/** Rebuild the editable working copy from the untouched raw tables. */
export async function copyRawToWorking(sql: Sql, wipeTasks: boolean) {
  await sql.unsafe(`
    ${wipeTasks ? "truncate tasks restart identity;" : ""}
    truncate daily_marketing, people, interactions, registrations, registration_history, checkins, event, targets, bet_tracking;
    update tasks set campaign_id = null where campaign_id is not null and campaign_id not in (select campaign_id from raw_campaigns);
    delete from campaigns;
    insert into event select * from raw_event;
    insert into targets select * from raw_targets;
    insert into campaigns (campaign_id, campaign_name, channel, target_audience, objective, owner_name, owner_id, created_at,
      planned_start_at, planned_end_at, budget_inr, status, plan_year)
      select distinct on (campaign_id) campaign_id, campaign_name, channel, target_audience, objective, owner_name, owner_id, created_at,
      planned_start_at, planned_end_at, null, 'completed', 2025 from raw_campaigns order by campaign_id;
    insert into daily_marketing (activity_id, campaign_id, campaign_name, owner_name, owner_id, activity_date, impressions, clicks,
      reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform)
      select distinct on (activity_id) activity_id, campaign_id, campaign_name, owner_name, owner_id, activity_date, impressions, clicks,
      reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform from raw_daily_marketing order by activity_id;
    ${["people", "interactions", "registrations", "registration_history", "checkins"]
      .map((t) => `insert into ${t} select distinct on (${DEDUPE_KEY[t]}) * from raw_${t} order by ${DEDUPE_KEY[t]};`)
      .join("\n")}
  `);
  for (const c of PLAN_2026_CAMPAIGNS) {
    await sql`insert into campaigns (campaign_id, campaign_name, channel, objective, owner_name, budget_inr, status, plan_year, notes, created_at)
      values (${c.id}, ${c.name}, ${c.channel}, ${c.objective}, ${c.owner}, ${c.budget}, 'planned', 2026, ${c.notes}, now())`;
  }
  const [{ n }] = await sql`select count(*)::int n from tasks`;
  if (n === 0) {
    const starters = [
      ["Pilot club alliances with 10 Chennai college clubs", "Meera Iyer", "2026-01-16", "P01", "Bet 1. Leading indicator: regs per signed club. Scale ≥8 regs/club & ≤₹100/att; stop <3 after 2 waves."],
      ["Set up WhatsApp T-7/T-1 reminders + QR pass; A/B ₹99 deposit on 50%", "CRM owner (TBD)", "2026-02-27", "P08", "Bet 2. 575 confirmed no-shows in 2025 (77% confirmed show-up). Scale if ≥ +5pp vs control and reg drop <10%."],
      ["Launch Bring-3 referral tiers", "Dev Malhotra", "2026-01-30", "P02", "Bet 3. Referrals were ₹69/attendee, 79% show-up in 2025. Scale ≥0.4 regs/referrer."],
      ["Switch ambassador payout to verified check-ins for half the ambassadors", "Meera Iyer", "2026-01-23", "P03", "Bet 4. Ambassadors showed 75% show-up; current incentive rewards registrations."],
    ];
    for (const [title, owner, deadline, cid, desc] of starters) {
      await sql`insert into tasks (title, owner, deadline, campaign_id, description, source) values (${title}, ${owner}, ${deadline}, ${cid}, ${desc}, 'manual')`;
    }
  }
  await sql`insert into change_log (entity, action, detail) values ('dataset', 'reset', ${sql.json({ wipeTasks })})`;
}

export async function resetToOriginal(wipeTasks = true) {
  const sql = await ensureReady();
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(778899)`;
    await copyRawToWorking(tx as unknown as Sql, wipeTasks);
  });
}

export async function logChange(entity: string, entityId: string | null, action: string, detail: unknown) {
  const sql = getSql();
  await sql`insert into change_log (entity, entity_id, action, detail) values (${entity}, ${entityId}, ${action}, ${sql.json(detail as never)})`;
}
