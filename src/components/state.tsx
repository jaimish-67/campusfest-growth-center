"use client";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export const HISTORY_START = "2025-01-15";
export const HISTORY_END = "2025-04-20";

type Ctx = {
  asOf: string; setAsOf: (d: string) => void;
  version: number; bump: () => void;
  copilotOpen: boolean; setCopilotOpen: (b: boolean) => void;
  ask: (q: string) => void; pendingAsk: string | null; clearAsk: () => void;
  toast: (m: string) => void; toastMsg: string | null;
};
const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [asOf, setAsOfState] = useState(HISTORY_END);
  const [version, setVersion] = useState(0);
  const [copilotOpen, setCopilotOpen] = useState(true);
  const [pendingAsk, setPendingAsk] = useState<string | null>(null);
  const [toastMsg, setToast] = useState<string | null>(null);
  useEffect(() => {
    const s = localStorage.getItem("cf_asof");
    if (s && s >= HISTORY_START && s <= HISTORY_END) setAsOfState(s);
    const c = localStorage.getItem("cf_copilot");
    if (c === "0") setCopilotOpen(false);
  }, []);
  const setAsOf = useCallback((d: string) => { setAsOfState(d); localStorage.setItem("cf_asof", d); }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const toast = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(null), 3000); }, []);
  const value: Ctx = {
    asOf, setAsOf, version, bump, copilotOpen,
    setCopilotOpen: (b) => { setCopilotOpen(b); localStorage.setItem("cf_copilot", b ? "1" : "0"); },
    ask: (q) => { setCopilotOpen(true); setPendingAsk(q); }, pendingAsk, clearAsk: () => setPendingAsk(null),
    toast, toastMsg,
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

export function useApi<T = unknown>(url: string | null) {
  const { version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [local, setLocal] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancel = false;
    setLoading(true);
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
        if (cancel) return;
        if (!r.ok || (j && typeof j === "object" && "error" in j && !Array.isArray(j))) { setError(j.error ?? `HTTP ${r.status}`); }
        else { setData(j as T); setError(null); }
      })
      .catch((e) => !cancel && setError(String(e)))
      .finally(() => !cancel && setLoading(false));
    return () => { cancel = true; };
  }, [url, version, local]);
  return { data, error, loading, reload: () => setLocal((x) => x + 1) };
}

export async function api<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok || (j && typeof j === "object" && !Array.isArray(j) && "error" in j && j.error)) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}
