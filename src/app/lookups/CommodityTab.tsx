"use client";

import { useCallback, useEffect, useState, type SubmitEvent } from "react";
import LoadingOverlay from "@/components/LoadingOverlay";

interface CommodityRow {
  id: string;
  name: string;
  hsCode: string | null;
  description: string | null;
  isActive: boolean;
}

interface Draft {
  name: string;
  hsCode: string;
  description: string;
}

const emptyDraft: Draft = { name: "", hsCode: "", description: "" };
const SMALL_BTN = "rounded border border-zinc-300 px-2 py-0.5 text-xs hover:bg-zinc-100 dark:border-zinc-700";

async function errorText(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => ({}));
  return body.error ?? fallback;
}

export default function CommodityTab() {
  const [rows, setRows] = useState<CommodityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newRow, setNewRow] = useState<Draft>(emptyDraft);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRow, setEditRow] = useState<Draft>(emptyDraft);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/commodities?limit=500", { cache: "no-store" });
      if (res.ok) setRows((await res.json()).items ?? []);
      else setError(await errorText(res, "Failed to load commodities"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/commodities?limit=500", { cache: "no-store" })
      .then(async (res) => (res.ok ? (await res.json()).items ?? [] : Promise.reject(await errorText(res, "Failed to load commodities"))))
      .then((items: CommodityRow[]) => !cancelled && setRows(items))
      .catch((msg) => !cancelled && setError(typeof msg === "string" ? msg : "Failed to load commodities"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  async function submitNew(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newRow.name.trim()) {
      setError("Commodity is required");
      return;
    }
    setAdding(true);
    setError(null);
    try {
      const res = await fetch("/api/commodities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newRow),
      });
      if (!res.ok) throw new Error(await errorText(res, "Failed to add commodity"));
      setNewRow(emptyDraft);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add commodity");
    } finally {
      setAdding(false);
    }
  }

  function startEdit(row: CommodityRow) {
    setEditingId(row.id);
    setEditRow({ name: row.name, hsCode: row.hsCode ?? "", description: row.description ?? "" });
  }

  async function patch(id: string, body: Record<string, unknown>) {
    setSavingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/commodities/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await errorText(res, "Failed to save"));
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}

      <form onSubmit={submitNew} className="mb-4 flex flex-col gap-2 rounded border border-dashed border-zinc-300 p-3 sm:flex-row sm:items-end dark:border-zinc-700">
        <div className="grid flex-1 grid-cols-3 gap-2">
          <div>
            <label className="ui-label mb-1 block">Commodity</label>
            <input className="ui-input w-full" value={newRow.name} maxLength={300} onChange={(e) => setNewRow({ ...newRow, name: e.target.value })} disabled={adding} />
          </div>
          <div>
            <label className="ui-label mb-1 block">HS Code</label>
            <input
              className="ui-input w-full font-mono"
              value={newRow.hsCode}
              maxLength={20}
              placeholder="e.g. 8413.91"
              onChange={(e) => setNewRow({ ...newRow, hsCode: e.target.value })}
              disabled={adding}
            />
          </div>
          <div>
            <label className="ui-label mb-1 block">Description</label>
            <input className="ui-input w-full" value={newRow.description} maxLength={1000} onChange={(e) => setNewRow({ ...newRow, description: e.target.value })} disabled={adding} />
          </div>
        </div>
        <button
          type="submit"
          disabled={adding}
          className="h-fit rounded bg-brand px-3 py-1.5 text-sm text-white hover:bg-brand-dark disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {adding ? "Adding..." : "Add"}
        </button>
      </form>

      <div className="relative overflow-auto rounded border border-zinc-200 dark:border-zinc-800">
        <LoadingOverlay show={loading} />
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 dark:bg-zinc-800">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Commodity</th>
              <th className="px-3 py-2 text-left font-medium">HS Code</th>
              <th className="px-3 py-2 text-left font-medium">Description</th>
              <th className="px-3 py-2 text-left font-medium">Status</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) =>
              editingId === row.id ? (
                <tr key={row.id} className="border-t border-zinc-100 dark:border-zinc-800">
                  <td className="px-3 py-2">
                    <input className="ui-input ui-input-sm w-full" value={editRow.name} maxLength={300} onChange={(e) => setEditRow({ ...editRow, name: e.target.value })} />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      className="ui-input ui-input-sm w-28 font-mono"
                      value={editRow.hsCode}
                      maxLength={20}
                      onChange={(e) => setEditRow({ ...editRow, hsCode: e.target.value })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      className="ui-input ui-input-sm w-full"
                      value={editRow.description}
                      maxLength={1000}
                      onChange={(e) => setEditRow({ ...editRow, description: e.target.value })}
                    />
                  </td>
                  <td className="px-3 py-2 text-zinc-500">{row.isActive ? "Active" : "Inactive"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => void patch(row.id, { ...editRow })}
                      disabled={savingId === row.id || !editRow.name.trim()}
                      className={`mr-2 ${SMALL_BTN}`}
                    >
                      Save
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className={SMALL_BTN}>
                      Cancel
                    </button>
                  </td>
                </tr>
              ) : (
                <tr key={row.id} className="border-t border-zinc-100 dark:border-zinc-800">
                  <td className="px-3 py-2">{row.name}</td>
                  <td className="px-3 py-2 font-mono text-xs">{row.hsCode ?? ""}</td>
                  <td className="px-3 py-2 text-zinc-600">{row.description ?? ""}</td>
                  <td className="px-3 py-2">
                    {row.isActive ? <span className="text-green-700 dark:text-green-500">Active</span> : <span className="text-zinc-400">Inactive</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <button type="button" onClick={() => startEdit(row)} className={`mr-2 ${SMALL_BTN}`}>
                      Edit
                    </button>
                    <button type="button" onClick={() => void patch(row.id, { isActive: !row.isActive })} disabled={savingId === row.id} className={SMALL_BTN}>
                      {row.isActive ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ),
            )}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                  No values in this category yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
