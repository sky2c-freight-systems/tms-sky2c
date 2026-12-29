import { describe, expect, it } from "vitest";
import { applyBookingToAwb, bookingJsonFromPayload, flightDateText, pickBooking, type BookingSource } from "@/lib/pdf/awbBooking";
import { airportCityName, airportCountryName } from "@/lib/pdf/airportNames";
import { emptyAwbLine, type AwbFormValues } from "@/lib/pdf/hawbData";

const KLM = {
  is_booking_screenshot: true,
  carriers: [{ code: "KL", name: "KLM" }],
  awb_no: null,
  booking_status: "confirmed",
  rebooked: false,
  origin: "ORD",
  destination: "HYD",
  legs: [
    { carrier: "KL", flight_no: "KL0612", transport: "flight", from: "ORD", to: "AMS", std: { date: "2026-12-30", time: "16:25" }, etd: null, sta: { date: "2026-12-31", time: "07:15" }, eta: null, status: "CONFIRMED" },
    { carrier: "KL", flight_no: "KL0873", transport: "flight", from: "AMS", to: "HYD", std: { date: "2026-01-05", time: "11:30" }, etd: null, sta: { date: "2026-01-06", time: "01:05" }, eta: null, status: "CONFIRMED" },
  ],
  notes: ["Estimated Pick up time HYD: 06 JAN 09:15"],
};

const JAL = {
  is_booking_screenshot: true,
  carriers: [{ code: "JL", name: "Japan Airlines" }],
  awb_no: null,
  booking_status: "confirmed",
  rebooked: false,
  origin: "SFO",
  destination: "HKG",
  legs: [
    { carrier: "JL", flight_no: "JL001", transport: "flight", from: "SFO", to: "HND", std: { date: "2026-12-30", time: "12:50" }, sta: { date: "2026-12-31", time: "17:20" } },
    { carrier: "JL", flight_no: "JL029", transport: "flight", from: "HND", to: "HKG", std: { date: "2026-01-03", time: "09:35" }, sta: { date: "2026-01-03", time: "13:50" } },
  ],
};

function payload(fields: Record<string, unknown>): string {
  return JSON.stringify([{ eventType: "Ticket_Update", payload: { id: "1", ticketNumber: "251133", cf: fields } }]);
}

function source(json: unknown, own: boolean, receivedAt = "2026-12-28T18:00:00Z", field = "cf_json"): BookingSource {
  return {
    zohoTicketId: own ? "parent" : `child-${receivedAt}`,
    zohoTicketNumber: own ? "1" : "251133",
    fileNumber: own ? "101065333" : "101065333-1",
    rawPayload: payload({ [field]: typeof json === "string" ? json : JSON.stringify(json), cf_vw_json: null }),
    receivedAt: new Date(receivedAt),
    own,
  };
}

function emptyForm(): AwbFormValues {
  const form = Object.fromEntries(
    [
      "awb", "hawbNumber", "issuedBy", "shipper", "shipperCode", "consignee", "consigneeCode", "issuingAgent", "agentIataCode",
      "accountNo", "accountingInfo", "departureAirport", "routeTo1", "routeBy1", "routeTo2", "routeBy2", "routeTo3", "routeBy3",
      "currency", "wtVal", "other", "declaredCarriage", "declaredCustoms", "destinationAirport", "flightDate", "carrierFlightDate",
      "insurance", "handling", "destinationCountry", "grossWeightKg", "chargeableWeightKg", "goodsNote", "shipperId", "consigneeId",
    ].map((k) => [k, ""])
  );
  return { ...(form as unknown as AwbFormValues), lines: [emptyAwbLine()] };
}

