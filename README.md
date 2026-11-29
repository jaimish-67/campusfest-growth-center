# CampusFest Growth Center

A working growth product for the RISA Labs Growth APM case, **Track A: attendee growth for a college fest**.
It replays the real (fictional) CampusFest 2025 data so you can see the campaign mid-flight, diagnoses each channel, models a 2026 plan for Chennai on the same ₹3,00,000 budget, tracks campaigns and tasks, and includes a Gemini copilot that answers from the live database and drafts actions for you to confirm.

> **Strategy, research, assumptions and calculations:** [docs/STRATEGY.md](docs/STRATEGY.md) (with `docs/audit.py`, which recomputes every 2025 number from the xlsx, and `docs/model_runs.py`, which reproduces the 2026 model runs). This README covers the product and setup.

Stack: Next.js 16 (App Router, TypeScript) · Tailwind 4 · Recharts · Postgres (Neon in production, via `postgres.js`) · Google Gemini (`@google/genai`) with function calling.

---

## 1. Screens

| Screen | Job | What's there |
|---|---|---|
| **Overview** (Measure) | Are we on track? | Global **as-of date slider** (15 Jan to 20 Apr 2025, with shortcuts for "targets revised", "event eve" and "final"). KPI tiles vs the target version in force on that date. Funnel (identified → registered → confirmed → attended). Spend vs budget with a linear pacing line. Cumulative registrations vs goal. A projected outcome (run-rate projection before the event, measured actual after it). |
| **Campaigns** (Diagnose) | Which channels bring people who actually show up? | Per-channel table: stage conversions, ₹/reg, ₹/attendee, show-up, spend share vs attendee share, weekly sparkline, an **auto bottleneck stage** and **over/under-performer flags vs the median**. A ₹/attendee chart, a weekly trend per campaign, and **"+ Task"** on every row: a task form pre-filled with the evidence (insight → action). |
| **2026 Planner** (Decide) | Where should the ₹3L go? | Sliders for 7 channels and 3 levers. Projected visitors under the model below, with a base/stretch toggle. Bridge chart from 2025 to 2026. Peak day vs venue cap. Marginal ₹ per extra attendee for each channel, with a **scale/change/stop flag**. **Save as 2026 plan** writes the budgets to campaigns P01–P10. A **bet tracker**: enter leading indicators at each gate and get Scale/Change/Stop from the SPEC thresholds (saved to the DB). |
| **Execute** (Act) | Run the plan | Task board (create, edit, move, delete; owner, deadline, status, linked campaign, source = manual/copilot). Campaign CRUD (budget, owner, status, dates). A **Daily Marketing data editor** (spend, registration starts, sessions, clicks, impressions; add and delete rows). An audit trail and **Reset to original data**. |
| **Copilot** (side panel on every page) | Ask, diagnose, act | Gemini with tools. It cites numbers and the as-of date and labels evidence vs assumptions. It says when the data can't answer. Tasks and campaign changes appear as **Confirm/Cancel cards** and are written only on Confirm. The conversation is kept for follow-up questions. |

Every edit is written to Postgres, and every screen and the copilot read from the same SQL functions, so a change shows up everywhere immediately.

---

## 2. Data model

* `raw_*` tables: the 11 workbook sheets loaded **as-is**, duplicates included. They are never modified.
* Working tables (`campaigns`, `daily_marketing`, `people`, `interactions`, `registrations`, `registration_history`, `checkins`, `targets`, `event`): de-duplicated copies on the stable IDs (`activity_id`, `history_id`, `event_id`, and so on), as the Read me requires. The app reads and writes these.
* App tables: `tasks`, `bet_tracking`, `change_log`, `meta`.
* 2026 plan campaigns P01–P10 are seeded from the SPEC allocation (status `planned`) and labelled as plan, not data.
* **Reset to original data** (`POST /api/admin/reset`) rebuilds the working tables from `raw_*`.

