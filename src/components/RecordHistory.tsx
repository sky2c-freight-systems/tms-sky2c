"use client";

import { useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { useCan } from "@/components/AccessProvider";
import ActivityFeed, { type ActivityEntry } from "@/components/ActivityFeed";
import Dialog from "@/components/Dialog";

const PAGE_SIZE = 25;

export default function RecordHistory({
  recordType,
  recordId,
  recordLabel,
  title,
}: {
  recordType: string;
  recordId?: string | null;
  recordLabel?: string | null;
  title?: string;
}) {
  const allowed = useCan("activity.view");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!allowed || (!recordId && !recordLabel)) return null;

  async function load(next: number) {
    setLoading(true);
    const params = new URLSearchParams({ recordType, page: String(next), pageSize: String(PAGE_SIZE) });
    if (recordId) params.set("recordId", recordId);
    if (recordLabel) params.set("recordLabel", recordLabel);
    try {
      const res = await fetch(`/api/activity?${params}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? `Couldn't load the history (${res.status}).`);
        return;
      }
      setError("");
      setItems((prev) => (next === 1 ? data.items : [...prev, ...data.items]));
      setTotal(data.total);
      setPage(next);
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setLoading(false);
    }
  }

  function show() {
    setOpen(true);
    void load(1);
  }

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
      >
        <History className="h-4 w-4" /> History
      </button>
      {open && (
        <Dialog
          title={title ?? "History"}
          subtitle={page > 0 ? `${total.toLocaleString()} ${total === 1 ? "entry" : "entries"}` : undefined}
          onClose={() => setOpen(false)}
          size="lg"
          header={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void load(1)}
                disabled={loading}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
          }
        >
          <div className="-mx-5 -my-4">
            {error && <p className="px-4 py-3 text-sm text-red-700">{error}</p>}
            {!error && page > 0 && items.length === 0 && <p className="px-4 py-10 text-center text-sm text-zinc-500">No activity recorded yet.</p>}
            {items.length > 0 && <ActivityFeed items={items} showModule={false} />}
            {loading && <p className="px-4 py-3 text-sm text-zinc-500">Loading…</p>}
            {!loading && items.length < total && (
              <div className="border-t border-zinc-100 px-4 py-2.5 text-center">
                <button type="button" onClick={() => void load(page + 1)} className="text-sm font-medium text-brand hover:underline">
                  Show older
                </button>
              </div>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
