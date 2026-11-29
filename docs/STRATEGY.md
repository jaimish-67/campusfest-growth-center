# CampusFest 2026, Chennai: Attendee Growth Strategy (Track A)

> **Data check: where this file differs from SPEC v1.** I re-computed every 2025 number from the raw xlsx (`docs/audit.py`). Everything matches SPEC except the items below. This document uses the re-computed values.
>
> | # | SPEC v1 says | Re-computed from data | Effect |
> |---|---|---|---|
> | 1 | "~32% of visitors came both days → peak day ≈ 0.68 × unique" | 725 / 2,050 = **35.4%** came both days. Busiest day (12 Apr) had 1,430 unique visitors = **0.698 × unique** | Peak day is 2,088 at base and **2,721 at stretch** (SPEC: 2,035 / 2,652). Still under the 3,000/day cap, so the conclusion holds |
> | 2 | Goal miss: "registrations 2,840 vs 3,200" | The registration goal counts *distinct external people with a registration*, so the right figure is **2,800 vs 3,200 (−12.5%)**. The 2,840 includes 40 internal registrations | Wording only |
> | 3 | Weekly registrations 331 / 356 / 346, dip 252 / 188 | Those are **all** registrations, internal ones included. External only: 324 / 354 / 346, dip 249 / 174. The final week is 170 either way | Wording only. Both series are shown below |
> | 4 | "~465 colleges per CollegeDekho" | The live page reads **"Showing 459 Colleges in Chennai"** (checked 29 Nov 2026) | This file says ~460 (459) |
> | 5 | "Question-askers 79%" (vs 69%) | 79.4% for askers vs **68.0% for non-askers**. 68.8% is the overall average | Both comparisons are given |

Evidence tags used throughout: **●** sourced from the 2025 dataset · **◆** external source · **○** assumption or judgement.

---

## 1. Problem framing and north-star

**Goal (Track A):** get the largest possible number of people to actually attend a 2-day CampusFest in Chennai, using the same ₹3,00,000 marketing budget as the revised 2025 plan.

**North-star metric: unique external visitors.** This is `COUNT(DISTINCT person_id)` over Check-ins where `result = 'admitted'` and `People.person_type = 'external'`. 2025 value: **2,050 ●** (1,925 registered + 125 walk-ins).

**Why not scans or admits:**

| Candidate | 2025 value | What inflates it |
|---|---|---|
| Check-in scans | 3,390 ● | Includes 50 denied and 30 pending (unverified) scans |
| Admitted check-ins | 3,310 ● | Includes 495 same-day re-entries, a second row for each of the 725 people who came both days, and 40 admits of internal, staff and test people |
| **Unique external visitors** | **2,050 ●** | Nothing. One person counts once |

Reconciliation ●: 3,310 admits = 2,775 external person-days (2,050 + 725 second days) + 495 re-entries + 40 non-external.

Registrations and identified leads are useful *leading* indicators, but they are not the goal. In 2025, 875 of 2,800 external registrants did not attend ●.

## 2. City choice: Chennai

**Thesis: best of both worlds among Tier 1 cities.** Chennai is cheap enough to run a fest economically, yet it has the student density and brand presence of a top metro.

- **Dense student pool.** IIT Madras, Loyola College, Madras Christian College (MCC) and Madras Medical College are all in the city. CollegeDekho lists **459 colleges in Chennai ◆**. That is the addressable base for College Club Alliances, the #1 bet.
- **A city that already turns out for college fests.** IIT Madras's Saarang (52nd edition, 8–12 Jan 2026) expected **over 80,000 visitors ◆** (PIB, Jan 2026). Chennai also has a deep music, dance and theatre culture. The demand for a campus cultural fest is already proven here.
- **Sponsors.** Chennai has a strong IT, automotive, manufacturing and consumer-brand base ○ (qualitative). That supports Bet 5 (sponsor co-promotion) and the brand-presence side of the thesis.
- **Cost.** Venue, vendor and on-ground costs should be lower than in Mumbai or Bengaluru ○ (judgement, not costed). This matters because the budget is fixed at ₹3L.
- **Connectivity.** Strong rail, road and air links across South India ○ widen the catchment beyond the city.

