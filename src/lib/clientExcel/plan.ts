import { buildPrintableAddress } from "@/lib/clientService";
import {
  CLIENT_COLUMNS,
  DESCARTES_PREFIX,
  FLAG_FIELDS,
  TEXT_FIELDS,
  cellText,
  parseFlag,
  type ColumnKey,
  type FlagField,
  type TextField,
} from "@/lib/clientExcel/columns";

export type ImportMode = "fill" | "replace";

export interface ImportRow {
  rowNumber: number;
  values: Partial<Record<ColumnKey, unknown>>;
}

export type ExistingClient = {
  id: string;
  clientId: string;
  legacyIds: string[];
  printableAddress: string | null;
  name: string;
} & Record<Exclude<TextField, "name">, string | null> &
  Record<FlagField, boolean>;

export type ClientChanges = Partial<Record<TextField, string> & Record<FlagField, boolean>> & {
  legacyIds?: string[];
  printableAddress?: string;
};

export type RowAction = "create" | "update" | "unchanged" | "error";

export interface RowResult {
  rowNumber: number;
  name: string;
  action: RowAction;
  clientId: string | null;
  matchedBy: "TMS Client ID" | "Descartes ID" | "Name" | null;
  changed: string[];
  errors: string[];
  warnings: string[];
}

export interface PlannedCreate {
  rowNumber: number;
  data: Record<TextField, string | null> & Record<FlagField, boolean> & { name: string; legacyIds: string[]; printableAddress: string };
}

export interface PlannedUpdate {
  rowNumber: number;
  id: string;
  clientId: string;
  data: ClientChanges;
  before: Record<string, unknown>;
}

export interface ImportPlan {
  rows: RowResult[];
  creates: PlannedCreate[];
  updates: PlannedUpdate[];
  counts: Record<RowAction, number>;
  missingColumns: string[];
  unknownColumns: string[];
}

const MAX_TEXT = 300;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ADDRESS_FIELDS: TextField[] = ["name", "street", "addressLine2", "city", "state", "zipCode", "country"];
const LABEL: Record<string, string> = Object.fromEntries(CLIENT_COLUMNS.map((c) => [c.key, c.header.replace(/ \(Y\/N\)$/, "")]));

export function nameKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim();
}

function descartesOf(c: ExistingClient): string[] {
  return c.legacyIds.filter((id) => id.startsWith(DESCARTES_PREFIX)).map((id) => id.slice(DESCARTES_PREFIX.length).toLowerCase());
}

interface ParsedRow {
  clientId: string;
  descartesId: string;
  text: Partial<Record<TextField, string>>;
  flags: Partial<Record<FlagField, boolean>>;
  warnings: string[];
}

function parseRow(row: ImportRow): ParsedRow {
  const warnings: string[] = [];
  const text: ParsedRow["text"] = {};
  for (const f of TEXT_FIELDS) {
    let v = cellText(row.values[f]);
    if (!v) continue;
    if (v.length > MAX_TEXT) {
      v = v.slice(0, MAX_TEXT);
      warnings.push(`${LABEL[f]} cut to ${MAX_TEXT} characters`);
    }
    text[f] = v;
  }
  const zip = row.values.zipCode;
  const nonUs = parseFlag(row.values.isNonUS) === true || (!!text.country && !/^(us|usa|united states( of america)?)$/i.test(text.country));
  if (typeof zip === "number" && Number.isInteger(zip) && zip >= 100 && zip < 10000 && !nonUs) {
    text.zipCode = String(zip).padStart(5, "0");
  }
  if (text.scacCode) {
    const scac = text.scacCode.toUpperCase();
    if (/^[A-Z]{2,4}$/.test(scac)) text.scacCode = scac;
    else {
      warnings.push(`SCAC Code "${text.scacCode}" is not 2-4 letters, ignored`);
      delete text.scacCode;
    }
  }
  if (text.exporterIdNumber) text.exporterIdNumber = text.exporterIdNumber.replace(/[\s-]/g, "").slice(0, 20);
  if (text.emailAddress && !text.emailAddress.split(/[;,]/).every((e) => EMAIL_RE.test(e.trim()))) {
    warnings.push(`Email Address "${text.emailAddress}" doesn't look valid`);
  }
  const flags: ParsedRow["flags"] = {};
  for (const f of FLAG_FIELDS) {
    if (!(f in row.values)) continue;
    const v = parseFlag(row.values[f]);
    if (v === "invalid") warnings.push(`${LABEL[f]} "${cellText(row.values[f])}" is not Y or N, ignored`);
    else if (v !== null) flags[f] = v;
  }
  return { clientId: cellText(row.values.clientId), descartesId: cellText(row.values.descartesId), text, flags, warnings };
}

