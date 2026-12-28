import { createHash } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deriveClientIdPrefix } from "@/lib/numbering";
import type { ExistingClient, ImportPlan } from "@/lib/clientExcel/plan";

export const CLIENT_IMPORT_SOURCE = "clients-excel";

const EXISTING_SELECT = {
  id: true,
  clientId: true,
  legacyIds: true,
  printableAddress: true,
  name: true,
  street: true,
  addressLine2: true,
  city: true,
  state: true,
  zipCode: true,
  country: true,
  telephone: true,
  fax: true,
  emailAddress: true,
  contact: true,
  contactLastName: true,
  accountingEmailAddress: true,
  exporterIdNumber: true,
  scacCode: true,
  isSoldTo: true,
  isShipTo: true,
  isNonUS: true,
  isShipper: true,
  isConsignee: true,
  isCarrier: true,
  isNotify: true,
  isCustomer: true,
  isVendor: true,
  isActive: true,
} satisfies Prisma.ClientSelect;

export async function loadExistingClients(): Promise<ExistingClient[]> {
  const rows = await prisma.client.findMany({ select: EXISTING_SELECT, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ ...r, legacyIds: r.legacyIds ?? [] }));
}

export function sha256(data: ArrayBuffer): string {
  return createHash("sha256").update(Buffer.from(data)).digest("hex");
}

export interface CommitResult {
  batchId: string;
  created: number;
  updated: number;
}

const CHUNK = 500;

export function suffixSeeds(existingIds: string[]): Map<string, number> {
  const seeds = new Map<string, number>();
  for (const id of existingIds) {
    let i = id.length;
    while (i > 0 && id.charCodeAt(i - 1) >= 48 && id.charCodeAt(i - 1) <= 57) {
      i--;
      const prefix = id.slice(0, i);
      const n = parseInt(id.slice(i), 10);
      if (n > (seeds.get(prefix) ?? 0)) seeds.set(prefix, n);
    }
  }
  return seeds;
}

const BULK = 1000;

async function bulkUpdate(updates: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < updates.length; i += BULK) {
    const res = (await prisma.$runCommandRaw({ update: "Counter", updates: updates.slice(i, i + BULK), ordered: false } as Prisma.InputJsonObject)) as {
      ok?: number;
      writeErrors?: unknown[];
    };
    if (res.ok !== 1 || (res.writeErrors?.length ?? 0) > 0) throw new Error(`Counter update failed: ${JSON.stringify(res).slice(0, 300)}`);
  }
}

export async function allocateClientIds(names: string[]): Promise<string[]> {
  const byPrefix = new Map<string, number[]>();
  names.forEach((name, i) => {
    const prefix = deriveClientIdPrefix(name);
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), i]);
  });
  const out: string[] = new Array(names.length);
  if (byPrefix.size === 0) return out;
  const seeds = suffixSeeds((await prisma.client.findMany({ select: { clientId: true } })).map((c) => c.clientId));
  const work = [...byPrefix.entries()].map(([prefix, idx]) => ({ prefix, idx, key: `client:${prefix}` }));

  await bulkUpdate(
    work.map((w) => ({ q: { key: w.key }, u: { $setOnInsert: { value: seeds.get(w.prefix) ?? 0 } }, upsert: true })),
  );
  await bulkUpdate(work.map((w) => ({ q: { key: w.key }, u: { $inc: { value: w.idx.length } } })));

  const last = new Map<string, number>();
  for (let i = 0; i < work.length; i += BULK) {
    const keys = work.slice(i, i + BULK).map((w) => w.key);
    for (const c of await prisma.counter.findMany({ where: { key: { in: keys } }, select: { key: true, value: true } })) last.set(c.key, c.value);
  }
  for (const w of work) {
    const end = last.get(w.key);
    if (end === undefined) throw new Error(`Counter ${w.key} missing after reserve`);
    const first = end - w.idx.length + 1;
    w.idx.forEach((i, k) => (out[i] = `${w.prefix}${first + k}`));
  }
  return out;
}

