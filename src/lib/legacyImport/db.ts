import type { Prisma, PrismaClient } from "@prisma/client";
import { escapeRegex } from "@/lib/mongoText";
import { deriveClientIdPrefix } from "@/lib/numbering";
import { asZohoFields } from "@/lib/shipmentLayoutFields";
import type { TmsShipmentSnapshot } from "@/lib/legacyImport/match";
import type { LegacyShipment } from "@/lib/legacyImport/normalize";
import type { ClientSnapshot, ExistingData, ImportPlan, RoleFlag } from "@/lib/legacyImport/plan";

const CHUNK = 500;

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const SNAPSHOT_SELECT = {
  id: true,
  fileNumber: true,
  parentId: true,
  legacyShipmentId: true,
  status: true,
  zohoFields: true,
  accountId: true,
  shipperId: true,
  consigneeId: true,
  notifyPartyId: true,
  origin: true,
  destination: true,
  country: true,
  otherReference: true,
  placeOfReceipt: true,
  serviceType: true,
  carrierPicklist: true,
  paymentMethod: true,
  shipAt: true,
  etaAt: true,
  cutoffAt: true,
  grossWeight: true,
  volumetricWeight: true,
  chargeableWeight: true,
  divisionId: true,
  busLine: true,
  createdAt: true,
  importBatchId: true,
} as const;

type SnapshotRow = Prisma.DomesticWarehouseShipmentGetPayload<{ select: typeof SNAPSHOT_SELECT }>;

function toSnapshot(r: SnapshotRow, withCargo: Set<string>): TmsShipmentSnapshot {
  return {
    ...r,
    parentId: r.parentId ?? null,
    legacyShipmentId: r.legacyShipmentId ?? null,
    status: r.status,
    zohoFields: asZohoFields(r.zohoFields) as Record<string, unknown>,
    paymentMethod: r.paymentMethod ?? null,
    importBatchId: r.importBatchId ?? null,
    hasCargo: withCargo.has(r.id),
  };
}

export async function loadExisting(prisma: PrismaClient, shipments: LegacyShipment[]): Promise<ExistingData> {
  const refs = [...new Set(shipments.flatMap((s) => [s.ref, s.baseRef]))];
  const legacyIds = [...new Set(shipments.map((s) => s.legacyShipmentId).filter(Boolean))];

  const refIds: string[] = [];
  for (const part of chunks(refs, 2000)) {
    const found = (await prisma.domesticWarehouseShipment.findRaw({
      filter: { "zohoFields.cf_ref_number": { $in: part } },
      options: { projection: { _id: 1 } },
    })) as unknown as { _id: { $oid: string } }[];
    refIds.push(...found.map((f) => f._id.$oid));
  }

  const rows: SnapshotRow[] = [];
  for (const part of chunks(refIds, 2000)) {
    rows.push(...(await prisma.domesticWarehouseShipment.findMany({ where: { id: { in: part } }, select: SNAPSHOT_SELECT })));
  }
  for (const part of chunks(legacyIds, 2000)) {
    rows.push(...(await prisma.domesticWarehouseShipment.findMany({ where: { legacyShipmentId: { in: part } }, select: SNAPSHOT_SELECT })));
  }

  const ids = [...new Set(rows.map((r) => r.id))];
  const withCargo = new Set<string>();
  for (const part of chunks(ids, 2000)) {
    const containers = await prisma.cargoContainer.findMany({ where: { shipmentId: { in: part } }, select: { shipmentId: true } });
    for (const c of containers) withCargo.add(c.shipmentId);
  }

  const byRef = new Map<string, TmsShipmentSnapshot[]>();
  const byLegacyId = new Map<string, TmsShipmentSnapshot>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const snap = toSnapshot(r, withCargo);
    const ref = snap.zohoFields.cf_ref_number;
    if (typeof ref === "string" && ref.trim()) {
      const list = byRef.get(ref.trim()) ?? [];
      list.push(snap);
      byRef.set(ref.trim(), list);
    }
    if (snap.legacyShipmentId) byLegacyId.set(snap.legacyShipmentId, snap);
  }

  const takenFileNumbers = new Map<string, string>();
  for (const part of chunks(refs, 2000)) {
    const taken = await prisma.domesticWarehouseShipment.findMany({
      where: { fileNumber: { in: part } },
      select: { fileNumber: true, legacyShipmentId: true },
    });
    for (const t of taken) takenFileNumbers.set(t.fileNumber, t.legacyShipmentId ? `imported ${t.legacyShipmentId}` : t.fileNumber);
  }

  const clients: ClientSnapshot[] = (
    await prisma.client.findMany({
      select: {
        id: true,
        clientId: true,
        name: true,
        isActive: true,
        legacyIds: true,
        isShipper: true,
        isConsignee: true,
        isCustomer: true,
        isNotify: true,
        createdAt: true,
      },
    })
  ).map((c) => ({ ...c, legacyIds: c.legacyIds ?? [] }));

  return { byRef, byLegacyId, takenFileNumbers, clients };
}

