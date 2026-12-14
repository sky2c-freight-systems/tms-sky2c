import { describe, expect, it } from "vitest";
import { buildLegacyShipment, excelDate, normalizeRef, text } from "@/lib/legacyImport/normalize";
import { legacyRow } from "@/lib/legacyImport/testRows";

const build = (overrides = {}) => buildLegacyShipment(legacyRow(overrides), 2, "Jan-June 2026.xlsx");
const codes = (s: ReturnType<typeof build>) => s.issues.map((i) => i.code);

describe("cell helpers", () => {
  it("treats unknown markers and blanks as empty", () => {
    expect(text("**Unknown**")).toBeNull();
    expect(text("**U")).toBeNull();
    expect(text("**Unknow")).toBeNull();
    expect(text("   ")).toBeNull();
    expect(text(101044383)).toBe("101044383");
  });

  it("reads Excel serial numbers and dates as UTC days", () => {
    expect(excelDate(46030)?.toISOString()).toBe("2026-01-08T00:00:00.000Z");
    expect(excelDate(new Date(Date.UTC(2026, 0, 4)))?.toISOString()).toBe("2026-01-04T00:00:00.000Z");
    expect(excelDate("2026-02-03 00:00:00")?.toISOString()).toBe("2026-02-03T00:00:00.000Z");
    expect(excelDate(0.28125)).toBeNull();
  });

  it("normalizes the two odd house numbers", () => {
    expect(normalizeRef("101045040-1").ref).toBe("101045040-01");
    expect(normalizeRef("10104832501").ref).toBe("101048325-01");
    expect(normalizeRef("101044388-01")).toEqual({ ref: "101044388-01", fix: null });
    expect(normalizeRef("301006191")).toEqual({ ref: "301006191", fix: null });
  });
});

describe("buildLegacyShipment", () => {
  it("maps a flown direct file to TMS values and keeps the file values in the details", () => {
    const s = build();
    expect(s.status).toBe("CLOSED");
    expect(s.origin).toBe("ATL");
    expect(s.destination).toBe("LHR");
    expect(s.country).toBe("GB");
    expect(s.awb).toBe("932-77762495");
    expect(s.airlineIata).toBe("VS");
    expect(s.carrierPicklist).toBe("Virgin Atlantic Airways");
    expect(s.zohoFields).toEqual({ cf_ref_number: s.ref, cf_awb: "932-77762495", cf_etd: "2026-01-08", cf_eta: "2026-01-10" });
    expect(s.cargo).toMatchObject({ pieces: 4, kg: 512, lbs: 1128.77, cbm: 3.1, cft: 109.48 });
    expect(s.grossWeight).toBe(1128.77);
    expect(s.chargeableWeight).toBe(1139.79);
    expect(s.volumetricWeight).toBe(1139.06);
    expect(s.divisionId).toBe(10);
    expect(s.busLine).toBe(10);
    expect(s.details.aesItn).toBe("X20260105332329");
    expect(s.details.freightBilled).toBe(1200);
    expect(s.details.routing).toEqual([{ to: "LHR-LONDON", by: "VS-VIRGIN ATLANTIC CARGO", flight: "0104/08" }]);
    expect(s.issues).toEqual([]);
  });

  it("saves shipment weights in lbs like TMS, converting kg when the file has no lbs", () => {
    const s = build({ "Total Lbs.": 0, "Total Kgs.": 177, "Chrg. Weight": 200, "Chrg. Volume": 0 });
    expect(s.grossWeight).toBe(390.22);
    expect(s.chargeableWeight).toBe(440.92);
    expect(s.volumetricWeight).toBeNull();
    expect(s.cargo).toMatchObject({ kg: 177 });
  });

  it("puts a house under its master number and records the HAWB", () => {
    const s = build({ "Ref No.": "101044388-01", "File Type": "H" });
    expect(s.isHouse).toBe(true);
    expect(s.baseRef).toBe("101044388");
    expect(s.zohoFields.cf_ref_number).toBe("101044388");
    expect(s.zohoFields.cf_hawb).toBe("101044388-01");
  });

  it("takes the house number from NVOCC Ref. when the house file has none", () => {
    const s = build({ "Ref No.": 101046487, "File Type": "H", "NVOCC Ref.": "101046304-02" });
    expect(s.ref).toBe("101046487");
    expect(s.hawb).toBe("101046304-02");
    expect(s.parentRef).toBe("101046304");
    expect(s.zohoFields).toMatchObject({ cf_ref_number: "101046304", cf_hawb: "101046304-02" });
    expect(codes(s)).toEqual(["C03"]);
  });

  it("restores a FedEx tracking number from Cust Ref.", () => {
    const s = build({ "Carrier/Airline ID": "FX", "B/L Number": "888-69892203", "Cust Ref.": "888698922038" });
    expect(s.awb).toBe("888698922038");
    expect(s.otherReference).toBeNull();
    expect(s.carrierPicklist).toBe("Fedex");
    expect(codes(s)).toEqual(["C09"]);
  });

  it("keeps a cut FedEx number as entered when Cust Ref. does not match", () => {
    const s = build({ "Carrier/Airline ID": "FX", "B/L Number": "887-40339324", "Cust Ref.": "PO 5521" });
    expect(s.awb).toBe("887-40339324");
    expect(s.otherReference).toBe("PO 5521");
  });

  it("uses the AWB airline when the carrier code disagrees", () => {
    const s = build({ "Carrier/Airline ID": "DL", "B/L Number": "098-30970085" });
    expect(s.airlineIata).toBe("AI");
    expect(codes(s)).toContain("C11");
  });

  it("leaves a not-flown file open and notes it", () => {
    const s = build({ "Sail/Flt Date": null, "Arrival Date": null, "B/L Number": "   -" });
    expect(s.status).toBe("OPEN");
    expect(s.awb).toBeNull();
    expect(s.zohoFields.cf_etd).toBeUndefined();
    expect(codes(s)).toContain("C07");
  });

  it("maps previous-system statuses of files not flown", () => {
    expect(build({ "Sail/Flt Date": null, "Arrival Date": null, Status: "BOOKED" }).status).toBe("SCHEDULED");
    expect(build({ "Sail/Flt Date": null, "Arrival Date": null, Status: "ON HAND" }).status).toBe("ON_HAND");
  });

  it("does not use a flight date in the wrong year", () => {
    const s = build({ "Sail/Flt Date": new Date(Date.UTC(2020, 11, 18)), "Arrival Date": null });
    expect(s.shipAt).toBeNull();
    expect(s.status).toBe("CLOSED");
    expect(codes(s)).toContain("C18");
  });

  it("leaves ETA empty when arrival is before the flight", () => {
    const s = build({ "Arrival Date": new Date(Date.UTC(2026, 0, 2)) });
    expect(s.etaAt).toBeNull();
    expect(s.zohoFields.cf_eta).toBeUndefined();
    expect(codes(s)).toEqual(["C20"]);
  });

  it("fixes previous-system destination codes", () => {
    const s = build({ "AWB Flight To 1": "DEL-NEW DELHI", "AWB Flight To 2": "HK2-HONG KONG", "Port Of Dchg./Dest.": "HONG KONG       HONG KONG" });
    expect(s.destination).toBe("HKG");
    expect(s.country).toBe("HK");
    expect(codes(s)).toEqual(["C17"]);
  });

  it("takes Sharjah when the name says Sharjah and the leg says DXB", () => {
    const s = build({ "AWB Flight To 1": "DXB-DUBAI", "Port Of Dchg./Dest.": "SHARJAH UAE" });
    expect(s.destination).toBe("SHJ");
  });

  it("notes a flight leaving from Canada", () => {
    const s = build({ "Port Of Load/Depart.": "TORONTO, CANADA" });
    expect(s.origin).toBe("YYZ");
    expect(codes(s)).toEqual(["C15"]);
  });

  it("drops a party name the previous system shows as unknown", () => {
    expect(build({ "Consignee ID": "GDFAUS05", "Consignee Name": "**Unknown** (GDFAUS05)" }).parties.consignee).toEqual({ id: "GDFAUS05", name: null });
  });

  it("excludes ocean files", () => {
    expect(build({ Module: "OE" }).excluded).toMatch(/Ocean/);
  });

  it("flags malformed ITNs and exemptions without a citation", () => {
    expect(codes(build({ "AES ITN": "X2026020287000" }))).toContain("C26");
    expect(codes(build({ "AES Filed": "EXEMPT", "AES ITN": "Not Filed" }))).toContain("C28");
    expect(codes(build({ "AES Filed": "EXEMPT", "AES ITN": "30.37(A)" }))).not.toContain("C28");
  });

  it("creates no cargo line for a file with no pieces, weight or volume", () => {
    const s = build({ Pieces: 0, "Total Kgs.": 0, "Total Lbs.": 0, "Total Cbm.": 0, "Total Cft.": 0, "Chrg. Weight": 0, "Chrg. Volume": 0 });
    expect(s.cargo).toBeNull();
    expect(s.grossWeight).toBeNull();
    expect(s.details.kg).toBe(0);
  });
});

