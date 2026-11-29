import { createTask, updateCampaign, createCampaign, BadRequest } from "@/lib/crud";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
// Writes a copilot draft ONLY when the user clicks Confirm. Payload is re-validated server-side.
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    const d = (b.draft ?? {}) as { kind?: string; payload?: Record<string, unknown>; campaign_id?: string };
    const payload = d.payload ?? {};
    if (d.kind === "task") return { kind: "task", record: await createTask({ ...payload, source: "copilot" }) };
    if (d.kind === "campaign_update") {
      if (!d.campaign_id) throw new BadRequest("campaign_id missing");
      return { kind: "campaign_update", record: await updateCampaign(d.campaign_id, payload) };
    }
    if (d.kind === "campaign_create") return { kind: "campaign_create", record: await createCampaign(payload) };
    throw new BadRequest("unknown draft kind");
  });
}
