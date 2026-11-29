import { GoogleGenAI, type Content, type Part } from "@google/genai";
import { TOOL_DECLARATIONS, runTool, type Draft } from "./tools";
import { systemPrompt } from "./prompt";
import { normalizeAsOf } from "../metrics";

export const GEMINI_MODEL = () => process.env.GEMINI_MODEL || "gemini-2.5-flash";
const MAX_ROUNDS = 8;

export type TraceItem = { tool: string; args: unknown; ok: boolean; ms: number; preview: string };

function compactHistory(contents: Content[]): Content[] {
  // shrink large tool responses from earlier turns so history stays small; keeps call/response pairing intact
  return contents.slice(-40).map((c) => ({
    ...c,
    parts: (c.parts ?? []).map((p: Part) => {
      if (p.functionResponse) {
        const s = JSON.stringify(p.functionResponse.response ?? {});
        if (s.length > 6000) return { functionResponse: { ...p.functionResponse, response: { truncated_earlier_result: s.slice(0, 6000) } } };
      }
      return p;
    }),
  }));
}

function firstUserIndex(contents: Content[]) {
  // history must start on a user text turn (not a dangling function response)
  const i = contents.findIndex((c) => c.role === "user" && (c.parts ?? []).some((p) => typeof p.text === "string"));
  return i < 0 ? contents.length : i;
}

type GenClient = { models: { generateContent: (req: { model: string; contents: Content[]; config: unknown }) => Promise<{ candidates?: { content?: Content; finishReason?: string }[] }> } };

export async function runCopilot(opts: { history: Content[]; message: string; asOf?: string; page?: string; client?: GenClient }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey && !opts.client) {
    return { error: "missing_key", reply: "The copilot is not configured: set the GEMINI_API_KEY environment variable (and optionally GEMINI_MODEL) and redeploy. Dashboards, planner and execution still work without it.", contents: opts.history, drafts: [], trace: [] };
  }
  const ai: GenClient = opts.client ?? (new GoogleGenAI({ apiKey: apiKey! }) as unknown as GenClient);
  const { asOf } = normalizeAsOf(opts.asOf);
  let contents: Content[] = compactHistory(Array.isArray(opts.history) ? opts.history : []);
  contents = contents.slice(firstUserIndex(contents));
  contents.push({ role: "user", parts: [{ text: opts.message }] });
  const drafts: Draft[] = [];
  const trace: TraceItem[] = [];
  const config = {
    systemInstruction: systemPrompt(asOf, opts.page || "Overview"),
    tools: [{ functionDeclarations: TOOL_DECLARATIONS as never }],
    temperature: 0.2,
  };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await ai.models.generateContent({ model: GEMINI_MODEL(), contents, config });
    const cand = res.candidates?.[0];
    const content = cand?.content;
    if (!content || !content.parts?.length) {
      const reason = cand?.finishReason ?? "no content";
      return { reply: `The model returned no answer (${reason}). Please rephrase.`, contents, drafts, trace };
    }
    contents.push({ role: "model", parts: content.parts });
    const calls = content.parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const reply = content.parts.map((p) => (p.thought ? "" : p.text ?? "")).join("").trim();
      return { reply: reply || "(no text)", contents, drafts, trace };
    }
    const responses: Part[] = [];
    for (const p of calls) {
      const fc = p.functionCall!;
      const t0 = Date.now();
      let result: unknown;
      let okFlag = true;
      try {
        result = await runTool(fc.name ?? "", (fc.args ?? {}) as Record<string, unknown>, { asOf, drafts });
        if (result && typeof result === "object" && "error" in (result as object)) okFlag = false;
      } catch (e) {
        okFlag = false;
        result = { error: (e as Error).message };
      }
      const json = JSON.parse(JSON.stringify(result ?? null));
      trace.push({ tool: fc.name ?? "", args: fc.args, ok: okFlag, ms: Date.now() - t0, preview: JSON.stringify(json).slice(0, 300) });
      responses.push({ functionResponse: { id: fc.id, name: fc.name, response: { result: json } } });
    }
    contents.push({ role: "user", parts: responses });
  }
  return { reply: "I hit the tool-call limit for one question. Try asking a narrower question.", contents, drafts, trace };
}
