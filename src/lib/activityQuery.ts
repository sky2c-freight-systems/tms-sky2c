import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { escapeRegex } from "@/lib/mongoText";

export const ACTIVITY_PAGE_SIZE = 50;
export const ACTIVITY_CSV_MAX = 10000;

export interface ActivityFilters {
  module?: string;
  action?: string;
  user?: string;
  q?: string;
  from?: string;
  to?: string;
  actorType?: string;
  recordType?: string;
  recordId?: string;
  recordLabel?: string;
  page: number;
  pageSize: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[0-9a-f]{24}$/i;

export function parseActivityFilters(params: URLSearchParams): ActivityFilters {
  const str = (k: string, max = 120) => {
    const v = params.get(k)?.trim();
    return v ? v.slice(0, max) : undefined;
  };
  return {
    module: str("module", 40),
    action: str("action", 40),
    user: str("user"),
    q: str("q"),
    from: DATE_RE.test(params.get("from") ?? "") ? params.get("from")! : undefined,
    to: DATE_RE.test(params.get("to") ?? "") ? params.get("to")! : undefined,
    actorType: str("actorType", 20),
    recordType: str("recordType", 40),
    recordId: ID_RE.test(params.get("recordId") ?? "") ? params.get("recordId")! : undefined,
    recordLabel: str("recordLabel"),
    page: Math.max(1, Number(params.get("page")) || 1),
    pageSize: Math.min(200, Math.max(1, Number(params.get("pageSize")) || ACTIVITY_PAGE_SIZE)),
  };
}

export function activityWhere(f: ActivityFilters): Prisma.ActivityLogWhereInput {
  const and: Prisma.ActivityLogWhereInput[] = [];
  if (f.module) and.push({ module: f.module });
  if (f.action) and.push({ action: f.action });
  if (f.actorType) and.push({ actorType: f.actorType });
  if (f.user) {
    const rx = escapeRegex(f.user);
    and.push({ OR: [{ actorName: { contains: rx, mode: "insensitive" } }, { actorEmail: { contains: rx, mode: "insensitive" } }] });
  }
  if (f.q) {
    const rx = escapeRegex(f.q);
    and.push({ OR: [{ summary: { contains: rx, mode: "insensitive" } }, { recordLabel: { contains: rx, mode: "insensitive" } }] });
  }
  if (f.from || f.to) {
    const at: Prisma.DateTimeFilter = {};
    if (f.from) at.gte = new Date(`${f.from}T00:00:00.000Z`);
    if (f.to) at.lt = new Date(new Date(`${f.to}T00:00:00.000Z`).getTime() + 86400000);
    and.push({ at });
  }
  if (f.recordType && (f.recordId || f.recordLabel)) {
    const or: Prisma.ActivityLogWhereInput[] = [];
    if (f.recordId) or.push({ recordType: f.recordType, recordId: f.recordId });
    if (f.recordLabel) or.push({ recordType: f.recordType, recordLabel: f.recordLabel });
    and.push({ OR: or });
  }
  return and.length ? { AND: and } : {};
}

export async function listActivity(f: ActivityFilters) {
  const where = activityWhere(f);
  const [items, total] = await Promise.all([
    prisma.activityLog.findMany({ where, orderBy: { at: "desc" }, skip: (f.page - 1) * f.pageSize, take: f.pageSize }),
    prisma.activityLog.count({ where }),
  ]);
  return { items, total, page: f.page, pageSize: f.pageSize };
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function activityCsv(f: ActivityFilters): Promise<string> {
  const rows = await prisma.activityLog.findMany({ where: activityWhere(f), orderBy: { at: "desc" }, take: ACTIVITY_CSV_MAX });
  const header = ["Time (UTC)", "User", "Email", "Source", "Module", "Action", "Record", "Summary", "Changes", "IP"];
  const lines = [header.join(",")];
  for (const r of rows) {
    const changes = Array.isArray(r.changes)
      ? (r.changes as { field: string; from: unknown; to: unknown }[]).map((c) => `${c.field}: ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}`).join("; ")
      : "";
    lines.push(
      [r.at.toISOString(), r.actorName, r.actorEmail, r.actorType, r.module, r.action, r.recordLabel, r.summary, changes, r.ip].map(csvCell).join(","),
    );
  }
  return lines.join("\r\n");
}