describe("booking JSON from Zoho", () => {
  it("reads the JSON string out of the webhook payload", () => {
    expect(bookingJsonFromPayload(payload({ cf_json: JSON.stringify(KLM) }))?.origin).toBe("ORD");
    expect(bookingJsonFromPayload(payload({ cf_json: null, cf_vw_json: JSON.stringify(JAL) }))?.origin).toBe("SFO");
    expect(bookingJsonFromPayload(payload({ cf_json: "{broken" }))).toBeNull();
    expect(bookingJsonFromPayload(payload({ cf_json: JSON.stringify({ is_booking_screenshot: false, origin: "ORD" }) }))).toBeNull();
    expect(bookingJsonFromPayload("not json")).toBeNull();
  });

  it("moves a January leg after a December leg into the next year", () => {
    const b = pickBooking([source(KLM, false)])!;
    expect(b.legs.map((l) => [l.departDate, l.arriveDate])).toEqual([
      ["2026-12-30", "2026-12-31"],
      ["2027-01-05", "2027-01-06"],
    ]);
    expect(b.yearFixed).toBe(true);
    expect(b.warnings.join(" ")).toMatch(/wrong year/);
  });

  it("leaves correct dates alone", () => {
    const fixed = { ...JAL, legs: JAL.legs.map((l, i) => (i === 1 ? { ...l, std: { date: "2027-01-03", time: "09:35" }, sta: { date: "2027-01-03", time: "13:50" } } : l)) };
    const b = pickBooking([source(fixed, false)])!;
    expect(b.yearFixed).toBe(false);
    expect(b.legs[1].departDate).toBe("2027-01-03");
  });

  it("prints flight/date the AWB way", () => {
    const b = pickBooking([source(KLM, false)])!;
    expect(b.legs.map(flightDateText)).toEqual(["612/30", "873/05"]);
    const j = pickBooking([source(JAL, false)])!;
    expect(j.legs.map(flightDateText)).toEqual(["001/30", "029/03"]);
    expect(flightDateText({ ...j.legs[0], flightNo: "ET515", carrier: "ET", departDate: "2026-11-10" })).toBe("515/10");
  });

  it("prefers the shipment's own booking, then the newest child booking", () => {
    expect(pickBooking([source(KLM, false, "2026-12-29T00:00:00Z"), source(JAL, true)])?.origin).toBe("SFO");
    expect(pickBooking([source(KLM, false, "2026-12-27T00:00:00Z"), source(JAL, false, "2026-12-28T00:00:00Z")])?.origin).toBe("SFO");
    expect(pickBooking([source("{broken", true), source(KLM, false)])?.origin).toBe("ORD");
    expect(pickBooking([])).toBeNull();
  });

  it("fills only empty AWB boxes", () => {
    const b = pickBooking([source(JAL, false)])!;
    const form = { ...emptyForm(), departureAirport: "SFO", destinationAirport: "HKG", issuedBy: "JAPAN AIRLINES", awb: "131-76372564" };
    const out = applyBookingToAwb(form, b);
    expect([out.routeTo1, out.routeBy1, out.routeTo2, out.routeBy2, out.routeTo3]).toEqual(["HND", "JL", "HKG", "JL", ""]);
    expect([out.flightDate, out.carrierFlightDate]).toEqual(["001/30", "029/03"]);
    expect(out.destinationCountry).toBe("HONG KONG");
    expect(out.awb).toBe("131-76372564");
    const typed = applyBookingToAwb({ ...form, routeTo1: "NRT", flightDate: "005/31" }, b);
    expect([typed.routeTo1, typed.flightDate]).toEqual(["NRT", "005/31"]);
    expect(applyBookingToAwb(form, null)).toBe(form);
  });

  it("fills airline and airports when the shipment has none", () => {
    const out = applyBookingToAwb(emptyForm(), pickBooking([source(KLM, false)])!);
    expect([out.issuedBy, out.departureAirport, out.destinationAirport, out.destinationCountry]).toEqual(["KLM", "ORD", "HYD", "INDIA"]);
  });
});

describe("airport names on the AWB", () => {
  it("prints the city for a known airport code and keeps other text", () => {
    expect(airportCityName("SFO")).toBe("SAN FRANCISCO");
    expect(airportCityName("hkg")).toBe("HONG KONG");
    expect(airportCityName("NEWARK")).toBe("NEWARK");
    expect(airportCityName("XYZ")).toBe("XYZ");
    expect(airportCountryName("DXB")).toBe("UNITED ARAB EMIRATES");
    expect(airportCountryName("ADD")).toBe("ETHIOPIA");
    expect(airportCountryName("Dubai")).toBe("");
  });
});
