import { digits, isoDay, type LegacyShipment } from "@/lib/legacyImport/normalize";

export const SAME_FLIGHT_DAYS = 7;

export interface TmsShipmentSnapshot {
  id: string;
  fileNumber: string;
  parentId: string | null;
  legacyShipmentId: string | null;
  status: string;
  zohoFields: Record<string, unknown>;
  accountId: string | null;
  shipperId: string | null;
  consigneeId: string | null;
  notifyPartyId: string | null;
  origin: string | null;
  destination: string | null;
  country: string | null;
  otherReference: string | null;
  placeOfReceipt: string | null;
  serviceType: string | null;
  carrierPicklist: string | null;
  paymentMethod: string | null;
  shipAt: Date | null;
  etaAt: Date | null;
  cutoffAt: Date | null;
  grossWeight: number | null;
  volumetricWeight: number | null;
  chargeableWeight: number | null;
  divisionId: number | null;
  busLine: number | null;
  createdAt: Date | null;
  importBatchId: string | null;
  hasCargo: boolean;
}

export interface IdentityResult {
  match: boolean;
  agree: string[];
  disagree: string[];
}

export interface FieldDifference {
  field: string;
  tms: string;
  legacy: string;
}

export interface PartyIds {
  accountId?: string;
  shipperId?: string;
  consigneeId?: string;
  notifyPartyId?: string;
}

export interface FillResult {
  data: Record<string, unknown>;
  zohoFields: Record<string, unknown> | null;
  filled: string[];
  differences: FieldDifference[];
}

export function awbNumbersIn(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(/[^0-9\s.\-–—]+/)
    .map((part) => digits(part))
    .filter((d) => d.length === 11 || d.length === 12);
}

function airportCode(value: string | null | undefined): string | null {
  const v = (value ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(v) ? v : null;
}

function zohoDay(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

function tmsDepartureDay(t: TmsShipmentSnapshot): Date | null {
  return zohoDay(t.zohoFields.cf_etd) ?? (t.shipAt ? new Date(Date.UTC(t.shipAt.getUTCFullYear(), t.shipAt.getUTCMonth(), t.shipAt.getUTCDate())) : null);
}

export function identity(t: TmsShipmentSnapshot, l: LegacyShipment): IdentityResult {
  const agree: string[] = [];
  const disagree: string[] = [];

  const tAwb = awbNumbersIn(t.zohoFields.cf_awb);
  const lAwb = l.awb ? awbNumbersIn(l.awb) : [];
  let awbEqual = false;
  if (tAwb.length && lAwb.length) {
    awbEqual = tAwb.some((a) => lAwb.some((b) => a === b || a.slice(0, 11) === b.slice(0, 11)));
    if (awbEqual) agree.push("AWB");
    else disagree.push(`AWB ${String(t.zohoFields.cf_awb)} vs ${l.awb}`);
  }

  const tOrigin = airportCode(t.origin);
  let originEqual = false;
  if (tOrigin && l.origin) {
    originEqual = tOrigin === l.origin;
    if (originEqual) agree.push("origin");
    else disagree.push(`origin ${tOrigin} vs ${l.origin}`);
  }

  const tDest = airportCode(t.destination);
  let destinationEqual = false;
  if (tDest && l.destination) {
    destinationEqual = tDest === l.destination;
    if (destinationEqual) agree.push("destination");
    else disagree.push(`destination ${tDest} vs ${l.destination}`);
  }

  const tDay = tmsDepartureDay(t);
  let dateClose = false;
  if (tDay && l.shipAt) {
    const days = Math.abs(tDay.getTime() - l.shipAt.getTime()) / 86400000;
    dateClose = days <= SAME_FLIGHT_DAYS;
    if (dateClose) agree.push("flight date");
    else disagree.push(`flight date ${isoDay(tDay)} vs ${isoDay(l.shipAt)}`);
  }

  let openedClose = false;
  if (t.createdAt && l.openedAt) {
    const created = Date.UTC(t.createdAt.getUTCFullYear(), t.createdAt.getUTCMonth(), t.createdAt.getUTCDate());
    openedClose = Math.abs(created - l.openedAt.getTime()) / 86400000 <= SAME_FLIGHT_DAYS;
  }
  const noFlightInfo = !l.awb && !l.shipAt;
  if (noFlightInfo && originEqual && destinationEqual && openedClose) agree.push("opened within 7 days");

  const strong = awbEqual || (originEqual && dateClose) || (noFlightInfo && originEqual && destinationEqual && openedClose);
  return { match: strong && disagree.length === 0, agree, disagree };
}

function isEmpty(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
}

function show(v: unknown): string {
  if (v instanceof Date) return isoDay(v);
  if (v === null || v === undefined) return "";
  return String(v);
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) return show(a) === show(b);
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= Math.max(0.5, Math.abs(b) * 0.01);
  return show(a).trim().toUpperCase() === show(b).trim().toUpperCase();
}

export function fillMissing(t: TmsShipmentSnapshot, l: LegacyShipment, parties: PartyIds): FillResult {
  const data: Record<string, unknown> = {};
  const filled: string[] = [];
  const differences: FieldDifference[] = [];

  const consider = (field: keyof TmsShipmentSnapshot, value: unknown, compare = true) => {
    if (isEmpty(value)) return;
    const current = t[field];
    if (isEmpty(current)) {
      data[field] = value;
      filled.push(field);
    } else if (compare && !sameValue(current, value)) {
      differences.push({ field, tms: show(current), legacy: show(value) });
    }
  };

  consider("accountId", parties.accountId, false);
  consider("shipperId", parties.shipperId, false);
  consider("consigneeId", parties.consigneeId, false);
  consider("notifyPartyId", parties.notifyPartyId, false);
  consider("origin", l.origin);
  consider("destination", l.destination);
  consider("country", l.country);
  consider("otherReference", l.otherReference);
  consider("placeOfReceipt", l.placeOfReceipt);
  consider("serviceType", l.serviceType);
  consider("carrierPicklist", l.carrierPicklist);
  consider("paymentMethod", l.paymentMethod);
  consider("shipAt", l.shipAt);
  consider("etaAt", l.etaAt);
  consider("cutoffAt", l.cutoffAt);
  consider("grossWeight", l.grossWeight);
  consider("volumetricWeight", l.volumetricWeight);
  consider("chargeableWeight", l.chargeableWeight);
  consider("divisionId", l.divisionId);
  consider("busLine", l.busLine);

  const zoho = { ...t.zohoFields };
  let zohoChanged = false;
  for (const [key, value] of Object.entries(l.zohoFields)) {
    if (key === "cf_ref_number") continue;
    const current = zoho[key];
    if (isEmpty(current)) {
      zoho[key] = value;
      zohoChanged = true;
      filled.push(`zohoFields.${key}`);
    } else if (key === "cf_awb") {
      const tA = awbNumbersIn(current);
      const lA = awbNumbersIn(value);
      if (!tA.some((a) => lA.includes(a))) differences.push({ field: key, tms: show(current), legacy: value });
    } else if (!sameValue(current, value)) {
      differences.push({ field: key, tms: show(current), legacy: value });
    }
  }

  return { data, zohoFields: zohoChanged ? zoho : null, filled, differences };
}
