import type { DomesticWarehouseShipment } from "@prisma/client";
import { asZohoFields } from "@/lib/shipmentLayoutFields";

export type AwbKind = "hawb" | "mawb";

export const ISSUING_AGENT = ["SKY 2 C FREIGHT SYSTEMS, INC", "1500 ATLANTIC ST", "UNION CITY, CA 94587"];
export const AGENT_IATA_CODE = "01126990012";

export interface AwbLine {
  pieces: string;
  length: string;
  width: string;
  height: string;
  grossKg: string;
  rateClass: string;
  itemNo: string;
  chargeableKg: string;
  rate: string;
  total: string;
  commodity: string;
  hsCode: string;
}

export const AWB_LINE_KEYS = [
  "pieces",
  "length",
  "width",
  "height",
  "grossKg",
  "rateClass",
  "itemNo",
  "chargeableKg",
  "rate",
  "total",
  "commodity",
  "hsCode",
] as const satisfies readonly (keyof AwbLine)[];

export interface AwbFormValues {
  awb: string;
  hawbNumber: string;
  issuedBy: string;
  shipper: string;
  shipperCode: string;
  consignee: string;
  consigneeCode: string;
  issuingAgent: string;
  agentIataCode: string;
  accountNo: string;
  accountingInfo: string;
  departureAirport: string;
  routeTo1: string;
  routeBy1: string;
  routeTo2: string;
  routeBy2: string;
  routeTo3: string;
  routeBy3: string;
  currency: string;
  wtVal: string;
  other: string;
  declaredCarriage: string;
  declaredCustoms: string;
  destinationAirport: string;
  flightDate: string;
  carrierFlightDate: string;
  insurance: string;
  handling: string;
  destinationCountry: string;
  lines: AwbLine[];
  grossWeightKg: string;
  chargeableWeightKg: string;
  goodsNote: string;
  weightChargePrepaid: string;
  weightChargeCollect: string;
  valuationPrepaid: string;
  valuationCollect: string;
  taxPrepaid: string;
  taxCollect: string;
  otherCharges: string;
  dueAgentPrepaid: string;
  dueAgentCollect: string;
  dueCarrierPrepaid: string;
  dueCarrierCollect: string;
  totalPrepaid: string;
  totalCollect: string;
  currencyConversion: string;
  ccCharges: string;
  chargesAtDestination: string;
  totalCollectCharges: string;
  shipperSignature: string;
  executedOn: string;
  executedAt: string;
  signedBy: string;
  shipperId: string;
  consigneeId: string;
}

export type AwbTextKey = Exclude<keyof AwbFormValues, "lines">;

export const AWB_FORM_KEYS = [
  "awb",
  "hawbNumber",
  "issuedBy",
  "shipper",
  "shipperCode",
  "consignee",
  "consigneeCode",
  "issuingAgent",
  "agentIataCode",
  "accountNo",
  "accountingInfo",
  "departureAirport",
  "routeTo1",
  "routeBy1",
  "routeTo2",
  "routeBy2",
  "routeTo3",
  "routeBy3",
  "currency",
  "wtVal",
  "other",
  "declaredCarriage",
  "declaredCustoms",
  "destinationAirport",
  "flightDate",
  "carrierFlightDate",
  "insurance",
  "handling",
  "destinationCountry",
  "grossWeightKg",
  "chargeableWeightKg",
  "goodsNote",
  "weightChargePrepaid",
  "weightChargeCollect",
  "valuationPrepaid",
  "valuationCollect",
  "taxPrepaid",
  "taxCollect",
  "otherCharges",
  "dueAgentPrepaid",
  "dueAgentCollect",
  "dueCarrierPrepaid",
  "dueCarrierCollect",
  "totalPrepaid",
  "totalCollect",
  "currencyConversion",
  "ccCharges",
  "chargesAtDestination",
  "totalCollectCharges",
  "shipperSignature",
  "executedOn",
  "executedAt",
  "signedBy",
  "shipperId",
  "consigneeId",
] as const satisfies readonly AwbTextKey[];

export type HawbData = AwbFormValues;

export interface HawbPartyCodes {
  shipperCode: string | null;
  consigneeCode: string | null;
}

const LB_TO_KG = 0.45359237;
const CUBIC_IN_TO_M3 = 0.000016387064;

