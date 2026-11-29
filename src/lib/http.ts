import { NextResponse } from "next/server";
import { BadRequest } from "./crud";

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function handle(fn: () => Promise<unknown>, status = 200) {
  try {
    return ok(await fn(), status);
  } catch (e) {
    const err = e as Error;
    if (err instanceof BadRequest) return ok({ error: err.message }, 400);
    console.error(err);
    const msg = /DATABASE_URL/.test(err.message) ? err.message : `Server error: ${err.message}`;
    return ok({ error: msg }, 500);
  }
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? b : {};
  } catch {
    throw new BadRequest("Invalid JSON body");
  }
}
