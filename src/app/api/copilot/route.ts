import { runCopilot } from "@/lib/copilot/agent";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    const message = String(b.message ?? "").slice(0, 4000).trim();
    if (!message) throw new Error("message required");
    try {
      return await runCopilot({ history: (b.history as never) ?? [], message, asOf: b.asOf as string, page: b.page as string, oidc: req.headers.get("x-vercel-oidc-token") });
    } catch (e) {
      console.error("copilot error", (e as Error).message);
      return { error: "llm_error", retryable: true, reply: "The copilot could not reach the AI model just now. Please press Retry in a few seconds.", contents: b.history ?? [], drafts: [], trace: [] };
    }
  });
}