describe("2024-2026 data", () => {
  it("removes invisible characters from the file number and notes it", () => {
    const l = build({ "Ref No.": "101025063\u0081" });
    expect(l.ref).toBe("101025063");
    expect(l.issues.find((i) => i.code === "C01")?.note).toMatch(/invisible character removed/);
  });

  it("sets aside a row with no file number", () => {
    const l = build({ "Ref No.": null });
    expect(l.excluded).toMatch(/No file number/);
    expect(l.issues.map((i) => i.code)).toContain("C35");
  });

  it("keeps the previous status for files without a flight date", () => {
    const notFlown = { "Sail/Flt Date": null, "AWB Flight Date": null };
    expect(build({ ...notFlown, Status: "ARRIVED DESTINATION" }).status).toBe("DELIVERED");
    expect(build({ ...notFlown, Status: "PREALERT SENT" }).status).toBe("PRE_ALERT_SENT");
    expect(build({ ...notFlown, Status: "DEPARTED" }).status).toBe("INTRANSIT");
    expect(build({ ...notFlown, Status: "CARGO TENDERED" }).status).toBe("ON_HAND");
    const odd = build({ ...notFlown, Status: "SOMETHING NEW" });
    expect(odd.status).toBe("OPEN");
    expect(odd.issues.map((i) => i.code)).toContain("C36");
  });

  it("takes the country from POD/Dest. Country when the airport code is new", () => {
    const l = build({ "AWB Flight To 1": "XXQ", "POD/Dest. Country": "INDIA" });
    expect(l.destination).toBe("XXQ");
    expect(l.country).toBe("IN");
  });

  it("fixes the old KW2 / LH2 codes and names the new airlines", () => {
    expect(build({ "AWB Flight To 1": "KW2" }).destination).toBe("KWI");
    expect(build({ "AWB Flight To 1": "LH2" }).country).toBe("GB");
    expect(build({ "Carrier/Airline ID": "5Y", "B/L Number": null }).carrierPicklist).toBe("Atlas Air");
  });
});