| Tier 1 city (○ team judgement) | Execution cost | Student density | Brand presence |
|---|---|---|---|
| Mumbai | High | High | High |
| Bengaluru | High | High | High |
| Delhi NCR | High | High | High |
| **Chennai** | **Moderate** | **High** | **High** |

*Caveat:* the 2025 dataset is fictional and not tied to any city. Using its funnel rates for Chennai is assumption A1 (see §7).

## 3. 2025 data audit

Source: `Attendee Dataset.xlsx`. It describes the fictional CampusFest 2025 (12–13 Apr 2025), with records from 15 Jan to 20 Apr 2025. Every number here comes from `docs/audit.py`.

### 3.1 Metric dictionary

| Metric | Definition | 2025 |
|---|---|---|
| External person | `People.person_type = 'external'` | 3,625 (excludes internal 40, staff 10, test 10) |
| Identified people | External, `first_touch_source = 'campaign'` | 3,500 |
| Registrations | Registrations rows for external people | 2,800 (2,840 incl. 40 internal) |
| Final registration status | Latest Registration History row per `registration_id` as of the as-of date | confirmed 2,500 · cancelled 183 · waitlisted 88 · interested 29 |
| Registered attendees | External registrations with ≥1 admitted check-in on that `registration_id` | 1,925 |
| Walk-ins | External, `first_touch_source = 'walk_in'`, admitted | 125 |
| **Unique external visitors** | Distinct external `person_id` with ≥1 admitted check-in | **2,050** |
| Show-up rate | Registered attendees ÷ registrations (by registration campaign) | 68.8% overall. Confirmed 77.0%. Cancelled, waitlisted and interested 0% |
| ₹ per registration / attendee | Daily Marketing spend ÷ registrations / ÷ registered attendees | ₹98 / ₹142. ₹134 on all 2,050 visitors |
| Targets | The Targets row with the latest `effective_at` ≤ as-of date | Revised plan from 15 Mar 2025: identified 3,600 · regs 3,200 · visitors 2,200 · budget ₹3,00,000 |

**Funnel ●:** 3,500 identified → 2,800 registered (80%) → 2,500 confirmed (89%) → 1,925 attended (77% of confirmed) → + 125 walk-ins = **2,050**.

### 3.2 Data traps found

1. **Staff, test and internal people.** 60 non-external people. 40 of them registered (all internal) and 40 were admitted (20 internal, 10 staff, 10 test). Counting them inflates registrations to 2,840 and admits by 40.
2. **Re-entry scans.** 495 admitted scans are second or later entries by the same person on the same day, across 487 person-days. Together with both-day visits and non-external admits, counting rows instead of people overstates attendance by 61% (3,310 vs 2,050).
3. **Both-day visits.** 725 people came on both days. Per-day unique visitors were 1,430 (Sat) and 1,345 (Sun), and summing them double-counts.
4. **Walk-ins.** 125 visitors never registered. They have no `registration_id` and no campaign; 170 check-in rows are unattributed. Any channel-level show-up rate must exclude them, while the north-star must include them.
5. **Latest-status logic.** Registration History has 5,911 rows for 2,840 registrations, and statuses flip (for example interested → confirmed → cancelled → confirmed). Only the latest row counts. Counting every "confirmed" row gives 2,761 instead of 2,500.
6. **Target revision on 15 Mar.** The launch plan (visitors 1,800, regs 2,800, ₹2,40,000) was replaced by the revised plan (2,200 / 3,200 / ₹3,00,000). 2025 beat the launch goal (+14%) but missed the revised one (−6.8%). Which goal applies depends on the as-of date. Actual spend was ₹2,74,000, which is ₹26,000 under the revised budget. ₹1,89,575 of it was spent before 15 Mar.
7. **Waitlist leak.** 88 registrations ended as waitlisted (89 were waitlisted at some point), and none of them attended. That is lost demand, not lack of interest.

