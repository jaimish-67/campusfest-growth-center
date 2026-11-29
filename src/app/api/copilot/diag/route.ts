import { copilotDiag } from "@/lib/copilot/agent";
import { handle } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET() { return handle(() => copilotDiag()); }
