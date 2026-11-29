// CampusFest 2026 (Chennai) attendee model — TypeScript port of model.py.
// Baseline = 2025 actuals per channel (pulled live from the DB when available).
// Response curve: attendees26 = attendees25 * (spend26 / spend25) ^ e.  Levers are ASSUMPTIONS.

export const CHANNELS = [
  "College Partnerships",
  "Student Referrals",
  "Campus Ambassadors",
  "Community Groups",
  "Organic Search",
  "Paid Social",
  "Creator Partners",
] as const;
export type Channel = (typeof CHANNELS)[number];
export const PAID: Channel[] = ["Paid Social", "Creator Partners"];

export const OTHER_BUCKETS = ["Show-up Rescue", "Sponsor co-promotion", "Reserve for winners"] as const;
export type Other = (typeof OTHER_BUCKETS)[number];

export type Baseline = Record<Channel, { spend: number; attendees: number; showup: number }>;

// SPEC 2025 baseline (sourced: Attendee Dataset.xlsx). Used only as a fallback if the DB is unavailable.
export const SPEC_BASELINE: Baseline = {
  "College Partnerships": { spend: 31000, attendees: 385, showup: 0.86 },
  "Student Referrals": { spend: 19000, attendees: 275, showup: 0.79 },
  "Campus Ambassadors": { spend: 42000, attendees: 390, showup: 0.75 },
  "Community Groups": { spend: 16000, attendees: 165, showup: 0.82 },
  "Organic Search": { spend: 14000, attendees: 195, showup: 0.78 },
  "Paid Social": { spend: 93000, attendees: 340, showup: 0.5 },
  "Creator Partners": { spend: 59000, attendees: 175, showup: 0.5 },
};
export const SPEC_WALKINS = 125;

export const DEFAULT_ALLOCATION: Record<Channel | Other, number> = {
  "College Partnerships": 85000,
  "Student Referrals": 45000,
  "Campus Ambassadors": 55000,
  "Community Groups": 20000,
  "Organic Search": 15000,
  "Paid Social": 30000,
  "Creator Partners": 15000,
  "Show-up Rescue": 20000,
  "Sponsor co-promotion": 5000,
  "Reserve for winners": 10000,
};
export const TOTAL_BUDGET = 300000;

export type Scenario = "base" | "stretch";
export const SCENARIOS: Record<Scenario, {
  e_partner: number; e_paid: number; showlift_pp: number; waitlist: number; sponsors: number; regs_per_sponsor: number;
  reserve_cpa: number | null; label: string;
}> = {
  base: { e_partner: 0.8, e_paid: 0.7, showlift_pp: 6, waitlist: 60, sponsors: 3, regs_per_sponsor: 40, reserve_cpa: null, label: "Base" },
  stretch: { e_partner: 1.0, e_paid: 0.7, showlift_pp: 10, waitlist: 70, sponsors: 8, regs_per_sponsor: 60, reserve_cpa: 90, label: "Stretch" },
};
export const CONFIRMED_SHOWUP_2025 = 77; // % (sourced)
// ● busiest day (12 Apr 2025) had 1,430 unique visitors of 2,050 total = 0.698 (725 / 2,050 = 35% came both days)
export const PEAK_DAY_FACTOR = 1430 / 2050;
// Flag thresholds on marginal ₹ per extra attendee: scale below 2025's blended ₹134/visitor (rounded to ₹130), stop above 2.5× the ₹100 base target
export const SCALE_MAX_MARGINAL = 130;
export const STOP_MIN_MARGINAL = 250; // % (sourced)
export const PLANNED_LEVER_BUDGET = { showup: 20000, sponsor: 5000 };

export type ChannelResult = {
  channel: Channel; spend25: number; attendees25: number; spend26: number; attendees26: number; elasticity: number;
  marginal_cost_per_attendee: number | null; avg_cost_per_attendee: number | null; showup25: number;
  flag: "scale" | "change" | "stop"; reason: string;
};

export type Projection = {
  scenario: Scenario;
  allocation: Record<string, number>;
  total_allocated: number;
  budget: number;
  over_budget: number;
  channels: ChannelResult[];
  baseline_2025: number;
  reallocation_mix: number;
  walkins: number;
  showup_lift: number;
  waitlist_recovery: number;
  sponsor: number;
  reserve: number;
  total: number;
  cost_per_attendee: number;
  peak_day: number;
  bridge: { step: string; value: number; cumulative: number; kind: "base" | "delta" | "total" }[];
  assumptions: string[];
};