function str(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function kg(lbs: number | null | undefined): number | null {
  return lbs === null || lbs === undefined || lbs <= 0 ? null : lbs * LB_TO_KG;
}

export function toNum(value: string): number | null {
  const cleaned = value.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function palletGroups(pallets: string) {
  return [...pallets.matchAll(/(\d+)\s*@\s*([\d.]+)\s*[x*]\s*([\d.]+)\s*[x*]\s*([\d.]+)/gi)].map((g) => ({
    n: g[1],
    l: g[2],
    w: g[3],
    h: g[4],
  }));
}

export function formatMasterAwb(awb: string, origin: string): string {
  const m = /^(\d{3})\s*[-\s–.]?\s*(\d{4}\s*\d{4})$/.exec(awb.trim());
  if (!m) return awb.trim();
  return [m[1], origin.trim(), m[2].replace(/\s/g, "")].filter(Boolean).join(" ");
}

function executedDate(d: Date): string {
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return `${String(d.getDate()).padStart(2, "0")}-${months[d.getMonth()]}-${String(d.getFullYear()).slice(-2)}`;
}

export function emptyAwbLine(): AwbLine {
  return { pieces: "", length: "", width: "", height: "", grossKg: "", rateClass: "", itemNo: "", chargeableKg: "", rate: "", total: "", commodity: "", hsCode: "" };
}

export function lineVolumeM3(line: AwbLine): number | null {
  const [n, l, w, h] = [line.pieces, line.length, line.width, line.height].map(toNum);
  if (!n || !l || !w || !h) return null;
  return n * l * w * h * CUBIC_IN_TO_M3;
}

export function awbTotals(form: Pick<AwbFormValues, "lines">) {
  const pieces = form.lines.reduce((a, l) => a + (toNum(l.pieces) ?? 0), 0);
  const volume = form.lines.reduce((a, l) => a + (lineVolumeM3(l) ?? 0), 0);
  return { pieces, volumeM3: volume };
}

export function lineDimensions(line: AwbLine): string {
  if (!line.length.trim() || !line.width.trim() || !line.height.trim()) return "";
  const dims = `${line.length.trim()}x${line.width.trim()}x${line.height.trim()} IN`;
  return line.pieces.trim() ? `${line.pieces.trim()} @ ${dims}` : dims;
}

export function buildHawbData(
  shipment: DomesticWarehouseShipment,
  signedBy: string | null,
  codes: HawbPartyCodes,
  now = new Date(),
  kind: AwbKind = "hawb"
): AwbFormValues {
  const zf = asZohoFields(shipment.zohoFields);
  const origin = str(shipment.origin);
  const ref = str(zf.cf_ref_number);
  const pallets = str(shipment.palletsDimensions);
  const groups = palletGroups(pallets);
  const commodity = str(shipment.cargoDescription);
  const hsCodes = (shipment.cargoHsCodes ?? []).map((v) => str(v));

  const gross = kg(shipment.grossWeight);
  const chargeableRaw = kg(shipment.chargeableWeight);
  const chargeable = chargeableRaw !== null && gross !== null ? Math.max(chargeableRaw, gross) : (chargeableRaw ?? gross);
  const grossText = gross !== null ? gross.toFixed(1) : "";
  const chargeableText = chargeable !== null ? chargeable.toFixed(1) : "";

  const lines: AwbLine[] = groups.length
    ? groups.map((g, i) => ({
        ...emptyAwbLine(),
        pieces: g.n,
        length: g.l,
        width: g.w,
        height: g.h,
        grossKg: groups.length === 1 ? grossText : "",
        chargeableKg: groups.length === 1 ? chargeableText : "",
        total: i === 0 ? "AS AGREED" : "",
        commodity,
        hsCode: hsCodes[i] ?? "",
      }))
    : [{ ...emptyAwbLine(), grossKg: grossText, chargeableKg: chargeableText, total: "AS AGREED", commodity, hsCode: hsCodes[0] ?? "" }];

  const awb = str(zf.cf_awb);
  const hawbNumber = str(zf.cf_hawb) || (ref ? `${ref}-01` : shipment.fileNumber);

  return {
    awb,
    hawbNumber,
    issuedBy: str(shipment.carrierPicklist).toUpperCase(),
    shipper: str(shipment.placeOfReceipt),
    shipperCode: str(codes.shipperCode),
    consignee: str(zf.cf_consignee_details) || str(zf.cf_destination_address),
    consigneeCode: str(codes.consigneeCode),
    issuingAgent: ISSUING_AGENT.join("\n"),
    agentIataCode: AGENT_IATA_CODE,
    accountNo: "",
    accountingInfo: kind === "mawb" ? formatMasterAwb(awb, origin) : hawbNumber,
    departureAirport: origin,
    routeTo1: "",
    routeBy1: "",
    routeTo2: "",
    routeBy2: "",
    routeTo3: "",
    routeBy3: "",
    currency: str(zf.cf_currency_type) || "USD",
    wtVal: "",
    other: "",
    declaredCarriage: "NVD",
    declaredCustoms: "NCV",
    destinationAirport: str(shipment.destination),
    flightDate: "",
    carrierFlightDate: "",
    insurance: "XXX",
    handling: "",
    destinationCountry: str(shipment.country).toUpperCase(),
    lines,
    grossWeightKg: grossText,
    chargeableWeightKg: chargeableText,
    goodsNote: groups.length === 0 && pallets ? pallets : "",
    weightChargePrepaid: "",
    weightChargeCollect: "",
    valuationPrepaid: "",
    valuationCollect: "",
    taxPrepaid: "",
    taxCollect: "",
    otherCharges: "",
    dueAgentPrepaid: "",
    dueAgentCollect: "",
    dueCarrierPrepaid: "",
    dueCarrierCollect: "",
    totalPrepaid: "",
    totalCollect: "",
    currencyConversion: "",
    ccCharges: "",
    chargesAtDestination: "",
    totalCollectCharges: "",
    shipperSignature: "",
    executedOn: executedDate(now),
    executedAt: "",
    signedBy: str(signedBy).toUpperCase(),
    shipperId: str(shipment.shipperId),
    consigneeId: str(shipment.consigneeId),
  };
}

export function normalizeAwbForm(form: AwbFormValues): AwbFormValues {
  const out = { ...form };
  for (const k of AWB_FORM_KEYS) out[k] = form[k].replace(/\r\n/g, "\n").trim();
  out.issuedBy = out.issuedBy.toUpperCase();
  out.destinationCountry = out.destinationCountry.toUpperCase();
  out.signedBy = out.signedBy.toUpperCase();
  out.lines = form.lines
    .map((l) => Object.fromEntries(AWB_LINE_KEYS.map((k) => [k, (l[k] ?? "").trim()])) as unknown as AwbLine)
    .filter((l) => AWB_LINE_KEYS.some((k) => l[k]));
  return out;
}

export interface AwbShipmentColumns {
  placeOfReceipt?: string | null;
  origin?: string | null;
  destination?: string | null;
  country?: string | null;
  carrierPicklist?: string | null;
  shipperId?: string | null;
  consigneeId?: string | null;
  grossWeight?: number | null;
  chargeableWeight?: number | null;
}

export interface AwbShipmentUpdate {
  columns: AwbShipmentColumns;
  zohoFields: Record<string, string | null>;
  saved: string[];
}

export const SAVED_FIELDS: readonly AwbTextKey[] = [
  "awb",
  "hawbNumber",
  "issuedBy",
  "shipper",
  "consignee",
  "departureAirport",
  "destinationAirport",
  "destinationCountry",
  "currency",
  "grossWeightKg",
  "chargeableWeightKg",
];

const COLUMN_FIELDS = [
  ["issuedBy", "carrierPicklist", "Issued by"],
  ["shipper", "placeOfReceipt", "Shipper"],
  ["departureAirport", "origin", "Airport of Departure"],
  ["destinationAirport", "destination", "Airport of Destination"],
  ["destinationCountry", "country", "Destination Country"],
] as const;

const ZOHO_FIELDS = [
  ["awb", "cf_awb", "AWB"],
  ["hawbNumber", "cf_hawb", "House AWB #"],
  ["consignee", "cf_consignee_details", "Consignee"],
  ["currency", "cf_currency_type", "Currency"],
] as const;

const WEIGHT_FIELDS = [
  ["grossWeightKg", "grossWeight", "Gross Weight"],
  ["chargeableWeightKg", "chargeableWeight", "Chargeable Weight"],
] as const;

export function awbShipmentUpdate(kind: AwbKind, initial: AwbFormValues, edited: AwbFormValues): AwbShipmentUpdate {
  const out: AwbShipmentUpdate = { columns: {}, zohoFields: {}, saved: [] };
  const changed = (k: AwbTextKey) => edited[k].trim() !== initial[k].trim();
  const orNull = (v: string) => v.trim() || null;
  for (const [key, column, label] of COLUMN_FIELDS) {
    if (!changed(key)) continue;
    out.columns[column] = orNull(edited[key]);
    out.saved.push(label);
  }
  for (const [key, column, label] of [
    ["shipperId", "shipperId", "Shipper (client)"],
    ["consigneeId", "consigneeId", "Consignee (client)"],
  ] as const) {
    if (!changed(key)) continue;
    const id = edited[key].trim();
    if (id && !/^[0-9a-f]{24}$/i.test(id)) continue;
    out.columns[column] = id || null;
    out.saved.push(label);
  }
  for (const [key, field, label] of ZOHO_FIELDS) {
    if (kind === "mawb" && key === "hawbNumber") continue;
    if (!changed(key)) continue;
    out.zohoFields[field] = orNull(edited[key]);
    out.saved.push(label);
  }
  for (const [key, column, label] of WEIGHT_FIELDS) {
    if (!changed(key)) continue;
    const raw = edited[key].replace(/,/g, "").trim();
    if (!raw) {
      out.columns[column] = null;
    } else {
      const kgValue = Number(raw);
      if (!Number.isFinite(kgValue) || kgValue < 0) continue;
      out.columns[column] = Math.round((kgValue / LB_TO_KG) * 100) / 100;
    }
    out.saved.push(label);
  }
  return out;
}
