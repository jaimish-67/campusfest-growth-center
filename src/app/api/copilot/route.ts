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
      return await runCopilot({ history: (b.history as never) ?? [], message, asOf: b.asOf as string, page: b.page as string });
    } catch (e) {
      const m = (e as Error).message || String(e);
      return { error: "llm_error", reply: `The copilot could not reach the model: ${m.slice(0, 300)}`, contents: b.history ?? [], drafts: [], trace: [] };
    }
  });
}
