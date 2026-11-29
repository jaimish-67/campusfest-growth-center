// Scale / Change / Stop rules engine for the 2026 bets (thresholds from SPEC).
export type Verdict = "scale" | "change" | "stop" | "awaiting";
export type BetField = { key: string; label: string };
export type BetDef = { key: string; name: string; indicator: string; risk: string; ice: { i: number; c: number; e: number; score: number; rank: number }; fields: BetField[] };

// Ranked by ICE = Impact × Confidence × Ease (1–10 each); see docs/STRATEGY.md §5
export const BETS: BetDef[] = [
  { key: "clubs", name: "College Club Alliances", indicator: "regs per signed club; ₹/attendee", risk: "Clubs sign but don't mobilise members",
    ice: { i: 10, c: 9, e: 6, score: 540, rank: 1 },
    fields: [{ key: "signed_clubs", label: "Signed clubs" }, { key: "club_regs", label: "Registrations via clubs" }, { key: "spend", label: "Spend ₹" }, { key: "attendees", label: "Attendees (if known)" }, { key: "waves", label: "Waves run" }] },
  { key: "referral", name: "Referral Loop (Bring-3)", indicator: "regs per referrer", risk: "Rewards cannibalise organic",
    ice: { i: 6, c: 8, e: 8, score: 384, rank: 2 },
    fields: [{ key: "referrers", label: "Active referrers" }, { key: "referral_regs", label: "Referred registrations" }] },
  { key: "showup", name: "Show-up Rescue", indicator: "show-up lift vs control; deposit-arm reg drop", risk: "Deposit suppresses registrations",
    ice: { i: 4, c: 6, e: 9, score: 216, rank: 3 },
    fields: [{ key: "treatment_showup_pct", label: "Treatment show-up %" }, { key: "control_showup_pct", label: "Control show-up %" }, { key: "deposit_reg_drop_pct", label: "Deposit-arm reg drop %" }] },
  { key: "ambassadors", name: "Ambassadors (pay per check-in)", indicator: "verified check-ins per ambassador / week", risk: "Gaming / fake registrations",
    ice: { i: 2, c: 7, e: 7, score: 98, rank: 4 },
    fields: [{ key: "median_checkins", label: "Median check-ins/amb/wk" }, { key: "top_quartile_checkins", label: "Top-quartile check-ins/amb/wk" }, { key: "bottom_quartile_checkins", label: "Bottom-quartile check-ins/amb/wk" }, { key: "weeks_low", label: "Weeks bottom quartile low" }] },
  { key: "sponsor", name: "Sponsor co-promotion", indicator: "regs per code / sponsor", risk: "No incremental lift",
    ice: { i: 2, c: 3, e: 9, score: 54, rank: 5 },
    fields: [{ key: "sponsors", label: "Sponsors live" }, { key: "code_regs", label: "Registrations via codes" }, { key: "spend", label: "Spend ₹" }, { key: "posts", label: "Posts per sponsor" }] },
];

const n = (v: unknown) => (v === undefined || v === null || v === "" || !isFinite(Number(v)) ? null : Number(v));

