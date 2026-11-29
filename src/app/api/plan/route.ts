import { getModelBaseline } from "@/lib/metrics";
import { handle, body } from "@/lib/http";
import { listCampaigns, updateCampaign } from "@/lib/crud";
import { PLAN_BUCKET } from "@/lib/model";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
// GET: live 2025 baseline for the model + current 2026 plan budgets (from P-campaigns)
export async function GET() {
  return handle(async () => {
    const b = await getModelBaseline();
    const camps = await listCampaigns();
    const allocation: Record<string, number> = {};
    for (const c of camps) if (PLAN_BUCKET[c.campaign_id] && c.budget_inr !== null) allocation[PLAN_BUCKET[c.campaign_id]] = Number(c.budget_inr);
    return { ...b, allocation };
  });
}
// POST: save the planner allocation as the 2026 plan campaign budgets
export async function POST(req: Request) {
  return handle(async () => {
    const { allocation } = (await body(req)) as { allocation?: Record<string, number> };
    if (!allocation || typeof allocation !== "object") throw new Error("allocation required");
    const updated: string[] = [];
    for (const [id, bucket] of Object.entries(PLAN_BUCKET)) {
      if (typeof allocation[bucket] === "number") {
        try { await updateCampaign(id, { budget_inr: allocation[bucket] }); updated.push(id); } catch { /* plan campaign deleted */ }
      }
    }
    return { updated };
  });
}
