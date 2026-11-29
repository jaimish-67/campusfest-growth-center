import { listTasks, createTask } from "@/lib/crud";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  return handle(() => listTasks({ status: p.get("status") ?? undefined, owner: p.get("owner") ?? undefined, campaign_id: p.get("campaign_id") ?? undefined, source: p.get("source") ?? undefined }));
}
export async function POST(req: Request) {
  return handle(async () => { const b = await body(req); return createTask({ ...b, source: "manual" }); }, 201);
}
