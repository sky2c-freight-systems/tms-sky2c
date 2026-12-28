"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { Boxes, Building2, ChevronLeft, ChevronRight, ExternalLink, FileText, Filter, MapPin, Plus, Search } from "lucide-react";
import { SHIPMENT_STATUS_LABELS, toOptions } from "@/lib/enumLabels";
import { LAYOUT_GROUPS } from "@/lib/zohoLayouts";
import { formatCents } from "@/lib/money";
import LoadingOverlay from "@/components/LoadingOverlay";
import { useCan } from "@/components/AccessProvider";

interface ShipmentRow {
  id: string;
  fileNumber: string;
  status: string;
  departmentName: string | null;
  shipmentType: string | null;
  origin: string | null;
  destination: string | null;
  accountName: string | null;
  quoteAmountCents: number | null;
  shipAt: string | null;
  zohoTicketNumber: string | null;
  zohoTicketUrl: string | null;
  invoiceCount: number;
  zohoLayoutName: string | null;
  refNumber: string | null;
  children?: ShipmentRow[];
}

function formatDate(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "2-digit" }).format(d);
}

const PAGE_SIZE_OPTIONS = [50, 100, 150, 200];

const DEPARTMENT_OPTIONS = [
  ...LAYOUT_GROUPS.map((g) => ({ value: g.zohoDepartmentId, label: g.department })),
  { value: "NONE", label: "No department" },
];

const SHIPMENT_TYPE_OPTIONS = [
  ...["Non Consolidation", "Possible Consolidation", "Clubbed Shipment", "Consolidation Service", "Export", "Import"].map(
    (v) => ({ value: v, label: v })
  ),
  { value: "NONE", label: "No shipment type" },
];

const DEPARTMENT_STYLES: Record<string, string> = {
  "Air Ops": "bg-teal-600/10 text-teal-800 ring-teal-600/20",
  "US Dispatch Team": "bg-amber-500/10 text-amber-700 ring-amber-500/20",
  "US Air Booking": "bg-violet-500/10 text-violet-700 ring-violet-500/20",
};

function statusStyle(status: string): string {
  if (status === "CLOSED" || status === "DELIVERED") return "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25";
  if (status === "CANCELLED" || status === "DUPLICATE") return "bg-rose-500/10 text-rose-700 ring-rose-500/25";
  if (status === "ON_HOLD" || status === "ESCALATED") return "bg-amber-500/10 text-amber-700 ring-amber-500/25";
  if (status === "OPEN") return "bg-slate-500/10 text-slate-700 ring-slate-500/25";
  return "bg-teal-600/10 text-teal-800 ring-teal-600/25";
}

function setRowStatus(rows: ShipmentRow[], id: string, status: string): ShipmentRow[] {
  return rows.map((r) =>
    r.id === id
      ? { ...r, status }
      : r.children
        ? { ...r, children: r.children.map((c) => (c.id === id ? { ...c, status } : c)) }
        : r
  );
}

const glass = "rounded-2xl border border-white/70 bg-white/55 shadow-[0_8px_32px_rgba(15,23,42,0.06)] backdrop-blur-xl";
const field =
  "h-9 rounded-xl border border-slate-200/80 bg-white/70 px-3 text-[13px] text-slate-700 outline-none transition focus:border-brand/60 focus:ring-2 focus:ring-brand/15";

