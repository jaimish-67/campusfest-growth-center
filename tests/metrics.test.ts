// Deterministic checks of the metric layer, edit propagation, model and copilot guard-rails.
// Run: npm test   (uses TEST_DATABASE_URL, else DATABASE_URL; data edits are reverted at the end of each check)
import assert from "node:assert/strict";
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
import { ensureReady, getSql } from "../src/lib/db";
import { getKpis, getFunnel, getDiagnosis, getTimeseries } from "../src/lib/metrics";
import { projectOutcome } from "../src/lib/model";
import { runReadOnlySql, calc, checkSqlText } from "../src/lib/copilot/safe";
import { runTool, type ToolCtx } from "../src/lib/copilot/tools";
import { createTask, updateTask, deleteTask, updateDaily, validateTask } from "../src/lib/crud";
import { evaluateBet } from "../src/lib/rules";
import { runCopilot } from "../src/lib/copilot/agent";

const results: { name: string; ok: boolean; err?: string }[] = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); results.push({ name, ok: true }); console.log(`  ✓ ${name}`); }
  catch (e) { results.push({ name, ok: false, err: (e as Error).message }); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}

const SPEC_CHANNELS: Record<string, [number, number, number, number]> = {
  // spend, identified, regs, attended
  "Student Referrals": [19000, 410, 350, 275],
  "Organic Search": [14000, 290, 250, 195],
  "College Partnerships": [31000, 500, 450, 385],
  "Community Groups": [16000, 250, 200, 165],
  "Campus Ambassadors": [42000, 600, 520, 390],
  "Paid Social": [93000, 960, 680, 340],
  "Creator Partners": [59000, 490, 350, 175],
};