export interface GuardCounts {
  shipments: number;
  clients: number;
  cargoContainers: number;
  cargoItems: number;
  invoices: number;
  trackingEvents: number;
  zohoSync: number;
  aesSubmissions: number;
  aesAuditEvents: number;
  documents: number;
  deliveryOrders: number;
  fileCounter: number | null;
}

export async function guardCounts(prisma: PrismaClient): Promise<GuardCounts> {
  const [shipments, clients, cargoContainers, cargoItems, invoices, trackingEvents, zohoSync, aesSubmissions, aesAuditEvents, documents, deliveryOrders, counter] =
    await Promise.all([
      prisma.domesticWarehouseShipment.count(),
      prisma.client.count(),
      prisma.cargoContainer.count(),
      prisma.cargoItem.count(),
      prisma.arInvoice.count(),
      prisma.shipmentTrackingEvent.count(),
      prisma.zohoSync.count(),
      prisma.aesSubmission.count(),
      prisma.aesAuditEvent.count(),
      prisma.generatedDocument.count(),
      prisma.deliveryOrder.count(),
      prisma.counter.findUnique({ where: { key: "file:1010" } }),
    ]);
  return {
    shipments,
    clients,
    cargoContainers,
    cargoItems,
    invoices,
    trackingEvents,
    zohoSync,
    aesSubmissions,
    aesAuditEvents,
    documents,
    deliveryOrders,
    fileCounter: counter?.value ?? null,
  };
}

export interface CommitMeta {
  source: string;
  fileName: string;
  fileSha256: string;
  rowCount: number;
  startedBy: string | null;
}

export interface ClientCreated {
  id: string;
  clientId: string;
  name: string;
}

function clientSuffixSeed(existingIds: string[], prefix: string): number {
  const pattern = new RegExp(`^${escapeRegex(prefix)}(\\d+)$`);
  let max = 0;
  for (const clientId of existingIds) {
    const m = pattern.exec(clientId);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max;
}

export async function allocateClientIds(prisma: PrismaClient, names: { id: string; name: string }[]): Promise<Map<string, string>> {
  const byPrefix = new Map<string, string[]>();
  for (const n of names) {
    const prefix = deriveClientIdPrefix(n.name);
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), n.id]);
  }
  const out = new Map<string, string>();
  if (byPrefix.size === 0) return out;
  const keys = [...byPrefix.keys()].map((p) => `client:${p}`);
  const existingCounters = new Set<string>();
  for (const part of chunks(keys, 2000)) {
    for (const c of await prisma.counter.findMany({ where: { key: { in: part } }, select: { key: true } })) existingCounters.add(c.key);
  }
  let existingIds: string[] | null = null;
  for (const [prefix, ids] of byPrefix) {
    const key = `client:${prefix}`;
    let last: number | null = null;
    if (!existingCounters.has(key)) {
      existingIds ??= (await prisma.client.findMany({ select: { clientId: true } })).map((c) => c.clientId);
      try {
        last = (await prisma.counter.create({ data: { key, value: clientSuffixSeed(existingIds, prefix) + ids.length } })).value;
      } catch (err) {
        if ((err as { code?: string }).code !== "P2002") throw err;
      }
    }
    last ??= (await prisma.counter.update({ where: { key }, data: { value: { increment: ids.length } } })).value;
    const first = last - ids.length + 1;
    ids.forEach((id, i) => out.set(id, `${prefix}${first + i}`));
  }
  return out;
}

export async function startBatch(prisma: PrismaClient, meta: CommitMeta): Promise<string> {
  const batch = await prisma.legacyImportBatch.create({ data: { ...meta, status: "running" } });
  return batch.id;
}