The source workbook is copied to `data/Attendee Dataset.xlsx` (the original upload is untouched) and converted to `src/data/seed.json` by `scripts/xlsx_to_json.py`.

---

## 3. Metric dictionary (implemented in SQL: `src/lib/schema.ts`)

All metrics take an **as-of date d**, meaning the end of day d in Asia/Kolkata (`cf_cutoff(d) = (d+1)::timestamp AT TIME ZONE 'Asia/Kolkata'`). A record counts only if its timestamp is before the cutoff, so no later outcome leaks into an earlier snapshot.

| Metric | Definition | 2025 final |
|---|---|---|
| External person | `people.person_type = 'external'` (excludes 40 internal, 10 staff, 10 test) | 3,625 |
| **Unique external visitors** (north-star) | `COUNT(DISTINCT person_id)` in check-ins with `result='admitted'` and `verification='verified'`, external person (`f_visitors`) | **2,050** = 1,925 registered + 125 walk-ins |
| Identified people | external, `first_touch_source='campaign'`, `first_seen_at` ≤ d | 3,500 |
| Registrations | registrations of external people with `registered_at` ≤ d | 2,800 (2,840 incl. non-external) |
| Status as of d | latest `registration_history` row per registration with `effective_at` ≤ d (`f_registration_status`) | confirmed 2,500 · cancelled 183 · waitlisted 88 · interested 29 |
| Show-up rate | registrations with ≥1 admitted+verified check-in ÷ registrations (by registration campaign) | 69% overall; confirmed 77% |
| ₹/registration, ₹/attendee | Daily Marketing spend (activity_date ≤ d) ÷ registrations or ÷ attending registrants (per campaign); overall ÷ unique visitors | ₹98 / ₹134 |
| Targets | the `targets` row with the latest `effective_at` ≤ d (launch plan before 15 Mar 2025, revised after) | revised: 3,600 · 3,200 · 2,200 · ₹3,00,000 |
| Attribution | identified → `people.first_campaign_id`; registrations and attendance → registration `campaign_id`; walk-ins have no campaign | |

SQL functions: `f_kpis(d)`, `f_campaign_metrics(d)`, `f_daily(d)`, `f_registration_status(d)`, `f_visitors(d)`, `f_targets(d)`. Views: `v_registration_facts`, `v_external_visitors`, `v_external_people`.

### Verified 2025 baseline (from the app's SQL; matches SPEC)

| Channel | Spend ₹ | Identified | Regs | Attended | Show-up | ₹/reg | ₹/attendee |
|---|---|---|---|---|---|---|---|
| Student Referrals | 19,000 | 410 | 350 | 275 | 79% | 54 | 69 |
| Organic Search | 14,000 | 290 | 250 | 195 | 78% | 56 | 72 |
| College Partnerships | 31,000 | 500 | 450 | 385 | 86% | 69 | 81 |
| Community Groups | 16,000 | 250 | 200 | 165 | 83% | 80 | 97 |
| Campus Ambassadors | 42,000 | 600 | 520 | 390 | 75% | 81 | 108 |
| Paid Social | 93,000 | 960 | 680 | 340 | 50% | 137 | 274 |
| Creator Partners | 59,000 | 490 | 350 | 175 | 50% | 169 | 337 |
| **Total** | **2,74,000** | **3,500** | **2,800** | **1,925 (+125 walk-ins = 2,050)** | 69% | 98 | 134 |

Other findings from the data (●): 725 visitors (35%) came on both days. Registered people were 2,800 (external) vs the 3,200 goal (−12.5%); the 2,840 registration rows include 40 internal. 575 confirmed registrants didn't show. Nurture email clickers and non-clickers both showed up at 69%; people who asked a question showed up at 79%. Registrants who signed up more than 30 days ahead showed up 65% of the time vs 73% for later ones. All 88 waitlisted registrants failed to attend. Registrations peaked in the 3 weeks starting 17 Mar (324 / 354 / 346 external registrations per Monday-start week; 331 / 356 / 346 counting all registrations) and dropped to 170 in the final week before the fest. Paid Social and Creators took 56% of spend but produced 27% of registered attendees.

