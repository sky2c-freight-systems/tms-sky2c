"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, FileSpreadsheet, Undo2 } from "lucide-react";
import Dialog from "@/components/Dialog";
import LoadingOverlay from "@/components/LoadingOverlay";
import ClientExcelImport from "../ClientExcelImport";

type Status = "running" | "interrupted" | "committed" | "failed" | "undoing" | "undone";

interface UndoResult {
  deleted: number;
  keptUsed: number;
  keptEdited: number;
  restored: number;
  restoreSkipped: number;
  by: string | null;
  at: string;
}

interface ImportItem {
  id: string;
  fileName: string;
  startedBy: string | null;
  startedAt: string;
  finishedAt: string | null;
  undoneAt: string | null;
  status: Status;
  mode: string | null;
  rowCount: number;
  added: number;
  updated: number | null;
  unchanged: number;
  skipped: number;
  undo: UndoResult | null;
}

const STATUS: Record<Status, { label: string; cls: string }> = {
  committed: { label: "Completed", cls: "bg-green-50 text-green-700 ring-green-600/20" },
  running: { label: "In progress", cls: "bg-amber-50 text-amber-700 ring-amber-600/20" },
  undoing: { label: "Undoing", cls: "bg-amber-50 text-amber-700 ring-amber-600/20" },
  interrupted: { label: "Interrupted", cls: "bg-zinc-100 text-zinc-600 ring-zinc-500/20" },
  failed: { label: "Failed", cls: "bg-red-50 text-red-700 ring-red-600/20" },
  undone: { label: "Undone", cls: "bg-zinc-100 text-zinc-600 ring-zinc-500/20" },
};

const BTN_PRIMARY = "rounded-md bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50";
const BTN_SECONDARY = "rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50";
const BTN_DANGER = "rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50";

function when(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function person(s: string | null): string {
  if (!s) return "—";
  return s.replace(/\s*<.*>$/, "");
}

function canUndo(i: ImportItem): boolean {
  return i.status === "committed" || i.status === "failed" || i.status === "interrupted";
}

export default function ClientImportHistoryPage() {
  const [items, setItems] = useState<ImportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [undoing, setUndoing] = useState<ImportItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/clients/imports", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? `Couldn't load the import history (${res.status}).`);
      else {
        setError("");
        setItems(data.items);
      }
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/clients/imports", { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }))
      .then(({ ok, status, data }) => {
        if (cancelled) return;
        if (!ok) setError(data.error ?? `Couldn't load the import history (${status}).`);
        else setItems(data.items);
      })
      .catch(() => !cancelled && setError("Couldn't reach the server."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-6xl p-6">
      <Link href="/clients" className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Clients
      </Link>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">Import history</h1>
          <p className="text-sm text-zinc-500">Every client import from Excel, newest first. Undo removes the clients an import added and restores the ones it changed.</p>
        </div>
        <button type="button" className={BTN_PRIMARY} onClick={() => setShowImport(true)}>
          Import clients
        </button>
      </div>

      {error && <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">{error}</p>}

      <div className="relative overflow-hidden rounded-lg border border-zinc-200 bg-white">
        <LoadingOverlay show={loading} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">File</th>
                <th className="px-4 py-2.5 text-left font-medium">Imported by</th>
                <th className="px-4 py-2.5 text-left font-medium">Date</th>
                <th className="px-4 py-2.5 text-right font-medium">Added</th>
                <th className="px-4 py-2.5 text-right font-medium">Updated</th>
                <th className="px-4 py-2.5 text-right font-medium">Skipped</th>
                <th className="px-4 py-2.5 text-left font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {items.map((i) => (
                <tr key={i.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="flex items-start gap-2">
                      <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-green-700" />
                      <div className="min-w-0">
                        <p className="break-all font-medium text-ink">{i.fileName}</p>
                        <p className="text-xs text-zinc-500">
                          {i.rowCount.toLocaleString()} rows · {i.mode === "replace" ? "Replace values" : "Fill empty fields"}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{person(i.startedBy)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-zinc-700">{when(i.startedAt)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{i.added.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{i.updated === null ? "—" : i.updated.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{i.skipped.toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS[i.status].cls}`}>
                      {STATUS[i.status].label}
                    </span>
                    {i.undo && (
                      <p className="mt-1 text-xs text-zinc-500">
                        {when(i.undoneAt ?? i.undo.at)} by {person(i.undo.by)}
                        <br />
                        {i.undo.deleted.toLocaleString()} removed, {i.undo.restored.toLocaleString()} restored
                        {i.undo.keptUsed + i.undo.keptEdited > 0 && `, ${(i.undo.keptUsed + i.undo.keptEdited).toLocaleString()} kept`}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canUndo(i) && (
                      <button
                        type="button"
                        onClick={() => setUndoing(i)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                      >
                        <Undo2 className="h-3.5 w-3.5" /> Undo import
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && items.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-zinc-500">
                    No imports yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showImport && <ClientExcelImport onClose={() => setShowImport(false)} onImported={load} />}
      {undoing && (
        <UndoDialog
          item={undoing}
          onClose={() => setUndoing(null)}
          onDone={() => {
            load();
          }}
        />
      )}
    </div>
  );
}

function UndoDialog({ item, onClose, onDone }: { item: ImportItem; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<UndoResult | null>(null);

  async function run() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/clients/imports/${item.id}/undo`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? `Undo failed (${res.status}).`);
      else {
        setResult(data);
        onDone();
      }
    } catch {
      setError("Couldn't reach the server. Refresh the page to see whether the undo finished.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={result ? "Import undone" : "Undo this import?"}
      subtitle={`${item.fileName} · ${when(item.startedAt)}`}
      onClose={onClose}
      locked={busy}
      size="md"
      footer={
        result ? (
          <button type="button" className={BTN_PRIMARY} onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="button" className={BTN_DANGER} disabled={busy} onClick={run}>
              {busy ? "Undoing…" : "Undo import"}
            </button>
          </>
        )
      }
    >
      {error && <p className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-red-800">{error}</p>}
      {result ? (
        <ul className="list-disc space-y-1 pl-5 text-zinc-700">
          <li>{result.deleted.toLocaleString()} clients added by this import were removed.</li>
          <li>{result.restored.toLocaleString()} updated clients were restored to their earlier values.</li>
          {result.keptUsed > 0 && <li>{result.keptUsed.toLocaleString()} added clients were kept because shipments, quotes, invoices or customer logins use them.</li>}
          {result.keptEdited > 0 && <li>{result.keptEdited.toLocaleString()} added clients were kept because someone edited them after the import.</li>}
          {result.restoreSkipped > 0 && <li>{result.restoreSkipped.toLocaleString()} updated clients were left as they are because they were edited again after the import.</li>}
        </ul>
      ) : (
        <div className="space-y-3 text-zinc-700">
          <p>This will:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Remove the <b>{item.added.toLocaleString()}</b> clients this import added.
            </li>
            <li>
              Restore the {item.updated === null ? "" : <b>{item.updated.toLocaleString()} </b>}clients it changed to their earlier values.
            </li>
          </ul>
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-900">
            Clients already used in shipments, quotes, invoices or customer logins, and clients edited after the import, are kept. This can&apos;t be reversed; import the file again if needed.
          </p>
          {busy && <p className="text-xs text-zinc-500">Large imports can take a few minutes. Keep this window open.</p>}
        </div>
      )}
    </Dialog>
  );
}
