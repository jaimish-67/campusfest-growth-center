import { updateTask, deleteTask, BadRequest } from "@/lib/crud";
import { handle, body } from "@/lib/http";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };
const num = (s: string) => { const n = Number(s); if (!Number.isInteger(n)) throw new BadRequest("bad task id"); return n; };
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => updateTask(num(id), await body(req)));
}
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => { await deleteTask(num(id)); return { deleted: id }; });
}