export function buildImportPlan(
  rows: ImportRow[],
  existing: ExistingClient[],
  mode: ImportMode,
  headers: ColumnKey[] = [],
  unknownColumns: string[] = [],
): ImportPlan {
  const byClientId = new Map<string, ExistingClient>();
  const byDescartes = new Map<string, ExistingClient[]>();
  const byName = new Map<string, ExistingClient[]>();
  for (const c of existing) {
    byClientId.set(c.clientId.toLowerCase(), c);
    for (const d of descartesOf(c)) byDescartes.set(d, [...(byDescartes.get(d) ?? []), c]);
    const k = nameKey(c.name ?? "");
    if (k) byName.set(k, [...(byName.get(k) ?? []), c]);
  }

  const seenDescartes = new Map<string, number>();
  const seenTarget = new Map<string, number>();
  const seenNewName = new Map<string, number>();
  const results: RowResult[] = [];
  const creates: PlannedCreate[] = [];
  const updates: PlannedUpdate[] = [];

  for (const row of rows) {
    const p = parseRow(row);
    const res: RowResult = {
      rowNumber: row.rowNumber,
      name: p.text.name ?? "",
      action: "error",
      clientId: null,
      matchedBy: null,
      changed: [],
      errors: [],
      warnings: [...p.warnings],
    };
    results.push(res);

    const dKey = p.descartesId.toLowerCase();
    if (dKey) {
      const prev = seenDescartes.get(dKey);
      if (prev) {
        res.errors.push(`Descartes ID ${p.descartesId} is already on row ${prev}`);
        continue;
      }
      seenDescartes.set(dKey, row.rowNumber);
    }

    let target: ExistingClient | null = null;
    if (p.clientId) {
      target = byClientId.get(p.clientId.toLowerCase()) ?? null;
      if (!target) {
        res.errors.push(`TMS Client ID ${p.clientId} not found`);
        continue;
      }
      res.matchedBy = "TMS Client ID";
      const other = dKey ? descartesOf(target).find((d) => d !== dKey) : undefined;
      if (other) res.warnings.push(`Client already has another Descartes ID (${other})`);
    }
    if (!target && dKey) {
      const hits = byDescartes.get(dKey) ?? [];
      if (hits.length > 0) {
        target = hits.find((h) => h.isActive) ?? hits[0];
        res.matchedBy = "Descartes ID";
        if (hits.length > 1) res.warnings.push(`${hits.length} clients have Descartes ID ${p.descartesId}; updated ${target.clientId}`);
      }
    }
    if (!target && p.text.name) {
      const hits = (byName.get(nameKey(p.text.name)) ?? []).filter((h) => !dKey || (descartesOf(h).length === 0 && !seenTarget.has(h.id)));
      if (hits.length > 0) {
        target = hits.find((h) => h.isActive) ?? hits[0];
        res.matchedBy = "Name";
        if (hits.length > 1) res.warnings.push(`${hits.length} clients are named "${p.text.name}"; updated ${target.clientId}`);
      }
    }

    if (target) {
      res.clientId = target.clientId;
      if (!res.name) res.name = target.name;
      const prev = seenTarget.get(target.id);
      if (prev) {
        res.errors.push(`Same client as row ${prev} (${target.clientId})`);
        continue;
      }
      seenTarget.set(target.id, row.rowNumber);

      const data: ClientChanges = {};
      const before: Record<string, unknown> = {};
      for (const f of TEXT_FIELDS) {
        const v = p.text[f];
        if (!v) continue;
        const cur = target[f] ?? "";
        const apply = mode === "replace" ? v !== cur : !cur.trim();
        if (apply) {
          data[f] = v;
          before[f] = target[f];
        }
      }
      for (const f of FLAG_FIELDS) {
        const v = p.flags[f];
        if (v === undefined || v === target[f]) continue;
        if (mode === "fill" && (!v || f === "isActive")) continue;
        data[f] = v;
        before[f] = target[f];
      }
      if (dKey && !descartesOf(target).includes(dKey)) {
        data.legacyIds = [...target.legacyIds, `${DESCARTES_PREFIX}${p.descartesId}`];
        before.legacyIds = target.legacyIds;
      }
      if (ADDRESS_FIELDS.some((f) => f in data)) {
        const merged = { ...target, ...data } as Record<TextField, string | null>;
        const printable = buildPrintableAddress(merged.name ?? target.name, merged);
        if (printable !== target.printableAddress) {
          data.printableAddress = printable;
          before.printableAddress = target.printableAddress;
        }
      }
      res.changed = Object.keys(data)
        .filter((k) => k !== "printableAddress")
        .map((k) => (k === "legacyIds" ? "Descartes ID" : LABEL[k] ?? k));
      if (res.changed.length === 0) {
        res.action = "unchanged";
      } else {
        res.action = "update";
        updates.push({ rowNumber: row.rowNumber, id: target.id, clientId: target.clientId, data, before });
      }
      continue;
    }

    if (!p.text.name) {
      res.errors.push("Name is empty");
      continue;
    }
    const nk = nameKey(p.text.name);
    if (!dKey) {
      const prev = seenNewName.get(nk);
      if (prev) {
        res.errors.push(`Same name as row ${prev}; add a Descartes ID to keep both`);
        continue;
      }
      seenNewName.set(nk, row.rowNumber);
    }
    const textData = Object.fromEntries(TEXT_FIELDS.map((f) => [f, p.text[f] ?? null])) as Record<TextField, string | null>;
    const flagData = Object.fromEntries(FLAG_FIELDS.map((f) => [f, p.flags[f] ?? (f === "isActive")])) as Record<FlagField, boolean>;
    const name = p.text.name;
    creates.push({
      rowNumber: row.rowNumber,
      data: {
        ...textData,
        ...flagData,
        name,
        legacyIds: dKey ? [`${DESCARTES_PREFIX}${p.descartesId}`] : [],
        printableAddress: buildPrintableAddress(name, textData),
      },
    });
    res.action = "create";
  }

  const counts: Record<RowAction, number> = { create: 0, update: 0, unchanged: 0, error: 0 };
  for (const r of results) counts[r.action]++;
  const have = new Set(headers);
  const missingColumns = headers.length === 0 ? [] : CLIENT_COLUMNS.filter((c) => c.key !== "clientId" && !have.has(c.key)).map((c) => c.header);
  return { rows: results, creates, updates, counts, missingColumns, unknownColumns };
}