### 3.3 2025 baseline by channel (external) ●

| Channel | Spend ₹ | Identified | Regs | Attended | Show-up | ₹/reg | ₹/attendee |
|---|---:|---:|---:|---:|---:|---:|---:|
| Student Referrals | 19,000 | 410 | 350 | 275 | 79% | 54 | 69 |
| Organic Search | 14,000 | 290 | 250 | 195 | 78% | 56 | 72 |
| College Partnerships | 31,000 | 500 | 450 | 385 | 86% | 69 | 81 |
| Community Groups | 16,000 | 250 | 200 | 165 | 82% | 80 | 97 |
| Campus Ambassadors | 42,000 | 600 | 520 | 390 | 75% | 81 | 108 |
| Paid Social | 93,000 | 960 | 680 | 340 | 50% | 137 | 274 |
| Creator Partners | 59,000 | 490 | 350 | 175 | 50% | 169 | 337 |
| **Total** | **2,74,000** | **3,500** | **2,800** | **1,925** (+125 walk-ins = 2,050) | **69%** | **98** | **134** (on 2,050) |

**What the data says:**
- Paid Social and Creators took **55.5% of spend** but produced only **26.8% of registered attendees**. Their show-up rate was 50%, against 75–86% for the people-led channels.
- **575 confirmed registrants did not show.** This is the largest single leak.
- The partner and peer channels (clubs, referrals, community) are both the cheapest and the most likely to show up.

## 4. Target model

### 4.1 Formulas

For each channel *c*:

```
A_c,2026 = A_c,2025 × (S_c,2026 / S_c,2025) ^ e_c          (registered attendees; constant-elasticity response)
Mix      = Σ_c A_c,2026
ShowUp   = Mix × Δpp / 77                                  (confirmed show-up 77% → 77+Δpp)
Sponsor  = n_sponsors × regs_per_sponsor × 0.77
Reserve  = ₹10,000 / ₹ per attendee in winning channels    (stretch only)
Total    = Mix + 125 walk-ins + ShowUp + Waitlist + Sponsor + Reserve
Peak day = Total × 0.698                                   (2025 busiest-day share ●)
```

### 4.2 Allocation (₹3,00,000)

| Line | 2025 ₹ | 2026 ₹ | × | e (base) | Attended 2025 ● | Base 2026 | Δ base | Stretch 2026 (e=1.0) | ₹ per extra attendee |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| College Partnerships → Club Alliances | 31,000 | 85,000 | 2.74 | 0.8 | 385 | 863 | **+478** | 1,056 | 113 |
| Student Referrals → "Bring-3" | 19,000 | 45,000 | 2.37 | 0.8 | 275 | 548 | **+273** | 651 | 95 |
| Campus Ambassadors (pay per check-in) | 42,000 | 55,000 | 1.31 | 0.8 | 390 | 484 | **+94** | 511 | 138 |
| Community Groups | 16,000 | 20,000 | 1.25 | 0.8 | 165 | 197 | +32 | 206 | 124 |
| Organic Search | 14,000 | 15,000 | 1.07 | 0.8 | 195 | 206 | +11 | 209 | 90 |
| Paid Social → retargeting only | 93,000 | 30,000 | 0.32 | 0.7 | 340 | 154 | **−186** | 154 | (saves ₹63k) |
| Creator Partners → one tracked test | 59,000 | 15,000 | 0.25 | 0.7 | 175 | 67 | **−108** | 67 | (saves ₹44k) |
| Show-up Rescue | – | 20,000 | | | | | +196 | +371 | 102 |
| Sponsor co-promotion | – | 5,000 | | | | | +92 | +370 | 54 |
| Reserve for winners | – | 10,000 | | | | | 0 | +111 | 90 |
| **Total** | **2,74,000** | **3,00,000** | | | **1,925** | **2,519** | | **2,854** | |

### 4.3 Elasticities (○ assumed) and why

