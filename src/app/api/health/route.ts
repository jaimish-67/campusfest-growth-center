import { ensureReady, dbStatus } from "@/lib/db";
import { ok } from "@/lib/http";
import { GEMINI_MODEL, resolvedModel } from "@/lib/copilot/agent";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
// GET /api/health            -> status (and triggers auto-schema + seed if the DB is empty)
// GET /api/health?seed=0     -> status only
export async function GET(req: Request) {
  const seed = new URL(req.url).searchParams.get("seed") !== "0";
  let seed_error: string | null = null;
  if (seed) {
    try { await ensureReady(); } catch (e) { seed_error = (e as Error).message.replace(/postgres(ql)?:\/\/[^\s]+/gi, "<redacted-url>").slice(0, 300); }
  }
  const s = await dbStatus();
  return ok({
    db: s.db,
    seeded: s.seeded,
    schema_version: s.schema_version,
    ...(seed_error ? { seed_error } : {}),
    gemini_key_present: Boolean(process.env.GEMINI_API_KEY),
    model: GEMINI_MODEL(),
    model_in_use: resolvedModel(),
    database_url_present: Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL),
  });
}
