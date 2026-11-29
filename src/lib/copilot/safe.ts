import { db } from "../db";

// Relations the copilot may read through query_sql. Everything is read-only.
export const SQL_WHITELIST = new Set([
  "campaigns", "daily_marketing", "people", "interactions", "registrations", "registration_history", "checkins",
  "targets", "event", "tasks", "bet_tracking", "v_external_people", "v_registration_facts", "v_external_visitors",
  // functions (relations inside them are checked too)
  "f_kpis", "f_campaign_metrics", "f_daily", "f_registration_status", "f_visitors", "f_targets",
]);
const ROW_CAP = 200;

const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|vacuum|analyze|call|do|execute|prepare|deallocate|listen|notify|unlisten|set|reset|lock|comment|refresh|cluster|reindex|discard|checkpoint|load|import|into)\b/i;
const FORBIDDEN_FN = /\b(pg_\w+|lo_\w+|dblink\w*|current_setting|set_config|query_to_xml\w*|xpath|txid_\w+|inet_\w+|version)\s*\(/i;

export function checkSqlText(q: string): string {
  let s = (q || "").trim();
  while (s.endsWith(";")) s = s.slice(0, -1).trim();
  if (!s) throw new Error("Empty query.");
  if (s.length > 4000) throw new Error("Query too long (max 4000 chars).");
  if (/--|\/\*/.test(s)) throw new Error("Comments are not allowed.");
  if (s.includes(";")) throw new Error("Only a single statement is allowed.");
  if (!/^(select|with)\b/i.test(s)) throw new Error("Only SELECT (or WITH … SELECT) queries are allowed.");
  // strip string literals before keyword checks so values like 'deleted' don't trip the filter
  const bare = s.replace(/'(?:[^']|'')*'/g, "''");
  const m = bare.match(FORBIDDEN);
  if (m) throw new Error(`Keyword "${m[1]}" is not allowed in read-only queries.`);
  const f = bare.match(FORBIDDEN_FN);
  if (f) throw new Error(`Function "${f[1]}" is not allowed.`);
  if (/\b(pg_catalog|information_schema|raw_\w+|meta|change_log)\b/i.test(bare)) throw new Error("That relation is not in the whitelist.");
  return s;
}

function collectRelations(node: unknown, out: Set<string>) {
  if (Array.isArray(node)) node.forEach((n) => collectRelations(n, out));
  else if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (typeof o["Relation Name"] === "string") {
      if (o["Schema"] && o["Schema"] !== "public") out.add(`${o["Schema"]}.${o["Relation Name"]}`);
      else out.add(o["Relation Name"] as string);
    }
    if (typeof o["Function Name"] === "string") out.add(o["Function Name"] as string);
    for (const v of Object.values(o)) if (v && typeof v === "object") collectRelations(v, out);
  }
}

function jsonable(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return Number(v);
  return v;
}

export async function runReadOnlySql(q: string) {
  const s = checkSqlText(q);
  const sql = await db();
  return sql.begin("read only", async (tx) => {
    await tx`set local statement_timeout = 8000`;
    const plan = await tx.unsafe(`explain (format json) ${s}`);
    const rels = new Set<string>();
    collectRelations(plan, rels);
    // "generate_series" and set-returning builtins inside our own functions are fine
    const bad = [...rels].filter((r) => !SQL_WHITELIST.has(r) && !["generate_series", "unnest"].includes(r));
    if (bad.length) throw new Error(`Relation(s) not whitelisted: ${bad.join(", ")}. Allowed: ${[...SQL_WHITELIST].join(", ")}`);
    const rows = await tx.unsafe(`select * from (${s}) as _q limit ${ROW_CAP + 1}`);
    const truncated = rows.length > ROW_CAP;
    const data = rows.slice(0, ROW_CAP).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, jsonable(v)])));
    return { row_count: data.length, truncated, row_cap: ROW_CAP, rows: data };
  });
}

// ---------------- safe arithmetic (no eval) ----------------
export function calc(expr: string): number {
  const src = expr.replace(/₹/g, "").replace(/(\d)_(?=\d)/g, "$1");
  let i = 0;
  const peek = () => src[i];
  const ws = () => { while (/\s/.test(src[i] ?? "")) i++; };
  const FN: Record<string, (...a: number[]) => number> = {
    min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d,
    log: Math.log, exp: Math.exp, pow: Math.pow, ceil: Math.ceil, floor: Math.floor,
  };
  function primary(): number {
    ws();
    if (peek() === "(") { i++; const v = add(); ws(); if (src[i++] !== ")") throw new Error("Missing )"); return v; }
    if (peek() === "-") { i++; return -unary(); }
    if (peek() === "+") { i++; return unary(); }
    const num = /^\d*\.?\d+(e[+-]?\d+)?%?/i.exec(src.slice(i));
    if (num) { i += num[0].length; const s = num[0]; return s.endsWith("%") ? parseFloat(s) / 100 : parseFloat(s); }
    const id = /^[a-z]+/i.exec(src.slice(i));
    if (id && FN[id[0].toLowerCase()]) {
      i += id[0].length; ws();
      if (src[i++] !== "(") throw new Error("Expected (");
      const args = [add()];
      ws();
      while (peek() === ",") { i++; args.push(add()); ws(); }
      if (src[i++] !== ")") throw new Error("Missing )");
      return FN[id[0].toLowerCase()](...args);
    }
    throw new Error(`Unexpected token at ${i}: "${src.slice(i, i + 10)}"`);
  }
  function unary(): number { return primary(); }
  function power(): number { const b = unary(); ws(); if (peek() === "^") { i++; return Math.pow(b, power()); } return b; }
  function mul(): number {
    let v = power();
    for (;;) { ws(); const c = peek(); if (c === "*" || c === "/") { i++; const r = power(); v = c === "*" ? v * r : v / r; } else return v; }
  }
  function add(): number {
    let v = mul();
    for (;;) { ws(); const c = peek(); if (c === "+" || c === "-") { i++; const r = mul(); v = c === "+" ? v + r : v - r; } else return v; }
  }
  const v = add();
  ws();
  if (i < src.length) throw new Error(`Unexpected trailing input: "${src.slice(i)}"`);
  if (!Number.isFinite(v)) throw new Error("Result is not a finite number (division by zero?)");
  return v;
}