- **e = 1.0** would mean constant ₹ per attendee. **e < 1** means diminishing returns.
- **Partner-led channels: 0.8 base, 1.0 stretch.** Clubs, referrals, ambassadors, community and organic grow roughly one unit at a time (one more club, one more referrer) at near-constant cost. The best-fit clubs sign first, though, so base assumes mild decay. Stretch assumes the extra clubs perform as well as 2025's partners. The stretch value applies to all non-paid channels.
- **Paid channels: 0.7.** Ad auctions saturate, and a cut keeps the most efficient slice: retargeting of warm visitors. At 0.7, keeping 32% of Paid Social spend keeps 45% of its attendees, because (30/93)^0.7 = 0.45.
- The 2025 data has only one spend level per channel, so elasticities cannot be estimated from it. This is why they are stress-tested in §4.6.

### 4.4 Bridge arithmetic

**BASE ≈ 3,000** (1.46× 2025 · ₹100 per attendee)

| Step | Calculation | Δ | Running |
|---|---|---:|---:|
| 2025 actual ● | | | 2,050 |
| Reallocation | Mix 2,519 + 125 walk-ins | +594 | 2,644 |
| Show-up Rescue | 2,519 × 6 / 77 (77% → 83%) | +196 | 2,840 |
| Waitlist recovery | ≈ 88 waitlisted × ~69% show-up ○ | +60 | 2,900 |
| Sponsor codes | 3 sponsors × 40 regs × 77% | +92 | **2,993** |

Cross-check by bet: 2,050 + 478 + 273 + 196 + 94 + 92 (the five bets) + 43 (community and organic) + 60 (waitlist) − 186 − 108 (cuts) = 2,992. That equals 2,993 before rounding.

**STRETCH ≈ 3,900** (1.90× · ₹77 per attendee)

| Step | Calculation | Δ | Running |
|---|---|---:|---:|
| 2025 actual ● | | | 2,050 |
| Reallocation at e = 1.0 | Mix 2,854 + 125 | +929 | 2,979 |
| Show-up Rescue | 2,854 × 10 / 77 (→ 87%) | +371 | 3,350 |
| Waitlist recovery | ○ | +70 | 3,420 |
| Sponsor codes | 8 × 60 × 77% | +370 | 3,790 |
| Reserve reinvested in winners | ₹10,000 / ₹90 | +111 | **3,900** |

**Why not 4,500:** 4,500 would need every optimistic assumption to come true at once. It would also put the busiest day at 4,500 × 0.698 = 3,139, which is over the 3,000/day venue cap.

### 4.5 Capacity check

| Scenario | Unique visitors | Peak day (× 0.698 ●) | vs 3,000/day cap ○ |
|---|---:|---:|---:|
| 2025 actual | 2,050 | 1,430 ● | 48% |
| Base | 2,993 | 2,088 | 70% |
| Stretch | 3,900 | 2,721 | 91% |
| Cap binds at | 4,301 | 3,000 | 100% |

### 4.6 Sensitivity (computed with `docs/model_runs.py`)

Total unique visitors. Partner elasticity × show-up lift, with all other levers at base:

| Partner e \ show-up lift | +3pp | +6pp | +10pp |
|---|---:|---:|---:|
| 0.6 | 2,603 | 2,690 | 2,806 |
| **0.8** | 2,895 | **2,993** | 3,124 |
| 1.0 | 3,243 | 3,354 | 3,502 |

One lever at a time, from base 2,993: partner e 0.5 → 2,557 (−436) · no show-up lift → 2,797 (−196) · no sponsor registrations → 2,901 (−92) · no waitlist recovery → 2,933 (−60) · paid e 0.9 → 2,942 (−51) · paid e 0.5 → 3,058 (+65) · 8 sponsors × 60 → 3,270 (+277).

**Reading:** partner-channel elasticity is the assumption that matters most. Even the pessimistic corner (e 0.6, +3pp) gives 2,603, which is 27% above 2025 and still beats the 2025 revised goal of 2,200. Paid-channel elasticity barely moves the result.

## 5. Prioritisation framework: ICE