export async function commitPlan(prisma: PrismaClient, plan: ImportPlan, batchId: string, log: (m: string) => void): Promise<ClientCreated[]> {
  const createdClients: ClientCreated[] = [];
  const clientRows: Prisma.ClientCreateManyInput[] = [];
  const clientIds = await allocateClientIds(prisma, plan.newClients);
  for (const c of plan.newClients) {
    const clientId = clientIds.get(c.id)!;
    createdClients.push({ id: c.id, clientId, name: c.name });
    const flags = Object.fromEntries([...c.flags].map((f) => [f, true])) as Partial<Record<RoleFlag, boolean>>;
    clientRows.push({
      id: c.id,
      clientId,
      name: c.name,
      printableAddress: c.name,
      isActive: true,
      isNonUS: false,
      legacyIds: c.legacyIds,
      importBatchId: batchId,
      ...flags,
    });
  }
  for (const part of chunks(clientRows)) await prisma.client.createMany({ data: part });
  log(`clients created: ${clientRows.length}`);

  const patchedBefore = new Map<string, unknown>();
  for (const part of chunks(plan.clientPatches.map((p) => p.id), 500)) {
    const docs = (await prisma.client.findRaw({ filter: { _id: { $in: part.map((id) => ({ $oid: id })) } } })) as unknown as Record<string, unknown>[];
    for (const doc of docs) patchedBefore.set((doc._id as { $oid: string }).$oid, doc.updatedAt ?? null);
  }
  await prisma.legacyImportBatch.update({
    where: { id: batchId },
    data: {
      counts: {
        clientPatches: plan.clientPatches.map((p) => ({
          id: p.id,
          addLegacyIds: p.addLegacyIds,
          addFlags: p.addFlags,
          updatedAt: patchedBefore.get(p.id) ?? null,
        })),
      } as Prisma.InputJsonValue,
    },
  });
  for (const p of plan.clientPatches) {
    const current = await prisma.client.findUnique({ where: { id: p.id }, select: { legacyIds: true } });
    const legacyIds = [...new Set([...(current?.legacyIds ?? []), ...p.addLegacyIds])];
    const flags = Object.fromEntries(p.addFlags.map((f) => [f, true]));
    await prisma.client.update({ where: { id: p.id }, data: { legacyIds, ...flags } });
  }
  log(`existing clients updated: ${plan.clientPatches.length}`);

  const shipmentRows = plan.creates.map((c) => c.data as unknown as Prisma.DomesticWarehouseShipmentCreateManyInput);
  let done = 0;
  for (const part of chunks(shipmentRows)) {
    await prisma.domesticWarehouseShipment.createMany({ data: part });
    done += part.length;
    log(`shipments created: ${done}/${shipmentRows.length}`);
  }

  const containers: Prisma.CargoContainerCreateManyInput[] = [];
  const items: Prisma.CargoItemCreateManyInput[] = [];
  const addCargo = (shipmentId: string, containerId: string, itemId: string, l: LegacyShipment) => {
    const cargo = l.cargo!;
    containers.push({
      id: containerId,
      shipmentId,
      containerNumber: cargo.containerNumber ?? undefined,
      containerType: cargo.containerType ?? undefined,
      grossWeightKgs: cargo.kg ?? undefined,
      grossWeightLbs: cargo.lbs ?? undefined,
      importBatchId: batchId,
    });
    items.push({
      id: itemId,
      containerId,
      numberOfPieces: cargo.pieces ?? undefined,
      grossWeightKgs: cargo.kg ?? undefined,
      grossWeightLbs: cargo.lbs ?? undefined,
      grossSizeCbm: cargo.cbm ?? undefined,
      grossSizeCft: cargo.cft ?? undefined,
      isVehicle: false,
    });
  };
  for (const c of plan.creates) if (c.containerId && c.itemId) addCargo(c.id, c.containerId, c.itemId, c.row);
  for (const u of plan.updates) if (u.addCargo) addCargo(u.id, u.addCargo.containerId, u.addCargo.itemId, u.row);
  for (const part of chunks(containers)) await prisma.cargoContainer.createMany({ data: part });
  for (const part of chunks(items)) await prisma.cargoItem.createMany({ data: part });
  log(`cargo lines created: ${items.length}`);

  const beforeById = new Map<string, { updatedAt: unknown; nulls: string[]; zohoFields?: unknown }>();
  for (const part of chunks(plan.updates.map((u) => u.id), 500)) {
    const docs = (await prisma.domesticWarehouseShipment.findRaw({
      filter: { _id: { $in: part.map((id) => ({ $oid: id })) } },
    })) as unknown as Record<string, unknown>[];
    for (const doc of docs) {
      const id = (doc._id as { $oid: string }).$oid;
      const u = plan.updates.find((x) => x.id === id);
      if (!u) continue;
      const nulls = u.filled.filter((f) => !f.startsWith("zohoFields.") && f !== "cargo" && f in doc && doc[f] === null);
      beforeById.set(id, {
        updatedAt: doc.updatedAt ?? null,
        nulls,
        ...(u.filled.some((f) => f.startsWith("zohoFields.")) ? { zohoFields: doc.zohoFields ?? null } : {}),
      });
    }
  }

  for (const u of plan.updates) {
    const data: Record<string, unknown> = { ...u.data };
    if (u.zohoFields) data.zohoFields = u.zohoFields;
    if (u.setLegacy) {
      data.legacyShipmentId = u.row.legacyShipmentId;
      data.legacyFileType = u.row.fileType;
      data.legacy = u.row.details;
    }
    if (Object.keys(data).length) {
      await prisma.domesticWarehouseShipment.update({ where: { id: u.id }, data: data as Prisma.DomesticWarehouseShipmentUpdateInput });
    }
  }
  log(`existing shipments updated: ${plan.updates.length}`);

  const updateById = new Map(plan.updates.map((u) => [u.row.legacyShipmentId, u]));
  const rowByLegacyId = new Map<string, LegacyShipment>();
  for (const c of plan.creates) rowByLegacyId.set(c.row.legacyShipmentId, c.row);
  for (const u of plan.updates) rowByLegacyId.set(u.row.legacyShipmentId, u.row);
  const logRows: Prisma.LegacyImportRowCreateManyInput[] = plan.rows
    .filter((r) => r.legacyShipmentId)
    .map((r) => {
      const update = updateById.get(r.legacyShipmentId);
      const source = ["duplicate", "blocked", "excluded"].includes(r.action) ? undefined : rowByLegacyId.get(r.legacyShipmentId);
      return {
        batchId,
        sheet: r.sheet || undefined,
        sheetRow: r.sheetRow,
        legacyShipmentId: r.legacyShipmentId,
        ref: r.ref,
        fileType: r.fileType,
        action: r.action,
        shipmentId: r.shipmentId ?? undefined,
        parentId: r.parentId ?? undefined,
        filledFields: update ? [...update.filled, ...(update.setLegacy ? ["legacyShipmentId", "legacyFileType", "legacy"] : [])] : [],
        notes: r.notes,
        raw: (source?.raw ?? {}) as Prisma.InputJsonValue,
        ...(update && beforeById.has(update.id) ? { before: beforeById.get(update.id) as Prisma.InputJsonValue } : {}),
      };
    });
  for (const part of chunks(logRows)) await prisma.legacyImportRow.createMany({ data: part });
  log(`row log written: ${logRows.length}`);
  return createdClients;
}

