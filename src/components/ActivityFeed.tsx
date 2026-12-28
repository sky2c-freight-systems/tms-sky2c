"use client";

import { useState } from "react";
import { Bot, ChevronDown, ChevronRight, Cloud, User, Users } from "lucide-react";

export interface ActivityChange {
  field: string;
  from: unknown;
  to: unknown;
}

export interface ActivityEntry {
  id: string;
  at: string;
  actorType: string;
  actorName: string | null;
  actorEmail: string | null;
  module: string;
  action: string;
  recordType: string | null;
  recordId: string | null;
  recordLabel: string | null;
  summary: string;
  changes: ActivityChange[] | null;
  ip: string | null;
}

export const MODULE_LABELS: Record<string, string> = {
  shipment: "Shipments",
  client: "Clients",
  quote: "Quotes",
  invoice: "Invoices",
  document: "Documents",
  cargo: "Cargo",
  "delivery-order": "Delivery orders",
  location: "Locations",
  lookup: "Lookups",
  user: "Users",
  role: "Roles",
  auth: "Sign-in",
  profile: "My profile",
  import: "Imports",
  export: "Exports",
  settings: "Settings",
  quickbooks: "QuickBooks",
  aes: "AES",
  customer: "Customer portal",
};

const MODULE_COLOR: Record<string, string> = {
  shipment: "bg-blue-50 text-blue-700 ring-blue-600/20",
  invoice: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  client: "bg-violet-50 text-violet-700 ring-violet-600/20",
  quote: "bg-amber-50 text-amber-700 ring-amber-600/20",
  auth: "bg-zinc-100 text-zinc-600 ring-zinc-500/20",
  import: "bg-teal-50 text-teal-700 ring-teal-600/20",
  aes: "bg-rose-50 text-rose-700 ring-rose-600/20",
};

function humanField(field: string): string {
  const last = field.replace(/^zohoFields\./, "").replace(/^cf_/, "");
  return last
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\bId\b/g, "ID")
    .replace(/^\w/, (c) => c.toUpperCase());
}

function humanValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function time(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
}

function ActorIcon({ type }: { type: string }) {
  const cls = "h-3.5 w-3.5";
  const icon =
    type === "zoho" ? <Cloud className={cls} /> : type === "system" || type === "quickbooks" ? <Bot className={cls} /> : type === "customer" ? <Users className={cls} /> : <User className={cls} />;
  const bg = type === "zoho" ? "bg-orange-100 text-orange-700" : type === "system" || type === "quickbooks" ? "bg-zinc-200 text-zinc-600" : type === "customer" ? "bg-violet-100 text-violet-700" : "bg-brand/10 text-brand";
  return <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${bg}`}>{icon}</span>;
}

function Entry({ e, showModule }: { e: ActivityEntry; showModule: boolean }) {
  const [open, setOpen] = useState(false);
  const changes = Array.isArray(e.changes) ? e.changes : [];
  return (
    <li className="flex gap-3 px-4 py-3">
      <ActorIcon type={e.actorType} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-sm text-ink">{e.summary}</span>
          {showModule && (
            <span className={`rounded-full px-1.5 py-px text-[10px] font-medium ring-1 ring-inset ${MODULE_COLOR[e.module] ?? "bg-zinc-50 text-zinc-600 ring-zinc-500/20"}`}>
              {MODULE_LABELS[e.module] ?? e.module}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-zinc-500">
          {time(e.at)} · {e.actorName ?? "Unknown"}
          {e.actorEmail && e.actorType === "user" ? <span className="text-zinc-400"> ({e.actorEmail})</span> : null}
          {e.ip ? <span className="text-zinc-400"> · {e.ip}</span> : null}
        </p>
        {changes.length > 0 && (
          <div className="mt-1.5">
            <button type="button" onClick={() => setOpen(!open)} className="inline-flex items-center gap-0.5 text-xs font-medium text-brand hover:underline">
              {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              {changes.length} field{changes.length === 1 ? "" : "s"} changed
            </button>
            {open && (
              <div className="mt-1.5 overflow-hidden rounded-md border border-zinc-200">
                <table className="w-full text-xs">
                  <thead className="bg-zinc-50 text-zinc-500">
                    <tr>
                      <th className="w-1/4 px-2.5 py-1.5 text-left font-medium">Field</th>
                      <th className="px-2.5 py-1.5 text-left font-medium">Before</th>
                      <th className="px-2.5 py-1.5 text-left font-medium">After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {changes.map((c, i) => (
                      <tr key={`${c.field}-${i}`} className="align-top">
                        <td className="px-2.5 py-1.5 font-medium text-zinc-700" title={c.field}>
                          {humanField(c.field)}
                        </td>
                        <td className="break-words px-2.5 py-1.5 text-zinc-500 line-through decoration-zinc-300">{humanValue(c.from)}</td>
                        <td className="break-words px-2.5 py-1.5 text-ink">{humanValue(c.to)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export default function ActivityFeed({ items, showModule = true }: { items: ActivityEntry[]; showModule?: boolean }) {
  const groups: { day: string; items: ActivityEntry[] }[] = [];
  for (const e of items) {
    const day = dayLabel(e.at);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(e);
    else groups.push({ day, items: [e] });
  }
  return (
    <div>
      {groups.map((g) => (
        <section key={g.day}>
          <h3 className="sticky top-0 z-[1] border-y border-zinc-200 bg-zinc-50 px-4 py-1.5 text-xs font-semibold text-zinc-600">{g.day}</h3>
          <ul className="divide-y divide-zinc-100">
            {g.items.map((e) => (
              <Entry key={e.id} e={e} showModule={showModule} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
