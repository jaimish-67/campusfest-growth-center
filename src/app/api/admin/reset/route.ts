import { resetToOriginal } from "@/lib/db";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(req: Request) {
  return handle(async () => {
    const b = await body(req).catch(() => ({} as Record<string, unknown>));
    await resetToOriginal(b.keep_tasks !== true);
    return { ok: true, message: "Working tables rebuilt from the original source data." };
  });
}