**Score = Impact × Confidence × Ease, each scored 1–10.** Impact comes from the bet's incremental attendees in the base model. Confidence reflects how much 2025 evidence supports the bet. Ease reflects cost, time to impact and execution load. ICE ranks differently from pure ₹ per extra attendee on purpose: sponsor co-promotion is the cheapest bet on paper, but it has no 2025 evidence behind it.

| Rank | Bet | I | C | E | **ICE** | +Attendees (base) | Budget | ₹ per extra attendee | Why these scores |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | **College Club Alliances.** Group passes sold through college clubs | 10 | 9 | 6 | **540** | +478 | ₹85k | 113 | Largest lift. Best show-up (86%) and ₹81 per attendee in 2025 ●. Slower: each college has to be signed |
| 2 | **Referral Loop "Bring-3"** tiered pass | 6 | 8 | 8 | **384** | +273 | ₹45k | 95 | Cheapest 2025 channel (₹69 per attendee, 79% show-up) ●. Built into the product, so it scales itself |
| 3 | **Show-up Rescue.** WhatsApp T-7/T-1 reminders, QR pass, ₹99 refundable deposit A/B-tested on half | 4 | 6 | 9 | **216** | +196 | ₹20k | 102 | Targets the 575 confirmed no-shows ●. The size of the lift is assumed: email nudges had no effect in 2025 |
| 4 | **Ambassadors paid per verified check-in** | 2 | 7 | 7 | **98** | +94 | ₹55k | 138 | 75% show-up ●. The 2025 objective was "completed registrations" ●, so paying on check-ins fixes the incentive. Smaller lift |
| 5 | **Sponsor co-promotion** with unique codes | 2 | 3 | 9 | **54** | +92 | ₹5k | 54 | Cheap and easy, but there is no 2025 proof that sponsors bring extra visitors ○. Codes make it measurable |

₹ per extra attendee = (2026 spend − 2025 spend) ÷ incremental attendees. Example: Clubs (85k − 31k) ÷ 478 = ₹113.

### Cuts and rejections

| Decision | Change | Attendee effect | Logic |
|---|---|---:|---|
| Paid Social | ₹93k → ₹30k (warm-visitor retargeting only) | −186 | Saves ₹63k, which works out to ₹339 per attendee given up. The same money buys attendees at ₹95–113 in bets 1–2 |
| Creators | ₹59k → ₹15k (one tracked test) | −108 | Saves ₹44k, or ₹407 per attendee given up. The 2025 cost was ₹337 per attendee with 50% show-up ● |
| Nurture email | Stop | ~0 | Emailed registrants who clicked showed up at 69.1%, those who didn't at 69.0% ●. Reminders move to WhatsApp (Bet 3) |
| Celebrity influencer | Reject | – | Same pattern as Creators (high ₹ per attendee, 50% show-up ●). A large fixed fee would use up a big share of a ₹3L budget with no way to tie it to check-ins ○ |

### Dependencies, overlaps, risks

- **Dependencies.**
  - Clubs feed the referral loop, because every club registrant is a potential referrer. Bet 2's lift therefore depends on Bet 1 starting on time.
  - The QR pass and unique-code system from Bet 3 is shared infrastructure. Bet 4 needs it to verify check-ins and pay on them; Bet 5 needs it to attribute sponsor codes. Build it in weeks 1–3.
  - WhatsApp opt-in must be captured at registration for Bet 3 to work.
- **Overlaps.**
  - Clubs and ambassadors work the same campuses, so one registrant could be counted twice. Credit each registrant to the code on their registration and pay ambassadors only for their own verified codes.
  - Referrals may cannibalise organic sign-ups. The Bet 2 test watches organic volume.
  - The show-up lift is smaller on high-show-up cohorts (clubs already at 86%). The model applies one uniform lift (see §9).
- **Risks.** Clubs sign but don't mobilise members. The deposit suppresses registrations. Referral rewards get gamed. Ambassadors submit fake registrations; paying on verified check-ins removes this risk. Sponsors deliver no incremental lift. Thresholds for each are in §6.

## 6. Experimentation: how we will know what's working