export async function finishBatch(prisma: PrismaClient, batchId: string, status: string, counts: Record<string, unknown>) {
  const batch = await prisma.legacyImportBatch.findUnique({ where: { id: batchId }, select: { counts: true } });
  const previous = (batch?.counts ?? {}) as Record<string, unknown>;
  await prisma.legacyImportBatch.update({
    where: { id: batchId },
    data: { status, counts: { ...previous, ...counts } as Prisma.InputJsonValue, finishedAt: new Date() },
  });
}

export interface VerifyCheck {
  check: string;
  expected: string;
  actual: string;
  ok: boolean;
}

export interface VerifyDiff {
  fileNumber: string;
  field: string;
  expected: string;
  actual: string;
}

function show(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object" && !(v instanceof Date)) {
    return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]));
  }
  return v;
}

function same(expected: unknown, actual: unknown): boolean {
  if (expected instanceof Date || actual instanceof Date) return show(expected) === show(actual);
  if (typeof expected === "object" || typeof actual === "object") return JSON.stringify(sortKeys(expected)) === JSON.stringify(sortKeys(actual));
  return expected === actual;
}

export async function verifyBatch(
  prisma: PrismaClient,
  plan: ImportPlan,
  batchId: string,
  before: GuardCounts,
  createdClients: number
): Promise<{ checks: VerifyCheck[]; diffs: VerifyDiff[] }> {
  const checks: VerifyCheck[] = [];
  const diffs: VerifyDiff[] = [];
  const add = (check: string, expected: unknown, actual: unknown) =>
    checks.push({ check, expected: show(expected), actual: show(actual), ok: show(expected) === show(actual) });

  const created = new Map<string, Record<string, unknown>>();
  const ids = plan.creates.map((c) => c.id);
  for (const part of chunks(ids, 2000)) {
    const found = await prisma.domesticWarehouseShipment.findMany({ where: { id: { in: part } } });
    for (const f of found) created.set(f.id, f as unknown as Record<string, unknown>);
  }
  add("Shipments created (read back)", plan.creates.length, created.size);
  for (const c of plan.creates) {
    const actual = created.get(c.id);
    if (!actual) {
      diffs.push({ fileNumber: String(c.data.fileNumber), field: "(shipment)", expected: "created", actual: "missing" });
      continue;
    }
    for (const [field, expected] of Object.entries(c.data)) {
      if (!same(expected, actual[field])) diffs.push({ fileNumber: String(c.data.fileNumber), field, expected: show(expected), actual: show(actual[field]) });
    }
  }

  for (const u of plan.updates) {
    const actual = (await prisma.domesticWarehouseShipment.findUnique({ where: { id: u.id } })) as unknown as Record<string, unknown> | null;
    if (!actual) {
      diffs.push({ fileNumber: u.fileNumber, field: "(shipment)", expected: "updated", actual: "missing" });
      continue;
    }
    for (const [field, expected] of Object.entries(u.data)) {
      if (!same(expected, actual[field])) diffs.push({ fileNumber: u.fileNumber, field, expected: show(expected), actual: show(actual[field]) });
    }
    if (u.zohoFields && !same(u.zohoFields, actual.zohoFields)) diffs.push({ fileNumber: u.fileNumber, field: "zohoFields", expected: show(u.zohoFields), actual: show(actual.zohoFields) });
    if (u.setLegacy && actual.legacyShipmentId !== u.row.legacyShipmentId) {
      diffs.push({ fileNumber: u.fileNumber, field: "legacyShipmentId", expected: u.row.legacyShipmentId, actual: show(actual.legacyShipmentId) });
    }
  }
  add("Shipment fields that differ from the file", 0, diffs.length);

  const containersExpected = plan.creates.filter((c) => c.containerId).length + plan.updates.filter((u) => u.addCargo).length;
  const items = await prisma.cargoItem.findMany({
    where: { container: { importBatchId: batchId } },
    select: { numberOfPieces: true, grossWeightKgs: true },
  });
  add("Cargo lines created", containersExpected, items.length);
  const pieces = (rows: { numberOfPieces: number | null }[]) => rows.reduce((s, r) => s + (r.numberOfPieces ?? 0), 0);
  const kgs = (rows: { grossWeightKgs: number | null }[]) => Math.round(rows.reduce((s, r) => s + (r.grossWeightKgs ?? 0), 0) * 10) / 10;
  const expectedRows = [...plan.creates.map((c) => c.row), ...plan.updates.filter((u) => u.addCargo).map((u) => u.row)].filter((r) => r.cargo);
  add("Cargo pieces", pieces(expectedRows.map((r) => ({ numberOfPieces: r.cargo!.pieces }))), pieces(items));
  add("Cargo kg", kgs(expectedRows.map((r) => ({ grossWeightKgs: r.cargo!.kg }))), kgs(items));

  const byType = new Map<string, number>();
  for (const c of plan.creates) byType.set(c.row.fileType, (byType.get(c.row.fileType) ?? 0) + 1);
  for (const [type, n] of byType) {
    const actual = [...created.values()].filter((s) => s.legacyFileType === type).length;
    add(`Created file type ${type}`, n, actual);
  }
  const houses = plan.creates.filter((c) => c.parentId);
  add("Houses under their master", houses.length, [...created.values()].filter((s) => s.parentId).length);

  const after = await guardCounts(prisma);
  add("Shipments in TMS", before.shipments + plan.creates.length, after.shipments);
  add("Clients in TMS", before.clients + createdClients, after.clients);
  add("Cargo containers in TMS", before.cargoContainers + containersExpected, after.cargoContainers);
  add("Cargo items in TMS", before.cargoItems + containersExpected, after.cargoItems);
  add("Invoices (unchanged)", before.invoices, after.invoices);
  add("Tracking events (unchanged)", before.trackingEvents, after.trackingEvents);
  add("Zoho sync rows (unchanged)", before.zohoSync, after.zohoSync);
  add("AES filings (unchanged)", before.aesSubmissions, after.aesSubmissions);
  add("AES audit events (unchanged)", before.aesAuditEvents, after.aesAuditEvents);
  add("Documents (unchanged)", before.documents, after.documents);
  add("Delivery orders (unchanged)", before.deliveryOrders, after.deliveryOrders);
  add("TMS file number counter (unchanged)", before.fileCounter, after.fileCounter);
  const logged = await prisma.legacyImportRow.count({ where: { batchId } });
  add("Rows logged", plan.rows.filter((r) => r.legacyShipmentId).length, logged);
  return { checks, diffs };
}

