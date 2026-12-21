import { describe, expect, it } from "vitest";
import { awbNumbersIn, fillMissing, identity } from "@/lib/legacyImport/match";
import { buildLegacyShipment } from "@/lib/legacyImport/normalize";
import { legacyRow, tms } from "@/lib/legacyImport/testRows";

const legacy = (overrides = {}) => buildLegacyShipment(legacyRow(overrides), 2, "x.xlsx");

describe("awbNumbersIn", () => {
  it("reads the ways AWBs are typed in Zoho", () => {
    expect(awbNumbersIn("932 – 78670325")).toEqual(["93278670325"]);
    expect(awbNumbersIn("994 -31818021")).toEqual(["99431818021"]);
    expect(awbNumbersIn("016-70002004 & 016-70002015")).toEqual(["01670002004", "01670002015"]);
    expect(awbNumbersIn("101047094")).toEqual([]);
    expect(awbNumbersIn("888698922038")).toEqual(["888698922038"]);
  });
});

describe("identity", () => {
  it("matches on the same AWB with nothing contradicting", () => {
    expect(identity(tms(), legacy()).match).toBe(true);
  });

  it("refuses the same AWB when origin and date disagree (101062781)", () => {
    const r = identity(tms({ origin: "DFW", destination: "DXB", zohoFields: { cf_awb: "932-77762495", cf_etd: "2026-11-24" } }), legacy({ "Sail/Flt Date": new Date(Date.UTC(2026, 1, 3)) }));
    expect(r.match).toBe(false);
    expect(r.disagree.join(" ")).toMatch(/origin DFW vs ATL/);
  });

  it("ignores junk in TMS ports and accepts a 6-day ETD gap (101062616, 101061613)", () => {
    expect(identity(tms({ origin: "101050577", destination: "101050577" }), legacy()).match).toBe(true);
    expect(identity(tms({ zohoFields: { cf_awb: "932-77762495", cf_etd: "2026-01-14" } }), legacy()).match).toBe(true);
  });

  it("needs origin and date together when there is no AWB to compare (996511759)", () => {
    const noAwb = legacy({ "B/L Number": null, "Sail/Flt Date": null, "Arrival Date": null, "AWB Flight To 1": null, "Port Of Dchg./Dest.": null });
    expect(identity(tms(), noAwb).match).toBe(false);
  });

  it("matches origin and date within a week when the TMS AWB is not an AWB (101062907 at 13 days does not)", () => {
    const t = tms({ zohoFields: { cf_awb: "101047094", cf_etd: "2026-01-06" } });
    expect(identity(t, legacy()).match).toBe(true);
    expect(identity(tms({ zohoFields: { cf_awb: "101047094", cf_etd: "2026-01-21" } }), legacy()).match).toBe(false);
  });
});

describe("fillMissing", () => {
  it("treats weights within 1% as the same (lbs rounding)", () => {
    const r = fillMissing(tms({ grossWeight: 1130 }), legacy(), {});
    expect(r.differences.find((d) => d.field === "grossWeight")).toBeUndefined();
  });

  it("fills only empty TMS fields and lists the differences", () => {
    const t = tms({ origin: "101050577", grossWeight: 600 });
    const r = fillMissing(t, legacy(), { shipperId: "s1", accountId: "a1" });
    expect(r.data).toMatchObject({ shipperId: "s1", country: "GB", chargeableWeight: 1139.79, divisionId: 10, busLine: 10 });
    expect(r.data).not.toHaveProperty("accountId");
    expect(r.data).not.toHaveProperty("origin");
    expect(r.data).not.toHaveProperty("grossWeight");
    expect(r.differences).toEqual(
      expect.arrayContaining([
        { field: "origin", tms: "101050577", legacy: "ATL" },
        { field: "grossWeight", tms: "600", legacy: "1128.77" },
      ])
    );
    expect(r.zohoFields).toMatchObject({ cf_ref_number: "101049284", cf_awb: "932-77762495", cf_etd: "2026-01-08", cf_eta: "2026-01-10" });
    expect(r.filled).toContain("zohoFields.cf_eta");
    expect(r.filled).not.toContain("zohoFields.cf_awb");
  });

  it("treats the same AWB written differently as the same value", () => {
    const r = fillMissing(tms({ zohoFields: { cf_awb: "932 – 77762495" } }), legacy(), {});
    expect(r.differences.find((d) => d.field === "cf_awb")).toBeUndefined();
  });
});

describe("files with no AWB and no flight date", () => {
  const noFlight = { "B/L Number": null, "Sail/Flt Date": null, "AWB Flight Date": null, "Date Opened": new Date(Date.UTC(2026, 8, 15)) };
  it("are the same shipment when route matches and TMS opened it within 7 days", () => {
    const r = identity(tms({ createdAt: new Date(Date.UTC(2026, 8, 18, 14)) }), legacy(noFlight));
    expect(r.match).toBe(true);
    expect(r.agree).toContain("opened within 7 days");
  });

  it("are not linked when opened weeks apart or the route differs", () => {
    expect(identity(tms({ createdAt: new Date(Date.UTC(2026, 10, 23)) }), legacy(noFlight)).match).toBe(false);
    expect(identity(tms({ createdAt: new Date(Date.UTC(2026, 8, 16)), destination: "DXB" }), legacy(noFlight)).match).toBe(false);
  });
});