### 6.1 Scale / change / stop thresholds

| Bet | Leading indicator (weeks 2–3) | Scale | Change | Stop | Biggest risk |
|---|---|---|---|---|---|
| Club Alliances | Registrations per signed club; ₹ per attendee | ≥8 regs/club and ≤₹100 per attendee | 5–8 regs/club → change the offer (group discount, events) | <3 regs/club after 2 waves | Clubs sign but don't mobilise members |
| Referral Loop | Registrations per referrer | ≥0.4 | 0.15–0.4 → change the reward tier | <0.15 | Rewards cannibalise organic |
| Show-up Rescue | Reminder confirm rate; registration drop in the deposit arm | Show-up ≥ +5pp vs control and registration drop <10% | +2–5pp → change timing or channel | <+2pp, or registration drop >20% in the deposit arm | Deposit suppresses registrations |
| Ambassadors | Verified check-ins per ambassador per week | Top quartile ≥2× median → recruit more like them | – | Bottom quartile <25% of median for 2 weeks | Gaming and fake registrations |
| Sponsor co-promo | Registrations per code, per sponsor | ≥40 regs/sponsor and ≤₹120 effective per attendee | 15–40 → change creative or offer | <15 after 2 posts | No incremental lift |

### 6.2 Decision gates

- **Week 3:** first read on regs per club (10-club pilot), regs per referrer, and the deposit A/B registration drop. Kill or fix anything in the Stop zone. Move the ₹10k reserve toward whatever is Scaling.
- **Week 6:** reallocate between bets on observed ₹ per attendee. Confirm the Paid Social retargeting and Creator test results against the ₹100 per attendee bar.
- **T-3 weeks:** run the **show-up forecast**: confirmed registrations × the expected show-up rate of each cohort (lead time and engagement, below) + expected walk-ins. Compare it with the target while there is still time to act: release waitlist seats, run a last-mile push with clubs, or intensify reminders.

### 6.3 Leading signals in the 2025 data ●

| Signal | 2025 evidence | How we use it |
|---|---|---|
| Asked a question | 79.4% show-up (n = 189) vs 68.0% for non-askers (n = 2,611) and 68.8% overall | Prompt for questions and RSVPs in reminders; treat it as a high-intent flag in the forecast |
| Downloaded the brochure | 74.7% (n = 1,499) vs 61.9% (n = 1,301) | A second intent flag for the forecast |
| Registered >30 days before the fest | 64.8% (n = 1,440) vs 72.9% for later registrants (n = 1,360) | Early registrants decay. They get the heaviest reminder cadence |
| Clicked a nurture email | 69.1% (n = 233) vs 69.0% for emailed non-clickers (n = 467) | Email engagement does **not** predict show-up. Do not use it as a KPI |
| Weekly registrations | All: dip of 252 / 188 in the weeks of 24 Feb and 3 Mar → peak 331 / 356 / 346 in the 3 weeks from 17 Mar → 170 in the final week. External only: 249 / 174 → 324 / 354 / 346 → 170 | Pacing curve. Plan for the early-March dip and front-load club waves to fill it; judge week-3 and week-6 pace against this shape |

## 7. Assumptions register

