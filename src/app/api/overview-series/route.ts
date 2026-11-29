import { getOverviewSeries } from "@/lib/metrics";
import { handle } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  const u = new URL(req.url);
  return handle(() => getOverviewSeries(u.searchParams.get("asof")));
}
