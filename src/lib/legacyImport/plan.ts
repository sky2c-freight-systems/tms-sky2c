import { randomBytes } from "crypto";
import { fillMissing, identity, type FieldDifference, type PartyIds, type TmsShipmentSnapshot } from "@/lib/legacyImport/match";
import { IMPORT_LAYOUT_NAME, type LegacyParty, type LegacyShipment, type PartyRole } from "@/lib/legacyImport/normalize";

export type RowAction = "create" | "create-separate" | "link" | "update" | "unchanged" | "excluded" | "blocked" | "duplicate";
export type RoleFlag = "isShipper" | "isConsignee" | "isCustomer" | "isNotify";

export const ROLE_FLAG: Record<PartyRole, RoleFlag> = {
  shipper: "isShipper",
  consignee: "isConsignee",
  account: "isCustomer",
  notify: "isNotify",
};

const PARTY_FIELD: Record<PartyRole, keyof PartyIds> = {
  shipper: "shipperId",
  consignee: "consigneeId",
  account: "accountId",
  notify: "notifyPartyId",
};

export interface ClientSnapshot {
  id: string;
  clientId: string;
  name: string;
  isActive: boolean;
  legacyIds: string[];
  isShipper: boolean;
  isConsignee: boolean;
  isCustomer: boolean;
  isNotify: boolean;
  createdAt: Date;
}

export interface NewClient {
  id: string;
  name: string;
  legacyIds: string[];
  flags: Set<RoleFlag>;
}

export interface ClientPatch {
  id: string;
  clientId: string;
  name: string;
  addLegacyIds: string[];
  addFlags: RoleFlag[];
  sameNameCount: number;
}

export interface PlannedRow {
  sheet: string;
  order: number;
  sheetRow: number;
  legacyShipmentId: string;
  ref: string;
  fileType: string;
  action: RowAction;
  shipmentId: string | null;
  tmsFileNumber: string | null;
  parentId: string | null;
  parentFileNumber: string | null;
  filled: string[];
  differences: FieldDifference[];
  notes: string[];
}

export interface ShipmentCreate {
  row: LegacyShipment;
  id: string;
  parentId: string | null;
  data: Record<string, unknown>;
  containerId: string | null;
  itemId: string | null;
}

export interface ShipmentUpdate {
  row: LegacyShipment;
  id: string;
  fileNumber: string;
  data: Record<string, unknown>;
  zohoFields: Record<string, unknown> | null;
  setLegacy: boolean;
  addCargo: { containerId: string; itemId: string } | null;
  filled: string[];
}

export interface ExistingData {
  byRef: Map<string, TmsShipmentSnapshot[]>;
  byLegacyId: Map<string, TmsShipmentSnapshot>;
  takenFileNumbers: Map<string, string>;
  clients: ClientSnapshot[];
}

export interface ImportPlan {
  rows: PlannedRow[];
  creates: ShipmentCreate[];
  updates: ShipmentUpdate[];
  newClients: NewClient[];
  clientPatches: ClientPatch[];
}

let counter = randomBytes(3).readUIntBE(0, 3);

export function newObjectId(): string {
  const time = Math.floor(Date.now() / 1000).toString(16).padStart(8, "0");
  const random = randomBytes(5).toString("hex");
  counter = (counter + 1) % 0xffffff;
  return time + random + counter.toString(16).padStart(6, "0");
}

export function clientNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toUpperCase();
}

class ClientResolver {
  private byLegacyId = new Map<string, string>();
  private byName = new Map<string, ClientSnapshot[]>();
  private existingById = new Map<string, ClientSnapshot>();
  private newByName = new Map<string, NewClient>();
  readonly newClients: NewClient[] = [];
  private patches = new Map<string, ClientPatch>();

