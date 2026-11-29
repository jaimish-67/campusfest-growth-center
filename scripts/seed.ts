// npm run seed           -> create schema + seed if empty
// npm run seed -- --reset -> rebuild working tables from the raw (original) tables, wiping tasks
import { ensureReady, resetToOriginal, getSql } from "../src/lib/db";

async function main() {
  const t = Date.now();
  await ensureReady();
  if (process.argv.includes("--reset")) await resetToOriginal(true);
  const sql = getSql();
  const counts = await sql`select
    (select count(*)::int from raw_people) raw_people, (select count(*)::int from people) people,
    (select count(*)::int from raw_checkins) raw_checkins, (select count(*)::int from checkins) checkins,
    (select count(*)::int from daily_marketing) daily_marketing, (select count(*)::int from campaigns) campaigns`;
  console.log("ready in", Date.now() - t, "ms", counts[0]);
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
