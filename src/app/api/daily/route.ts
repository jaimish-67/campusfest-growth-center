import { listDaily, createDaily } from "@/lib/crud";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  return handle(() => listDaily({ campaign_id: p.get("campaign_id") ?? undefined, from: p.get("from") ?? undefined, to: p.get("to") ?? undefined, limit: Number(p.get("limit") ?? 500) }));
}
export async function POST(req: Request) { return handle(async () => createDaily(await body(req)), 201); }
