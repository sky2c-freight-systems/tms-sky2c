import type { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/access";

export type ActivityModule =
  | "shipment"
  | "client"
  | "quote"
  | "invoice"
  | "document"
  | "cargo"
  | "delivery-order"
  | "location"
  | "lookup"
  | "user"
  | "role"
  | "auth"
  | "profile"
  | "import"
  | "export"
  | "settings"
  | "quickbooks"
  | "aes"
  | "customer";

export const ACTIVITY_MODULE_LABELS: Record<ActivityModule, string> = {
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

export interface Actor {
  type: "user" | "zoho" | "quickbooks" | "system" | "customer";
  id?: string | null;
  name?: string | null;
  email?: string | null;
}

export const ZOHO_ACTOR: Actor = { type: "zoho", name: "Zoho Desk" };
export const SYSTEM_ACTOR: Actor = { type: "system", name: "System" };

export interface Change {
  field: string;
  from: unknown;
  to: unknown;
}

export interface ActivityInput {
  module: ActivityModule;
  action: string;
  summary: string;
  recordType?: string;
  recordId?: string | null;
  recordLabel?: string | null;
  changes?: Change[];
  detail?: Record<string, unknown>;
  actor?: Actor;
}

const SKIP_FIELDS = new Set(["id", "createdAt", "updatedAt", "passwordHash", "qboSyncToken", "printableAddress", "importBatchId", "failedLoginCount"]);
const MAX_TEXT = 300;

function norm(v: unknown): unknown {
  if (v === undefined || v === "") return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string") return v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}…` : v;
  if (typeof v === "object" && v !== null && "toNumber" in v && typeof (v as { toNumber: unknown }).toNumber === "function") {
    return (v as { toNumber: () => number }).toNumber();
  }
  return v;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date);
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

function centsField(field: string, from: unknown, to: unknown): Change {
  const money = (v: unknown) => (typeof v === "number" ? Math.round(v) / 100 : v);
  return { field: field.replace(/Cents$/, ""), from: money(from), to: money(to) };
}

export function diffChanges(before: Record<string, unknown> | null | undefined, after: Record<string, unknown>, extraSkip: string[] = []): Change[] {
  const out: Change[] = [];
  const skip = new Set([...SKIP_FIELDS, ...extraSkip]);
  const prev = before ?? {};
  for (const [field, toRaw] of Object.entries(after)) {
    if (skip.has(field) || toRaw === undefined) continue;
    const fromRaw = prev[field];
    if (isPlainObject(toRaw) && (isPlainObject(fromRaw) || fromRaw == null)) {
      const fromObj = (fromRaw ?? {}) as Record<string, unknown>;
      for (const key of new Set([...Object.keys(fromObj), ...Object.keys(toRaw)])) {
        if (!same(fromObj[key], toRaw[key])) out.push({ field: `${field}.${key}`, from: norm(fromObj[key]), to: norm(toRaw[key]) });
      }
      continue;
    }
    if (same(fromRaw, toRaw)) continue;
    if (field.endsWith("Cents")) out.push(centsField(field, norm(fromRaw), norm(toRaw)));
    else out.push({ field, from: norm(fromRaw), to: norm(toRaw) });
  }
  return out.slice(0, 200);
}

const CLIENT_REF_FIELDS = new Set(["accountId", "shipperId", "consigneeId", "notifyPartyId", "soldToId", "shipToId", "carrierId", "customerId", "contactId"]);

export async function labelClientRefs(changes: Change[]): Promise<Change[]> {
  const ids = new Set<string>();
  for (const c of changes) {
    if (!CLIENT_REF_FIELDS.has(c.field)) continue;
    for (const v of [c.from, c.to]) if (typeof v === "string" && /^[0-9a-f]{24}$/i.test(v)) ids.add(v);
  }
  if (ids.size === 0) return changes;
  try {
    const [clients, contacts] = await Promise.all([
      prisma.client.findMany({ where: { id: { in: [...ids] } }, select: { id: true, clientId: true, name: true } }),
      prisma.clientContact.findMany({ where: { id: { in: [...ids] } }, select: { id: true, firstName: true, lastName: true } }),
    ]);
    const label = new Map<string, string>(clients.map((c) => [c.id, `${c.name} (${c.clientId})`]));
    for (const c of contacts) label.set(c.id, [c.firstName, c.lastName].filter(Boolean).join(" "));
    return changes.map((c) =>
      CLIENT_REF_FIELDS.has(c.field)
        ? { field: c.field.replace(/Id$/, ""), from: label.get(String(c.from)) ?? c.from, to: label.get(String(c.to)) ?? c.to }
        : c,
    );
  } catch {
    return changes;
  }
}

export interface RecordRef {
  recordType: string;
  recordId: string | null;
  recordLabel: string | null;
}

export async function shipmentRef(shipmentId: string | null | undefined): Promise<RecordRef> {
  if (!shipmentId) return { recordType: "shipment", recordId: null, recordLabel: null };
  const s = await prisma.domesticWarehouseShipment.findUnique({ where: { id: shipmentId }, select: { fileNumber: true } }).catch(() => null);
  return { recordType: "shipment", recordId: shipmentId, recordLabel: s?.fileNumber ?? null };
}

export async function containerShipmentRef(containerId: string): Promise<RecordRef> {
  const c = await prisma.cargoContainer.findUnique({ where: { id: containerId }, select: { shipmentId: true } }).catch(() => null);
  return shipmentRef(c?.shipmentId);
}

export function snapshotChanges(record: Record<string, unknown>, extraSkip: string[] = []): Change[] {
  return diffChanges({}, Object.fromEntries(Object.entries(record).filter(([, v]) => v !== null && v !== false && v !== "")), extraSkip);
}

async function requestInfo(): Promise<{ ip: string | null }> {
  try {
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
    return { ip };
  } catch {
    return { ip: null };
  }
}

async function resolveActor(actor?: Actor): Promise<Actor> {
  if (actor) return actor;
  try {
    const user = await getCurrentUser();
    if (user) return { type: "user", id: user.id, name: user.displayName, email: user.email };
  } catch {}
  return SYSTEM_ACTOR;
}

export async function logActivity(input: ActivityInput): Promise<void> {
  try {
    const [actor, info] = await Promise.all([resolveActor(input.actor), requestInfo()]);
    const data: Prisma.ActivityLogCreateInput = {
      actorType: actor.type,
      actorId: actor.id ?? null,
      actorName: actor.name ?? null,
      actorEmail: actor.email ?? null,
      module: input.module,
      action: input.action,
      recordType: input.recordType ?? input.module,
      recordId: input.recordId ?? null,
      recordLabel: input.recordLabel ?? null,
      summary: input.summary.slice(0, 500),
      changes: input.changes && input.changes.length > 0 ? (input.changes as unknown as Prisma.InputJsonValue) : undefined,
      detail: input.detail ? (input.detail as Prisma.InputJsonValue) : undefined,
      ip: info.ip,
    };
    void prisma.activityLog.create({ data }).catch((err) => console.error("[activity] write failed:", err));
  } catch (err) {
    console.error("[activity] log failed:", err);
  }
}
