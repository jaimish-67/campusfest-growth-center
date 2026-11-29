import { getTimeseries } from "@/lib/metrics";
import { handle } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  const u = new URL(req.url);
  const p = u.searchParams;
  return handle(() => getTimeseries({ metric: p.get("metric") ?? "registrations", campaign: p.get("campaign"), grain: p.get("grain") ?? "day", asOf: p.get("asof") }));
}
