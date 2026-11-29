// Database schema: raw_* tables hold the untouched source workbook (kept as the original).
// Working tables (no prefix) are de-duplicated copies the app reads and writes.
// Metric functions implement the SPEC metric dictionary and take an as-of date
// (= end of that day in Asia/Kolkata).

export const SCHEMA_VERSION = "7";

// sheet name -> [table suffix, column definitions in sheet order]
export const SHEETS: Record<string, { table: string; cols: [string, string][] }> = {
  "Read me": { table: "readme", cols: [["topic", "text"], ["description", "text"]] },
  "Field guide": {
    table: "field_guide",
    cols: [["source_table", "text"], ["field", "text"], ["data_type", "text"], ["meaning", "text"]],
  },
  Event: {
    table: "event",
    cols: [
      ["event_name", "text"], ["history_start", "date"], ["history_end", "date"],
      ["event_starts_at", "timestamptz"], ["event_ends_at", "timestamptz"], ["timezone", "text"],
      ["currency", "text"], ["fictional", "boolean"],
    ],
  },
  Targets: {
    table: "targets",
    cols: [
      ["effective_at", "timestamptz"], ["identified_external_people_goal", "int"], ["registration_goal", "int"],
      ["unique_external_visitors_goal", "int"], ["marketing_budget_inr", "bigint"], ["target_version", "text"],
    ],
  },
  Campaigns: {
    table: "campaigns",
    cols: [
      ["campaign_name", "text"], ["channel", "text"], ["target_audience", "text"], ["objective", "text"],
      ["owner_name", "text"], ["created_at", "timestamptz"], ["planned_start_at", "timestamptz"],
      ["planned_end_at", "timestamptz"], ["campaign_id", "text"], ["owner_id", "text"],
    ],
  },
  "Daily Marketing": {
    table: "daily_marketing",
    cols: [
      ["campaign_name", "text"], ["owner_name", "text"], ["activity_date", "date"], ["impressions", "int"],
      ["clicks", "int"], ["reported_reach", "int"], ["landing_page_sessions", "int"], ["registration_starts", "int"],
      ["marketing_spend_inr", "bigint"], ["platform", "text"], ["activity_id", "text"], ["campaign_id", "text"],
      ["owner_id", "text"],
    ],
  },
  People: {
    table: "people",
    cols: [
      ["person_name", "text"], ["person_type", "text"], ["first_seen_at", "timestamptz"], ["first_touch_source", "text"],
      ["first_campaign_name", "text"], ["owner_name", "text"], ["person_id", "text"], ["first_campaign_id", "text"],
      ["owner_id", "text"],
    ],
  },
  "Interest and Engagement": {
    table: "interactions",
    cols: [
      ["person_name", "text"], ["campaign_name", "text"], ["owner_name", "text"], ["occurred_at", "timestamptz"],
      ["event_type", "text"], ["detail", "text"], ["interaction_id", "text"], ["person_id", "text"],
      ["campaign_id", "text"], ["owner_id", "text"],
    ],
  },
  Registrations: {
    table: "registrations",
    cols: [
      ["person_name", "text"], ["campaign_name", "text"], ["owner_name", "text"], ["registered_at", "timestamptz"],
      ["registration_id", "text"], ["person_id", "text"], ["campaign_id", "text"], ["owner_id", "text"],
    ],
  },
  "Registration History": {
    table: "registration_history",
    cols: [
      ["person_name", "text"], ["campaign_name", "text"], ["owner_name", "text"], ["effective_at", "timestamptz"],
      ["status", "text"], ["history_id", "text"], ["registration_id", "text"], ["person_id", "text"],
      ["campaign_id", "text"], ["owner_id", "text"],
    ],
  },
  "Check-ins": {
    table: "checkins",
    cols: [
      ["person_name", "text"], ["campaign_name", "text"], ["owner_name", "text"], ["occurred_at", "timestamptz"],
      ["result", "text"], ["verification", "text"], ["source", "text"], ["event_id", "text"], ["person_id", "text"],
      ["registration_id", "text"], ["campaign_id", "text"], ["owner_id", "text"],
    ],
  },
};

// stable ID used to de-duplicate import retries in the working copy
export const DEDUPE_KEY: Record<string, string> = {
  daily_marketing: "activity_id",
  people: "person_id",
  interactions: "interaction_id",
  registrations: "registration_id",
  registration_history: "history_id",
  checkins: "event_id",
  campaigns: "campaign_id",
};

