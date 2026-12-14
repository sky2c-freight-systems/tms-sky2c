import { airlineFromAwb } from "@/lib/aes/airlines";
import { toCountryCode } from "@/lib/aes/codes";
import {
  AIRLINE_GROUPS,
  CARRIER_NAME_BY_IATA,
  DESTINATION_BY_NAME,
  DESTINATION_CODE_FIX,
  DESTINATION_COUNTRY,
  ORIGIN_BY_NAME,
  type ImportStatus,
  SEAPORT_COUNTRY_BY_NAME,
  STANDARD_AES_STATUSES,
  STATUS_BY_LEGACY,
} from "@/lib/legacyImport/maps";

export const LEGACY_SOURCE = "previous-system-air-export";
export const IMPORT_LAYOUT_NAME = "Via Warehouse";
export const FLIGHT_DATE_WINDOW_DAYS = 180;

export type Cell = string | number | boolean | Date | null;
export type RawRow = Record<string, Cell>;
export type { ImportStatus };
export type PartyRole = "shipper" | "consignee" | "account" | "notify";

export interface LegacyParty {
  id: string | null;
  name: string | null;
}

export interface LegacyIssue {
  code: string;
  field: string;
  value: string;
  note: string;
}

export interface LegacyLeg {
  to: string | null;
  by: string | null;
  flight: string | null;
}

export interface LegacyDetails {
  source: string;
  file: string;
  sheet: string | null;
  sheetRow: number;
  shipmentId: string;
  ref: string;
  fileType: string;
  module: string | null;
  division: string | null;
  busLine: string | null;
  controller: string | null;
  auditUser: string | null;
  opened: string | null;
  opsDate: string | null;
  status: string | null;
  lastEvent: string | null;
  lastEventDate: string | null;
  lastEventPlace: string | null;
  shipper: LegacyParty | null;
  consignee: LegacyParty | null;
  account: LegacyParty | null;
  notify: LegacyParty | null;
  agent: LegacyParty | null;
  forwarder: LegacyParty | null;
  carrierId: string | null;
  carrierName: string | null;
  awb: string | null;
  masterAwb: string | null;
  nvoccRef: string | null;
  custRef: string | null;
  bookingNo: string | null;
  forwarderRef: string | null;
  flight: string | null;
  routing: LegacyLeg[];
  origin: string | null;
  originCountry: string | null;
  originState: string | null;
  destination: string | null;
  destinationCountry: string | null;
  destinationState: string | null;
  transitDays: string | null;
  flightDate: string | null;
  arrivalDate: string | null;
  awbExecutedDate: string | null;
  blAtCarrierDate: string | null;
  dateClosed: string | null;
  cutOff: string | null;
  pieces: number | null;
  kg: number | null;
  lbs: number | null;
  chargeableKg: number | null;
  volumetricKg: number | null;
  cbm: number | null;
  cft: number | null;
  aesStatus: string | null;
  aesItn: string | null;
  billingStatus: string | null;
  freightBilled: number | null;
  freightCost: number | null;
  profit: number | null;
  uninvoicedRevenue: number | null;
  totalBilledToAccount: number | null;
  dateInvoiced: string | null;
  ediFwb: string | null;
  ediFhl: string | null;
  airFwbStatus: string | null;
  ediAccepted: string | null;
  ediRejected: string | null;
  salesRep: string | null;
  webNotes: string | null;
  typeOfMove: string | null;
  serviceType: string | null;
  paymentMethod: string | null;
  placeOfReceipt: string | null;
  containerNumber: string | null;
  containerType: string | null;
  issues: string[];
}

export interface LegacyCargo {
  pieces: number | null;
  kg: number | null;
  lbs: number | null;
  cbm: number | null;
  cft: number | null;
  containerNumber: string | null;
  containerType: string | null;
}