export function projectOutcome(opts: {
  allocation?: Partial<Record<string, number>>;
  scenario?: Scenario;
  baseline?: Baseline;
  walkins?: number;
  baselineVisitors?: number;
}): Projection {
  const scenario = opts.scenario ?? "base";
  const p = SCENARIOS[scenario];
  const base = opts.baseline ?? SPEC_BASELINE;
  const walkins = opts.walkins ?? SPEC_WALKINS;
  const alloc: Record<string, number> = { ...DEFAULT_ALLOCATION };
  for (const [k, v] of Object.entries(opts.allocation ?? {})) {
    if (k in alloc && typeof v === "number" && isFinite(v)) alloc[k] = Math.max(0, v);
  }
  const channels: ChannelResult[] = CHANNELS.map((ch) => {
    const b = base[ch];
    const e = PAID.includes(ch) ? p.e_paid : p.e_partner;
    const s26 = alloc[ch];
    const a26 = b.spend > 0 && b.attendees > 0 ? b.attendees * Math.pow(s26 / b.spend, e) : 0;
    const marginal = a26 > 0 && s26 > 0 ? s26 / (e * a26) : null;
    const avg = a26 > 0 ? s26 / a26 : null;
    let flag: ChannelResult["flag"] = "change";
    let reason = "";
    if (marginal === null) {
      flag = s26 === 0 ? "stop" : "change";
      reason = s26 === 0 ? "No budget allocated." : "No 2025 baseline to model this channel.";
    } else if (marginal <= SCALE_MAX_MARGINAL && b.showup >= 0.75) {
      flag = "scale";
      reason = `Next ₹1k buys ~${(1000 / marginal).toFixed(1)} attendees (marginal ₹${Math.round(marginal)}/att ≤ ₹${SCALE_MAX_MARGINAL}, below 2025's blended ₹134/visitor) and 2025 show-up ${(b.showup * 100).toFixed(0)}%.`;
    } else if (marginal > STOP_MIN_MARGINAL) {
      flag = "stop";
      reason = `Marginal ₹${Math.round(marginal)}/attendee is > ₹${STOP_MIN_MARGINAL} (2.5× the ₹100 base target). Cut to a tracked test / retargeting only.`;
    } else {
      flag = "change";
      reason = `Marginal ₹${Math.round(marginal)}/attendee is between ₹${SCALE_MAX_MARGINAL} and ₹${STOP_MIN_MARGINAL}${b.showup < 0.75 ? ` and show-up is ${(b.showup * 100).toFixed(0)}%` : ""}: change the offer or incentive before adding money.`;
    }
    return {
      channel: ch, spend25: b.spend, attendees25: b.attendees, spend26: s26, attendees26: a26, elasticity: e,
      marginal_cost_per_attendee: marginal, avg_cost_per_attendee: avg, showup25: b.showup, flag, reason,
    };
  });
  const mix = channels.reduce((s, c) => s + c.attendees26, 0);
  const showFactor = Math.min(1, alloc["Show-up Rescue"] / PLANNED_LEVER_BUDGET.showup);
  const showup = mix * ((p.showlift_pp * showFactor) / CONFIRMED_SHOWUP_2025);
  const sponsorFactor = Math.min(1, alloc["Sponsor co-promotion"] / PLANNED_LEVER_BUDGET.sponsor);
  const sponsor = p.sponsors * p.regs_per_sponsor * (CONFIRMED_SHOWUP_2025 / 100) * sponsorFactor;
  const reserve = p.reserve_cpa ? alloc["Reserve for winners"] / p.reserve_cpa : 0;
  const waitlist = p.waitlist;
  const total = mix + walkins + showup + waitlist + sponsor + reserve;
  const totalAllocated = Object.values(alloc).reduce((a, b) => a + b, 0);
  const baseline2025 = opts.baselineVisitors ?? CHANNELS.reduce((s, c) => s + base[c].attendees, 0) + walkins;
  const steps: [string, number][] = [
    ["Reallocation (channel mix)", mix + walkins - baseline2025],
    [`Show-up rescue (${CONFIRMED_SHOWUP_2025}%→${(CONFIRMED_SHOWUP_2025 + p.showlift_pp * showFactor).toFixed(0)}%)`, showup],
    ["Waitlist recovery", waitlist],
    [`Sponsor codes (${p.sponsors} × ${p.regs_per_sponsor} regs × 77%)`, sponsor],
  ];
  if (reserve > 0) steps.push([`Reserve reinvested at ₹${p.reserve_cpa}/att`, reserve]);
  let cum = baseline2025;
  const bridge: Projection["bridge"] = [{ step: "2025 actual", value: baseline2025, cumulative: baseline2025, kind: "base" }];
  for (const [step, v] of steps) {
    cum += v;
    bridge.push({ step, value: v, cumulative: cum, kind: "delta" });
  }
  bridge.push({ step: `2026 ${p.label}`, value: total, cumulative: total, kind: "total" });
  return {
    scenario, allocation: alloc, total_allocated: totalAllocated, budget: TOTAL_BUDGET,
    over_budget: Math.max(0, totalAllocated - TOTAL_BUDGET), channels, baseline_2025: baseline2025,
    reallocation_mix: mix, walkins, showup_lift: showup, waitlist_recovery: waitlist, sponsor, reserve, total,
    cost_per_attendee: total > 0 ? totalAllocated / total : 0, peak_day: total * PEAK_DAY_FACTOR, bridge,
    assumptions: [
      `○ Response curve attendees = a2025 × (spend26/spend25)^e, e = ${p.e_partner} partner-led, ${p.e_paid} paid.`,
      `○ Show-up rescue lifts confirmed show-up by ${p.showlift_pp}pp at ₹20k (scaled linearly if less is allocated).`,
      `○ Waitlist recovery +${waitlist} (operational, no budget).`,
      `○ ${p.sponsors} sponsors × ${p.regs_per_sponsor} regs × 77% show-up at ₹5k (scaled linearly if less).`,
      p.reserve_cpa ? `○ Reserve reinvested in winners at ₹${p.reserve_cpa}/attendee.` : "○ Reserve held back (not counted) in the base case.",
      `● Walk-ins held at the 2025 level (${walkins}).`,
      "● Peak day ≈ 0.70 × unique visitors (busiest 2025 day had 1,430 of 2,050; 35% came both days). ○ Venue cap assumed 3,000/day.",
    ],
  };
}

