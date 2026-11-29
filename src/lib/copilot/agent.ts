import { GoogleGenAI, type Content, type Part } from "@google/genai";
import { TOOL_DECLARATIONS, runTool, type Draft } from "./tools";
import { systemPrompt } from "./prompt";
import { normalizeAsOf } from "../metrics";
import { deterministicAnswer, FALLBACK_BANNER } from "./router";
import { runBackupLLM, backupProviderNames } from "./openai_compat";

// Model chain. Flash-Lite first: separate (larger) free-tier quotas and lower latency. GEMINI_MODEL, if set, is tried first.
export const DEFAULT_CHAIN = [
  "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite", "gemini-2.5-flash",
  "gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.8-flash",
];
export const GEMINI_MODEL = () => process.env.GEMINI_MODEL || DEFAULT_CHAIN[0];
const g = globalThis as unknown as { __geminiModel?: string; __geminiModelAt?: number; __dead?: Record<string, number>; __available?: string[] | null };
const MODEL_CACHE_MS = 10 * 60 * 1000;
export const resolvedModel = () => (g.__geminiModel && Date.now() - (g.__geminiModelAt ?? 0) < MODEL_CACHE_MS ? g.__geminiModel : null);

export type ErrKind = "quota" | "busy" | "gone" | "other";
export function classify(e: unknown): ErrKind {
  const m = (e as Error)?.message ?? String(e);
  if (/"code":\s*429|RESOURCE_EXHAUSTED|quota/i.test(m)) return "quota";
  if (/"code":\s*404|NOT_FOUND|no longer available|is not found|not supported for generateContent/i.test(m)) return "gone";
  if (/"code":\s*(500|502|503|504)|UNAVAILABLE|DEADLINE_EXCEEDED|Deadline expired|high demand|overloaded|INTERNAL|timed? ?out|aborted|fetch failed|ECONNRESET/i.test(m)) return "busy";
  return "other";
}
/** Extract the human message from a Google error (no raw JSON in the UI). */
export function errText(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  const j = /"message":\s*"((?:[^"\\]|\\.)*)"/.exec(m);
  return (j ? j[1].replace(/\\n/g, " ").replace(/\\"/g, '"') : m).slice(0, 400);
}
function markDead(model: string) { g.__dead = { ...(g.__dead ?? {}), [model]: Date.now() }; }
function isDead(model: string) { const t = g.__dead?.[model]; return t !== undefined && Date.now() - t < MODEL_CACHE_MS; }

export class BusyError extends Error { constructor(msg: string, public kind: ErrKind = "busy", public detail = "") { super(msg); } }

type ModelLister = { models: { list?: (p?: unknown) => Promise<AsyncIterable<{ name?: string; supportedActions?: string[] }>> } };

async function availableFlash(ai: ModelLister): Promise<string[] | null> {
  if (g.__available !== undefined) return g.__available;
  try {
    if (!ai.models.list) return (g.__available = null);
    const out: string[] = [];
    const pager = await ai.models.list({ config: { pageSize: 200 } });
    for await (const m of pager) {
      const name = (m.name ?? "").replace(/^models\//, "");
      if (!(m.supportedActions ?? ["generateContent"]).includes("generateContent")) continue;
      if (/flash/i.test(name) && !/image|tts|live|audio|embed|thinking|exp|preview|omni/i.test(name)) out.push(name);
    }
    g.__available = out.length ? out : null;
  } catch { g.__available = null; }
  return g.__available;
}

/** Ordered candidate chain: env model, cached good model, then DEFAULT_CHAIN, then any other listed Flash model. Dead (quota) models skipped. */
export async function modelChain(ai: ModelLister): Promise<string[]> {
  const avail = await availableFlash(ai);
  const base = [process.env.GEMINI_MODEL, resolvedModel(), ...DEFAULT_CHAIN, ...(avail ?? [])].filter((x): x is string => !!x);
  const uniq = [...new Set(base)].filter((m) => !avail || avail.includes(m) || m === process.env.GEMINI_MODEL);
  const alive = uniq.filter((m) => !isDead(m));
  return alive.length ? alive : uniq; // if everything is marked dead, try anyway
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

export async function runCopilot(opts: { history: Content[]; message: string; asOf?: string; page?: string; client?: GenClient; oidc?: string | null; noBackup?: boolean }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const noGemini = !apiKey && !opts.client;
  const ai: GenClient = opts.client ?? (new GoogleGenAI({ apiKey: apiKey || "none" }) as unknown as GenClient);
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
    const c: Record<string, unknown> = { ...baseConfig, httpOptions: { timeout: 28000 } };
    if (/gemini-(1|2)\./.test(model)) c.temperature = 0.2;
    if (thinkingOk && /gemini-2\.5/.test(model)) c.thinkingConfig = { thinkingBudget: 512 };
    else if (thinkingOk && /gemini-[3-9]/.test(model)) c.thinkingConfig = { thinkingLevel: "LOW" };
    return c;
  };
  const t0 = Date.now();
  const timings: { model: string; ms: number }[] = [];
  const chain = noGemini ? [] : await modelChain(ai as unknown as ModelLister);
  let idx = 0;
  let model = chain[0];
  let lastKind: ErrKind = "busy";
  let lastDetail = "";
  async function generate() {
    let busyRetries = 0;
    while (idx < chain.length) {
      model = chain[idx];
      if (Date.now() - t0 > 30000) throw new BusyError("time budget exhausted", lastKind, lastDetail);
      const ts = Date.now();
      try {
        const r = await ai.models.generateContent({ model, contents, config: cfgFor(model) });
        g.__geminiModel = model;
        g.__geminiModelAt = Date.now();
        timings.push({ model, ms: Date.now() - ts });
        return r;
      } catch (e) {
        timings.push({ model: `${model} (error)`, ms: Date.now() - ts });
        const msg = (e as Error)?.message ?? "";
        if (thinkingOk && /thinking/i.test(msg) && /400|INVALID_ARGUMENT/i.test(msg)) { thinkingOk = false; continue; }
        const kind = classify(e);
        lastKind = kind; lastDetail = errText(e);
        console.error(`gemini ${model} ${kind}: ${lastDetail}`);
        if (kind === "busy" && busyRetries < 2) { busyRetries++; await new Promise((r) => setTimeout(r, 1000 * busyRetries)); continue; }
        if (kind === "quota" || kind === "gone") markDead(model);
        if (g.__geminiModel === model) g.__geminiModel = undefined;
        idx++; busyRetries = 0; // quota: no retry on the same model; go straight to the next one
      }
    }
    throw new BusyError("no model responded", lastKind, lastDetail);
  }
  try {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (Date.now() - t0 > 50000) {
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
  } catch (e) {
    const kind: ErrKind = e instanceof BusyError ? e.kind : classify(e);
    const detail = e instanceof BusyError ? e.detail : errText(e);
    // Backup LLM providers (Groq / Cerebras / OpenRouter / OpenAI / Vercel AI Gateway), same tools and prompt.
    if (!opts.noBackup) {
      try {
        const b = await runBackupLLM({ history: opts.history, message: opts.message, system: baseConfig.systemInstruction, asOf, oidc: opts.oidc, deadline: t0 + 85000 });
        if (b && b.reply) {
          return {
            reply: b.reply, model: b.model, drafts: b.drafts, trace: b.trace, timings, provider: "backup",
            contents: [...opts.history, { role: "user", parts: [{ text: opts.message }] }, { role: "model", parts: [{ text: b.reply }] }],
          };
        }
        if (b?.errors?.length) lastDetail = b.errors.join(" | ");
      } catch (be) { console.error("backup llm failed", (be as Error).message); }
    }
    // Deterministic fallback: every LLM failed. No LLM is called on this path.
    try {
      const det = await deterministicAnswer(opts.message, asOf);
      const reply = det.reply;
      return {
        reply, fallback: true, banner: FALLBACK_BANNER, intent: det.intent, reason: kind,
        model: null, timings, drafts: [], trace: [],
        contents: [...opts.history, { role: "user", parts: [{ text: opts.message }] }, { role: "model", parts: [{ text: reply }] }],
      };
    } catch (de) {
      console.error("deterministic fallback failed", (de as Error).message);
    }
    const head =
      kind === "quota" ? "The Gemini API key has hit its free-tier quota for every available Gemini model, so I can't answer right now. Try again later. The dashboards, planner and execution board still work."
      : kind === "busy" ? "The Gemini models are overloaded right now (Google reported high demand). Please press Retry in a few seconds."
      : "The copilot hit an error talking to the model. Please press Retry.";
    return {
      error: kind === "quota" ? "quota" : kind === "busy" ? "busy" : "llm_error",
      retryable: true,
      reply: head + (detail ? `\n\n*Model message: ${detail.replace(/[{}]/g, "")}*` : ""),
      contents: opts.history, drafts: [], trace, timings,
    };
  }
  return { timings, reply: "I hit the tool-call limit for one question. Try asking a narrower question.", contents, drafts, trace };
}


/** Diagnostics for /api/copilot/diag: pings every available Flash model once (tiny prompt) and reports status. No secrets returned. */
export async function copilotDiag(oidc?: string | null) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { gemini_key_present: false, backup_providers: backupProviderNames(oidc) };
  const ai = new GoogleGenAI({ apiKey });
  g.__available = undefined;
  const avail = (await availableFlash(ai as unknown as ModelLister)) ?? [];
  const models = [...new Set([...DEFAULT_CHAIN.filter((m) => avail.includes(m)), ...avail])];
  const results = await Promise.all(models.map(async (model) => {
    const t = Date.now();
    try {
      const r = await ai.models.generateContent({ model, contents: [{ role: "user", parts: [{ text: "Say ok" }] }], config: { maxOutputTokens: 16, httpOptions: { timeout: 20000 } } });
      return { model, status: "ok", ms: Date.now() - t, text: (r.text ?? "").slice(0, 20) };
    } catch (e) {
      const kind = classify(e);
      if (kind === "quota" || kind === "gone") markDead(model);
      return { model, status: kind, ms: Date.now() - t, error: (e as Error).message };
    }
  }));
  return {
    gemini_key_present: true, configured_model: process.env.GEMINI_MODEL ?? null, default_chain: DEFAULT_CHAIN,
    backup_providers: backupProviderNames(oidc), model_in_use: resolvedModel(), dead_models: Object.keys(g.__dead ?? {}).filter(isDead), available_flash: avail, pings: results,
  };
}