| # | Assumption | Value | Why | Sensitivity | Tag |
|---|---|---|---|---|---|
| A1 | 2025 funnel and channel rates carry over to Chennai 2026 | 2025 baseline | Only history available; the dataset is fictional and city-agnostic | High: underpins everything | ○ |
| A2 | 2025 channel baseline (spend, regs, attended, show-up) | §3.3 | Re-computed from data | – | ● |
| A3 | Partner-channel elasticity | 0.8 base / 1.0 stretch | Clubs and referrers added one at a time, with mild decay | Highest: e 0.6 → 2,690; e 1.0 → 3,354 | ○ |
| A4 | Paid-channel elasticity | 0.7 | Auction saturation; retargeting keeps the efficient slice | Low: ±51–65 | ○ |
| A5 | Show-up lift from WhatsApp + QR + deposit | +6pp base / +10pp stretch on 77% | Targets the 575 confirmed no-shows; email showed no effect, so the channel change is the bet | Medium: ±100–130 per ±3–4pp | ○ (to A/B test) |
| A6 | Waitlist recovery | +60 base / +70 stretch | 88 final waitlisted × ~69% show-up | Low: −60 if zero | ● count / ○ rate |
| A7 | Sponsor co-promo registrations | 3 × 40 base / 8 × 60 stretch, at 77% show-up | No 2025 evidence; 40 equals the Scale threshold | Medium: −92 to +277 | ○ |
| A8 | Reserve reinvested in winners | ₹10k at ₹90 per attendee (stretch only) | Near the best 2025 channel costs (₹69–81) plus decay | Low: +111 | ○ |
| A9 | Walk-ins constant | 125 | 2025 value | Low | ● |
| A10 | Venue cap | 3,000 admits/day | Planning assumption for a mid-size Chennai venue | Binds at 4,301 unique | ○ |
| A11 | Peak-day share | 0.698 × unique | 2025 busiest day: 1,430 / 2,050 | Rises if more people attend both days | ● |
| A12 | Club pipeline | Scale partner clubs from ~40 to ~100 colleges | ~460 colleges in Chennai; group-pass model | Feeds A3 | ◆ count / ○ plan |
| A13 | Budget | ₹3,00,000 | Same as the 2025 revised plan | – | ● |
| A14 | Saarang turnout shows demand for fests in Chennai | 80,000+ expected | PIB release, Jan 2026 | Qualitative | ◆ |
| A15 | Lower costs than Mumbai and Bengaluru; strong sponsor base; strong connectivity | Qualitative | Team judgement; not costed | Qualitative | ○ |

## 8. Sources and reproduction

**Sources**
- RISA Labs, *Attendee Dataset.xlsx* (fictional CampusFest 2025; sheets: Event, Targets, Campaigns, Daily Marketing, People, Interest and Engagement, Registrations, Registration History, Check-ins). Provided with the assignment brief.
- RISA Labs, *IIT Madras – RISA Labs Growth APM Assignment* (brief).
- CollegeDekho, "Colleges in Chennai": https://collegedekho.com/colleges-in-chennai ("Showing 459 Colleges in Chennai", accessed 29 Nov 2026).
- PIB, Saarang 2026 press release: https://pib.gov.in/PressReleasePage.aspx?PRID=2211817 (52nd edition, 8–12 Jan 2026, "over 80,000 visitors").

**Reproduce every number** (Python 3 + pandas + openpyxl):
```bash
python3 -I docs/audit.py "/path/to/Attendee Dataset.xlsx"   # §3 audit, baseline table, leading signals
python3 -I docs/model_runs.py                                # §4 allocation, bridge, capacity, sensitivity
python3 -I model.py                                          # original model (same base/stretch totals)
```

## 9. Known limitations

1. **The data is synthetic and not tied to a city.** The 2025 rates may not hold in Chennai. No demographic, college or location fields exist, so audience sizing by college is outside the dataset.
2. **The elasticities are assumed, not estimated.** Each channel has one 2025 spend level. Scaling College Partnerships 2.74× extrapolates well beyond anything observed.
3. **The show-up lift is applied uniformly.** It ignores that clubs already show up at 86% and paid channels at 50%. It is also an untested channel effect, since email showed none.
4. **Attribution is last-touch by registration campaign.** Overlaps between clubs, ambassadors, referrals and organic are not modelled, so the bets' increments may partly double-count.
5. **There is no causal sponsor evidence.** The +92 / +370 sponsor contribution is pure assumption until the codes report.
6. **Costs are unknown beyond marketing spend.** There is no venue, ticket price or revenue data, so the city cost advantage is qualitative and the deposit's effect on revenue is not modelled.
7. **The capacity check uses an assumed 3,000/day cap** and the 2025 both-day share. A 2-day group pass could raise the both-day share and the peak-day load.
8. **The walk-in and waitlist figures are held near 2025 levels.** Waitlist recovery depends on venue and ops capacity that this plan does not cost.