export interface LegacyShipment {
  sheet: string;
  order: number;
  sheetRow: number;
  raw: Record<string, string | number | boolean | null>;
  details: LegacyDetails;
  issues: LegacyIssue[];
  legacyShipmentId: string;
  refRaw: string;
  ref: string;
  baseRef: string;
  parentRef: string | null;
  hawb: string | null;
  fileType: string;
  isHouse: boolean;
  excluded: string | null;
  flown: boolean;
  status: ImportStatus;
  divisionId: number | null;
  busLine: number | null;
  username: string | null;
  openedAt: Date | null;
  parties: Record<PartyRole, LegacyParty | null>;
  awb: string | null;
  airlineIata: string | null;
  carrierPicklist: string | null;
  origin: string | null;
  destination: string | null;
  country: string | null;
  shipAt: Date | null;
  etaAt: Date | null;
  cutoffAt: Date | null;
  otherReference: string | null;
  paymentMethod: "PREPAID" | "COLLECT" | null;
  placeOfReceipt: string | null;
  serviceType: string | null;
  grossWeight: number | null;
  volumetricWeight: number | null;
  chargeableWeight: number | null;
  cargo: LegacyCargo | null;
  zohoFields: Record<string, string>;
}

export function headerKey(header: string): string {
  return header.trim().replace(/\s+/g, " ");
}

export function isUnknown(s: string): boolean {
  return /^\*\*u[a-z]*\*{0,2}$/i.test(s);
}

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function text(v: Cell | undefined): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : isoDay(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  const s = v.trim();
  if (!s || isUnknown(s)) return null;
  return s;
}

export function num(v: Cell | undefined): number | null {
  if (v === null || v === undefined || v instanceof Date || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = v.trim().replace(/,/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function excelDate(v: Cell | undefined): Date | null {
  if (v === null || v === undefined || typeof v === "boolean") return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()));
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v < 1 || v > 2958465) return null;
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function digits(s: string | null | undefined): string {
  return (s ?? "").replace(/\D/g, "");
}

export function normalizeRef(raw: string): { ref: string; fix: string | null } {
  const r = raw.trim();
  let m = /^(\d{9})-(\d)$/.exec(r);
  if (m) return { ref: `${m[1]}-0${m[2]}`, fix: "House suffix -N written as -0N" };
  m = /^(\d{4}\d{5})(\d{2})$/.exec(r);
  if (m && /^(1010|3010)/.test(r)) return { ref: `${m[1]}-${m[2]}`, fix: "Dash added before the house suffix" };
  return { ref: r, fix: null };
}

export function baseOfRef(ref: string): string {
  return ref.split("-")[0];
}

export function awbCheckDigitOk(eleven: string): boolean {
  return eleven.length === 11 && Number(eleven.slice(3, 10)) % 7 === Number(eleven[10]);
}

function sameAirlineGroup(a: string, b: string): boolean {
  return AIRLINE_GROUPS.some((g) => g.includes(a) && g.includes(b));
}

function party(row: RawRow, idCol: string, nameCol: string): LegacyParty | null {
  const id = text(row[idCol]);
  const rawName = text(row[nameCol]);
  const name = rawName && /^\*\*unknown\*\*/i.test(rawName) ? null : rawName;
  return id || name ? { id, name } : null;
}

function positive(n: number | null): number | null {
  return n !== null && n > 0 ? n : null;
}

const LB_PER_KG = 2.20462262;

function kgToLbs(kg: number | null): number | null {
  return kg !== null && kg > 0 ? Math.round(kg * LB_PER_KG * 100) / 100 : null;
}

export function rawForStorage(row: RawRow): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "string" && !v.trim()) continue;
    out[k] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

export function cleanRef(raw: string | null): { value: string; changed: boolean } {
  const v = (raw ?? "").replace(/[^\x20-\x7E]/g, "").trim();
  return { value: v, changed: v !== (raw ?? "").trim() };
}

