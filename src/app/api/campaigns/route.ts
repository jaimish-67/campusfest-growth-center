import { listCampaigns, createCampaign } from "@/lib/crud";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET() { return handle(() => listCampaigns()); }
export async function POST(req: Request) { return handle(async () => createCampaign(await body(req)), 201); }
