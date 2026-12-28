import type { AesFilingStatus, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AesHandoff } from "@/lib/aes/aesHandoff";
import { fieldsHash, recordDetailsSaved, recordFilingMarkedExempt, type AuditActor, type RequestMeta } from "@/lib/aes/audit";
import type { AesMappingResult, MappingRow, MappingStatus } from "@/lib/aes/weblinkFields";
import { fieldAllowed, fieldDef, normalizeFieldValue } from "@/lib/aes/filingCatalog";
import { filingRequirement, type FilingRequirement } from "@/lib/aes/filingRequirement";

export type FilingDb = Pick<PrismaClient, "aesFiling" | "aesFilingVersion">;

export interface FilingEdit {
  code: string;
  value: string;
  tmsValue: string;
  by: string;
  at: string;
}

export interface FilingView {
  id: string;
  status: AesFilingStatus;
  edits: FilingEdit[];
  updatedAt: string;
  updatedByName: string | null;
  itn: string | null;
  sta: string | null;
  returnedAt: string | null;
  lastSentAt: string | null;
  lastAction: string | null;
  sendCount: number;
  filingRequired: boolean;
  exemption: string | null;
}

export interface EditedField {
  code: string;
  label: string;
  value: string;
  tmsValue: string;
  tmsNow: string;
  tmsChanged: boolean;
}

export interface FilingOverlay {
  mapping: AesMappingResult;
  edited: EditedField[];
  dropped: string[];
  editedCount: number;
}

export interface FilingExtras {
  tms: { mapping: AesMappingResult; fieldsHash: string };
  filing: FilingView | null;
  edited: EditedField[];
  dropped: string[];
  editedCount: number;
  requirement: FilingRequirement;
}

export type EffectiveHandoff = AesHandoff & FilingExtras;
export type HandoffWithFiling = AesHandoff & Partial<FilingExtras>;

const SEND_ONLY_FIELDS = new Set(["wl_success_url", "wl_nosed_url"]);
const MAX_CHANGES = 400;