export function buildLegacyShipment(row: RawRow, sheetRow: number, fileName: string, sheet = "", order = sheetRow): LegacyShipment {
  const issues: LegacyIssue[] = [];
  const issue = (code: string, field: string, value: unknown, note: string) =>
    issues.push({ code, field, value: value === null || value === undefined ? "" : String(value), note });

  const refRaw = text(row["Ref No."]) ?? "";
  const refClean = cleanRef(refRaw);
  const { ref, fix } = normalizeRef(refClean.value);
  if (refClean.changed) issue("C01", "Ref No.", refRaw, `Imported as ${ref} (invisible character removed${fix ? `; ${fix}` : ""})`);
  else if (fix) issue("C01", "Ref No.", refRaw, `Imported as ${ref} (${fix})`);
  const baseRef = baseOfRef(ref);
  const fileType = (text(row["File Type"]) ?? "").toUpperCase();
  const isHouse = fileType === "H";
  const nvoccRef = text(row["NVOCC Ref."]) === null ? null : cleanRef(text(row["NVOCC Ref."])).value || null;
  let hawb: string | null = null;
  let parentRef: string | null = null;
  if (isHouse) {
    const fromNvocc = nvoccRef ? normalizeRef(nvoccRef).ref : null;
    hawb = fromNvocc && fromNvocc.includes("-") ? fromNvocc : ref;
    parentRef = hawb.includes("-") ? baseOfRef(hawb) : null;
    if (hawb !== ref) issue("C03", "NVOCC Ref.", nvoccRef, `House file without a house number: HAWB ${hawb}, placed under master ${parentRef}`);
  }
  const moduleCode = text(row["Module"]);
  const ocean = moduleCode && moduleCode.toUpperCase() === "OE" ? "Ocean file (module OE), not part of the air export import" : null;
  if (ocean) issue("C34", "Module", moduleCode, "Not imported with the air export batch");
  const noNumber = !ref ? "No file number in the previous system: not imported" : null;
  if (noNumber) issue("C35", "Ref No.", "", "The previous system has no file number for this row: not imported");
  const excluded = ocean ?? noNumber;

  const opened = excelDate(row["Date Opened"]);
  const rawFlight = excelDate(row["Sail/Flt Date"]) ?? excelDate(row["AWB Flight Date"]);
  let shipAt = rawFlight;
  if (rawFlight && opened && Math.abs(rawFlight.getTime() - opened.getTime()) > FLIGHT_DATE_WINDOW_DAYS * 86400000) {
    issue("C18", "Sail/Flt Date", isoDay(rawFlight), `More than ${FLIGHT_DATE_WINDOW_DAYS} days from the date opened (${isoDay(opened)}): not used as ship date or ETD`);
    shipAt = null;
  }
  const arrival = excelDate(row["Arrival Date"]);
  let etaAt = arrival;
  if (arrival && shipAt && arrival < shipAt) {
    issue("C20", "Arrival Date", isoDay(arrival), `Before the flight date ${isoDay(shipAt)}: ETA left empty`);
    etaAt = null;
  }
  const cutoffAt = excelDate(row["Cut Off"]);

  const bl = text(row["B/L Number"]);
  const blDigits = digits(bl);
  const custRef = text(row["Cust Ref."]);
  const carrierId = text(row["Carrier/Airline ID"]);
  let awb: string | null = null;
  let otherReference = custRef;
  let airlineIata: string | null = null;
  if (!blDigits) {
    if (!rawFlight) issue("C07", "B/L Number, Sail/Flt Date", "", "No AWB and no flight date in the file");
    else issue("C08", "B/L Number", "", "Flight date but no AWB");
  } else if (carrierId === "FX" && !airlineFromAwb(bl)) {
    if (custRef && /^\d{12}$/.test(custRef) && custRef.startsWith(blDigits)) {
      awb = custRef;
      otherReference = null;
      issue("C09", "B/L Number", bl, `FedEx tracking number cut to 11 digits: full number ${custRef} taken from Cust Ref.`);
    } else {
      awb = bl;
      issue("C09", "B/L Number", bl, "FedEx tracking number cut to 11 digits, no matching 12-digit number in Cust Ref.: kept as in the file");
    }
    airlineIata = "FX";
  } else if (blDigits.length === 11) {
    awb = `${blDigits.slice(0, 3)}-${blDigits.slice(3)}`;
    if (!awbCheckDigitOk(blDigits)) issue("C10", "B/L Number", bl, "AWB check digit is wrong: imported as in the file");
    const fromAwb = airlineFromAwb(awb);
    if (fromAwb) {
      airlineIata = fromAwb.iata;
      if (carrierId && carrierId !== fromAwb.iata) {
        issue(
          "C11",
          "Carrier/Airline ID",
          carrierId,
          sameAirlineGroup(carrierId, fromAwb.iata)
            ? `AWB airline is ${fromAwb.iata} (same group): AWB airline used`
            : `AWB airline is ${fromAwb.iata}: AWB airline used`
        );
      }
    }
  } else {
    awb = bl;
    issue("C10", "B/L Number", bl, "Not an 11-digit AWB: imported as in the file");
  }
  if (!airlineIata && carrierId) {
    if (/^[A-Z0-9]{2}$/.test(carrierId)) airlineIata = carrierId;
    else issue("C12", "Carrier/Airline ID", carrierId, "Not an airline code: airline left empty");
  }
  const carrierPicklist = airlineIata ? CARRIER_NAME_BY_IATA[airlineIata] ?? null : null;

  const pol = text(row["Port Of Load/Depart."]);
  let origin: string | null = null;
  if (pol) {
    const info = ORIGIN_BY_NAME[pol];
    if (!info) {
      if (!excluded) issue("C15", "Port Of Load/Depart.", pol, "Not in the airport list: origin left empty");
    } else {
      origin = info.code;
      if (info.note) issue("C15", "Port Of Load/Depart.", pol, `Origin ${info.code}: ${info.note}`);
    }
  } else if (!excluded && (rawFlight || blDigits)) {
    issue("C14", "Port Of Load/Depart.", "", "Flown or has an AWB, but no origin");
  }

  const routing: LegacyLeg[] = [1, 2, 3]
    .map((i) => ({
      to: text(row[`AWB Flight To ${i}`]),
      by: text(row[`AWB Flight By ${i}`]),
      flight: text(row[`AWB Flight/Date ${i}`]),
    }))
    .filter((l) => l.to || l.by || l.flight);
  const lastLeg = [...routing].reverse().find((l) => l.to)?.to ?? null;
  const legCode = lastLeg ? lastLeg.split("-")[0].trim().toUpperCase() : null;
  const pod = text(row["Port Of Dchg./Dest."]);
  let destination: string | null = legCode;
  if (!destination && pod && DESTINATION_BY_NAME[pod]) {
    destination = DESTINATION_BY_NAME[pod];
    issue("C17", "Port Of Dchg./Dest.", pod, `No flight leg: destination ${destination} taken from the name`);
  }
  if (destination && DESTINATION_CODE_FIX[destination]) {
    const f = DESTINATION_CODE_FIX[destination];
    issue("C17", "AWB Flight To", destination, `Imported as ${f.code}: ${f.note}`);
    destination = f.code;
  }
  if (destination === "DXB" && pod && pod.toUpperCase().startsWith("SHARJAH")) {
    issue("C17", "AWB Flight To", "DXB", "Destination name says Sharjah: SHJ used, please confirm");
    destination = "SHJ";
  }
  let country = destination ? DESTINATION_COUNTRY[destination] ?? null : null;
  if (!country && pod && SEAPORT_COUNTRY_BY_NAME[pod]) country = SEAPORT_COUNTRY_BY_NAME[pod];
  const podCountry = toCountryCode(text(row["POD/Dest. Country"])) || null;
  if (destination && !DESTINATION_COUNTRY[destination]) {
    if (podCountry) {
      country = podCountry;
      issue("C17", "AWB Flight To", destination, `Destination code not in the country list: country ${podCountry} taken from POD/Dest. Country`);
    } else issue("C17", "AWB Flight To", destination, "Destination code not in the country list: country left empty");
  }
  if (!destination && !country && !excluded && (rawFlight || blDigits)) issue("C16", "Port Of Dchg./Dest.", pod ?? "", "Flown or has an AWB, but no destination");

  const aesStatus = text(row["AES Filed"]);
  const aesItn = text(row["AES ITN"]);
  if (aesItn && aesItn.startsWith("X") && !/^X\d{14}$/.test(aesItn)) issue("C26", "AES ITN", aesItn, "ITN is not X + 14 digits: kept as in the file");
  if (aesStatus && !STANDARD_AES_STATUSES.has(aesStatus.toUpperCase())) issue("C30", "AES Filed", aesStatus, "Not a standard AES status: kept as in the file");
  if (aesStatus === "EXEMPT" && !(aesItn && /^\d{2}\.\d{2}/.test(aesItn))) issue("C28", "AES ITN", aesItn ?? "", "Exempt with no exemption citation");
  if (aesStatus === "FILED BY SHIPPER" && !(aesItn && /^X\d{14}$/.test(aesItn))) issue("C29", "AES ITN", aesItn ?? "", "Filed by shipper but no ITN");

  const legacyStatus = text(row["Status"]);
  const flown = !!rawFlight;
  const mappedStatus = legacyStatus ? STATUS_BY_LEGACY[legacyStatus.toUpperCase()] : undefined;
  if (!flown && legacyStatus && !mappedStatus && !excluded) issue("C36", "Status", legacyStatus, "Previous status has no TMS match: imported as Open");
  const status: ImportStatus = flown ? "CLOSED" : mappedStatus ?? "OPEN";

  const division = text(row["Division"]);
  const divisionMatch = division ? /^(\d+)/.exec(division) : null;
  const busLineNum = num(row["Bus Line"]);

  const pieces = num(row["Pieces"]);
  const kg = num(row["Total Kgs."]);
  const lbs = num(row["Total Lbs."]);
  const cbm = num(row["Total Cbm."]);
  const cft = num(row["Total Cft."]);
  const chargeable = num(row["Chrg. Weight"]);
  const volumetric = num(row["Chrg. Volume"]);
  const containerNumber = text(row["Container Number"]);
  const containerType = text(row["Container Types"]);
  const hasCargo = [pieces, kg, cbm].some((n) => n !== null && n > 0) || !!containerNumber;
  const cargo: LegacyCargo | null = hasCargo
    ? {
        pieces: pieces !== null && pieces > 0 ? Math.round(pieces) : null,
        kg: positive(kg),
        lbs: positive(lbs),
        cbm: positive(cbm),
        cft: positive(cft),
        containerNumber,
        containerType,
      }
    : null;

  const payment = text(row["Payment Method"]);
  const paymentMethod = payment ? (/^prepaid$/i.test(payment) ? "PREPAID" : /^collect$/i.test(payment) ? "COLLECT" : null) : null;
  const serviceTypeText = text(row["Service Type"]);
  const serviceType = serviceTypeText && ["Door to Port", "Door to Door"].includes(serviceTypeText) ? serviceTypeText : null;

  const zohoFields: Record<string, string> = { cf_ref_number: parentRef ?? baseRef };
  if (awb) zohoFields.cf_awb = awb;
  if (shipAt) zohoFields.cf_etd = isoDay(shipAt);
  if (etaAt) zohoFields.cf_eta = isoDay(etaAt);
  if (hawb) zohoFields.cf_hawb = hawb;

  const dayText = (col: string) => {
    const d = excelDate(row[col]);
    return d ? isoDay(d) : null;
  };

  const details: LegacyDetails = {
    source: LEGACY_SOURCE,
    file: fileName,
    sheet: sheet || null,
    sheetRow,
    shipmentId: text(row["Shipment ID"]) ?? "",
    ref: refRaw,
    fileType,
    module: moduleCode,
    division,
    busLine: text(row["Bus Line"]),
    controller: text(row["Controller"]),
    auditUser: text(row["Audit User"]),
    opened: opened ? isoDay(opened) : null,
    opsDate: dayText("OPS Date"),
    status: legacyStatus,
    lastEvent: text(row["Last Event"]),
    lastEventDate: dayText("Lst Evnt Date"),
    lastEventPlace: text(row["Last Event Place"]),
    shipper: party(row, "Shipper ID", "Shipper Name"),
    consignee: party(row, "Consignee ID", "Consignee Name"),
    account: party(row, "Account ID", "Account Name"),
    notify: party(row, "Notify ID", "Notify Name"),
    agent: party(row, "Agent ID", "Agent Name"),
    forwarder: party(row, "Forwarder ID", "Forwarder Name"),
    carrierId,
    carrierName: text(row["Carrier/Airline"]),
    awb: bl,
    masterAwb: text(row["BL Number Master"]),
    nvoccRef,
    custRef,
    bookingNo: text(row["Booking No."]),
    forwarderRef: text(row["Forwarder Ref."]),
    flight: text(row["Voyage/Flight"]),
    routing,
    origin: pol,
    originCountry: text(row["POL/Depart. Country"]),
    originState: text(row["Origin State"]),
    destination: pod,
    destinationCountry: text(row["POD/Dest. Country"]),
    destinationState: text(row["Dest. State"]),
    transitDays: text(row["Transit time"]),
    flightDate: rawFlight ? isoDay(rawFlight) : null,
    arrivalDate: arrival ? isoDay(arrival) : null,
    awbExecutedDate: dayText("AWB Executed Date"),
    blAtCarrierDate: dayText("B/L At Carrier"),
    dateClosed: dayText("Date Closed"),
    cutOff: cutoffAt ? isoDay(cutoffAt) : null,
    pieces,
    kg,
    lbs,
    chargeableKg: chargeable,
    volumetricKg: volumetric,
    cbm,
    cft,
    aesStatus,
    aesItn,
    billingStatus: text(row["Billing Status"]),
    freightBilled: num(row["Freight Billed"]),
    freightCost: num(row["Freight Cost"]),
    profit: num(row["Profit with Uninvoiced Revenue"]),
    uninvoicedRevenue: num(row["Uninvoiced Revenue"]),
    totalBilledToAccount: num(row["Total Billed To Account"]),
    dateInvoiced: dayText("Date Invoiced"),
    ediFwb: text(row["EDI FWB"]),
    ediFhl: text(row["EDI FHL"]),
    airFwbStatus: text(row["Air FWB Status"]),
    ediAccepted: text(row["EDI AWB Accepted Details"]),
    ediRejected: text(row["EDI AWB Rejected Details"]),
    salesRep: text(row["Salesman Name"]) ?? text(row["Sales Rep"]),
    webNotes: text(row["Shipment Web Notes"]),
    typeOfMove: text(row["Type of Move"]),
    serviceType: serviceTypeText,
    paymentMethod: payment,
    placeOfReceipt: text(row["Place Of Receipt"]),
    containerNumber,
    containerType,
    issues: [],
  };
  details.issues = issues.map((i) => `${i.code} ${i.field}: ${i.note}`);

  return {
    sheet,
    order,
    sheetRow,
    raw: rawForStorage(row),
    details,
    issues,
    legacyShipmentId: details.shipmentId,
    refRaw,
    ref,
    baseRef,
    parentRef,
    hawb,
    fileType,
    isHouse,
    excluded,
    flown,
    status,
    divisionId: divisionMatch ? Number(divisionMatch[1]) : null,
    busLine: busLineNum !== null ? Math.round(busLineNum) : null,
    username: details.controller,
    openedAt: opened,
    parties: {
      shipper: details.shipper,
      consignee: details.consignee,
      account: details.account,
      notify: details.notify,
    },
    awb,
    airlineIata,
    carrierPicklist,
    origin,
    destination,
    country,
    shipAt,
    etaAt,
    cutoffAt,
    otherReference,
    paymentMethod,
    placeOfReceipt: details.placeOfReceipt,
    serviceType,
    grossWeight: positive(lbs) ?? kgToLbs(kg),
    volumetricWeight: kgToLbs(volumetric),
    chargeableWeight: kgToLbs(chargeable),
    cargo,
    zohoFields,
  };
}