function DepartmentBadge({ name }: { name: string | null }) {
  if (!name) return <span className="text-slate-400">—</span>;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10.5px] font-medium ring-1 ring-inset ${
        DEPARTMENT_STYLES[name] ?? "bg-slate-500/10 text-slate-700 ring-slate-500/20"
      }`}
    >
      {name}
    </span>
  );
}

export default function ShipmentsPage() {
  const canCreate = useCan("shipments.create");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [department, setDepartment] = useState("");
  const [shipmentType, setShipmentType] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);
  const [rows, setRows] = useState<ShipmentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [statusSavingId, setStatusSavingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(async () => {
      if (cancelled) return;
      setLoading(true);
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
        if (q) params.set("q", q);
        if (status) params.set("status", status);
        if (department) params.set("department", department);
        if (shipmentType) params.set("shipmentType", shipmentType);
        const res = await fetch(`/api/shipments?${params.toString()}`);
        if (cancelled) return;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        setRows(data.items);
        setTotal(data.total);
        setLoadError(false);
      } catch {
        if (!cancelled) {
          setRows([]);
          setTotal(0);
          setLoadError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [q, status, department, shipmentType, page, pageSize]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  async function handleStatusChange(row: ShipmentRow, newStatus: string) {
    const previous = row.status;
    setRows((prev) => setRowStatus(prev, row.id, newStatus));
    setStatusSavingId(row.id);
    try {
      const res = await fetch(`/api/shipments/${row.fileNumber}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) throw new Error("Failed to update status");
    } catch {
      setRows((prev) => setRowStatus(prev, row.id, previous));
    } finally {
      setStatusSavingId(null);
    }
  }

  function statusSelect(s: ShipmentRow) {
    return (
      <select
        className={`h-6 w-32 cursor-pointer truncate rounded-full border-0 py-0 pl-2 pr-6 text-[11px] font-medium ring-1 ring-inset outline-none disabled:opacity-50 ${statusStyle(s.status)}`}
        value={s.status}
        disabled={statusSavingId === s.id}
        onChange={(e) => handleStatusChange(s, e.target.value)}
      >
        {toOptions(SHIPMENT_STATUS_LABELS).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  function expandButton(s: ShipmentRow, count: number, isOpen: boolean) {
    return (
      <button
        type="button"
        onClick={() => toggleExpanded(s.id)}
        className="inline-flex h-6 shrink-0 items-center rounded-lg pr-1 text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-900"
        title={isOpen ? "Hide child shipments" : `Show ${count} child shipment(s)`}
        aria-expanded={isOpen}
      >
        <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? "rotate-90" : ""}`} />
        <span className="text-[10.5px] tabular-nums">{count}</span>
      </button>
    );
  }

  function fileLinks(s: ShipmentRow) {
    return (
      <>
        <Link href={`/shipments/${s.fileNumber}`} className="shrink-0 font-mono text-[11.5px] font-medium text-brand hover:underline">
          {s.fileNumber}
        </Link>
        <Link
          href={`/tracking/${s.fileNumber}`}
          target="_blank"
          className="shrink-0 text-slate-400 hover:text-brand"
          title="Open the customer tracking page"
        >
          <MapPin className="h-3.5 w-3.5" />
        </Link>
        {s.invoiceCount > 0 && (
          <Link
            href={`/shipments/${s.fileNumber}/billing`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-500/20 hover:bg-emerald-500/15"
            title={`${s.invoiceCount} invoice(s) for this shipment`}
          >
            <FileText className="h-3 w-3" />
            {s.invoiceCount}
          </Link>
        )}
      </>
    );
  }

  function ticketLink(s: ShipmentRow) {
    if (s.zohoTicketNumber == null) return <span className="text-slate-400">—</span>;
    if (!s.zohoTicketUrl) return <span>{s.zohoTicketNumber}</span>;
    return (
      <a
        href={s.zohoTicketUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-brand hover:underline"
        title="Open this ticket in Zoho Desk"
      >
        {s.zohoTicketNumber}
        <ExternalLink className="h-3 w-3 opacity-60" />
      </a>
    );
  }

  function renderRow(
    s: ShipmentRow,
    opts: { isChild?: boolean; isLastChild?: boolean; childCount?: number; isOpen?: boolean }
  ) {
    return (
      <tr
        key={s.id}
        className={`border-t border-slate-200/60 transition-colors hover:bg-white/70 ${opts.isChild ? "bg-slate-50/50" : ""}`}
      >
        <td className={`px-2 py-1.5 ${opts.isChild ? "relative" : ""}`}>
          <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
            {opts.isChild ? (
              <>
                <span
                  aria-hidden
                  className={`absolute left-[1.3rem] top-0 w-px bg-slate-300 ${opts.isLastChild ? "h-1/2" : "h-full"}`}
                />
                <span aria-hidden className="absolute left-[1.3rem] top-1/2 h-px w-3 bg-slate-300" />
                <span className="inline-block w-7 shrink-0" />
              </>
            ) : opts.childCount ? (
              expandButton(s, opts.childCount, !!opts.isOpen)
            ) : (
              <span className="inline-block w-7 shrink-0" />
            )}
            {fileLinks(s)}
          </div>
        </td>
        <td className="hidden px-2 py-1.5 font-mono text-[11.5px] text-slate-600 xl:table-cell">
          {s.refNumber ?? "—"}
        </td>
        <td className="px-2 py-1.5">{statusSelect(s)}</td>
        <td className="max-w-[10rem] truncate px-2 py-1.5 xl:max-w-[14rem]" title={[s.departmentName, s.zohoLayoutName].filter(Boolean).join(" · ") || undefined}>
          <DepartmentBadge name={s.departmentName} />
          {opts.isChild && s.zohoLayoutName && (
            <span className="ml-1 text-[10.5px] text-slate-500">{s.zohoLayoutName}</span>
          )}
        </td>
        <td className="max-w-[8rem] truncate px-2 py-1.5 text-slate-700 xl:max-w-[12rem]" title={s.shipmentType ?? undefined}>
          {s.shipmentType ?? "—"}
        </td>
        <td className="max-w-[9rem] truncate px-2 py-1.5 text-slate-700 xl:max-w-[12rem] 2xl:max-w-[18rem]" title={s.accountName ?? undefined}>
          {s.accountName ?? "—"}
        </td>
        <td className="max-w-[6rem] truncate px-2 py-1.5 text-slate-600 xl:max-w-[10rem]" title={s.origin ?? undefined}>
          {s.origin ?? "—"}
        </td>
        <td className="max-w-[6rem] truncate px-2 py-1.5 text-slate-600 xl:max-w-[10rem]" title={s.destination ?? undefined}>
          {s.destination ?? "—"}
        </td>
        <td className="px-2 py-1.5 text-slate-600">{ticketLink(s)}</td>
        <td className="hidden px-2 py-1.5 text-right tabular-nums text-slate-700 xl:table-cell">
          {s.quoteAmountCents != null ? formatCents(s.quoteAmountCents) : "—"}
        </td>
        <td className="px-2 py-1.5 text-slate-600">{formatDate(s.shipAt) || "—"}</td>
      </tr>
    );
  }

  function renderCard(s: ShipmentRow, opts: { isChild?: boolean; childCount?: number; isOpen?: boolean }) {
    return (
      <div key={s.id} className={`px-4 py-3 ${opts.isChild ? "ml-5 border-l-2 border-slate-200 bg-slate-50/50" : ""}`}>
        <div className="flex items-center gap-2">
          {!opts.isChild && !!opts.childCount && expandButton(s, opts.childCount, !!opts.isOpen)}
          {fileLinks(s)}
          <span className="ml-auto">
            <DepartmentBadge name={s.departmentName} />
          </span>
        </div>
        <div className="mt-2 flex items-center gap-2">
          {statusSelect(s)}
          {opts.isChild && s.zohoLayoutName && (
            <span className="rounded-full bg-slate-900/5 px-1.5 py-0.5 text-[10.5px] text-slate-600">{s.zohoLayoutName}</span>
          )}
          {!opts.isChild && !!opts.childCount && (
            <span className="rounded-full bg-slate-900/5 px-1.5 py-0.5 text-[10.5px] text-slate-500">{opts.childCount} child</span>
          )}
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
          <dt className="text-slate-400">Shipment Type</dt>
          <dd className="truncate text-slate-700">{s.shipmentType ?? "—"}</dd>
          <dt className="text-slate-400">Account</dt>
          <dd className="truncate text-slate-700">{s.accountName ?? "—"}</dd>
          <dt className="text-slate-400">Route</dt>
          <dd className="truncate text-slate-700">
            {s.origin ?? "—"} → {s.destination ?? "—"}
          </dd>
          <dt className="text-slate-400">Ref #</dt>
          <dd className="font-mono text-slate-700">{s.refNumber ?? "—"}</dd>
          <dt className="text-slate-400">Zoho ticket</dt>
          <dd className="text-slate-700">
            {ticketLink(s)}
          </dd>
          <dt className="text-slate-400">Quote</dt>
          <dd className="tabular-nums text-slate-700">{s.quoteAmountCents != null ? formatCents(s.quoteAmountCents) : "—"}</dd>
          <dt className="text-slate-400">Pickup</dt>
          <dd className="text-slate-700">{formatDate(s.shipAt) || "—"}</dd>
        </dl>
      </div>
    );
  }

  const emptyMessage = loadError ? "Couldn't load shipments. Please try again." : "No shipments found.";

  return (
    <div className="relative isolate left-1/2 w-[calc(100vw-2rem)] -translate-x-1/2">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-teal-300/25 blur-3xl" />
        <div className="absolute right-0 top-40 h-80 w-80 rounded-full bg-lime-200/30 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-teal-200/20 blur-3xl" />
      </div>

      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Shipments</h1>
          <p className="text-[12px] text-slate-500">{total.toLocaleString()} shipment(s)</p>
        </div>
        {canCreate && (
          <Link
            href="/shipments/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-[13px] font-semibold text-navy shadow-sm shadow-lime-500/20 transition hover:bg-accent-dark"
          >
            <Plus className="h-4 w-4" />
            New Shipment
          </Link>
        )}
      </div>

      <div className={`${glass} mb-4 flex flex-col gap-2 p-3 md:flex-row md:items-center`}>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            className={`${field} w-full pl-9`}
            placeholder="Search file #, ref #, Zoho ticket, origin, destination…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 md:flex">
          <div className="relative">
            <Filter className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <select
              className={`${field} w-full pl-8 md:w-48`}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {toOptions(SHIPMENT_STATUS_LABELS).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="relative">
            <Building2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <select
              className={`${field} w-full pl-8 md:w-48`}
              value={department}
              onChange={(e) => {
                setDepartment(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All departments</option>
              {DEPARTMENT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="relative">
            <Boxes className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <select
              className={`${field} w-full pl-8 md:w-48`}
              value={shipmentType}
              onChange={(e) => {
                setShipmentType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All shipment types</option>
              {SHIPMENT_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className={`${glass} relative overflow-hidden`}>
        <LoadingOverlay show={loading} />

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full whitespace-nowrap text-[12px]">
            <thead className="sticky top-0 z-[1] bg-white/60 backdrop-blur-xl">
              <tr className="text-[10.5px] uppercase tracking-wide text-slate-500">
                <th className="px-2 py-2.5 text-left font-medium">File #</th>
                <th className="hidden px-2 py-2.5 text-left font-medium xl:table-cell">Ref #</th>
                <th className="px-2 py-2.5 text-left font-medium">Status</th>
                <th className="px-2 py-2.5 text-left font-medium">Department</th>
                <th className="px-2 py-2.5 text-left font-medium">Shipment Type</th>
                <th className="px-2 py-2.5 text-left font-medium">Account</th>
                <th className="px-2 py-2.5 text-left font-medium">Origin</th>
                <th className="px-2 py-2.5 text-left font-medium">Destination</th>
                <th className="px-2 py-2.5 text-left font-medium">Zoho Ticket</th>
                <th className="hidden px-2 py-2.5 text-right font-medium xl:table-cell">Quote</th>
                <th className="px-2 py-2.5 text-left font-medium">Pickup Date</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const kids = s.children ?? [];
                const isOpen = expanded.has(s.id);
                return (
                  <Fragment key={s.id}>
                    {renderRow(s, { childCount: kids.length, isOpen })}
                    {isOpen && kids.map((c, i) => renderRow(c, { isChild: true, isLastChild: i === kids.length - 1 }))}
                  </Fragment>
                );
              })}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                    {emptyMessage}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-slate-200/60 lg:hidden">
          {rows.map((s) => {
            const kids = s.children ?? [];
            const isOpen = expanded.has(s.id);
            return (
              <Fragment key={s.id}>
                {renderCard(s, { childCount: kids.length, isOpen })}
                {isOpen && kids.map((c) => renderCard(c, { isChild: true }))}
              </Fragment>
            );
          })}
          {!loading && rows.length === 0 && <p className="px-4 py-10 text-center text-[13px] text-slate-500">{emptyMessage}</p>}
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-3 text-[12px] sm:flex-row sm:items-center sm:justify-between">
        <label className="flex items-center gap-2 text-slate-500">
          Rows per page
          <select
            className="h-8 rounded-lg border border-slate-200/80 bg-white/70 px-2 text-[12px] outline-none backdrop-blur"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
          >
            {PAGE_SIZE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200/80 bg-white/70 px-2.5 text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Previous
          </button>
          <span className="text-slate-500">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200/80 bg-white/70 px-2.5 text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