export function equipmentCount(mapping: AesMappingResult): number {
  return mapping.rows.reduce((max, r) => {
    const m = /^EQ(\d+)$/.exec(r.code);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
}

function countRows(rows: MappingRow[]): { counts: Record<MappingStatus, number>; editedCount: number } {
  const counts: Record<MappingStatus, number> = { mapped: 0, derived: 0, missing: 0, "not-in-tms": 0, warning: 0 };
  let editedCount = 0;
  for (const r of rows) {
    if (r.edited && r.value) {
      editedCount += 1;
      continue;
    }
    if (r.required || r.status !== "missing") counts[r.status] += 1;
  }
  return { counts, editedCount };
}

export function applyFilingEdits(mapping: AesMappingResult, edits: FilingEdit[]): FilingOverlay {
  const eqCount = equipmentCount(mapping);
  const usable = edits.filter((e) => fieldAllowed(e.code, mapping.lineCount, eqCount));
  const dropped = edits.filter((e) => !usable.includes(e)).map((e) => e.code);
  if (usable.length === 0) return { mapping, edited: [], dropped, editedCount: 0 };

  const fields = { ...mapping.fields };
  const rows = mapping.rows.map((r) => ({ ...r }));
  const edited: EditedField[] = [];
  for (const e of usable) {
    const def = fieldDef(e.code);
    if (!def) continue;
    const tmsNow = mapping.fields[e.code] ?? "";
    if (e.value) fields[e.code] = e.value;
    else delete fields[e.code];
    const index = rows.findIndex((r) => r.code === e.code);
    const note = `TMS value: ${tmsNow || "blank"}`;
    if (index >= 0) {
      const row = rows[index];
      const status: MappingStatus = e.value ? "mapped" : row.status === "not-in-tms" ? "not-in-tms" : "missing";
      rows[index] = { ...row, value: e.value, source: "Edited on AES page", status, note, edited: { tmsValue: tmsNow } };
    } else if (e.value) {
      rows.push({ group: def.group, code: e.code, label: def.label, value: e.value, source: "Edited on AES page", status: "mapped", required: !!def.required, note, edited: { tmsValue: "" } });
    }
    edited.push({ code: e.code, label: def.label, value: e.value, tmsValue: e.tmsValue, tmsNow, tmsChanged: tmsNow !== e.tmsValue });
  }
  const { counts, editedCount } = countRows(rows);
  return { mapping: { ...mapping, fields, rows, counts }, edited, dropped, editedCount };
}

export function effectiveFrom(base: AesHandoff, filing: FilingView | null): EffectiveHandoff {
  const overlay = applyFilingEdits(base.mapping, filing?.edits ?? []);
  const hash = overlay.edited.length > 0 ? fieldsHash(overlay.mapping.fields) : base.fieldsHash;
  return {
    ...base,
    mapping: overlay.mapping,
    fieldsHash: hash,
    tms: { mapping: base.mapping, fieldsHash: base.fieldsHash },
    filing,
    edited: overlay.edited,
    dropped: overlay.dropped,
    editedCount: overlay.editedCount,
    requirement: filingRequirement(overlay.mapping.fields, overlay.mapping.lineCount),
  };
}

function readEdits(raw: Prisma.JsonValue | null | undefined): FilingEdit[] {
  if (!Array.isArray(raw)) return [];
  const out: FilingEdit[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    if (typeof o.code !== "string" || typeof o.value !== "string") continue;
    out.push({
      code: o.code,
      value: o.value,
      tmsValue: typeof o.tmsValue === "string" ? o.tmsValue : "",
      by: typeof o.by === "string" ? o.by : "",
      at: typeof o.at === "string" ? o.at : "",
    });
  }
  return out;
}

type FilingRow = Awaited<ReturnType<PrismaClient["aesFiling"]["findUnique"]>>;

export function toFilingView(row: NonNullable<FilingRow>): FilingView {
  return {
    id: row.id,
    status: row.status,
    edits: readEdits(row.edits),
    updatedAt: row.updatedAt.toISOString(),
    updatedByName: row.updatedByName ?? null,
    itn: row.itn ?? null,
    sta: row.sta ?? null,
    returnedAt: row.returnedAt ? row.returnedAt.toISOString() : null,
    lastSentAt: row.lastSentAt ? row.lastSentAt.toISOString() : null,
    lastAction: row.lastAction ?? null,
    sendCount: row.sendCount,
    filingRequired: row.filingRequired,
    exemption: row.exemption ?? null,
  };
}

export async function loadFiling(shipmentId: string, db: FilingDb = prisma): Promise<FilingView | null> {
  try {
    const row = await db.aesFiling.findUnique({ where: { shipmentId } });
    return row ? toFilingView(row) : null;
  } catch (err) {
    console.error("[aes-filing] could not load the AES filing record", shipmentId, err);
    return null;
  }
}

export async function buildEffectiveHandoff(
  build: () => Promise<AesHandoff | null>,
  db: FilingDb = prisma
): Promise<EffectiveHandoff | null> {
  const base = await build();
  if (!base) return null;
  return effectiveFrom(base, await loadFiling(base.shipmentId, db));
}

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function filingData(eff: EffectiveHandoff, edits: FilingEdit[], values: Record<string, string>) {
  const r = eff.requirement;
  return {
    fileNumber: eff.fileNumber,
    srn: eff.mapping.srn,
    environment: eff.config.environment,
    values: json(values),
    tmsValues: json(eff.tms.mapping.fields),
    edits: json(edits),
    editedCount: eff.edited.length,
    tmsHash: eff.tms.fieldsHash,
    fieldsHash: eff.fieldsHash,
    lineCount: eff.mapping.lineCount,
    totalValueUsd: r.totalValueUsd,
    filingRequired: r.required,
    exemption: r.decided && !r.required ? r.exemption : null,
    requirement: json(r),
  };
}

function versionData(eff: EffectiveHandoff, edits: FilingEdit[], values: Record<string, string>) {
  const r = eff.requirement;
  return {
    shipmentId: eff.shipmentId,
    fileNumber: eff.fileNumber,
    environment: eff.config.environment,
    values: json(values),
    tmsValues: json(eff.tms.mapping.fields),
    edits: json(edits),
    editedCount: eff.edited.length,
    filingRequired: r.required,
    exemption: r.decided && !r.required ? r.exemption : null,
    totalValueUsd: r.totalValueUsd,
  };
}

export type FilingResult =
  | { status: 200; body: Record<string, unknown> }
  | { status: 400 | 401 | 404 | 409 | 503; body: { error: string; reason?: string; fieldErrors?: Record<string, string> } };

export interface SaveFilingInput {
  fileNumber: string;
  changes: unknown;
  reset: unknown;
  baseUpdatedAt: unknown;
  actor: AuditActor | null;
  meta: RequestMeta;
}

export interface FilingDeps {
  buildHandoff: (fileNumber: string) => Promise<AesHandoff | null>;
  db?: FilingDb;
  recordSaved?: typeof recordDetailsSaved;
  recordExempt?: typeof recordFilingMarkedExempt;
  now?: () => Date;
}

const FILE_NUMBER = /^[A-Za-z0-9-]{1,30}$/;

function sameEdits(a: FilingEdit[], b: FilingEdit[]): string[] {
  const left = new Map(a.map((e) => [e.code, e.value]));
  const right = new Map(b.map((e) => [e.code, e.value]));
  const codes = new Set([...left.keys(), ...right.keys()]);
  return [...codes].filter((c) => left.get(c) !== right.get(c));
}

export async function saveFilingChanges(input: SaveFilingInput, deps: FilingDeps): Promise<FilingResult> {
  if (!input.actor) return { status: 401, body: { error: "Your session has expired — sign in again." } };
  const actor = input.actor;
  if (!FILE_NUMBER.test(input.fileNumber)) return { status: 400, body: { error: "Something went wrong. Reload the page and try again." } };
  const changes = input.changes && typeof input.changes === "object" && !Array.isArray(input.changes) ? (input.changes as Record<string, unknown>) : {};
  if (Object.keys(changes).length > MAX_CHANGES) return { status: 400, body: { error: "Too many changes at once." } };
  const resetAll = input.reset === true;
  const resetCodes = Array.isArray(input.reset) ? input.reset.filter((c): c is string => typeof c === "string").slice(0, MAX_CHANGES) : [];
  const baseUpdatedAt = typeof input.baseUpdatedAt === "string" ? input.baseUpdatedAt : null;

  const db = deps.db ?? prisma;
  const base = await deps.buildHandoff(input.fileNumber);
  if (!base) return { status: 404, body: { error: `Shipment ${input.fileNumber} not found.` } };
  const existing = await db.aesFiling.findUnique({ where: { shipmentId: base.shipmentId } });
  const currentUpdatedAt = existing ? existing.updatedAt.toISOString() : null;
  if (currentUpdatedAt !== baseUpdatedAt) {
    return { status: 409, body: { error: "Someone else saved changes to this filing. Reload the page to see them, then try again.", reason: "conflict" } };
  }

  const before = existing ? readEdits(existing.edits) : [];
  const byCode = new Map(before.map((e) => [e.code, e]));
  const eqCount = equipmentCount(base.mapping);
  const fieldErrors: Record<string, string> = {};
  const at = (deps.now?.() ?? new Date()).toISOString();
  const by = actor.name || actor.email;
  for (const [code, raw] of Object.entries(changes)) {
    if (!fieldAllowed(code, base.mapping.lineCount, eqCount)) {
      fieldErrors[code] = "This item can't be changed here.";
      continue;
    }
    const { value, error } = normalizeFieldValue(code, raw);
    if (error) {
      fieldErrors[code] = error;
      continue;
    }
    const tmsValue = base.mapping.fields[code] ?? "";
    if (value === tmsValue) byCode.delete(code);
    else if (byCode.get(code)?.value !== value) byCode.set(code, { code, value, tmsValue, by, at });
  }
  if (Object.keys(fieldErrors).length > 0) return { status: 400, body: { error: "Please fix the highlighted items.", fieldErrors } };
  if (resetAll) byCode.clear();
  for (const code of resetCodes) byCode.delete(code);

  const edits = [...byCode.values()];
  const changed = sameEdits(before, edits);
  const view: FilingView | null = existing ? { ...toFilingView(existing), edits } : null;
  const eff = effectiveFrom(base, view ?? { id: "", status: "DRAFT", edits, updatedAt: at, updatedByName: by, itn: null, sta: null, returnedAt: null, lastSentAt: null, lastAction: null, sendCount: 0, filingRequired: true, exemption: null });
  if (changed.length === 0 || (!existing && edits.length === 0)) {
    return { status: 200, body: { ok: true, changed: 0, fieldsHash: eff.fieldsHash, updatedAt: currentUpdatedAt } };
  }

  const values = eff.mapping.fields;
  const nextStatus: AesFilingStatus = !existing || existing.status === "NOT_REQUIRED" ? "DRAFT" : existing.status;
  const saved = await db.aesFiling.upsert({
    where: { shipmentId: base.shipmentId },
    create: { shipmentId: base.shipmentId, status: nextStatus, ...filingData(eff, edits, values), updatedBy: actor.userId, updatedByName: by },
    update: { status: nextStatus, ...filingData(eff, edits, values), updatedBy: actor.userId, updatedByName: by },
  });
  await db.aesFilingVersion.create({
    data: { filingId: saved.id, event: resetAll || resetCodes.length > 0 ? "RESET" : "SAVED", ...versionData(eff, edits, values), userId: actor.userId, userName: by },
  });
  await (deps.recordSaved ?? recordDetailsSaved)({
    shipmentId: base.shipmentId,
    fileNumber: base.fileNumber,
    environment: base.config.environment,
    actor,
    meta: input.meta,
    changed,
  });
  return { status: 200, body: { ok: true, changed: changed.length, fieldsHash: eff.fieldsHash, updatedAt: saved.updatedAt.toISOString() } };
}

export interface NotRequiredInput {
  fileNumber: string;
  expectedHash: unknown;
  actor: AuditActor | null;
  meta: RequestMeta;
}

export async function markFilingNotRequired(input: NotRequiredInput, deps: FilingDeps): Promise<FilingResult> {
  if (!input.actor) return { status: 401, body: { error: "Your session has expired — sign in again." } };
  const actor = input.actor;
  if (!FILE_NUMBER.test(input.fileNumber) || typeof input.expectedHash !== "string") {
    return { status: 400, body: { error: "Something went wrong. Reload the page and try again." } };
  }
  const db = deps.db ?? prisma;
  const eff = await buildEffectiveHandoff(() => deps.buildHandoff(input.fileNumber), db);
  if (!eff) return { status: 404, body: { error: `Shipment ${input.fileNumber} not found.` } };
  if (eff.fieldsHash !== input.expectedHash) {
    return { status: 409, body: { error: "This shipment changed after you opened this page. Reload the page, check the details, then try again.", reason: "stale" } };
  }
  const r = eff.requirement;
  if (!r.decided || r.required) {
    return { status: 409, body: { error: "This shipment needs an AES filing, so it can't be recorded as not needed.", reason: "required" } };
  }
  const by = actor.name || actor.email;
  const edits = eff.filing?.edits ?? [];
  const values = eff.mapping.fields;
  const saved = await db.aesFiling.upsert({
    where: { shipmentId: eff.shipmentId },
    create: { shipmentId: eff.shipmentId, status: "NOT_REQUIRED", ...filingData(eff, edits, values), updatedBy: actor.userId, updatedByName: by },
    update: { status: "NOT_REQUIRED", ...filingData(eff, edits, values), updatedBy: actor.userId, updatedByName: by },
  });
  await db.aesFilingVersion.create({
    data: { filingId: saved.id, event: "NOT_REQUIRED", ...versionData(eff, edits, values), userId: actor.userId, userName: by },
  });
  await (deps.recordExempt ?? recordFilingMarkedExempt)({
    shipmentId: eff.shipmentId,
    fileNumber: eff.fileNumber,
    environment: eff.config.environment,
    actor,
    meta: input.meta,
    exemption: r.exemption ?? "",
    totalValueUsd: r.totalValueUsd,
  });
  return { status: 200, body: { ok: true, status: "NOT_REQUIRED", exemption: r.exemption, updatedAt: saved.updatedAt.toISOString() } };
}

export interface FilingSend {
  submissionId: string;
  action: "A" | "R";
  fields: Record<string, string>;
  payloadHash: string;
  testValues: string[] | null;
  actor: AuditActor;
}

export async function recordFilingSend(handoff: HandoffWithFiling, send: FilingSend, db: FilingDb = prisma): Promise<void> {
  const eff: EffectiveHandoff = handoff.tms && handoff.requirement
    ? (handoff as EffectiveHandoff)
    : effectiveFrom(handoff, handoff.filing ?? null);
  const edits = eff.filing?.edits ?? [];
  const values = Object.fromEntries(Object.entries(send.fields).filter(([k]) => !SEND_ONLY_FIELDS.has(k)));
  const by = send.actor.name || send.actor.email;
  const now = new Date();
  const saved = await db.aesFiling.upsert({
    where: { shipmentId: eff.shipmentId },
    create: {
      shipmentId: eff.shipmentId,
      status: "SENT",
      ...filingData(eff, edits, values),
      lastAction: send.action,
      lastSubmissionId: send.submissionId,
      lastSentAt: now,
      sendCount: 1,
      updatedBy: send.actor.userId,
      updatedByName: by,
    },
    update: {
      status: "SENT",
      ...filingData(eff, edits, values),
      lastAction: send.action,
      lastSubmissionId: send.submissionId,
      lastSentAt: now,
      sendCount: { increment: 1 },
      sta: null,
      returnedAt: null,
      updatedBy: send.actor.userId,
      updatedByName: by,
    },
  });
  await db.aesFilingVersion.create({
    data: {
      filingId: saved.id,
      event: "SENT",
      action: send.action,
      ...versionData(eff, edits, values),
      submissionId: send.submissionId,
      payloadHash: send.payloadHash,
      ...(send.testValues ? { testValues: send.testValues } : {}),
      userId: send.actor.userId,
      userName: by,
    },
  });
}
