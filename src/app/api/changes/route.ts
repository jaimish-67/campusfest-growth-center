import { recentChanges } from "@/lib/crud";
import { handle } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET() { return handle(() => recentChanges(20)); }