export async function commitClientImport(
  plan: ImportPlan,
  meta: { fileName: string; fileSha256: string; startedBy: string | null; mode: string },
): Promise<CommitResult> {
  const batch = await prisma.legacyImportBatch.create({
    data: {
      source: CLIENT_IMPORT_SOURCE,
      fileName: meta.fileName,
      fileSha256: meta.fileSha256,
      rowCount: plan.rows.length,
      status: "running",
      startedBy: meta.startedBy,
      counts: { mode: meta.mode, ...plan.counts },
    },
  });
  try {
    const ids = await allocateClientIds(plan.creates.map((c) => c.data.name));
    const createData: Prisma.ClientCreateManyInput[] = plan.creates.map((c, i) => ({
      ...c.data,
      clientId: ids[i],
      importBatchId: batch.id,
    }));
    for (let i = 0; i < createData.length; i += CHUNK) {
      await prisma.client.createMany({ data: createData.slice(i, i + CHUNK) });
    }
    for (let i = 0; i < plan.updates.length; i += 50) {
      const part = plan.updates.slice(i, i + 50);
      await prisma.$transaction(part.map((u) => prisma.client.update({ where: { id: u.id }, data: u.data })));
    }
    const createdIds = createData.map((c) => c.clientId);
    await prisma.legacyImportBatch.update({
      where: { id: batch.id },
      data: {
        status: "committed",
        finishedAt: new Date(),
        counts: {
          mode: meta.mode,
          ...plan.counts,
          createdClientIds: createdIds,
          updates: plan.updates.map((u) => ({ id: u.id, clientId: u.clientId, before: u.before, after: u.data })) as Prisma.InputJsonValue,
        },
      },
    });
    return { batchId: batch.id, created: createData.length, updated: plan.updates.length };
  } catch (err) {
    await prisma.legacyImportBatch
      .update({ where: { id: batch.id }, data: { status: "failed", finishedAt: new Date() } })
      .catch(() => undefined);
    throw err;
  }
}

export type ImportStatus = "running" | "interrupted" | "committed" | "failed" | "undoing" | "undone";

export interface ClientImportSummary {
  id: string;
  fileName: string;
  startedBy: string | null;
  startedAt: string;
  finishedAt: string | null;
  undoneAt: string | null;
  status: ImportStatus;
  mode: string | null;
  rowCount: number;
  added: number;
  updated: number | null;
  unchanged: number;
  skipped: number;
  undo: UndoResult | null;
}

export interface UndoResult {
  deleted: number;
  keptUsed: number;
  keptEdited: number;
  restored: number;
  restoreSkipped: number;
  by: string | null;
  at: string;
}

const STALE_MS = 30 * 60 * 1000;

function asDate(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "object" && v !== null && "$date" in v) {
    const d = (v as { $date: unknown }).$date;
    if (typeof d === "string") return new Date(d).toISOString();
    if (typeof d === "object" && d !== null && "$numberLong" in d) return new Date(Number((d as { $numberLong: string }).$numberLong)).toISOString();
    if (typeof d === "number") return new Date(d).toISOString();
  }
  if (typeof v === "string") return new Date(v).toISOString();
  return null;
}

function asNum(v: unknown): number {
  if (typeof v === "number") return v;
  if (v && typeof v === "object") {
    const o = v as Record<string, string>;
    return Number(o.$numberInt ?? o.$numberLong ?? o.$numberDouble ?? 0);
  }
  return 0;
}

export async function listClientImports(limit = 100): Promise<ClientImportSummary[]> {
  const raw = (await prisma.legacyImportBatch.aggregateRaw({
    pipeline: [
      { $match: { source: CLIENT_IMPORT_SOURCE } },
      { $sort: { startedAt: -1 } },
      { $limit: limit },
      {
        $project: {
          fileName: 1,
          startedBy: 1,
          startedAt: 1,
          finishedAt: 1,
          rolledBackAt: 1,
          status: 1,
          rowCount: 1,
          mode: "$counts.mode",
          create: "$counts.create",
          update: "$counts.update",
          unchanged: "$counts.unchanged",
          error: "$counts.error",
          undo: "$counts.undo",
        },
      },
    ],
  })) as unknown as Record<string, unknown>[];
  const now = Date.now();
  const items = raw.map((r): ClientImportSummary => {
    const startedAt = asDate(r.startedAt) ?? new Date(0).toISOString();
    let status = String(r.status) as ImportStatus;
    if (status === "running" && now - Date.parse(startedAt) > STALE_MS) status = "interrupted";
    const undo = r.undo as Record<string, unknown> | undefined;
    return {
      id: (r._id as { $oid: string }).$oid,
      fileName: String(r.fileName ?? ""),
      startedBy: (r.startedBy as string) ?? null,
      startedAt,
      finishedAt: asDate(r.finishedAt),
      undoneAt: asDate(r.rolledBackAt),
      status,
      mode: (r.mode as string) ?? null,
      rowCount: asNum(r.rowCount),
      added: asNum(r.create),
      updated: asNum(r.update),
      unchanged: asNum(r.unchanged),
      skipped: asNum(r.error),
      undo: undo
        ? {
            deleted: asNum(undo.deleted),
            keptUsed: asNum(undo.keptUsed),
            keptEdited: asNum(undo.keptEdited),
            restored: asNum(undo.restored),
            restoreSkipped: asNum(undo.restoreSkipped),
            by: (undo.by as string) ?? null,
            at: String(undo.at ?? ""),
          }
        : null,
    };
  });
  for (const item of items) {
    if (item.status === "committed" || item.status === "undone") continue;
    item.added = await prisma.client.count({ where: { importBatchId: item.id } });
    item.updated = null;
  }
  return items;
}

