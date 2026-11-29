import { updateCampaign, deleteCampaign } from "@/lib/crud";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => updateCampaign(id, await body(req)));
}
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => { await deleteCampaign(id); return { deleted: id }; });
}
