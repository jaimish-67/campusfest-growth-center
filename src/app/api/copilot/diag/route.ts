import { copilotDiag } from "@/lib/copilot/agent";
import { handle } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) { return handle(() => copilotDiag(req.headers.get("x-vercel-oidc-token"))); }
