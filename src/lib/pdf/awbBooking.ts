import type { AwbFormValues } from "@/lib/pdf/hawbData";
import { airportCountryName } from "@/lib/pdf/airportNames";

export const BOOKING_JSON_FIELDS = ["cf_json", "cf_vw_json", "cf_dp_json"] as const;

export interface BookingLeg {
  carrier: string;
  flightNo: string;
  from: string;
  to: string;
  departDate: string;
  departTime: string;
  arriveDate: string;
  arriveTime: string;
  status: string;
  awbText: string;
}

export interface AwbBooking {
  source: { ticketNumber: string; fileNumber: string; fromChild: boolean; receivedAt: string };
  status: string;
  rebooked: boolean;
  origin: string;
  destination: string;
  carriers: { code: string; name: string }[];
  awbNo: string;
  commodity: string;
  legs: BookingLeg[];
  notes: string[];
  warnings: string[];
  yearFixed: boolean;
}

export interface BookingSource {
  zohoTicketId: string;
  zohoTicketNumber: string | null;
  fileNumber: string;
  rawPayload: string | null;
  receivedAt: Date;
  own: boolean;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAY_MS = 86_400_000;

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
}

function code(v: unknown): string {
  return str(v).toUpperCase();
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function findField(node: unknown, depth = 0): unknown {
  if (depth > 6 || !node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findField(item, depth + 1);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  const rec = node as Record<string, unknown>;
  for (const key of BOOKING_JSON_FIELDS) {
    const v = rec[key];
    if (v !== null && v !== undefined && v !== "" && !(typeof v === "object" && Object.keys(v as object).length === 0)) return v;
  }
  for (const v of Object.values(rec)) {
    const hit = findField(v, depth + 1);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

export function bookingJsonFromPayload(rawPayload: string | null | undefined): Record<string, unknown> | null {
  if (!rawPayload) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPayload);
  } catch {
    return null;
  }
  let value = findField(parsed);
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const booking = obj(value);
  if (!booking || booking.is_booking_screenshot === false) return null;
  return Array.isArray(booking.legs) || booking.origin || booking.destination ? booking : null;
}

function parseDay(text: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

function dayText(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function plusYear(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate()));
}

export function fixLegYears(legs: BookingLeg[], receivedAt: Date): { legs: BookingLeg[]; fixed: boolean } {
  let fixed = false;
  let previous: Date | null = new Date(receivedAt.getTime() - 60 * DAY_MS);
  const adjust = (text: string): string => {
    const d = parseDay(text);
    if (!d) return text;
    let out = d;
    if (previous && out.getTime() < previous.getTime() - DAY_MS) {
      const next = plusYear(out);
      if (next.getTime() >= previous.getTime() - DAY_MS) {
        out = next;
        fixed = true;
      }
    }
    previous = out;
    return dayText(out);
  };
  const out = legs.map((leg) => ({ ...leg, departDate: adjust(leg.departDate), arriveDate: adjust(leg.arriveDate) }));
  return { legs: out, fixed };
}

function dateOf(v: unknown): { date: string; time: string } {
  const rec = obj(v);
  return { date: str(rec?.date), time: str(rec?.time) };
}

export function parseBooking(json: Record<string, unknown>, source: AwbBooking["source"]): AwbBooking {
  const carriers = (Array.isArray(json.carriers) ? json.carriers : [])
    .map((c) => obj(c))
    .filter((c): c is Record<string, unknown> => !!c)
    .map((c) => ({ code: code(c.code), name: str(c.name) }))
    .filter((c) => c.code || c.name);
  const rawLegs: BookingLeg[] = (Array.isArray(json.legs) ? json.legs : [])
    .map((l) => obj(l))
    .filter((l): l is Record<string, unknown> => !!l)
    .filter((l) => !l.transport || str(l.transport).toLowerCase() === "flight")
    .map((l) => {
      const dep = l.etd ? dateOf(l.etd) : dateOf(l.std);
      const arr = l.eta ? dateOf(l.eta) : dateOf(l.sta);
      return {
        carrier: code(l.carrier),
        flightNo: code(l.flight_no).replace(/\s+/g, ""),
        from: code(l.from),
        to: code(l.to),
        departDate: dep.date,
        departTime: dep.time,
        arriveDate: arr.date,
        arriveTime: arr.time,
        status: str(l.status),
        awbText: str(l.raw),
      };
    });
  const receivedAt = new Date(source.receivedAt);
  const { legs, fixed } = fixLegYears(rawLegs, Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt);
  const status = str(json.booking_status);
  const rebooked = json.rebooked === true;
  const warnings: string[] = [];
  if (status && status.toLowerCase() !== "confirmed") warnings.push(`Booking status is "${status}", not confirmed.`);
  if (rebooked) warnings.push("The booking was rebooked. Check the flights.");
  if (fixed) warnings.push("A flight date had the wrong year in Zoho; TMS moved it to the next year.");
  if (legs.length > 3) warnings.push(`The booking has ${legs.length} flights; the AWB has room for 3 routings and 2 flight/date boxes.`);
  return {
    source,
    status,
    rebooked,
    origin: code(json.origin),
    destination: code(json.destination),
    carriers,
    awbNo: str(json.awb_no),
    commodity: str(json.commodity),
    legs,
    notes: (Array.isArray(json.notes) ? json.notes : []).map(str).filter(Boolean),
    warnings,
    yearFixed: fixed,
  };
}

export function pickBooking(sources: BookingSource[]): AwbBooking | null {
  const ordered = [...sources].sort((a, b) => Number(b.own) - Number(a.own) || b.receivedAt.getTime() - a.receivedAt.getTime());
  for (const s of ordered) {
    const json = bookingJsonFromPayload(s.rawPayload);
    if (!json) continue;
    return parseBooking(json, {
      ticketNumber: s.zohoTicketNumber ?? "",
      fileNumber: s.fileNumber,
      fromChild: !s.own,
      receivedAt: s.receivedAt.toISOString(),
    });
  }
  return null;
}

export function flightDateText(leg: BookingLeg | undefined): string {
  if (!leg) return "";
  let flight = leg.flightNo;
  if (leg.carrier && flight.startsWith(leg.carrier)) flight = flight.slice(leg.carrier.length);
  else flight = flight.replace(/^[A-Z0-9]{2}(?=\d)/, "").replace(/^[A-Z]+/, "");
  const m = /^0*(\d+)([A-Z]?)$/.exec(flight);
  const number = m ? `${m[1].padStart(3, "0")}${m[2]}` : flight;
  const day = /^\d{4}-\d{2}-(\d{2})$/.exec(leg.departDate)?.[1] ?? "";
  if (!number) return "";
  return day ? `${number}/${day}` : number;
}

export function bookingDateText(date: string, time: string): string {
  const d = parseDay(date);
  if (!d) return [date, time].filter(Boolean).join(" ");
  const text = `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return time ? `${text} ${time}` : text;
}

export function applyBookingToAwb(form: AwbFormValues, booking: AwbBooking | null): AwbFormValues {
  if (!booking) return form;
  const out: AwbFormValues = { ...form, lines: form.lines.map((l) => ({ ...l })) };
  const fill = (key: Exclude<keyof AwbFormValues, "lines">, value: string) => {
    if (value && !out[key].trim()) out[key] = value;
  };
  const firstCarrier = booking.carriers[0];
  const routes = [
    ["routeTo1", "routeBy1"],
    ["routeTo2", "routeBy2"],
    ["routeTo3", "routeBy3"],
  ] as const;
  routes.forEach(([to, by], i) => {
    const leg = booking.legs[i];
    if (!leg) return;
    fill(to, leg.to);
    fill(by, leg.carrier || firstCarrier?.code || "");
  });
  fill("flightDate", flightDateText(booking.legs[0]));
  fill("carrierFlightDate", flightDateText(booking.legs[1]));
  fill("departureAirport", booking.origin || booking.legs[0]?.from || "");
  fill("destinationAirport", booking.destination || booking.legs[booking.legs.length - 1]?.to || "");
  fill("destinationCountry", airportCountryName(out.destinationAirport) || airportCountryName(booking.destination));
  fill("issuedBy", (firstCarrier?.name ?? "").toUpperCase());
  fill("awb", booking.awbNo);
  if (booking.commodity && out.lines.every((l) => !l.commodity.trim())) {
    out.lines = out.lines.map((l) => ({ ...l, commodity: booking.commodity }));
  }
  return out;
}
