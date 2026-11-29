import { GoogleGenAI, type Content, type Part } from "@google/genai";
import { TOOL_DECLARATIONS, runTool, type Draft } from "./tools";
import { systemPrompt } from "./prompt";
import { normalizeAsOf } from "../metrics";

export const GEMINI_MODEL = () => process.env.GEMINI_MODEL || "gemini-3.8-flash";
// Model actually used after fallback (Google retires model ids; a 404 triggers auto-discovery of a current Flash model).
const g = globalThis as unknown as { __geminiModel?: string };
export const resolvedModel = () => g.__geminiModel ?? null;

function isModelUnavailable(e: unknown) {
  const m = (e as Error)?.message ?? String(e);
  return /"code":\s*404|NOT_FOUND|no longer available|is not found|not supported for generateContent/i.test(m);
}

function isBusy(e: unknown) {
  const m = (e as Error)?.message ?? String(e);
  return /"code":\s*(503|429|500)|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|INTERNAL|timed? ?out|aborted/i.test(m);
}

type ModelLister = { models: { list?: (p?: unknown) => Promise<AsyncIterable<{ name?: string; supportedActions?: string[] }>> } };

const gl = globalThis as unknown as { __flashList?: string[] };
async function discoverFlashModel(ai: ModelLister, exclude: Set<string>): Promise<string | null> {
  const candidates: string[] = [...(gl.__flashList ?? [])];
  try {
    if (!candidates.length && ai.models.list) {
      const pager = await ai.models.list({ config: { pageSize: 200 } });
      for await (const m of pager) {
        const name = (m.name ?? "").replace(/^models\//, "");
        const actions = m.supportedActions ?? ["generateContent"];
        if (!actions.includes("generateContent")) continue;
        if (!/flash/i.test(name) || /lite|image|tts|live|audio|embed|thinking|exp|preview/i.test(name)) continue;
        candidates.push(name);
      }
    }
  } catch { /* listing not allowed: fall back to static list */ }
  const ver = (n: string) => Number((/(\d+(?:\.\d+)?)/.exec(n) ?? ["0", "0"])[1]);
  candidates.sort((a, b) => ver(b) - ver(a) || a.length - b.length);
  if (candidates.length) gl.__flashList = candidates;
  const ordered = [...candidates, "gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.5-flash", "gemini-2.5-flash", "gemini-flash-latest"];
  return ordered.find((n) => !exclude.has(n)) ?? null;
}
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
  const baseConfig = {
    systemInstruction: systemPrompt(asOf, opts.page || "Overview"),
    tools: [{ functionDeclarations: TOOL_DECLARATIONS as never }],
  };
  let thinkingOk = true;
  const cfgFor = (model: string) => {
    const c: Record<string, unknown> = { ...baseConfig, httpOptions: { timeout: 45000 } };
    if (/gemini-(1|2)\./.test(model)) c.temperature = 0.2;
    if (thinkingOk && /gemini-2\.5/.test(model)) c.thinkingConfig = { thinkingBudget: 512 };
    else if (thinkingOk && /gemini-[3-9]/.test(model)) c.thinkingConfig = { thinkingLevel: "LOW" };
    return c;
  };
  const t0 = Date.now();
  const timings: { model: string; ms: number }[] = [];
  let model = g.__geminiModel ?? GEMINI_MODEL();
  const tried = new Set<string>();
  async function generate() {
    let retriedBusy = false;
    for (let attempt = 0; attempt < 7; attempt++) {
      if (Date.now() - t0 > 80000) throw new Error("Model did not respond in time (busy). Please try again.");
      const ts = Date.now();
      try {
        const r = await ai.models.generateContent({ model, contents, config: cfgFor(model) });
        g.__geminiModel = model;
        timings.push({ model, ms: Date.now() - ts });
        return r;
      } catch (e) {
        timings.push({ model: `${model} (error)`, ms: Date.now() - ts });
        const msg = (e as Error)?.message ?? "";
        if (thinkingOk && /thinking/i.test(msg) && /400|INVALID_ARGUMENT/i.test(msg)) { thinkingOk = false; continue; }
        const busy = isBusy(e);
        if (busy && !retriedBusy) { retriedBusy = true; await new Promise((r) => setTimeout(r, 1200)); continue; }
        if (!busy && !isModelUnavailable(e)) throw e;
        // model retired or still overloaded: move to the next available Flash model
        tried.add(model);
        if (g.__geminiModel === model) g.__geminiModel = undefined;
        const next = await discoverFlashModel(ai as unknown as ModelLister, tried);
        if (!next) throw e;
        model = next;
        retriedBusy = false;
      }
    }
    throw new Error("No available Gemini Flash model responded; try again or set GEMINI_MODEL.");
  }
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (Date.now() - t0 > 90000) {
      return { reply: "This question needed more steps than the time limit allows. Please ask a narrower question (for example one channel or one metric).", contents, drafts, trace, model, timings };
    }
    const res = await generate();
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
      return { reply: reply || "(no text)", contents, drafts, trace, model, timings };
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
  return { timings, reply: "I hit the tool-call limit for one question. Try asking a narrower question.", contents, drafts, trace };
}


/** Diagnostics for /api/copilot/diag: which Flash models the key can see, and one timed ping. No secrets returned. */
export async function copilotDiag() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { gemini_key_present: false };
  const ai = new GoogleGenAI({ apiKey });
  const flash: string[] = [];
  let list_error: string | null = null;
  try {
    const pager = await ai.models.list({ config: { pageSize: 200 } });
    for await (const m of pager) if (/flash/i.test(m.name ?? "")) flash.push((m.name ?? "").replace(/^models\//, ""));
  } catch (e) { list_error = (e as Error).message.slice(0, 300); }
  const model = g.__geminiModel ?? GEMINI_MODEL();
  const t = Date.now();
  let ping: string;
  try {
    const r = await ai.models.generateContent({ model, contents: [{ role: "user", parts: [{ text: "Reply with the word ok." }] }] });
    ping = (r.text ?? "").slice(0, 50);
  } catch (e) { ping = `error: ${(e as Error).message.slice(0, 300)}`; }
  return { gemini_key_present: true, configured_model: GEMINI_MODEL(), model_in_use: g.__geminiModel ?? null, ping_model: model, ping, ping_ms: Date.now() - t, flash_models: flash, list_error };
}