export function evaluateBet(key: string, vals: Record<string, unknown>): { verdict: Verdict; reason: string } {
  switch (key) {
    case "clubs": {
      const clubs = n(vals.signed_clubs), regs = n(vals.club_regs), spend = n(vals.spend), att = n(vals.attendees), waves = n(vals.waves) ?? 0;
      if (!clubs || regs === null) return { verdict: "awaiting", reason: "Enter signed clubs and registrations." };
      const rpc = regs / clubs;
      const cpa = spend !== null && att ? spend / att : spend !== null && regs ? spend / (regs * 0.77) : null;
      const cpaTxt = cpa !== null ? `, ≈₹${Math.round(cpa)}/attendee${att ? "" : " (est. at 77% show-up)"}` : "";
      if (rpc >= 8 && (cpa === null || cpa <= 100)) return { verdict: "scale", reason: `${rpc.toFixed(1)} regs/club ≥ 8${cpaTxt} → sign more clubs.` };
      if (rpc < 3 && waves >= 2) return { verdict: "stop", reason: `${rpc.toFixed(1)} regs/club < 3 after ${waves} waves.` };
      if (rpc >= 5 || rpc >= 8) return { verdict: "change", reason: `${rpc.toFixed(1)} regs/club (5–8, or ₹/att > 100)${cpaTxt} → change offer (group discount, events).` };
      return { verdict: "change", reason: `${rpc.toFixed(1)} regs/club is below 5${waves < 2 ? "; stop if still < 3 after 2 waves" : ""} → rework the offer.` };
    }
    case "showup": {
      const t = n(vals.treatment_showup_pct), c = n(vals.control_showup_pct), drop = n(vals.deposit_reg_drop_pct) ?? 0;
      if (t === null || c === null) return { verdict: "awaiting", reason: "Enter treatment and control show-up %." };
      const lift = t - c;
      if (lift < 2 || drop > 20) return { verdict: "stop", reason: `Lift ${lift.toFixed(1)}pp${drop > 20 ? `, deposit-arm reg drop ${drop}% > 20%` : " < +2pp"}.` };
      if (lift >= 5 && drop < 10) return { verdict: "scale", reason: `Lift +${lift.toFixed(1)}pp ≥ +5pp with reg drop ${drop}% < 10% → roll out to all.` };
      return { verdict: "change", reason: `Lift +${lift.toFixed(1)}pp (2–5pp) or reg drop ${drop}% → change timing/channel.` };
    }
    case "referral": {
      const r = n(vals.referrers), regs = n(vals.referral_regs);
      if (!r || regs === null) return { verdict: "awaiting", reason: "Enter active referrers and referred registrations." };
      const x = regs / r;
      if (x >= 0.4) return { verdict: "scale", reason: `${x.toFixed(2)} regs/referrer ≥ 0.4.` };
      if (x >= 0.15) return { verdict: "change", reason: `${x.toFixed(2)} regs/referrer (0.15–0.4) → change reward tier.` };
      return { verdict: "stop", reason: `${x.toFixed(2)} regs/referrer < 0.15.` };
    }
    case "ambassadors": {
      const med = n(vals.median_checkins), top = n(vals.top_quartile_checkins), bot = n(vals.bottom_quartile_checkins), wk = n(vals.weeks_low) ?? 0;
      if (!med) return { verdict: "awaiting", reason: "Enter median check-ins per ambassador per week." };
      const parts: string[] = [];
      let verdict: Verdict = "change";
      if (top !== null && top >= 2 * med) { verdict = "scale"; parts.push(`top quartile ${top} ≥ 2× median ${med} → recruit more like them`); }
      if (bot !== null && bot < 0.25 * med && wk >= 2) { parts.push(`bottom quartile ${bot} < 25% of median for ${wk} weeks → drop them`); if (verdict !== "scale") verdict = "stop"; }
      if (!parts.length) parts.push("no threshold crossed; keep monitoring");
      return { verdict, reason: parts.join("; ") + "." };
    }
    case "sponsor": {
      const s = n(vals.sponsors), regs = n(vals.code_regs), spend = n(vals.spend), posts = n(vals.posts) ?? 0;
      if (!s || regs === null) return { verdict: "awaiting", reason: "Enter sponsors live and code registrations." };
      const rps = regs / s;
      const eff = spend !== null && regs > 0 ? spend / (regs * 0.77) : null;
      const effTxt = eff !== null ? `, effective ≈₹${Math.round(eff)}/attendee` : "";
      if (rps >= 40 && (eff === null || eff <= 120)) return { verdict: "scale", reason: `${rps.toFixed(0)} regs/sponsor ≥ 40${effTxt}.` };
      if (rps < 15 && posts >= 2) return { verdict: "stop", reason: `${rps.toFixed(0)} regs/sponsor < 15 after ${posts} posts.` };
      return { verdict: "change", reason: `${rps.toFixed(0)} regs/sponsor${effTxt} → change creative/offer.` };
    }
  }
  return { verdict: "awaiting", reason: "Unknown bet." };
}