---

## 4. Assumptions (● sourced from the dataset · ◆ external source · ○ assumption)

* ● All 2025 numbers above come from the dataset.
* ○ **Mid-flight projection** (Overview, before the event): trailing 14-day registration run-rate × days left until 11 Apr, × 0.69 attendees per registration (the 2025 final rate, used as an assumption), + 125 walk-ins. After 13 Apr the measured actual is shown.
* ○ Linear spend pacing from 15 Jan to 13 Apr against the budget in force.
* ○ 2026 response curve and levers (next section). The venue cap of 3,000 admits/day is assumed. ● Peak day ≈ 0.70 × unique visitors: the busiest 2025 day (12 Apr) had 1,430 of 2,050, and 35% of visitors (725 / 2,050) came both days.
* ○ Copilot drafts default to owners named in the data (Meera Iyer, Arjun Verma, Nisha Rao, Dev Malhotra) or the role named in the plan.
* ◆ Chennai: about 460 colleges (CollegeDekho shows 459). Saarang (IIT Madras) reported 80,000+ expected footfall (PIB, Jan 2026).

---

## 5. 2026 model and calculations (`src/lib/model.ts`, a port of `model.py`)

`attendees_2026(channel) = attendees_2025 × (spend_2026 / spend_2025)^e`, with e = 0.8 (base) or 1.0 (stretch) for partner-led channels and e = 0.7 for Paid Social and Creators. The 2025 baseline per channel is read **live from the database**, so editing 2025 spend changes the model.