  constructor(clients: ClientSnapshot[]) {
    for (const c of clients) {
      this.existingById.set(c.id, c);
      for (const id of c.legacyIds) if (!this.byLegacyId.has(id)) this.byLegacyId.set(id, c.id);
      if (!c.isActive) continue;
      const key = clientNameKey(c.name);
      const list = this.byName.get(key) ?? [];
      list.push(c);
      this.byName.set(key, list);
    }
    for (const list of this.byName.values()) list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  private patch(c: ClientSnapshot, legacyId: string | null, flag: RoleFlag) {
    const p = this.patches.get(c.id) ?? {
      id: c.id,
      clientId: c.clientId,
      name: c.name,
      addLegacyIds: [],
      addFlags: [],
      sameNameCount: this.byName.get(clientNameKey(c.name))?.length ?? 1,
    };
    if (legacyId && !c.legacyIds.includes(legacyId) && !p.addLegacyIds.includes(legacyId)) p.addLegacyIds.push(legacyId);
    if (!c[flag] && !p.addFlags.includes(flag)) p.addFlags.push(flag);
    if (p.addLegacyIds.length || p.addFlags.length) this.patches.set(c.id, p);
  }

  resolve(party: LegacyParty | null, role: PartyRole): string | null {
    if (!party?.name) return null;
    const flag = ROLE_FLAG[role];
    const legacyId = party.id;
    const known = legacyId ? this.byLegacyId.get(legacyId) : undefined;
    if (known) {
      const existing = this.existingById.get(known);
      if (existing) this.patch(existing, null, flag);
      else this.newClients.find((n) => n.id === known)?.flags.add(flag);
      return known;
    }
    const key = clientNameKey(party.name);
    const existing = this.byName.get(key)?.[0];
    if (existing) {
      this.patch(existing, legacyId, flag);
      if (legacyId) this.byLegacyId.set(legacyId, existing.id);
      return existing.id;
    }
    let created = this.newByName.get(key);
    if (!created) {
      created = { id: newObjectId(), name: party.name.trim().replace(/\s+/g, " "), legacyIds: [], flags: new Set() };
      this.newByName.set(key, created);
      this.newClients.push(created);
    }
    created.flags.add(flag);
    if (legacyId && !created.legacyIds.includes(legacyId)) created.legacyIds.push(legacyId);
    if (legacyId) this.byLegacyId.set(legacyId, created.id);
    return created.id;
  }

  get clientPatches(): ClientPatch[] {
    return [...this.patches.values()];
  }
}

function where(l: LegacyShipment): string {
  return l.sheet ? `sheet ${l.sheet} row ${l.sheetRow}` : `row ${l.sheetRow}`;
}

export function dedupeShipments(shipments: LegacyShipment[]): { keep: LegacyShipment[]; rows: PlannedRow[] } {
  const first = new Map<string, LegacyShipment>();
  const keep: LegacyShipment[] = [];
  const rows: PlannedRow[] = [];
  for (const l of shipments) {
    const seen = l.legacyShipmentId ? first.get(l.legacyShipmentId) : undefined;
    if (!seen) {
      if (l.legacyShipmentId) first.set(l.legacyShipmentId, l);
      keep.push(l);
      continue;
    }
    const same = JSON.stringify(seen.raw) === JSON.stringify(l.raw);
    const row = baseRow(l, same ? "duplicate" : "blocked");
    row.notes.unshift(
      same
        ? `Exact copy of ${where(seen)} in the file: skipped`
        : `Same Shipment ID as ${where(seen)} but different data: not imported, please check in the previous system`
    );
    rows.push(row);
  }
  return { keep, rows };
}

function baseRow(l: LegacyShipment, action: RowAction): PlannedRow {
  return {
    sheet: l.sheet,
    order: l.order,
    sheetRow: l.sheetRow,
    legacyShipmentId: l.legacyShipmentId,
    ref: l.ref,
    fileType: l.fileType,
    action,
    shipmentId: null,
    tmsFileNumber: null,
    parentId: null,
    parentFileNumber: null,
    filled: [],
    differences: [],
    notes: l.issues.map((i) => `${i.code} ${i.note}`),
  };
}

function createData(l: LegacyShipment, id: string, parentId: string | null, parties: PartyIds, batchId: string): Record<string, unknown> {
  const data: Record<string, unknown> = {
    id,
    fileNumber: l.ref,
    divisionId: l.divisionId,
    busLine: l.busLine,
    username: l.username,
    status: l.status,
    domesticType: "OTHER",
    zohoLayoutName: IMPORT_LAYOUT_NAME,
    zohoFields: l.zohoFields,
    placeOfReceipt: l.placeOfReceipt,
    origin: l.origin,
    destination: l.destination,
    country: l.country,
    otherReference: l.otherReference,
    paymentMethod: l.paymentMethod,
    shipAt: l.shipAt,
    cutoffAt: l.cutoffAt,
    etaAt: l.etaAt,
    serviceType: l.serviceType,
    grossWeight: l.grossWeight,
    volumetricWeight: l.volumetricWeight,
    chargeableWeight: l.chargeableWeight,
    carrierPicklist: l.carrierPicklist,
    stackableTurnable: [],
    billableStatus: "NOT_APPLICABLE",
    isActive: true,
    legacyShipmentId: l.legacyShipmentId,
    legacyFileType: l.fileType,
    legacy: l.details,
    importBatchId: batchId,
    ...parties,
  };
  if (parentId) data.parentId = parentId;
  if (l.openedAt) data.createdAt = l.openedAt;
  for (const k of Object.keys(data)) if (data[k] === null || data[k] === undefined) delete data[k];
  return data;
}

export function buildPlan(shipments: LegacyShipment[], existing: ExistingData, batchId: string): ImportPlan {
  const clients = new ClientResolver(existing.clients);
  const rows: PlannedRow[] = [];
  const creates: ShipmentCreate[] = [];
  const updates: ShipmentUpdate[] = [];
  const claimed = new Set<string>();
  const plannedByRef = new Map<string, { id: string; fileNumber: string }>();
  const plannedFileNumbers = new Map<string, LegacyShipment>();
  const housesByBase = new Map<string, LegacyShipment[]>();
  for (const l of shipments) {
    if (l.isHouse && !l.excluded && l.parentRef) {
      const list = housesByBase.get(l.parentRef) ?? [];
      list.push(l);
      housesByBase.set(l.parentRef, list);
    }
  }

  const resolveParties = (sources: LegacyShipment | LegacyShipment[], onlyRoles?: (role: PartyRole) => boolean): PartyIds => {
    const list = Array.isArray(sources) ? sources : [sources];
    const out: PartyIds = {};
    for (const role of ["account", "shipper", "consignee", "notify"] as PartyRole[]) {
      if (onlyRoles && !onlyRoles(role)) continue;
      const source = list.find((s) => s.parties[role]?.name) ?? list[0];
      const id = clients.resolve(source.parties[role], role);
      if (id) out[PARTY_FIELD[role]] = id;
    }
    return out;
  };

  const partySources = (l: LegacyShipment): LegacyShipment[] => {
    const hs = housesByBase.get(l.ref) ?? [];
    return l.fileType === "M" && hs.length === 1 ? [hs[0], l] : [l];
  };

  const planUpdate = (l: LegacyShipment, t: TmsShipmentSnapshot, action: "link" | "update", note?: string) => {
    const row = baseRow(l, action);
    const createdByImport = action === "update" && !!t.importBatchId;
    const parties = resolveParties(createdByImport ? [l] : partySources(l), (role) => !t[PARTY_FIELD[role]]);
    const fill = fillMissing(t, l, parties);
    const setLegacy = !t.legacyShipmentId;
    const addCargo = !t.hasCargo && l.cargo ? { containerId: newObjectId(), itemId: newObjectId() } : null;
    const filled = [...fill.filled, ...(addCargo ? ["cargo"] : [])];
    if (action === "update" && filled.length === 0) row.action = "unchanged";
    if (filled.length || setLegacy) {
      updates.push({ row: l, id: t.id, fileNumber: t.fileNumber, data: fill.data, zohoFields: fill.zohoFields, setLegacy, addCargo, filled });
    }
    row.shipmentId = t.id;
    row.tmsFileNumber = t.fileNumber;
    row.filled = filled;
    row.differences = fill.differences;
    if (note) row.notes.unshift(note);
    claimed.add(t.id);
    plannedByRef.set(l.ref, { id: t.id, fileNumber: t.fileNumber });
    rows.push(row);
  };

  const planCreate = (l: LegacyShipment, parent: { id: string; fileNumber: string } | null, action: "create" | "create-separate", notes: string[]) => {
    const takenBy = existing.takenFileNumbers.get(l.ref);
    const inFile = plannedFileNumbers.get(l.ref);
    if (takenBy || inFile) {
      const row = baseRow(l, "blocked");
      row.notes.unshift(
        takenBy
          ? `File number ${l.ref} is already used by another TMS shipment (${takenBy}): not imported`
          : `File number ${l.ref} is also used by ${where(inFile as LegacyShipment)} (a different file) in this import: not imported, please check in the previous system`
      );
      rows.push(row);
      return;
    }
    const id = newObjectId();
    const parties = resolveParties(l);
    const data = createData(l, id, parent?.id ?? null, parties, batchId);
    const containerId = l.cargo ? newObjectId() : null;
    const itemId = l.cargo ? newObjectId() : null;
    creates.push({ row: l, id, parentId: parent?.id ?? null, data, containerId, itemId });
    plannedFileNumbers.set(l.ref, l);
    plannedByRef.set(l.ref, { id, fileNumber: l.ref });
    const row = baseRow(l, action);
    row.shipmentId = id;
    row.tmsFileNumber = l.ref;
    row.parentId = parent?.id ?? null;
    row.parentFileNumber = parent?.fileNumber ?? null;
    row.notes.unshift(...notes);
    rows.push(row);
  };

  const topLevel = shipments.filter((l) => !l.isHouse);
  const houses = shipments.filter((l) => l.isHouse);

  for (const l of topLevel) {
    if (l.excluded) {
      rows.push(baseRow(l, "excluded"));
      continue;
    }
    const mine = existing.byLegacyId.get(l.legacyShipmentId);
    if (mine) {
      planUpdate(l, mine, "update", "Already imported: only empty fields filled");
      continue;
    }
    const candidates = (existing.byRef.get(l.ref) ?? []).filter((t) => !t.parentId && !t.legacyShipmentId && !claimed.has(t.id));
    if (candidates.length === 0) {
      planCreate(l, null, "create", []);
      continue;
    }
    const results = candidates.map((t) => ({ t, r: identity(t, l) }));
    const matches = results.filter((x) => x.r.match);
    if (matches.length === 1) {
      const t = matches[0].t;
      const why = `Same shipment as TMS ${t.fileNumber} (Ref Number ${l.ref}; same ${matches[0].r.agree.join(", ")}): only empty TMS fields filled`;
      planUpdate(l, t, "link", why);
      continue;
    }
    const reasons = results.map((x) =>
      x.r.match
        ? `TMS ${x.t.fileNumber} also matches`
        : `TMS ${x.t.fileNumber} has the same Ref Number but ${x.r.disagree.length ? x.r.disagree.join("; ") : `not enough to confirm it is the same shipment (same ${x.r.agree.join(", ") || "nothing"})`}`
    );
    planCreate(l, null, "create-separate", [`Imported on its own; please check the Zoho Ref Number: ${reasons.join(" | ")}`]);
  }

  for (const l of houses) {
    if (l.excluded) {
      rows.push(baseRow(l, "excluded"));
      continue;
    }
    const mine = existing.byLegacyId.get(l.legacyShipmentId);
    if (mine) {
      planUpdate(l, mine, "update", "Already imported: only empty fields filled");
      continue;
    }
    if (!l.parentRef) {
      planCreate(l, null, "create", ["House file with no master number: imported on its own"]);
      continue;
    }
    const parentInFile = plannedByRef.get(l.parentRef);
    if (parentInFile) {
      planCreate(l, parentInFile, "create", []);
      continue;
    }
    const tmsParents = (existing.byRef.get(l.parentRef) ?? []).filter((t) => !t.parentId);
    const matching = tmsParents.filter((t) => identity(t, l).match);
    if (matching.length === 1) {
      planCreate(l, { id: matching[0].id, fileNumber: matching[0].fileNumber }, "create", [
        `Master ${l.parentRef} not in the file: house placed under TMS ${matching[0].fileNumber} (same Ref Number and same shipment)`,
      ]);
      continue;
    }
    planCreate(l, null, "create", [`Master ${l.parentRef} not in the file: imported on its own`]);
  }

  rows.sort((a, b) => a.order - b.order);
  return { rows, creates, updates, newClients: clients.newClients, clientPatches: clients.clientPatches };
}
