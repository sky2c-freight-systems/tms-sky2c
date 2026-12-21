"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { parseTestFiles, testRunCsv, testRunState, type TestRunItem, type TestRunState } from "@/lib/aes/testRunView";

interface Props {
  portalUrl: string;
  enabled: boolean;
}

const STORE_KEY = "aes-test-files";
const POPUP_BLOCKED = "Your browser blocked the new tab, so nothing was sent. Allow pop-ups for TMS and try again.";

const STATE_STYLE: Record<TestRunState, string> = {
  "Not found": "bg-zinc-200 text-zinc-700",
  "Not filed": "bg-zinc-100 text-zinc-700",
  "Waiting for CBP": "bg-amber-100 text-amber-900",
  Accepted: "bg-green-100 text-green-800",
  Rejected: "bg-red-100 text-red-800",
  "No filing": "bg-red-100 text-red-800",
  "CBP status": "bg-blue-100 text-blue-800",
};

function readStored(): string[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

function store(files: string[]) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(files));
  } catch {
    return;
  }
}

function sendToWindow(windowName: string, targetUrl: string, method: "POST" | "GET", fields: Record<string, string>) {
  const form = document.createElement("form");
  form.method = method.toLowerCase();
  form.action = targetUrl;
  form.target = windowName;
  form.style.display = "none";
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
  form.remove();
}

function when(iso: string | null): string {
  return iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : "";
}