export function rawTableDDL(): string {
  return Object.values(SHEETS)
    .map((s) => `create table if not exists raw_${s.table} (${s.cols.map(([c, t]) => `"${c}" ${t}`).join(", ")});`)
    .join("\n");
}

export const WORKING_DDL = `
create table if not exists meta (key text primary key, value text);

create table if not exists event (like raw_event);
create table if not exists targets (like raw_targets);

create table if not exists campaigns (
  campaign_id text primary key,
  campaign_name text not null,
  channel text,
  target_audience text,
  objective text,
  owner_name text,
  owner_id text,
  created_at timestamptz default now(),
  planned_start_at timestamptz,
  planned_end_at timestamptz,
  budget_inr bigint,
  status text not null default 'active',
  plan_year int not null default 2025,
  notes text,
  updated_at timestamptz default now()
);

create table if not exists daily_marketing (
  activity_id text primary key,
  campaign_id text not null references campaigns(campaign_id) on update cascade,
  campaign_name text,
  owner_name text,
  owner_id text,
  activity_date date not null,
  impressions int not null default 0,
  clicks int not null default 0,
  reported_reach int not null default 0,
  landing_page_sessions int not null default 0,
  registration_starts int not null default 0,
  marketing_spend_inr bigint not null default 0,
  platform text,
  edited_at timestamptz
);
create index if not exists daily_marketing_cd on daily_marketing(campaign_id, activity_date);

create table if not exists people (like raw_people, primary key (person_id));
create table if not exists interactions (like raw_interactions, primary key (interaction_id));
create index if not exists interactions_p on interactions(person_id);
create table if not exists registrations (like raw_registrations, primary key (registration_id));
create index if not exists registrations_p on registrations(person_id);
create table if not exists registration_history (like raw_registration_history, primary key (history_id));
create index if not exists rh_reg on registration_history(registration_id, effective_at desc);
create table if not exists checkins (like raw_checkins, primary key (event_id));
create index if not exists checkins_p on checkins(person_id);
create index if not exists checkins_r on checkins(registration_id);

create table if not exists tasks (
  id serial primary key,
  title text not null,
  description text,
  owner text not null default 'Unassigned',
  deadline date,
  status text not null default 'todo' check (status in ('todo','in_progress','blocked','done')),
  campaign_id text references campaigns(campaign_id) on delete set null on update cascade,
  source text not null default 'manual' check (source in ('manual','copilot')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists bet_tracking (
  bet_key text primary key,
  values jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists change_log (
  id serial primary key,
  at timestamptz not null default now(),
  entity text not null,
  entity_id text,
  action text not null,
  detail jsonb
);
`;