export const PLAN_2026_CAMPAIGNS = [
  { id: "P01", name: "2026 · College Club Alliances", channel: "college_partners", owner: "Meera Iyer", budget: 85000,
    objective: "Group passes via clubs at 40→100 Chennai colleges. Pilot 10 clubs wk1–2.", notes: "Bet 1. Scale ≥8 regs/club & ≤₹100/att; stop <3 regs/club after 2 waves." },
  { id: "P02", name: "2026 · Referral Loop Bring-3", channel: "referrals", owner: "Dev Malhotra", budget: 45000,
    objective: "Tiered pass rewards for bringing 3 friends.", notes: "Bet 3. Scale ≥0.4 regs/referrer; stop <0.15." },
  { id: "P03", name: "2026 · Ambassadors (pay per check-in)", channel: "ambassadors", owner: "Meera Iyer", budget: 55000,
    objective: "Ambassadors paid per verified check-in, not per registration.", notes: "Bet 4. Drop bottom quartile <25% of median for 2 weeks." },
  { id: "P04", name: "2026 · Community Groups", channel: "community", owner: "Nisha Rao", budget: 20000,
    objective: "Keep community group outreach at a slightly higher budget.", notes: "Hold." },
  { id: "P05", name: "2026 · Organic Search", channel: "organic", owner: "Arjun Verma", budget: 15000,
    objective: "Maintain organic search/SEO.", notes: "Hold." },
  { id: "P06", name: "2026 · Paid Social retargeting", channel: "paid_social", owner: "Arjun Verma", budget: 30000,
    objective: "Retarget warm visitors only (cut from ₹93k).", notes: "Cut: ~₹30k retargeting." },
  { id: "P07", name: "2026 · Creator tracked test", channel: "creators", owner: "Nisha Rao", budget: 15000,
    objective: "One creator test with tracked codes.", notes: "Cut: one ₹15k test." },
  { id: "P08", name: "2026 · Show-up Rescue", channel: "crm", owner: "CRM owner (TBD)", budget: 20000,
    objective: "WhatsApp T-7/T-1 reminders, QR pass for all, ₹99 refundable deposit A/B on 50%.", notes: "Bet 2. Scale show-up ≥ +5pp vs control & reg drop <10%." },
  { id: "P09", name: "2026 · Sponsor co-promotion", channel: "sponsor", owner: "Sponsor team (TBD)", budget: 5000,
    objective: "Sponsor co-promotion with unique registration codes.", notes: "Bet 5. Scale ≥40 regs/sponsor & ≤₹120 effective." },
  { id: "P10", name: "2026 · Reserve for winners", channel: "reserve", owner: "Growth lead (TBD)", budget: 10000,
    objective: "Held back; released to bets that hit Scale at the week-3/6 gates.", notes: "Reserve." },
];

// map 2026 plan campaign -> planner bucket
export const PLAN_BUCKET: Record<string, Channel | Other> = {
  P01: "College Partnerships", P02: "Student Referrals", P03: "Campus Ambassadors", P04: "Community Groups",
  P05: "Organic Search", P06: "Paid Social", P07: "Creator Partners", P08: "Show-up Rescue",
  P09: "Sponsor co-promotion", P10: "Reserve for winners",
};
