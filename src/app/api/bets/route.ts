import { db, logChange } from "@/lib/db";
import { handle, body } from "@/lib/http";
import { BETS, evaluateBet } from "@/lib/rules";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
async function list() {
  const sql = await db();
  const rows = await sql`select bet_key, values, updated_at from bet_tracking`;
  return BETS.map((b) => {
    const r = rows.find((x) => x.bet_key === b.key);
    const values = (r?.values ?? {}) as Record<string, unknown>;
    return { ...b, values, updated_at: r?.updated_at ?? null, ...evaluateBet(b.key, values) };
  });
}
export async function GET() { return handle(list); }
export async function PUT(req: Request) {
  return handle(async () => {
    const b = await body(req);
    const key = String(b.bet_key ?? "");
    const def = BETS.find((x) => x.key === key);
    if (!def) throw new Error("unknown bet");
    const vals: Record<string, number | null> = {};
    const input = (b.values ?? {}) as Record<string, unknown>;
    for (const f of def.fields) { const v = input[f.key]; vals[f.key] = v === "" || v === null || v === undefined || !isFinite(Number(v)) ? null : Number(v); }
    const sql = await db();
    await sql`insert into bet_tracking (bet_key, values, updated_at) values (${key}, ${sql.json(vals)}, now())
      on conflict (bet_key) do update set values = excluded.values, updated_at = now()`;
    await logChange("bet", key, "update", vals);
    return list();
  });
}