export interface RollbackResult {
  shipmentsDeleted: number;
  containersDeleted: number;
  itemsDeleted: number;
  shipmentsRestored: number;
  clientsDeleted: number;
  clientsKept: string[];
  clientsRestored: number;
  blockers: string[];
}

export async function rollbackBatch(prisma: PrismaClient, batchId: string, force: boolean): Promise<RollbackResult> {
  const batch = await prisma.legacyImportBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw new Error(`Batch ${batchId} not found`);
  if (batch.status === "rolled-back") throw new Error(`Batch ${batchId} was already rolled back`);

  const createdShipments = await prisma.domesticWarehouseShipment.findMany({ where: { importBatchId: batchId }, select: { id: true, fileNumber: true } });
  const createdIds = createdShipments.map((s) => s.id);
  const blockers: string[] = [];
  for (const part of chunks(createdIds, 2000)) {
    const [invoices, events, documents, orders, outsideChildren] = await Promise.all([
      prisma.arInvoice.count({ where: { shipmentId: { in: part } } }),
      prisma.shipmentTrackingEvent.count({ where: { shipmentId: { in: part } } }),
      prisma.generatedDocument.count({ where: { shipmentId: { in: part } } }),
      prisma.deliveryOrder.count({ where: { shipmentId: { in: part } } }),
      prisma.domesticWarehouseShipment.count({ where: { parentId: { in: part }, NOT: { importBatchId: batchId } } }),
    ]);
    if (invoices) blockers.push(`${invoices} invoice(s) on imported shipments`);
    if (events) blockers.push(`${events} tracking event(s) on imported shipments`);
    if (documents) blockers.push(`${documents} document(s) on imported shipments`);
    if (orders) blockers.push(`${orders} delivery order(s) on imported shipments`);
    if (outsideChildren) blockers.push(`${outsideChildren} shipment(s) created later under imported shipments`);
  }
  if (blockers.length && !force) {
    return { shipmentsDeleted: 0, containersDeleted: 0, itemsDeleted: 0, shipmentsRestored: 0, clientsDeleted: 0, clientsKept: [], clientsRestored: 0, blockers };
  }

  const containers = await prisma.cargoContainer.findMany({ where: { importBatchId: batchId }, select: { id: true } });
  let itemsDeleted = 0;
  for (const part of chunks(containers.map((c) => c.id), 2000)) {
    itemsDeleted += (await prisma.cargoItem.deleteMany({ where: { containerId: { in: part } } })).count;
  }
  const containersDeleted = (await prisma.cargoContainer.deleteMany({ where: { importBatchId: batchId } })).count;

  let shipmentsRestored = 0;
  const logged = await prisma.legacyImportRow.findMany({
    where: { batchId, action: { in: ["link", "update"] } },
    select: { shipmentId: true, filledFields: true, before: true },
  });
  for (const row of logged) {
    if (!row.shipmentId || row.filledFields.length === 0) continue;
    const current = (await prisma.domesticWarehouseShipment.findUnique({ where: { id: row.shipmentId } })) as unknown as Record<string, unknown> | null;
    if (!current) continue;
    const data: Record<string, unknown> = {};
    const zoho = { ...((current.zohoFields as Record<string, unknown>) ?? {}) };
    let zohoChanged = false;
    for (const field of row.filledFields) {
      if (field === "cargo") continue;
      if (field.startsWith("zohoFields.")) {
        delete zoho[field.slice("zohoFields.".length)];
        zohoChanged = true;
      } else {
        data[field] = { unset: true };
      }
    }
    if (zohoChanged) data.zohoFields = zoho;
    delete data.legacy;
    await prisma.domesticWarehouseShipment.update({ where: { id: row.shipmentId }, data: data as Prisma.DomesticWarehouseShipmentUpdateInput });
    if (row.filledFields.includes("legacy")) {
      await prisma.$runCommandRaw({
        update: "DomesticWarehouseShipment",
        updates: [{ q: { _id: { $oid: row.shipmentId } }, u: { $unset: { legacy: "" } } }],
      });
    }
    const before = row.before as { updatedAt?: unknown; nulls?: string[]; zohoFields?: unknown } | null;
    if (before) {
      const set: Record<string, unknown> = {};
      for (const f of before.nulls ?? []) set[f] = null;
      if ("zohoFields" in before) set.zohoFields = before.zohoFields;
      if (before.updatedAt) set.updatedAt = before.updatedAt;
      if (Object.keys(set).length) {
        await prisma.$runCommandRaw({
          update: "DomesticWarehouseShipment",
          updates: [{ q: { _id: { $oid: row.shipmentId } }, u: { $set: set as Prisma.InputJsonObject } }],
        });
      }
    }
    shipmentsRestored++;
  }

  await prisma.domesticWarehouseShipment.updateMany({ where: { importBatchId: batchId }, data: { parentId: null } });
  const shipmentsDeleted = (await prisma.domesticWarehouseShipment.deleteMany({ where: { importBatchId: batchId } })).count;

  const counts = (batch.counts ?? {}) as { clientPatches?: { id: string; addLegacyIds: string[]; addFlags?: RoleFlag[]; updatedAt?: unknown }[] };
  const roleField: Record<RoleFlag, "shipperId" | "consigneeId" | "accountId" | "notifyPartyId"> = {
    isShipper: "shipperId",
    isConsignee: "consigneeId",
    isCustomer: "accountId",
    isNotify: "notifyPartyId",
  };
  let clientsRestored = 0;
  for (const p of counts.clientPatches ?? []) {
    const c = await prisma.client.findUnique({ where: { id: p.id }, select: { legacyIds: true } });
    if (!c) continue;
    const data: Prisma.ClientUpdateInput = { legacyIds: c.legacyIds.filter((id) => !p.addLegacyIds.includes(id)) };
    for (const flag of p.addFlags ?? []) {
      const stillUsed = await prisma.domesticWarehouseShipment.count({ where: { [roleField[flag]]: p.id } });
      if (!stillUsed) data[flag] = false;
    }
    await prisma.client.update({ where: { id: p.id }, data });
    if (p.updatedAt) {
      await prisma.$runCommandRaw({
        update: "Client",
        updates: [{ q: { _id: { $oid: p.id } }, u: { $set: { updatedAt: p.updatedAt } as Prisma.InputJsonObject } }],
      });
    }
    clientsRestored++;
  }

  const newClients = await prisma.client.findMany({ where: { importBatchId: batchId }, select: { id: true, clientId: true } });
  const clientsKept: string[] = [];
  const deletable: string[] = [];
  for (const c of newClients) {
    const used = await prisma.domesticWarehouseShipment.count({
      where: { OR: [{ accountId: c.id }, { shipperId: c.id }, { consigneeId: c.id }, { notifyPartyId: c.id }] },
    });
    if (used) clientsKept.push(c.clientId);
    else deletable.push(c.id);
  }
  let clientsDeleted = 0;
  for (const part of chunks(deletable, 2000)) clientsDeleted += (await prisma.client.deleteMany({ where: { id: { in: part } } })).count;

  await prisma.legacyImportRow.deleteMany({ where: { batchId } });
  await prisma.legacyImportBatch.update({ where: { id: batchId }, data: { status: "rolled-back", rolledBackAt: new Date() } });
  return {
    shipmentsDeleted,
    containersDeleted,
    itemsDeleted,
    shipmentsRestored,
    clientsDeleted,
    clientsKept,
    clientsRestored,
    blockers,
  };
}