export default function AesTestRunClient({ portalUrl, enabled }: Props) {
  const [files, setFiles] = useState<string[]>([]);
  const [items, setItems] = useState<Record<string, TestRunItem>>({});
  const [typed, setTyped] = useState("");
  const [howMany, setHowMany] = useState(5);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (list: string[]) => {
    if (list.length === 0) {
      setItems({});
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/aes/test-run?files=${encodeURIComponent(list.join(","))}`, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { items?: TestRunItem[]; error?: string } | null;
      if (!res.ok || !data?.items) {
        setNotice(data?.error ?? "TMS couldn't load these shipments. Please try again in a moment.");
        return;
      }
      setItems(Object.fromEntries(data.items.map((i) => [i.fileNumber, i])));
    } catch {
      setNotice("Couldn't reach TMS. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const saved = readStored();
    setFiles(saved);
    void refresh(saved);
  }, [refresh]);

  const waiting = useMemo(() => files.some((f) => items[f] && testRunState(items[f]) === "Waiting for CBP"), [files, items]);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void refresh(files), 15000);
    return () => window.clearInterval(timer);
  }, [waiting, files, refresh]);

  function update(next: string[]) {
    setFiles(next);
    store(next);
    void refresh(next);
  }

  function addTyped() {
    const add = parseTestFiles(typed).filter((f) => !files.includes(f));
    if (add.length === 0) {
      setNotice("Type one or more file numbers, separated by commas.");
      return;
    }
    setNotice(null);
    setTyped("");
    update([...files, ...add].slice(0, 25));
  }

  async function addNext() {
    setNotice(null);
    setBusy("next");
    try {
      const res = await fetch(`/api/aes/test-run?next=PRE_ALERT_SENT&limit=${howMany}&exclude=${encodeURIComponent(files.join(","))}`, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { files?: string[]; error?: string } | null;
      if (!res.ok || !data?.files) setNotice(data?.error ?? "TMS couldn't list the shipments. Please try again.");
      else if (data.files.length === 0) setNotice("No more Pre-Alert Sent shipments to add.");
      else update([...files, ...data.files].slice(0, 25));
    } catch {
      setNotice("Couldn't reach TMS. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function handoff(fileNumber: string, kind: "FILING" | "INQUIRY") {
    setErrors((e) => ({ ...e, [fileNumber]: "" }));
    const windowName = `aes-test-${kind.toLowerCase()}-${fileNumber}-${Date.now()}`;
    const win = window.open("", windowName);
    if (!win) {
      setErrors((e) => ({ ...e, [fileNumber]: POPUP_BLOCKED }));
      return;
    }
    try {
      win.opener = null;
      win.document.title = "Opening AESDirect…";
      win.document.body.textContent = "Opening CBP AESDirect…";
    } catch {
      void 0;
    }
    setBusy(`${kind}:${fileNumber}`);
    try {
      let body: Record<string, unknown> = { fileNumber, kind };
      if (kind === "FILING") {
        const fresh = await fetch(`/api/aes/test-run?files=${encodeURIComponent(fileNumber)}`, { cache: "no-store" });
        const data = (await fresh.json().catch(() => null)) as { items?: TestRunItem[]; error?: string } | null;
        const item = data?.items?.[0];
        if (!fresh.ok || !item?.found) throw new Error(data?.error ?? `Shipment ${fileNumber} not found.`);
        body = { fileNumber, kind, action: "A", expectedHash: item.fieldsHash, prodAcknowledged: false, testFill: true };
      }
      const res = await fetch("/api/aes/handoff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => null)) as { targetUrl?: string; method?: "POST" | "GET"; fields?: Record<string, string>; error?: string } | null;
      if (!res.ok || !data?.targetUrl || !data.fields || !data.method) throw new Error(data?.error ?? "Couldn't save this step in TMS, so nothing was sent to CBP.");
      sendToWindow(windowName, data.targetUrl, data.method, data.fields);
      void refresh(files);
    } catch (err) {
      win.close();
      setErrors((e) => ({ ...e, [fileNumber]: err instanceof Error ? err.message : "Something went wrong. Try again." }));
    } finally {
      setBusy(null);
    }
  }

  function downloadCsv() {
    const blob = new Blob([testRunCsv(files.map((f) => items[f]).filter(Boolean))], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `aes-test-results-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const tally = useMemo(() => {
    const t = new Map<TestRunState, number>();
    for (const f of files) if (items[f]) t.set(testRunState(items[f]), (t.get(testRunState(items[f])) ?? 0) + 1);
    return [...t.entries()];
  }, [files, items]);

  return (
    <div className="mt-5 space-y-5">
      <div className="rounded border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p className="font-medium">Test mode: CBP test environment only. Empty required items are sent with test values and listed in each shipment&apos;s AES history.</p>
        <ol className="mt-2 list-decimal space-y-0.5 pl-5">
          <li>Add shipments below.</li>
          <li>Click <b>File in test mode</b>. AESDirect opens in a new tab with the filing filled in. Sign in to the <a className="underline" href={portalUrl} target="_blank" rel="noreferrer">ACE test portal</a> if it asks, then click <b>Submit Filing</b>.</li>
          <li>Come back here and click <b>Get CBP answer</b>. Accepted (with the ITN) or Rejected shows in the list and is saved in TMS.</li>
        </ol>
      </div>

      {!enabled && <p className="rounded border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-800">AES filing isn&apos;t set up in this TMS. Ask your administrator.</p>}

      <div className="flex flex-wrap items-end gap-4 rounded border border-zinc-200 px-4 py-3 text-sm">
        <label className="flex min-w-[18rem] flex-1 flex-col gap-1">
          <span className="font-medium">File numbers</span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addTyped();
            }}
            placeholder="101062980, 101063517"
            className="rounded border border-zinc-300 px-3 py-2"
          />
        </label>
        <button type="button" onClick={addTyped} className="rounded border border-zinc-300 bg-white px-3 py-2 font-medium hover:bg-zinc-100">Add</button>
        <span className="text-zinc-400">or</span>
        <label className="flex items-center gap-2">
          <span>Add the next</span>
          <input type="number" min={1} max={25} value={howMany} onChange={(e) => setHowMany(Math.min(25, Math.max(1, Number(e.target.value) || 1)))} className="w-16 rounded border border-zinc-300 px-2 py-2" />
          <span>Pre-Alert Sent shipments</span>
        </label>
        <button type="button" disabled={busy === "next"} onClick={() => void addNext()} className="rounded border border-zinc-300 bg-white px-3 py-2 font-medium hover:bg-zinc-100 disabled:opacity-50">Add</button>
      </div>

      {notice && <p className="rounded border border-zinc-300 bg-zinc-50 px-4 py-2 text-sm text-zinc-700" role="status">{notice}</p>}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {tally.map(([state, n]) => (
          <span key={state} className={`rounded px-2 py-1 ${STATE_STYLE[state]}`}>{state}: {n}</span>
        ))}
        <span className="flex-1" />
        <button type="button" onClick={() => void refresh(files)} disabled={loading} className="rounded border border-zinc-300 px-3 py-1 hover:bg-zinc-100 disabled:opacity-50">{loading ? "Refreshing…" : "Refresh"}</button>
        <button type="button" onClick={downloadCsv} disabled={files.length === 0} className="rounded border border-zinc-300 px-3 py-1 hover:bg-zinc-100 disabled:opacity-50">Download results</button>
        <button type="button" onClick={() => update([])} disabled={files.length === 0} className="rounded border border-zinc-300 px-3 py-1 hover:bg-zinc-100 disabled:opacity-50">Clear list</button>
      </div>

      <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] border-collapse text-sm" data-testid="aes-test-table">
        <thead>
          <tr className="border-b border-zinc-300 text-left text-zinc-500">
            <th className="py-2 pr-3">Shipment</th>
            <th className="py-2 pr-3">Empty in TMS</th>
            <th className="py-2 pr-3">CBP answer</th>
            <th className="py-2 pr-3">Actions</th>
          </tr>
        </thead>
        <tbody>
          {files.length === 0 && (
            <tr>
              <td colSpan={4} className="py-6 text-center text-zinc-500">No shipments yet. Add file numbers above.</td>
            </tr>
          )}
          {files.map((f) => {
            const item = items[f];
            const state = item ? testRunState(item) : null;
            return (
              <tr key={f} className="border-b border-zinc-100 align-top" data-testid={`aes-test-row-${f}`}>
                <td className="py-2 pr-3">
                  <a className="font-medium text-blue-700 hover:underline" href={`/shipments/${encodeURIComponent(f)}/aes?testFill=1`} target="_blank" rel="noreferrer">{f}</a>
                  {item?.destination && <div className="text-xs text-zinc-500">To {item.destination}</div>}
                </td>
                <td className="py-2 pr-3">{item?.found ? (item.missing ? `${item.missing} items (test values)` : "None") : ""}</td>
                <td className="py-2 pr-3">
                  {state && <span data-testid="aes-test-state" className={`rounded px-2 py-0.5 font-medium ${STATE_STYLE[state]}`}>{state}</span>}
                  {item?.itn && <div className="mt-1 font-mono text-xs">ITN {item.itn}</div>}
                  {item?.returnedAt && state !== "Waiting for CBP" && <div className="text-xs text-zinc-500">{when(item.returnedAt)}{item.sta ? ` · CBP says ${item.sta}` : ""}</div>}
                  {state === "Waiting for CBP" && <div className="text-xs text-zinc-500">Filed {when(item?.lastFiledAt ?? null)}. Submit it in AESDirect, then get CBP&apos;s answer.</div>}
                  {errors[f] && <div className="mt-1 text-xs text-red-700" role="alert">{errors[f]}</div>}
                </td>
                <td className="py-2 pr-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!enabled || !item?.found || state === "Accepted" || busy !== null}
                      onClick={() => void handoff(f, "FILING")}
                      className="rounded bg-brand px-3 py-1 font-medium text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === `FILING:${f}` ? "Opening…" : "File in test mode"}
                    </button>
                    <button
                      type="button"
                      disabled={!enabled || !item?.found || !item.lastFiledAt || busy !== null}
                      onClick={() => void handoff(f, "INQUIRY")}
                      className="rounded border border-zinc-300 px-3 py-1 font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === `INQUIRY:${f}` ? "Opening…" : "Get CBP answer"}
                    </button>
                    <button type="button" onClick={() => update(files.filter((x) => x !== f))} className="rounded px-2 py-1 text-zinc-500 hover:bg-zinc-100">Remove</button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}