export class UndoError extends Error {}

const EDIT_SLACK_MS = 2 * 60 * 1000;

async function referencedClientIds(ids: string[]): Promise<Set<string>> {
  const used = new Set<string>();
  const idSet = new Set(ids);
  const add = (v: string | null | undefined) => {
    if (v && idSet.has(v)) used.add(v);
  };
  const shipments = await prisma.domesticWarehouseShipment.findMany({
    select: { accountId: true, shipperId: true, consigneeId: true, notifyPartyId: true, soldToId: true, shipToId: true, carrierId: true },
  });
  for (const s of shipments) for (const v of Object.values(s)) add(v);
  for (const q of await prisma.domesticWarehouseQuote.findMany({ select: { customerId: true, carrierId: true } })) {
    add(q.customerId);
    add(q.carrierId);
  }
  for (const i of await prisma.arInvoice.findMany({ select: { customerId: true }, distinct: ["customerId"] })) add(i.customerId);
  for (const c of await prisma.customerAccount.findMany({ select: { clientId: true } })) add(c.clientId);
  return used;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export async function undoClientImport(batchId: string, by: string | null): Promise<UndoResult> {
  const batch = await prisma.legacyImportBatch.findUnique({ where: { id: batchId } });
  if (!batch || batch.source !== CLIENT_IMPORT_SOURCE) throw new UndoError("Import not found.");
  const fresh = batch.status === "running" && Date.now() - batch.startedAt.getTime() < STALE_MS;
  if (fresh) throw new UndoError("This import is still running. Try again when it has finished.");
  if (batch.status === "undone") throw new UndoError("This import was already undone.");
  if (batch.status === "undoing") throw new UndoError("This import is being undone right now.");
  const claimed = await prisma.legacyImportBatch.updateMany({ where: { id: batchId, status: batch.status }, data: { status: "undoing" } });
  if (claimed.count === 0) throw new UndoError("Someone else changed this import just now. Refresh and try again.");

  try {
    const importedAt = (batch.finishedAt ?? new Date()).getTime() + EDIT_SLACK_MS;
    const created = await prisma.client.findMany({ where: { importBatchId: batchId }, select: { id: true, updatedAt: true } });
    const used = await referencedClientIds(created.map((c) => c.id));
    const toDelete: string[] = [];
    let keptUsed = 0;
    let keptEdited = 0;
    for (const c of created) {
      if (used.has(c.id)) keptUsed++;
      else if (c.updatedAt.getTime() > importedAt) keptEdited++;
      else toDelete.push(c.id);
    }
    let deleted = 0;
    for (let i = 0; i < toDelete.length; i += 2000) {
      deleted += (await prisma.client.deleteMany({ where: { id: { in: toDelete.slice(i, i + 2000) }, importBatchId: batchId } })).count;
    }

    const counts = (batch.counts ?? {}) as { updates?: { id: string; before: Record<string, unknown>; after?: Record<string, unknown> }[] };
    let restored = 0;
    let restoreSkipped = 0;
    const updates = counts.updates ?? [];
    const current = new Map(
      (await prisma.client.findMany({ where: { id: { in: updates.map((u) => u.id) } } })).map((c) => [c.id, c as unknown as Record<string, unknown>]),
    );
    for (const u of updates) {
      const cur = current.get(u.id);
      if (!cur) {
        restoreSkipped++;
        continue;
      }
      const data: Record<string, unknown> = {};
      for (const [field, oldValue] of Object.entries(u.before)) {
        const untouched = u.after ? same(cur[field], u.after[field]) : (cur.updatedAt as Date).getTime() <= importedAt;
        if (untouched) data[field] = oldValue;
      }
      if (Object.keys(data).length === 0) {
        restoreSkipped++;
        continue;
      }
      await prisma.client.update({ where: { id: u.id }, data: data as Prisma.ClientUpdateInput });
      restored++;
    }

    const result: UndoResult = { deleted, keptUsed, keptEdited, restored, restoreSkipped, by, at: new Date().toISOString() };
    await prisma.$runCommandRaw({
      update: "LegacyImportBatch",
      updates: [
        {
          q: { _id: { $oid: batchId } },
          u: { $set: { status: "undone", rolledBackAt: { $date: result.at }, "counts.undo": result as unknown as Prisma.InputJsonObject } },
        },
      ],
    });
    return result;
  } catch (err) {
    await prisma.legacyImportBatch.update({ where: { id: batchId }, data: { status: batch.status } }).catch(() => undefined);
    throw err;
  }
}
