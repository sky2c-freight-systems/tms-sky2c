"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import ActivityFeed, { MODULE_LABELS, type ActivityEntry } from "@/components/ActivityFeed";
import LoadingOverlay from "@/components/LoadingOverlay";

const PAGE_SIZE = 50;

const SOURCES: { value: string; label: string }[] = [
  { value: "user", label: "Staff user" },
  { value: "zoho", label: "Zoho Desk" },
  { value: "system", label: "System (automatic)" },
  { value: "quickbooks", label: "QuickBooks" },
  { value: "customer", label: "Customer portal" },
];

const INPUT = "h-9 rounded-md border border-zinc-300 bg-white px-2.5 text-sm text-ink focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand";

interface Filters {
  q: string;
  user: string;
  module: string;
  actorType: string;
  from: string;
  to: string;
}

const EMPTY: Filters = { q: "", user: "", module: "", actorType: "", from: "", to: "" };

function toParams(f: Filters, page: number): URLSearchParams {
  const p = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  for (const [k, v] of Object.entries(f)) if (v.trim()) p.set(k, v.trim());
  return p;
}

export default function ActivityLogPage() {
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const params = useMemo(() => toParams(filters, page), [filters, page]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/activity?${params}`, { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }))
      .then(({ ok, status, data }) => {
        if (cancelled) return;
        if (!ok) setError(data.error ?? `Couldn't load the activity log (${status}).`);
        else {
          setError("");
          setItems(data.items);
          setTotal(data.total);
        }
      })
      .catch(() => !cancelled && setError("Couldn't reach the server."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [params]);

  function apply(next: Filters) {
    setLoading(true);
    setFilters(next);
    setPage(1);
  }

  function goTo(p: number) {
    setLoading(true);
    setPage(p);
  }

  const set = (k: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const next = { ...draft, [k]: e.target.value };
    setDraft(next);
    if (k === "module" || k === "actorType" || k === "from" || k === "to") apply(next);
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const csvParams = toParams(filters, 1);
  csvParams.delete("page");
  csvParams.delete("pageSize");
  csvParams.set("format", "csv");
  const csvHref = `/api/activity?${csvParams}`;
  const active = Object.values(filters).some((v) => v.trim());

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">Activity log</h1>
          <p className="text-sm text-zinc-500">Who changed what and when, across shipments, clients, invoices, documents, users and more.</p>
        </div>
        <a href={csvHref} download className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
          <Download className="h-4 w-4" /> Export CSV
        </a>
      </div>

      <form
        className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-zinc-200 bg-white p-3"
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
        }}
      >
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-medium text-zinc-600">
          Search
          <span className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400" />
            <input value={draft.q} onChange={set("q")} placeholder="File number, client, invoice, text…" className={`${INPUT} w-full pl-8`} />
          </span>
        </label>
        <label className="flex w-44 flex-col gap-1 text-xs font-medium text-zinc-600">
          User
          <input value={draft.user} onChange={set("user")} placeholder="Name or email" className={INPUT} />
        </label>
        <label className="flex w-40 flex-col gap-1 text-xs font-medium text-zinc-600">
          Module
          <select value={draft.module} onChange={set("module")} className={INPUT}>
            <option value="">All modules</option>
            {Object.entries(MODULE_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="flex w-40 flex-col gap-1 text-xs font-medium text-zinc-600">
          Source
          <select value={draft.actorType} onChange={set("actorType")} className={INPUT}>
            <option value="">All sources</option>
            {SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600">
          From
          <input type="date" value={draft.from} onChange={set("from")} className={INPUT} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600">
          To
          <input type="date" value={draft.to} onChange={set("to")} className={INPUT} />
        </label>
        <button type="submit" className="h-9 rounded-md bg-brand px-4 text-sm font-medium text-white hover:bg-brand-dark">
          Search
        </button>
        {active && (
          <button
            type="button"
            onClick={() => {
              setDraft(EMPTY);
              apply(EMPTY);
            }}
            className="h-9 px-2 text-sm font-medium text-zinc-600 hover:text-ink"
          >
            Clear
          </button>
        )}
      </form>

      {error && <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">{error}</p>}

      <div className="relative min-h-[12rem] overflow-hidden rounded-lg border border-zinc-200 bg-white">
        <LoadingOverlay show={loading} />
        {!loading && !error && items.length === 0 && <p className="px-4 py-12 text-center text-sm text-zinc-500">No activity found{active ? " for these filters" : " yet"}.</p>}
        {items.length > 0 && <ActivityFeed items={items} />}
      </div>

      {total > 0 && (
        <div className="mt-3 flex items-center justify-between text-sm text-zinc-600">
          <span>
            {((page - 1) * PAGE_SIZE + 1).toLocaleString()}–{Math.min(page * PAGE_SIZE, total).toLocaleString()} of {total.toLocaleString()}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page <= 1 || loading} onClick={() => goTo(page - 1)} className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-50">
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button type="button" disabled={page >= pages || loading} onClick={() => goTo(page + 1)} className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-50">
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