async function main() {
  await ensureReady();
  const sql = getSql();
  console.log("Metric layer");
  await test("final KPIs match SPEC (2,050 unique external visitors = 1,925 registered + 125 walk-ins)", async () => {
    const k = await getKpis("2025-04-20");
    assert.equal(k.unique_external_visitors, 2050);
    assert.equal(k.registered_visitors, 1925);
    assert.equal(k.walkin_visitors, 125);
    assert.equal(k.visitors_both_days, 725);
    assert.equal(k.identified, 3500);
    assert.equal(k.registrations, 2800);
    assert.deepEqual(k.status, { confirmed: 2500, cancelled: 183, waitlisted: 88, interested: 29 });
    assert.equal(k.spend_inr, 274000);
    assert.equal(k.targets.version, "Attendee revised plan");
    assert.equal(k.targets.unique_external_visitors_goal, 2200);
    assert.equal(k.targets.registration_goal, 3200);
    assert.equal(k.targets.budget_inr, 300000);
  });
  await test("scans (3,390) and admits are NOT the visitor count; import duplicates removed", async () => {
    const [r] = await sql`select (select count(*)::int from raw_checkins) raw, (select count(*)::int from checkins) dedup,
      (select count(*)::int from checkins where result='admitted') admits, (select count(*)::int from raw_daily_marketing) raw_dm, (select count(*)::int from daily_marketing) dm`;
    assert.equal(r.raw, 3390); assert.equal(r.dedup, 3370); assert.ok(r.admits > 2050); assert.equal(r.raw_dm, 483); assert.equal(r.dm, 481);
  });
  await test("per-channel table matches SPEC (spend, identified, regs, attended)", async () => {
    const d = await getDiagnosis("2025-04-20");
    for (const [name, [spend, idf, regs, att]] of Object.entries(SPEC_CHANNELS)) {
      const r = d.rows.find((x) => x.campaign_name === name)!;
      assert.ok(r, name);
      assert.deepEqual([r.spend, r.identified, r.registrations, r.attended], [spend, idf, regs, att], name);
    }
    const ps = d.rows.find((x) => x.campaign_name === "Paid Social")!;
    assert.equal(Math.round(ps.cost_per_attendee!), 274);
    assert.equal(Math.round(ps.cost_per_reg!), 137);
  });
  await test("confirmed show-up = 77%; 575 confirmed no-shows", async () => {
    const f = await getFunnel("2025-04-20");
    if ("error" in f) throw new Error(String(f.error));
    assert.equal(Math.round(f.confirmed_showup! * 100), 77);
    assert.equal(f.not_attended_confirmed, 575);
  });
  await test("as-of: no visitors before the event; targets switch on 15 Mar 2025", async () => {
    const pre = await getKpis("2025-04-11");
    assert.equal(pre.unique_external_visitors, 0);
    assert.equal(pre.event_completed, false);
    assert.equal((await getKpis("2025-03-14")).targets.version, "Attendee launch plan");
    assert.equal((await getKpis("2025-03-15")).targets.version, "Attendee revised plan");
    const day1 = await getKpis("2025-04-12");
    assert.ok(day1.unique_external_visitors > 0 && day1.unique_external_visitors < 2050);
  });
  await test("as-of: cumulative metrics are monotonic and daily series reconcile with KPIs", async () => {
    let prev = 0;
    for (const d of ["2025-01-31", "2025-02-15", "2025-03-01", "2025-03-15", "2025-04-01", "2025-04-20"]) {
      const k = await getKpis(d);
      assert.ok(k.registrations >= prev, d);
      prev = k.registrations;
      const ts = await getTimeseries({ metric: "registrations", asOf: d });
      assert.ok(!("error" in ts));
      assert.equal((ts as { total: number }).total, k.registrations, `daily sum vs KPI at ${d}`);
      const sp = await getTimeseries({ metric: "spend", asOf: d });
      assert.equal((sp as { total: number }).total, k.spend_inr, `spend sum at ${d}`);
    }
  });
  await test("status as of a date uses the latest history row at that time (no future leakage)", async () => {
    const [r] = await sql`select count(*)::int n from f_registration_status('2025-03-01') where status is null`;
    assert.equal(r.n, 0);
    const mid = await getKpis("2025-03-01");
    assert.ok(mid.status.cancelled <= 183 + 50);
  });
  await test("dates outside the data are clamped and flagged", async () => {
    const k = await getKpis("2026-01-01");
    assert.equal(k.as_of, "2025-04-20");
    assert.ok(k.as_of_note && /outside/.test(k.as_of_note));
  });
  await test("diagnosis flags Paid Social & Creators as under-performers and Paid Social's bottleneck is show-up", async () => {
    const d = await getDiagnosis("2025-04-20");
    const ps = d.rows.find((x) => x.campaign_name === "Paid Social")!;
    const cr = d.rows.find((x) => x.campaign_name === "Creator Partners")!;
    const sr = d.rows.find((x) => x.campaign_name === "Student Referrals")!;
    assert.equal(ps.performance, "under"); assert.equal(cr.performance, "under"); assert.equal(sr.performance, "over");
    assert.match(ps.bottleneck ?? "", /Attended/);
  });
  await test("insight checks: early registrants (>30d) show up less; nurture email has no effect; question-askers 79%", async () => {
    const rows = await runReadOnlySql("select (days_before_event > 30) early, round(avg(attended::int),3)::float8 r from v_registration_facts group by 1 order by 1");
    const late = rows.rows.find((r) => r.early === false)!.r as number, early = rows.rows.find((r) => r.early === true)!.r as number;
    assert.ok(Math.abs(early - 0.648) < 0.002 && Math.abs(late - 0.729) < 0.002, `${early} ${late}`);
    const em = await runReadOnlySql("select clicked_nurture_email c, round(avg(attended::int),2)::float8 r from v_registration_facts where got_nurture_email group by 1");
    assert.ok(em.rows.every((r) => r.r === 0.69));
    const q = await runReadOnlySql("select round(avg(attended::int),2)::float8 r from v_registration_facts where asked_question");
    assert.equal(q.rows[0].r, 0.79);
  });

  console.log("Edits propagate");
  await test("editing a Daily Marketing spend row changes channel spend, ₹/attendee and KPIs immediately", async () => {
    const [row] = await sql`select activity_id, marketing_spend_inr from daily_marketing where campaign_id='C02' and marketing_spend_inr > 0 order by activity_id limit 1`;
    try {
      await updateDaily(row.activity_id, { marketing_spend_inr: row.marketing_spend_inr + 10000 });
      const k = await getKpis("2025-04-20");
      assert.equal(k.spend_inr, 284000);
      const d = await getDiagnosis("2025-04-20");
      const ps = d.rows.find((x) => x.campaign_id === "C02")!;
      assert.equal(ps.spend, 103000);
      assert.equal(Math.round(ps.cost_per_attendee!), Math.round(103000 / 340));
      const t = (await runTool("compare_campaigns", {}, { asOf: "2025-04-20", drafts: [] })) as { rows: { campaign_id: string; spend: number }[] };
      assert.equal(t.rows.find((r) => r.campaign_id === "C02")!.spend, 103000);
    } finally {
      await updateDaily(row.activity_id, { marketing_spend_inr: row.marketing_spend_inr });
    }
    assert.equal((await getKpis("2025-04-20")).spend_inr, 274000);
  });
  await test("task CRUD persists; invalid campaign is rejected", async () => {
    const t = await createTask({ title: "TEST task", owner: "Tester", deadline: "2026-01-10", campaign_id: "C04" });
    try {
      const u = await updateTask(t.id, { status: "in_progress" });
      assert.equal(u.status, "in_progress");
      assert.equal(u.deadline, "2026-01-10");
      await assert.rejects(() => validateTask({ title: "x", campaign_id: "C99" }));
      await assert.rejects(() => validateTask({ title: "", owner: "a" }));
    } finally { await deleteTask(t.id); }
  });

  console.log("Copilot guard-rails");
  await test("propose_task creates a DRAFT only (nothing written until confirm)", async () => {
    const [before] = await sql`select count(*)::int n from tasks`;
    const ctx: ToolCtx = { asOf: "2025-04-20", drafts: [] };
    const r = (await runTool("propose_task", { title: "Pilot 10 clubs", owner: "Meera Iyer", deadline: "2026-01-15", campaign_id: "P01" }, ctx)) as { status: string };
    assert.equal(r.status, "DRAFT_SHOWN_TO_USER_NOT_SAVED");
    assert.equal(ctx.drafts.length, 1);
    const [after] = await sql`select count(*)::int n from tasks`;
    assert.equal(after.n, before.n);
    const bad = (await runTool("propose_campaign_update", { action: "update", campaign_id: "C99", changes: { budget_inr: 1 } }, ctx)) as { error?: string };
    assert.ok(bad.error);
  });
  await test("query_sql rejects writes, multi-statements, catalog/raw access; enforces row cap", async () => {
    for (const q of ["delete from tasks", "select 1; drop table tasks", "update tasks set title='x'", "select * from pg_catalog.pg_tables",
      "select * from raw_people", "select * from meta", "with x as (delete from tasks returning *) select * from x", "select pg_sleep(5)"]) {
      await assert.rejects(() => runReadOnlySql(q), q);
    }
    assert.throws(() => checkSqlText("select * from tasks -- comment"));
    const r = await runReadOnlySql("select person_id from people");
    assert.equal(r.row_count, 200); assert.equal(r.truncated, true);
    const ok = await runReadOnlySql("select count(*)::int n from v_external_visitors");
    assert.equal(ok.rows[0].n, 2050);
    const fn = await runReadOnlySql("select visitors from f_kpis('2025-04-20')");
    assert.equal(fn.rows[0].visitors, 2050);
    const s = await runReadOnlySql("select count(*)::int n from registration_history where status = 'deleted'");
    assert.equal(s.rows[0].n, 0);
  });
  await test("calculate tool is exact and safe", () => {
    assert.equal(calc("(2200-2050)/2200"), 150 / 2200);
    assert.equal(calc("274000 / 2050"), 274000 / 2050);
    assert.equal(calc("max(100, 200)"), 200);
    assert.equal(calc("round(93000/340, 1)"), 273.5);
    assert.equal(calc("2^3 + 10%"), 8.1);
    assert.throws(() => calc("process.exit()"));
    assert.throws(() => calc("1/0"));
  });

  await test("agent loop (mock LLM): tool calls run server-side, drafts returned, history kept, missing key handled", async () => {
    const saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const nokey = await runCopilot({ history: [], message: "what are the KPIs?", noBackup: true });
    assert.equal((nokey as { fallback?: boolean }).fallback, true); // no Gemini key, no backup: data-only answer
    if (saved) process.env.GEMINI_API_KEY = saved;
    const script = [
      { role: "model", parts: [{ functionCall: { name: "get_kpis", args: {} } }] },
      { role: "model", parts: [{ functionCall: { name: "propose_task", args: { title: "Send WhatsApp reminders", owner: "CRM owner", deadline: "2026-03-01" } } }] },
      { role: "model", parts: [{ text: "Visitors were 2,050. Please confirm the draft." }] },
    ];
    let i = 0;
    const seen: unknown[] = [];
    const client = { models: { generateContent: async (req: { contents: unknown[] }) => { seen.push(JSON.parse(JSON.stringify(req.contents))); return { candidates: [{ content: script[i++] as never }] }; } } };
    const r = await runCopilot({ history: [], message: "Why did we miss?", asOf: "2025-04-20", client });
    assert.equal(r.reply, "Visitors were 2,050. Please confirm the draft.");
    assert.equal(r.drafts.length, 1);
    assert.deepEqual(r.trace.map((t) => t.tool), ["get_kpis", "propose_task"]);
    const second = seen[1] as { role: string; parts: { functionResponse?: { name: string; response: { result: { unique_external_visitors: number } } } }[] }[];
    const fr = second[second.length - 1].parts[0].functionResponse!;
    assert.equal(fr.name, "get_kpis");
    assert.equal(fr.response.result.unique_external_visitors, 2050);
    assert.equal(r.contents.length, 6); // user, model(fc), user(fr), model(fc), user(fr), model(text)
    i = 0;
    const script2 = [{ role: "model", parts: [{ text: "follow-up ok" }] }];
    const client2 = { models: { generateContent: async (req: { contents: unknown[] }) => { seen.push([...req.contents]); return { candidates: [{ content: script2[i++] as never }] }; } } };
    const r2 = await runCopilot({ history: r.contents, message: "and show-up?", client: client2 });
    assert.equal(r2.reply, "follow-up ok");
    assert.equal((seen[seen.length - 1] as unknown[]).length, 7);
  });

  await test("agent falls back to an available Flash model when the configured one is retired (404)", async () => {
    const calls: string[] = [];
    const client = {
      models: {
        generateContent: async (req: { model: string }) => {
          calls.push(req.model);
          if (req.model !== "gemini-9.9-flash") throw new Error('{"error":{"code":404,"message":"This model is no longer available"}}');
          return { candidates: [{ content: { role: "model", parts: [{ text: "ok" }] } }] };
        },
        list: async () => (async function* () { yield { name: "models/gemini-9.9-flash-lite", supportedActions: ["generateContent"] }; yield { name: "models/gemini-9.9-flash", supportedActions: ["generateContent"] }; yield { name: "models/text-embedding", supportedActions: ["embedContent"] }; })(),
      },
    };
    for (const k of ["__flashList", "__available", "__dead", "__geminiModel"]) delete (globalThis as Record<string, unknown>)[k];
    const r = await runCopilot({ history: [], message: "hi", client: client as never });
    assert.equal(r.reply, "ok");
    assert.equal(calls[calls.length - 1], "gemini-9.9-flash");
    for (const k of ["__flashList", "__available", "__dead", "__geminiModel"]) delete (globalThis as Record<string, unknown>)[k];
    // overloaded (503) model: retried once, then the next Flash model is used
    const calls2: string[] = [];
    const busyClient = {
      models: {
        generateContent: async (req: { model: string }) => {
          calls2.push(req.model);
          if (req.model === "gemini-9.9-flash") throw new Error('{"error":{"code":503,"message":"high demand","status":"UNAVAILABLE"}}');
          return { candidates: [{ content: { role: "model", parts: [{ text: "ok2" }] } }] };
        },
        list: client.models.list,
      },
    };
    process.env.GEMINI_MODEL = "gemini-9.9-flash";
    const r2 = await runCopilot({ history: [], message: "hi", client: busyClient as never });
    delete process.env.GEMINI_MODEL;
    assert.equal(r2.reply, "ok2");
    assert.deepEqual(calls2.slice(0, 2), ["gemini-9.9-flash", "gemini-9.9-flash"]);
    assert.notEqual(calls2[calls2.length - 1], "gemini-9.9-flash");
    for (const k of ["__flashList", "__available", "__dead", "__geminiModel"]) delete (globalThis as Record<string, unknown>)[k];
    for (const k of ["__flashList", "__available", "__dead", "__geminiModel"]) delete (globalThis as Record<string, unknown>)[k];
    // everything busy: friendly, retryable message (never raw JSON)
    const allBusy = { models: { generateContent: async () => { throw new Error('{"error":{"code":503,"message":"high demand","status":"UNAVAILABLE"}}'); }, list: async () => (async function* () { yield { name: "models/gemini-9.9-flash", supportedActions: ["generateContent"] }; })() } };
    process.env.GEMINI_MODEL = "gemini-9.9-flash";
    const r3 = (await runCopilot({ history: [], message: "hi", client: allBusy as never })) as { error?: string; reply: string; retryable?: boolean };
    delete process.env.GEMINI_MODEL;
    assert.equal((r3 as { fallback?: boolean }).fallback, true);
    assert.equal(r3.error, undefined);
    assert.ok(!r3.reply.includes("{"), r3.reply);
    for (const k of ["__flashList", "__available", "__dead", "__geminiModel"]) delete (globalThis as Record<string, unknown>)[k];
    // quota (429): no retry on the same model, straight to the next; quota message is accurate
    const qcalls: string[] = [];
    const quota = { models: { generateContent: async (req: { model: string }) => { qcalls.push(req.model); throw new Error('{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED"}}'); }, list: async () => (async function* () { yield { name: "models/gemini-3.5-flash-lite" }; yield { name: "models/gemini-2.5-flash" }; })() } };
    const r4 = (await runCopilot({ history: [], message: "hi", client: quota as never })) as { error?: string; reply: string; fallback?: boolean };
    assert.deepEqual(qcalls, ["gemini-3.5-flash-lite", "gemini-2.5-flash"]);
    assert.equal(r4.fallback, true);
    assert.match(r4.reply, /Questions I can answer/);
    for (const k of ["__flashList", "__available", "__dead", "__geminiModel"]) delete (globalThis as Record<string, unknown>)[k];
  });

  await test("deterministic fallback answers from the data with no LLM; unknown questions get the supported list", async () => {
    const { deterministicAnswer } = await import("../src/lib/copilot/router");
    const k = await deterministicAnswer("KPIs", "2025-04-20");
    assert.equal(k.intent, "kpis"); assert.match(k.reply, /2,050/); assert.match(k.reply, /₹2,74,000/);
    const c = await deterministicAnswer("compare campaigns", "2025-04-20");
    assert.equal(c.intent, "campaigns"); assert.match(c.reply, /Student Referrals.*₹69/);
    const f = await deterministicAnswer("show me the funnel", "2025-04-20");
    assert.equal(f.intent, "funnel"); assert.match(f.reply, /identified 3,500/); assert.match(f.reply, /registered 2,800/);
    const v = await deterministicAnswer("how many visitors came on both days?", "2025-04-20");
    assert.equal(v.intent, "visitors"); assert.match(v.reply, /725/);
    const u = await deterministicAnswer("why did the Paid Social audience dislike the ads?", "2025-04-20");
    assert.equal(u.intent, "unknown"); assert.match(u.reply, /Questions I can answer right now/);
    const w = await deterministicAnswer("create a task for Meera", "2025-04-20");
    assert.equal(w.intent, "write");
  });

  await test("all Gemini models over quota: one call per model (no retries), banner-ready fallback answer", async () => {
    for (const k of ["__flashList", "__available", "__dead", "__geminiModel"]) delete (globalThis as Record<string, unknown>)[k];
    const calls: string[] = [];
    const quotaAll = { models: { generateContent: async (req: { model: string }) => { calls.push(req.model); throw new Error('{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED"}}'); }, list: async () => (async function* () {})() } };
    const r = (await runCopilot({ history: [], message: "What are the KPIs?", asOf: "2025-04-20", client: quotaAll as never })) as { fallback?: boolean; reply: string; error?: string };
    assert.equal(new Set(calls).size, calls.length, "a model was retried on quota");
    assert.equal(r.fallback, true);
    assert.equal(r.error, undefined);
    assert.match(r.reply, /2,050/);
    for (const k of ["__flashList", "__available", "__dead", "__geminiModel"]) delete (globalThis as Record<string, unknown>)[k];
  });

  console.log("2026 model & rules");
  await test("model reproduces SPEC: base ≈ 2,993, stretch ≈ 3,900 (₹3L)", () => {
    const b = projectOutcome({ scenario: "base" });
    const s = projectOutcome({ scenario: "stretch" });
    assert.equal(Math.round(b.total), 2993);
    assert.equal(Math.round(s.total), 3900);
    assert.equal(Math.round(b.reallocation_mix + b.walkins), 2644);
    assert.equal(Math.round(b.showup_lift), 196);
    assert.equal(b.total_allocated, 300000);
    assert.equal(Math.round(b.cost_per_attendee), 100);
    assert.equal(Math.round(s.cost_per_attendee), 77);
  });
  await test("project_outcome tool uses the live baseline (equals SPEC on original data)", async () => {
    const r = (await runTool("project_outcome", { scenario: "base" }, { asOf: "2025-04-20", drafts: [] })) as { total: number; baseline_source: string };
    assert.equal(r.total, 2993);
    assert.match(r.baseline_source, /live/);
    const moved = (await runTool("project_outcome", { scenario: "base", allocation: [{ bucket: "Paid Social", amount_inr: 93000 }, { bucket: "College Partnerships", amount_inr: 22000 }] }, { asOf: "2025-04-20", drafts: [] })) as { total: number; total_allocated: number };
    assert.equal(moved.total_allocated, 300000);
    assert.ok(moved.total < 2993);
  });
  await test("bet rules follow SPEC thresholds", () => {
    assert.equal(evaluateBet("clubs", { signed_clubs: 10, club_regs: 90, spend: 5000, attendees: 70 }).verdict, "scale");
    assert.equal(evaluateBet("clubs", { signed_clubs: 10, club_regs: 20, waves: 2 }).verdict, "stop");
    assert.equal(evaluateBet("showup", { treatment_showup_pct: 84, control_showup_pct: 77, deposit_reg_drop_pct: 5 }).verdict, "scale");
    assert.equal(evaluateBet("showup", { treatment_showup_pct: 80, control_showup_pct: 77, deposit_reg_drop_pct: 5 }).verdict, "change");
    assert.equal(evaluateBet("showup", { treatment_showup_pct: 84, control_showup_pct: 77, deposit_reg_drop_pct: 25 }).verdict, "stop");
    assert.equal(evaluateBet("referral", { referrers: 100, referral_regs: 45 }).verdict, "scale");
    assert.equal(evaluateBet("referral", { referrers: 100, referral_regs: 10 }).verdict, "stop");
    assert.equal(evaluateBet("sponsor", { sponsors: 3, code_regs: 150, spend: 5000 }).verdict, "scale");
    assert.equal(evaluateBet("sponsor", { sponsors: 3, code_regs: 30, posts: 2 }).verdict, "stop");
    assert.equal(evaluateBet("ambassadors", { median_checkins: 4, top_quartile_checkins: 9 }).verdict, "scale");
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await sql.end();
  process.exit(failed.length ? 1 : 0);
}
main().catch(async (e) => { console.error(e); process.exit(1); });
