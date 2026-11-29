import type { Content } from "@google/genai";
import { TOOL_DECLARATIONS, runTool, type Draft } from "./tools";
import type { TraceItem } from "./agent";

/**
 * Backup LLM providers, tried when every Gemini model fails (quota / busy).
 * All speak the OpenAI chat-completions API with tool calling, so one loop serves them all.
 * Each provider is enabled only if its credential is present. Models are env-overridable (comma list).
 */
type Provider = { name: string; base: string; key: string; models: string[] };

const list = (v: string | undefined, d: string[]) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : d);

export function providers(oidc?: string | null): Provider[] {
  const out: Provider[] = [];
  const e = process.env;
  if (e.GROQ_API_KEY) out.push({ name: "groq", base: "https://api.groq.com/openai/v1", key: e.GROQ_API_KEY, models: list(e.GROQ_MODEL, ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "openai/gpt-oss-20b"]) });
  if (e.CEREBRAS_API_KEY) out.push({ name: "cerebras", base: "https://api.cerebras.ai/v1", key: e.CEREBRAS_API_KEY, models: list(e.CEREBRAS_MODEL, ["gpt-oss-120b", "llama-3.3-70b"]) });
  if (e.OPENROUTER_API_KEY) out.push({ name: "openrouter", base: "https://openrouter.ai/api/v1", key: e.OPENROUTER_API_KEY, models: list(e.OPENROUTER_MODEL, ["openai/gpt-oss-120b:free", "meta-llama/llama-3.3-70b-instruct:free", "openai/gpt-oss-20b:free"]) });
  if (e.OPENAI_API_KEY) out.push({ name: "openai", base: e.OPENAI_BASE_URL || "https://api.openai.com/v1", key: e.OPENAI_API_KEY, models: list(e.OPENAI_MODEL, ["gpt-4o-mini"]) });
  // Vercel AI Gateway: API key if set, else the deployment's OIDC token (no key needed on Vercel).
  const gw = e.AI_GATEWAY_API_KEY || oidc || e.VERCEL_OIDC_TOKEN;
  if (gw && e.AI_GATEWAY_DISABLED !== "1") out.push({ name: "vercel-ai-gateway", base: "https://ai-gateway.vercel.sh/v1", key: gw, models: list(e.AI_GATEWAY_MODEL, ["openai/gpt-4o-mini", "google/gemini-2.5-flash-lite", "meta/llama-3.3-70b"]) });
  return out;
}

type Msg = { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string };
type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

const TOOLS = TOOL_DECLARATIONS.map((t) => ({
  type: "function" as const,
  function: { name: t.name, description: t.description, parameters: (t as { parametersJsonSchema?: unknown }).parametersJsonSchema ?? { type: "object", properties: {} } },
}));

/** Gemini-format history → plain text turns (tool calls from earlier turns are dropped; numbers are re-fetched anyway). */
function toMessages(history: Content[]): Msg[] {
  const out: Msg[] = [];
  for (const c of history.slice(-20)) {
    const text = (c.parts ?? []).map((p) => (p.thought ? "" : p.text ?? "")).join("").trim();
    if (!text) continue;
    out.push({ role: c.role === "model" ? "assistant" : "user", content: text.slice(0, 4000) });
  }
  return out;
}

async function chat(p: Provider, model: string, messages: Msg[], timeoutMs: number) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${p.base}/chat/completions`, {
      method: "POST",
      signal: ctl.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
      body: JSON.stringify({ model, messages, tools: TOOLS, tool_choice: "auto", temperature: 0.2, max_tokens: 1500 }),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`${p.name} ${model} HTTP ${r.status}: ${txt.slice(0, 300)}`);
    const j = JSON.parse(txt);
    return j.choices?.[0]?.message as { content?: string | null; tool_calls?: ToolCall[] } | undefined;
  } finally {
    clearTimeout(t);
  }
}

export async function runBackupLLM(opts: {
  history: Content[]; message: string; system: string; asOf: string; oidc?: string | null; deadline: number;
}): Promise<null | { reply: string; model: string; drafts: Draft[]; trace: TraceItem[]; errors: string[] }> {
  const errors: string[] = [];
  for (const p of providers(opts.oidc)) {
    for (const model of p.models) {
      if (Date.now() > opts.deadline - 5000) return null;
      const drafts: Draft[] = [];
      const trace: TraceItem[] = [];
      const messages: Msg[] = [{ role: "system", content: opts.system }, ...toMessages(opts.history), { role: "user", content: opts.message }];
      try {
        for (let round = 0; round < 8; round++) {
          const left = opts.deadline - Date.now();
          if (left < 4000) throw new Error("time budget exhausted");
          const m = await chat(p, model, messages, Math.min(25000, left - 2000));
          if (!m) throw new Error(`${p.name} ${model}: empty response`);
          const calls = m.tool_calls ?? [];
          if (!calls.length) {
            const reply = (m.content ?? "").trim();
            if (!reply) throw new Error(`${p.name} ${model}: no text`);
            return { reply, model: `${p.name}:${model}`, drafts, trace, errors };
          }
          messages.push({ role: "assistant", content: m.content ?? null, tool_calls: calls });
          for (const c of calls) {
            const t0 = Date.now();
            let args: Record<string, unknown> = {};
            try { args = c.function.arguments ? JSON.parse(c.function.arguments) : {}; } catch { /* bad json → empty args */ }
            let result: unknown; let ok = true;
            try {
              result = await runTool(c.function.name, args, { asOf: opts.asOf, drafts });
              if (result && typeof result === "object" && "error" in (result as object)) ok = false;
            } catch (e) { ok = false; result = { error: (e as Error).message }; }
            const json = JSON.stringify(result ?? null);
            trace.push({ tool: c.function.name, args, ok, ms: Date.now() - t0, preview: json.slice(0, 300) });
            messages.push({ role: "tool", tool_call_id: c.id, content: json.slice(0, 12000) });
          }
        }
        throw new Error(`${p.name} ${model}: tool-call limit`);
      } catch (e) {
        const msg = (e as Error).message.replace(/Bearer\s+\S+/g, "Bearer ***");
        errors.push(msg.slice(0, 200));
        console.error("backup llm", msg.slice(0, 300));
      }
    }
  }
  return errors.length ? { reply: "", model: "", drafts: [], trace: [], errors } : null;
}

/** Diag: which backup providers are configured (names only, never keys). */
export function backupProviderNames(oidc?: string | null) {
  return providers(oidc).map((p) => ({ provider: p.name, models: p.models }));
}