* Show-up rescue: mix × (lift_pp / 77). Lift is 6pp (base) or 10pp (stretch) at ₹20k, scaled down linearly if less is allocated.
* Waitlist recovery: +60 (base) or +70 (stretch).
* Sponsor codes: sponsors × regs per sponsor × 77%, i.e. 3 × 40 (base) or 8 × 60 (stretch) at ₹5k, scaled down linearly if less.
* Reserve: not counted in base; reinvested at ₹90/attendee in stretch.
* **Base: 2,050 → reallocation 2,644 → +196 show-up → +60 waitlist → +92 sponsor = 2,993 (₹100/attendee).**
* **Stretch: reallocation 2,979 → +371 → +70 → +370 → +111 reserve = 3,900 (₹77/attendee), peak day ≈ 2,720 < 3,000 cap (base ≈ 2,088).**
* Marginal ₹ per extra attendee = spend / (e × attendees). Channel flag: **Scale** if marginal ≤ ₹130 (each extra rupee beats 2025's blended ₹134/visitor) and 2025 show-up ≥ 75%; **Stop** if marginal > ₹250 (2.5× the ₹100 base target); otherwise **Change**. At the default base allocation: College Partnerships ₹123, Referrals ₹103, Community ₹127 and Organic ₹91 → Scale; Ambassadors ₹142 → Change (switch to pay-per-check-in); Paid Social ₹278 and Creators ₹319 → Stop broad spend (retargeting / one test only).
* Bet thresholds (Planner bet tracker and the copilot's `get_bet_status`): Club Alliances scale at ≥8 regs/club and ≤₹100/attendee, stop below 3 after 2 waves. Show-up Rescue scale at ≥+5pp with reg drop <10%, stop below +2pp or reg drop >20%. Referral scale at ≥0.4 regs/referrer, stop below 0.15. Ambassadors: recruit more if top quartile ≥2× median; drop the bottom quartile if below 25% of median for 2 weeks. Sponsor scale at ≥40 regs/sponsor and ≤₹120 effective, stop below 15 after 2 posts.

## 6. Prioritisation framework: ICE

Bets are ranked by **ICE = Impact × Confidence × Ease** (each 1–10). Impact = incremental attendees in the base model; Confidence = strength of 2025 evidence; Ease = cost, time to impact and execution load. The Planner's bet tracker and the copilot's `get_bet_status` use this order.

| # | Bet | I×C×E | ICE | +Attendees (base) | Budget |
|---|---|---|---|---|---|
| 1 | **College Club Alliances** (86% show-up, ₹81/attendee ●) | 10×9×6 | **540** | +478 | ₹85k |
| 2 | **Referral Loop "Bring-3"** (₹69/attendee, 79% show-up ●) | 6×8×8 | **384** | +273 | ₹45k |
| 3 | **Show-up Rescue**: WhatsApp T-7/T-1, QR pass, ₹99 deposit A/B (575 confirmed no-shows ●; lift size ○) | 4×6×9 | **216** | +196 | ₹20k |
| 4 | **Ambassadors paid per verified check-in** (75% show-up ●) | 2×7×7 | **98** | +94 | ₹55k |
| 5 | **Sponsor co-promotion** with unique codes (no 2025 proof of lift ○) | 2×3×9 | **54** | +92 | ₹5k |

Cuts: Paid Social → about ₹30k of retargeting only; Creators → one ₹15k tracked test; no more nurture email; no celebrity influencer. Decision gates: week 3, week 6, and T-3 weeks. Full reasoning: [docs/STRATEGY.md](docs/STRATEGY.md) §5.

---

## 7. Copilot

* **Model:** a server-side function-calling loop in `src/lib/copilot/agent.ts` (up to 8 tool rounds, about a 55s budget per question). It walks a **model chain** of Flash-Lite first (separate, larger free quotas), then Flash: `GEMINI_MODEL` (if set) → 3.5-flash-lite → 3.1-flash-lite → 2.5-flash-lite → 2.5-flash → 3.5/3.6/3.7/3.8-flash. The chain is filtered to what `models.list` says the key can use.
  * 503/500/504: 2 retries (1s, then 2s), then the next model.
  * 429 quota: skip immediately and mark that model dead for 10 minutes.
  * 404 (retired model): skip.
  * The working model is cached for 10 minutes.
  * **Deterministic fallback (no LLM):** when every Gemini model fails (quota, busy, or any error), `src/lib/copilot/router.ts` answers by keyword routing straight from the metric functions (KPIs, visitors, targets, funnel, campaigns, trend, tasks, bets). Each answer cites its source and the as-of date. The panel shows the banner "AI model unavailable right now. Answered directly from the data." Unrecognised questions get the list of supported questions instead of a guess. Write requests get a pointer to the Execute page.
  * `GET /api/copilot/diag` pings every available Flash model and reports status per model. It spends one request per model.
* **Tools:** `get_kpis`, `get_funnel`, `compare_campaigns`, `get_timeseries`, `project_outcome`, `list_tasks`, `list_campaigns`, `get_bet_status`, `query_sql`, `calculate`, `propose_task`, `propose_campaign_update`.
* **`query_sql` safety:**
  * a single SELECT/WITH only
  * no comments or semicolons
  * keyword and function blocklist
  * every relation checked against a **whitelist via `EXPLAIN (FORMAT JSON)`**
  * runs in a **READ ONLY transaction** with an 8s statement timeout, wrapped in `LIMIT 200`
* **Arithmetic:** done only in tools. The SQL layer, the model, or the `calculate` tool (a safe expression parser, no `eval`).
* **Drafts:** `propose_*` tools validate the draft and return it. The UI renders Confirm/Cancel, and `POST /api/copilot/confirm` re-validates and writes it with `source='copilot'`. The confirmation is fed back into the conversation as a `[UI event]` note.
* **System prompt rules:** cite numbers and the as-of date; separate ● evidence from ○ assumptions; never invent data; say plainly when the data can't answer (demographics, revenue or ticket price, causal sponsor impact, dates outside 15 Jan to 20 Apr 2025, actual 2026 results); never claim something was saved before the user confirms.
* **History:** kept client-side (localStorage) and sent with each turn. Large earlier tool results are compacted.
* **Missing key:** if `GEMINI_API_KEY` is missing, the panel shows a clear message and the rest of the app works normally.

---

## 8. Setup

```bash
npm install
# .env.local
DATABASE_URL=postgres://user:pass@host:5432/db     # Neon connection string in production
GEMINI_API_KEY=...                                  # Google AI Studio key
GEMINI_MODEL=gemini-3.5-flash-lite                  # optional: model to try first
AI_GATEWAY_API_KEY=...                              # optional fallback outside Vercel (OIDC is automatic on Vercel)
AI_GATEWAY_MODELS=google/gemini-2.5-flash,openai/gpt-4.1-mini   # optional
npm run dev
```

* **Schema and seed are automatic.** The first request creates the schema and loads the dataset if the DB is empty. A Postgres advisory lock prevents concurrent seeding, and `GET /api/health` triggers it too. Manual options: `npm run seed`, or `npm run seed:reset` to rebuild the working tables and wipe tasks.
* **Vercel:** import the repo, add the Neon integration (which provides `DATABASE_URL`) and `GEMINI_API_KEY`, then deploy. `sslmode` and `channel_binding` URL params are handled.
* **Health:** `GET /api/health` returns `{db, seeded, gemini_key_present, model}` and never returns secrets.

## 9. Testing

* `npm test`: **19 deterministic checks** against the DB (set `TEST_DATABASE_URL` to use a separate DB). They cover:
  * the SPEC KPIs and per-channel table
  * as-of behaviour (no visitors before the event, the target switch on 15 Mar, monotonic cumulative metrics, daily series reconciling with KPIs, clamping of out-of-range dates)
  * dedup
  * diagnosis flags and the insight numbers
  * edit propagation (a spend edit changes KPIs, the channel table and the copilot tool output, then is reverted)
  * task validation
  * drafts not being written
  * `query_sql` rejections and the row cap
  * the `calculate` tool
  * the model reproducing 2,993 / 3,900
  * the bet rules
  * the agent loop with a mock LLM, including missing-key handling and multi-turn history
* `npm run eval`: **34 copilot turns** in 31 cases against a running app (`BASE_URL`, default `http://localhost:3000`). It needs `GEMINI_API_KEY` on the server. Categories: facts, calculations, diagnosis, recommendations, multi-turn follow-ups, execution (drafts only, no false "saved" claims), changed data (it edits spend through the API, asks, then restores), and cannot-answer. Results are written to `tests/eval-report.json`.

## 10. Known limitations

* 2026 is a simulation: no 2026 actuals exist, and the bet tracker needs numbers entered by hand.
* Anonymous daily counts (impressions, clicks, sessions, starts) are not people and can't be joined to identified records.
* Attribution is single-touch, as recorded. No multi-touch or incrementality modelling.
* Editing is supported for Daily Marketing, campaigns, tasks and bet indicators. Person-level tables are read-only in the UI (they can be reset). CSV re-upload is not implemented; use the row editor.
* There is no authentication: anyone with the URL can edit (use Reset to restore).
* Copilot quality depends on the LLM. The eval script measures it but cannot guarantee it.

## 11. Tools used

Next.js, React, Tailwind CSS, Recharts, postgres.js, Neon Postgres, Google Gemini API (`@google/genai`), tsx, Python/pandas (one-off xlsx → JSON conversion), Claude Code (build assistant).

## 12. Sources

* Dataset: *Attendee Dataset.xlsx* (RISA Labs assignment; fictional CampusFest 2025, records 15 Jan to 20 Apr 2025).
* ◆ CollegeDekho: about 460 colleges in Chennai ("Showing 459 Colleges in Chennai", checked 29 Nov 2026).
* ◆ PIB (Press Information Bureau), Jan 2026: Saarang 2026, IIT Madras, 80,000+ expected footfall.