// ---------------------------------------------------------------------------
// Metric functions. All counts are cast to int / float8 so drivers return numbers.
// ---------------------------------------------------------------------------
export const FUNCTIONS_SQL = `
create or replace function cf_cutoff(d date) returns timestamptz language sql immutable as
$$ select ((d + 1)::timestamp at time zone 'Asia/Kolkata') $$;

-- External people (person_type = 'external')
create or replace view v_external_people as
  select * from people where person_type = 'external';

-- Latest registration status per registration as of a date (external registrations only)
create or replace function f_registration_status(d date)
returns table(registration_id text, person_id text, campaign_id text, registered_at timestamptz, status text, status_at timestamptz)
language sql stable as $$
  select r.registration_id, r.person_id, r.campaign_id, r.registered_at, s.status, s.effective_at
  from registrations r
  join people p on p.person_id = r.person_id and p.person_type = 'external'
  left join lateral (
    select h.status, h.effective_at from registration_history h
    where h.registration_id = r.registration_id and h.effective_at < cf_cutoff(d)
    order by h.effective_at desc, h.history_id desc limit 1
  ) s on true
  where r.registered_at < cf_cutoff(d)
$$;

-- Unique external visitors as of a date: distinct external person with an admitted + verified check-in
create or replace function f_visitors(d date)
returns table(person_id text, first_admit_at timestamptz, days_attended int, registered boolean)
language sql stable as $$
  select c.person_id, min(c.occurred_at), count(distinct (c.occurred_at at time zone 'Asia/Kolkata')::date)::int,
         exists(select 1 from registrations r where r.person_id = c.person_id and r.registered_at < cf_cutoff(d))
  from checkins c join people p on p.person_id = c.person_id and p.person_type = 'external'
  where c.result = 'admitted' and c.verification = 'verified' and c.occurred_at < cf_cutoff(d)
  group by c.person_id
$$;

-- Targets effective as of a date (latest version whose effective_at <= end of day)
create or replace function f_targets(d date)
returns table(target_version text, effective_at timestamptz, identified_goal int, registration_goal int, visitor_goal int, budget_inr bigint)
language sql stable as $$
  select target_version, effective_at, identified_external_people_goal, registration_goal, unique_external_visitors_goal, marketing_budget_inr
  from targets where effective_at < cf_cutoff(d) order by effective_at desc limit 1
$$;

-- Headline KPIs as of a date
create or replace function f_kpis(d date)
returns table(as_of date, identified int, registrations int, registered_people int, confirmed int, cancelled int,
  waitlisted int, interested int, visitors int, registered_visitors int, walkin_visitors int, both_days int,
  spend float8, target_version text, identified_goal int, registration_goal int, visitor_goal int, budget_inr float8)
language sql stable as $$
  with s as (select * from f_registration_status(d)),
       v as (select * from f_visitors(d)),
       t as (select * from f_targets(d))
  select d,
    (select count(*) from people where person_type='external' and first_touch_source='campaign' and first_seen_at < cf_cutoff(d))::int,
    (select count(*) from s)::int,
    (select count(distinct person_id) from s)::int,
    (select count(*) from s where status='confirmed')::int,
    (select count(*) from s where status='cancelled')::int,
    (select count(*) from s where status='waitlisted')::int,
    (select count(*) from s where status='interested')::int,
    (select count(*) from v)::int,
    (select count(*) from v where registered)::int,
    (select count(*) from v where not registered)::int,
    (select count(*) from v where days_attended >= 2)::int,
    (select coalesce(sum(marketing_spend_inr),0) from daily_marketing where activity_date <= d)::float8,
    (select target_version from t), (select identified_goal from t), (select registration_goal from t),
    (select visitor_goal from t), (select budget_inr from t)::float8
$$;

-- Per-campaign metrics as of a date. Attribution: identified = people.first_campaign_id;
-- registrations / attendance = registration campaign_id; spend & anonymous counts = Daily Marketing.
create or replace function f_campaign_metrics(d date)
returns table(campaign_id text, campaign_name text, channel text, owner_name text, status text, plan_year int, budget_inr float8,
  spend float8, impressions int, clicks int, sessions int, reg_starts int, identified int, registrations int,
  confirmed int, cancelled int, waitlisted int, interested int, attended int, confirmed_attended int)
language sql stable as $$
  with dm as (
    select campaign_id, sum(marketing_spend_inr)::float8 spend, sum(impressions)::int imp, sum(clicks)::int clk,
           sum(landing_page_sessions)::int ses, sum(registration_starts)::int rs
    from daily_marketing where activity_date <= d group by campaign_id),
  idf as (
    select first_campaign_id campaign_id, count(*)::int n from people
    where person_type='external' and first_touch_source='campaign' and first_seen_at < cf_cutoff(d) group by 1),
  att as (
    select distinct c.registration_id from checkins c
    where c.result='admitted' and c.verification='verified' and c.occurred_at < cf_cutoff(d) and c.registration_id is not null),
  st as (select s.*, (a.registration_id is not null) attended from f_registration_status(d) s left join att a using (registration_id)),
  reg as (
    select st.campaign_id, count(*)::int regs,
      count(*) filter (where st.status='confirmed')::int conf,
      count(*) filter (where st.status='cancelled')::int canc,
      count(*) filter (where st.status='waitlisted')::int wait,
      count(*) filter (where st.status='interested')::int intr,
      count(*) filter (where st.attended)::int att,
      count(*) filter (where st.attended and st.status='confirmed')::int conf_att
    from st group by st.campaign_id)
  select c.campaign_id, c.campaign_name, c.channel, c.owner_name, c.status, c.plan_year, c.budget_inr::float8,
    coalesce(dm.spend,0), coalesce(dm.imp,0), coalesce(dm.clk,0), coalesce(dm.ses,0), coalesce(dm.rs,0),
    coalesce(idf.n,0), coalesce(reg.regs,0), coalesce(reg.conf,0), coalesce(reg.canc,0), coalesce(reg.wait,0),
    coalesce(reg.intr,0), coalesce(reg.att,0), coalesce(reg.conf_att,0)
  from campaigns c
  left join dm on dm.campaign_id = c.campaign_id
  left join idf on idf.campaign_id = c.campaign_id
  left join reg on reg.campaign_id = c.campaign_id
  where c.plan_year = 2025 or dm.campaign_id is not null or reg.campaign_id is not null
  order by c.campaign_id
$$;

-- Daily series per campaign from 15 Jan 2025 up to the as-of date (no later outcome leaks into an earlier day)
create or replace function f_daily(d date)
returns table(day date, campaign_id text, spend float8, impressions int, clicks int, sessions int, reg_starts int,
  identified int, registrations int, attended int)
language sql stable as $$
  with days as (select gs::date as day from generate_series((select history_start from event limit 1)::timestamp, d::timestamp, interval '1 day') gs),
  camps as (select campaign_id from campaigns where plan_year = 2025 or exists (select 1 from daily_marketing m where m.campaign_id = campaigns.campaign_id)),
  dm as (select activity_date as day, campaign_id, sum(marketing_spend_inr)::float8 spend, sum(impressions)::int imp, sum(clicks)::int clk,
           sum(landing_page_sessions)::int ses, sum(registration_starts)::int rs from daily_marketing where activity_date <= d group by 1,2),
  idf as (select (first_seen_at at time zone 'Asia/Kolkata')::date as day, first_campaign_id campaign_id, count(*)::int n
           from people where person_type='external' and first_touch_source='campaign' and first_seen_at < cf_cutoff(d) group by 1,2),
  reg as (select (r.registered_at at time zone 'Asia/Kolkata')::date as day, r.campaign_id, count(*)::int n
           from registrations r join people p on p.person_id=r.person_id and p.person_type='external'
           where r.registered_at < cf_cutoff(d) group by 1,2),
  att as (select (min(c.occurred_at) at time zone 'Asia/Kolkata')::date as day, r.campaign_id, c.registration_id
           from checkins c join registrations r on r.registration_id = c.registration_id
           join people p on p.person_id = r.person_id and p.person_type='external'
           where c.result='admitted' and c.verification='verified' and c.occurred_at < cf_cutoff(d) group by r.campaign_id, c.registration_id),
  attd as (select day, campaign_id, count(*)::int n from att group by 1,2)
  select days.day, camps.campaign_id, coalesce(dm.spend,0), coalesce(dm.imp,0), coalesce(dm.clk,0), coalesce(dm.ses,0), coalesce(dm.rs,0),
    coalesce(idf.n,0), coalesce(reg.n,0), coalesce(attd.n,0)
  from days cross join camps
  left join dm on dm.day=days.day and dm.campaign_id=camps.campaign_id
  left join idf on idf.day=days.day and idf.campaign_id=camps.campaign_id
  left join reg on reg.day=days.day and reg.campaign_id=camps.campaign_id
  left join attd on attd.day=days.day and attd.campaign_id=camps.campaign_id
  order by 1,2
$$;

-- Final-state registration facts (as of the end of records, 20 Apr 2025) for ad-hoc analysis
create or replace view v_registration_facts as
  select s.registration_id, s.person_id, s.campaign_id, c.campaign_name, s.registered_at,
    ((select event_starts_at from event limit 1)::date - (s.registered_at at time zone 'Asia/Kolkata')::date) as days_before_event,
    s.status as final_status,
    exists(select 1 from checkins k where k.registration_id = s.registration_id and k.result='admitted' and k.verification='verified') as attended,
    exists(select 1 from interactions i where i.person_id = s.person_id and i.event_type='event_question_submitted') as asked_question,
    exists(select 1 from interactions i where i.person_id = s.person_id and i.event_type='nurture_email_sent') as got_nurture_email,
    exists(select 1 from interactions i where i.person_id = s.person_id and i.event_type='nurture_email_clicked') as clicked_nurture_email,
    exists(select 1 from interactions i where i.person_id = s.person_id and i.event_type='opted_out') as opted_out
  from f_registration_status((select history_end from event limit 1)) s
  left join campaigns c on c.campaign_id = s.campaign_id;

-- Final-state unique external visitors
create or replace view v_external_visitors as
  select * from f_visitors((select history_end from event limit 1));
`;
