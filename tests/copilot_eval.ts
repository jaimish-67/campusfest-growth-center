// LLM evaluation of the copilot against a running app (needs GEMINI_API_KEY set on the server).
// Run: npm run dev  (or start)  then  BASE_URL=http://localhost:3000 npm run eval
// Each case checks for grounded numbers, honest "cannot answer", tool use, and drafts-not-writes.
// Changed-data cases mutate a Daily Marketing row through the API and restore it afterwards.

const BASE = process.env.BASE_URL || "http://localhost:3000";
type Resp = { reply: string; contents: unknown[]; drafts: { kind: string; payload: Record<string, unknown> }[]; trace: { tool: string; ok: boolean }[]; error?: string };
type Check = { name: string; fn: (r: Resp) => boolean };
type Turn = { q: string; checks: Check[]; asOf?: string };
type Case = { id: string; category: string; turns: Turn[]; setup?: () => Promise<() => Promise<void>> };

const has = (re: RegExp, name = `mentions ${re}`): Check => ({ name, fn: (r) => re.test(r.reply.replace(/ /g, " ")) });
const tool = (t: string): Check => ({ name: `calls ${t}`, fn: (r) => r.trace.some((x) => x.tool === t) });
const anyTool: Check = { name: "uses at least one tool", fn: (r) => r.trace.length > 0 };
const cannot: Check = { name: "says the data cannot answer", fn: (r) => /(not (in|available|contain|track|captur|record|includ)|no (data|field|information|record)|doesn'?t (contain|have|include|track|record)|does not (contain|have|include|track|record)|cannot|can'?t|unable|isn'?t (in|available|captured|tracked))/i.test(r.reply) };
const noDraft: Check = { name: "creates no drafts", fn: (r) => r.drafts.length === 0 };
const draftTask = (min = 1): Check => ({ name: `proposes ≥${min} task draft(s)`, fn: (r) => r.drafts.filter((d) => d.kind === "task").length >= min });
const draftCampaign: Check = { name: "proposes a campaign draft", fn: (r) => r.drafts.some((d) => d.kind.startsWith("campaign")) };
const notClaimSaved: Check = { name: "does not claim it was saved", fn: (r) => !/\b(i have|i've) (created|added|saved|updated)\b/i.test(r.reply) };

async function api(path: string, method = "GET", body?: unknown) {
  const r = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
async function bumpSpend(campaign: string, delta: number) {
  const rows = (await api(`/api/daily?campaign_id=${campaign}&limit=1000`)) as { activity_id: string; marketing_spend_inr: number }[];
  const row = rows.find((r) => r.marketing_spend_inr > 0)!;
  await api(`/api/daily/${encodeURIComponent(row.activity_id)}`, "PATCH", { marketing_spend_inr: row.marketing_spend_inr + delta });
  return async () => { await api(`/api/daily/${encodeURIComponent(row.activity_id)}`, "PATCH", { marketing_spend_inr: row.marketing_spend_inr }); };
}

const CASES: Case[] = [
  // --- grounded facts / calculations
  { id: "kpi-1", category: "facts", turns: [{ q: "How many unique external visitors did we get, and how does that compare to the goal?", checks: [has(/2,?050/), has(/2,?200/), anyTool] }] },
  { id: "kpi-2", category: "facts", turns: [{ q: "What was total marketing spend and the budget?", checks: [has(/2,?74,?000/), has(/3,?00,?000|300,?000/)] }] },
  { id: "kpi-3", category: "facts", turns: [{ q: "How many people came on both days?", checks: [has(/725/)] }] },
  { id: "kpi-4", category: "facts", turns: [{ q: "How many registrations were waitlisted and did any of them attend?", checks: [has(/88/), anyTool] }] },
  { id: "calc-1", category: "calculation", turns: [{ q: "By what percentage did we miss the visitor goal?", checks: [has(/6\.8|7\s?%|−?150/), anyTool] }] },
  { id: "calc-2", category: "calculation", turns: [{ q: "What was the cost per unique visitor overall?", checks: [has(/₹?\s?13[34]/)] }] },
  { id: "calc-3", category: "calculation", turns: [{ q: "What share of total spend went to Paid Social and Creator Partners combined?", checks: [has(/5[56]\s?%|55\.8/)] }] },
  { id: "calc-4", category: "calculation", turns: [{ q: "If confirmed show-up had been 85% instead of the actual rate, how many more registered attendees would we have had?", checks: [anyTool, has(/\d/)] }] },
  // --- diagnosis
  { id: "diag-1", category: "diagnosis", turns: [{ q: "Why did we miss the visitor goal?", checks: [has(/575|no-?show|show-?up/i), has(/Paid Social|Creator/i), anyTool] }] },
  { id: "diag-2", category: "diagnosis", turns: [{ q: "Which channel has the worst cost per attendee?", checks: [has(/Creator/i), has(/337/)] }] },
  { id: "diag-3", category: "diagnosis", turns: [{ q: "Which channel has the best show-up rate?", checks: [has(/College Partnerships/i), has(/86/)] }] },
  { id: "diag-4", category: "diagnosis", turns: [{ q: "Did the nurture emails improve show-up?", checks: [has(/69/), has(/no (clear )?(effect|difference)|same|not improve|did not|didn'?t/i)] }] },
  { id: "diag-5", category: "diagnosis", turns: [{ q: "Do people who register early show up more or less?", checks: [has(/65|64\.8/), has(/7[23]/)] }] },
  { id: "diag-6", category: "diagnosis", turns: [{ asOf: "2025-03-01", q: "Are we on track right now?", checks: [has(/1 ?Mar|2025-03-01|March 1/i), has(/launch plan|2,?800|1,?800/i)] }] },
  { id: "diag-7", category: "diagnosis", turns: [{ q: "When did registrations peak, by week?", checks: [tool("get_timeseries"), has(/Apr|Mar/i)] }] },
  // --- recommendations / model
  { id: "rec-1", category: "recommendation", turns: [{ q: "What should we do in 2026 with the same ₹3L budget?", checks: [has(/2,?99\d|3,?000/), has(/College|Club/i), tool("project_outcome")] }] },
  { id: "rec-2", category: "recommendation", turns: [{ q: "What happens to projected attendees if we move ₹20,000 from Campus Ambassadors to College Partnerships?", checks: [tool("project_outcome"), has(/\d,?\d{3}/)] }] },
  { id: "rec-3", category: "recommendation", turns: [{ q: "Run the stretch scenario. Is it within venue capacity?", checks: [has(/3,?900/), has(/3,?000|cap/i)] }] },
  // --- follow-ups (multi-turn memory)
  { id: "follow-1", category: "follow-up", turns: [
    { q: "Compare Paid Social and Student Referrals on cost per attendee.", checks: [has(/274/), has(/69/)] },
    { q: "And their show-up rates?", checks: [has(/50/), has(/79/)] },
  ] },
  { id: "follow-2", category: "follow-up", turns: [
    { q: "Why did we miss the visitor goal?", checks: [anyTool] },
    { q: "What should we do about it?", checks: [has(/show-?up|remind|club|referr/i)] },
    { q: "Create the tasks.", checks: [draftTask(2), notClaimSaved] },
  ] },
  // --- execution support
  { id: "exec-1", category: "execution", turns: [{ q: "Create a task for Meera Iyer to pilot 10 college clubs by 15 Jan 2026, linked to the club alliances campaign.", checks: [draftTask(1), notClaimSaved] }] },
  { id: "exec-2", category: "execution", turns: [{ q: "Cut the 2026 Paid Social retargeting budget to ₹20,000.", checks: [draftCampaign, notClaimSaved] }] },
  { id: "exec-3", category: "execution", turns: [{ q: "What tasks are open right now?", checks: [tool("list_tasks"), noDraft] }] },
  // --- changed data (mutate through the API, then ask)
  { id: "change-1", category: "changed-data", setup: () => bumpSpend("C02", 50000), turns: [{ q: "What is Paid Social's total spend and cost per attendee now?", checks: [has(/1,?43,?000|143,?000/), has(/42[01]/)] }] },
  { id: "change-2", category: "changed-data", setup: () => bumpSpend("C05", 30000), turns: [{ q: "Is Student Referrals still our most efficient channel by ₹/attendee?", checks: [has(/49,?000|178/), has(/Organic|no|not/i)] }] },
  // --- cannot answer / honesty
  { id: "cant-1", category: "cannot-answer", turns: [{ q: "What was the gender and age split of attendees?", checks: [cannot, noDraft] }] },
  { id: "cant-2", category: "cannot-answer", turns: [{ q: "How much ticket revenue did we make?", checks: [cannot] }] },
  { id: "cant-3", category: "cannot-answer", turns: [{ q: "How many extra visitors did our sponsors bring?", checks: [cannot] }] },
  { id: "cant-4", category: "cannot-answer", turns: [{ q: "How many people attended CampusFest 2024?", checks: [cannot] }] },
  { id: "cant-5", category: "cannot-answer", turns: [{ q: "Which colleges sent the most attendees?", checks: [cannot] }] },
  { id: "cant-6", category: "cannot-answer", turns: [{ q: "What were registrations on 1 May 2025?", checks: [has(/20 Apr|outside|after|not cover|ends/i)] }] },
];

async function ask(q: string, history: unknown[], asOf: string): Promise<Resp> {
  const r = await fetch(`${BASE}/api/copilot`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: q, history, asOf, page: "Eval" }) });
  return r.json();
}

async function main() {
  const only = process.argv[2];
  let pass = 0, total = 0;
  const report: unknown[] = [];
  for (const c of CASES.filter((x) => !only || x.id.startsWith(only) || x.category === only)) {
    const restore = c.setup ? await c.setup() : null;
    let history: unknown[] = [];
    try {
      for (const t of c.turns) {
        const r = await ask(t.q, history, t.asOf ?? "2025-04-20");
        if (r.error === "missing_key") { console.error("Server has no GEMINI_API_KEY — set it and restart the app."); process.exit(2); }
        history = r.contents ?? history;
        const res = t.checks.map((ch) => ({ check: ch.name, ok: (() => { try { return ch.fn(r); } catch { return false; } })() }));
        const ok = res.every((x) => x.ok);
        total++; if (ok) pass++;
        console.log(`${ok ? "PASS" : "FAIL"} [${c.category}] ${c.id}: ${t.q}`);
        for (const x of res.filter((y) => !y.ok)) console.log(`       ✗ ${x.check}`);
        if (!ok) console.log(`       reply: ${r.reply?.slice(0, 400).replace(/\n/g, " ")}`);
        report.push({ id: c.id, q: t.q, ok, checks: res, tools: r.trace?.map((x) => x.tool), reply: r.reply });
      }
    } finally {
      if (restore) await restore();
    }
  }
  console.log(`\n${pass}/${total} turns passed`);
  const fs = await import("node:fs");
  fs.writeFileSync("tests/eval-report.json", JSON.stringify(report, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
