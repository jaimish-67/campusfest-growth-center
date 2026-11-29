// Fallback provider: Vercel AI Gateway via the `ai` SDK. Used only when every direct Gemini model fails.
// Auth: Vercel OIDC (automatic on Vercel deployments) or AI_GATEWAY_API_KEY. Same tools, same prompt, same draft/confirm rules.
import { generateText, jsonSchema, tool, stepCountIs, type ModelMessage } from "ai";
import type { Content } from "@google/genai";
import { TOOL_DECLARATIONS, runTool, type Draft } from "./tools";
import type { TraceItem } from "./agent";

export const GATEWAY_MODELS = () =>
  (process.env.AI_GATEWAY_MODELS || "google/gemini-2.5-flash,openai/gpt-4.1-mini").split(",").map((s) => s.trim()).filter(Boolean);
export const gatewayConfigured = () => Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);

/** Gemini-format history -> plain text messages (tool internals are not carried across providers). */
function toMessages(history: Content[], message: string): ModelMessage[] {
  const out: ModelMessage[] = [];
  for (const c of history) {
    const text = (c.parts ?? []).map((p) => (p.thought ? "" : p.text ?? "")).join("").trim();
    if (!text) continue;
    out.push(c.role === "model" ? { role: "assistant", content: text } : { role: "user", content: text });
  }
  out.push({ role: "user", content: message });
  return out;
}

export async function runViaGateway(opts: { history: Content[]; message: string; system: string; asOf: string; deadlineMs: number }) {
  const drafts: Draft[] = [];
  const trace: TraceItem[] = [];
  const tools = Object.fromEntries(
    TOOL_DECLARATIONS.map((d) => [
      d.name,
      tool({
        description: d.description,
        inputSchema: jsonSchema(((d as { parametersJsonSchema?: object }).parametersJsonSchema ?? { type: "object", properties: {} }) as never),
        execute: async (args: unknown) => {
          const t0 = Date.now();
          try {
            const r = await runTool(d.name, (args ?? {}) as Record<string, unknown>, { asOf: opts.asOf, drafts });
            const json = JSON.parse(JSON.stringify(r ?? null));
            trace.push({ tool: d.name, args, ok: !(json && typeof json === "object" && "error" in json), ms: Date.now() - t0, preview: JSON.stringify(json).slice(0, 300) });
            return json;
          } catch (e) {
            trace.push({ tool: d.name, args, ok: false, ms: Date.now() - t0, preview: (e as Error).message });
            return { error: (e as Error).message };
          }
        },
      }),
    ]),
  );
  let lastErr: unknown = null;
  for (const model of GATEWAY_MODELS()) {
    const left = opts.deadlineMs - Date.now();
    if (left < 8000) break;
    try {
      const res = await generateText({
        model, system: opts.system, messages: toMessages(opts.history, opts.message), tools,
        stopWhen: stepCountIs(8), maxRetries: 0, timeout: Math.min(left - 2000, 40000),
      } as never);
      const reply = ((res as { text?: string }).text ?? "").trim();
      const contents: Content[] = [
        ...opts.history,
        { role: "user", parts: [{ text: opts.message }] },
        { role: "model", parts: [{ text: reply || "(no text)" }] },
      ];
      return { reply: reply || "(no text)", contents, drafts, trace, model: `gateway:${model}` };
    } catch (e) {
      lastErr = e;
      console.error(`gateway ${model} failed: ${(e as Error).message}`);
    }
  }
  throw lastErr ?? new Error("gateway: no time left");
}
