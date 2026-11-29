"use client";
import { useEffect, useState } from "react";
import { Modal } from "./ui";
import { api, useApi, useApp } from "./state";

export type TaskDraft = { id?: number; title?: string; description?: string | null; owner?: string; deadline?: string | null; status?: string; campaign_id?: string | null };
type Camp = { campaign_id: string; campaign_name: string };

export default function TaskForm({ draft, onClose }: { draft: TaskDraft | null; onClose: () => void }) {
  const { bump, toast } = useApp();
  const camps = useApi<Camp[]>(draft ? "/api/campaigns" : null);
  const [f, setF] = useState<TaskDraft>({});
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setF(draft ? { status: "todo", ...draft } : {}); setErr(null); }, [draft]);
  if (!draft) return null;
  const set = (k: keyof TaskDraft, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function save() {
    setSaving(true); setErr(null);
    try {
      const payload = { title: f.title, description: f.description ?? null, owner: f.owner, deadline: f.deadline || null, status: f.status, campaign_id: f.campaign_id || null };
      if (f.id) await api(`/api/tasks/${f.id}`, "PATCH", payload); else await api("/api/tasks", "POST", payload);
      toast(f.id ? "Task updated" : "Task created"); bump(); onClose();
    } catch (e) { setErr((e as Error).message); } finally { setSaving(false); }
  }
  return (
    <Modal open onClose={onClose} title={f.id ? `Edit task #${f.id}` : "New task"}>
      <div className="space-y-2 text-[13px]">
        <label className="block"><span className="eyebrow">Title</span><input className="input w-full" value={f.title ?? ""} onChange={(e) => set("title", e.target.value)} /></label>
        <label className="block"><span className="eyebrow">Description</span><textarea className="input w-full h-24" value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="eyebrow">Owner</span><input className="input w-full" value={f.owner ?? ""} onChange={(e) => set("owner", e.target.value)} /></label>
          <label className="block"><span className="eyebrow">Deadline</span><input type="date" className="input w-full" value={f.deadline ?? ""} onChange={(e) => set("deadline", e.target.value)} /></label>
          <label className="block"><span className="eyebrow">Status</span>
            <select className="input w-full" value={f.status ?? "todo"} onChange={(e) => set("status", e.target.value)}>
              <option value="todo">To do</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="done">Done</option>
            </select></label>
          <label className="block"><span className="eyebrow">Campaign</span>
            <select className="input w-full" value={f.campaign_id ?? ""} onChange={(e) => set("campaign_id", e.target.value)}>
              <option value="">— none —</option>
              {(camps.data ?? []).map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_id} · {c.campaign_name}</option>)}
            </select></label>
        </div>
        {err && <div className="text-stop text-[12px]">{err}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={saving || !f.title?.trim()} onClick={save}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </Modal>
  );
}
