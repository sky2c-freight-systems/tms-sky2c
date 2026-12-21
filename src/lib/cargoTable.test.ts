import { describe, expect, it } from "vitest";
import { buildCargoTable, toNumber } from "./cargoTable";

describe("buildCargoTable", () => {
  it("builds one row per pallet line and matches the Zoho totals in lbs", () => {
    const t = buildCargoTable({ palletsDimensions: "1@48x40x56\n1@48x40x32", grossWeight: 1978, volumetricWeight: 1018, chargeableWeight: 1978 });
    expect(t.unit).toBe("lbs");
    expect(t.unitDetected).toBe(true);
    expect(t.rows.map((r) => r.volumetricWeight)).toEqual([647.71, 370.12]);
    expect(t.rows.every((r) => r.grossWeight === null && r.chargeableWeight === null)).toBe(true);
    expect(t.totals).toEqual({ pieces: 2, grossWeight: 1978, grossFromRows: false, volumetricWeight: 1017.83, chargeableWeight: 1978 });
    expect(t.mismatches).toEqual([]);
  });

  it("keeps the piece count on one row", () => {
    const t = buildCargoTable({ palletsDimensions: "2@48x40x32", grossWeight: null, volumetricWeight: null, chargeableWeight: null });
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0].pieces).toBe(2);
    expect(t.rows[0].volumetricWeight).toBe(740.24);
    expect(t.unitDetected).toBe(false);
    expect(t.totals.chargeableWeight).toBeNull();
  });

  it("detects kg when Zoho's volumetric weight is in kilos", () => {
    const t = buildCargoTable({ palletsDimensions: "1@48x40x56", grossWeight: 300, volumetricWeight: 293.77, chargeableWeight: 300 });
    expect(t.unit).toBe("kg");
    expect(t.totals.volumetricWeight).toBe(293.77);
    expect(t.mismatches).toEqual([]);
  });

  it("reads per-row weights written in the text, including EACH", () => {
    const t = buildCargoTable({
      palletsDimensions: "4@ 18X17X15 - 22 LBS EACH\n1@ 11X11X7 - 5 LBS",
      grossWeight: 93,
      volumetricWeight: 115.7,
      chargeableWeight: 115.7,
    });
    expect(t.rows.map((r) => r.grossWeight)).toEqual([88, 5]);
    expect(t.rows.map((r) => r.chargeableWeight)).toEqual([110.6, 5.1]);
    expect(t.totals.grossFromRows).toBe(true);
    expect(t.totals.grossWeight).toBe(93);
    expect(t.mismatches).toEqual([]);
  });

  it("flags totals that differ from Zoho", () => {
    const t = buildCargoTable({ palletsDimensions: "1@40 x 48 x 36", grossWeight: 500, volumetricWeight: 3739.37, chargeableWeight: 3739.37 });
    expect(t.mismatches.map((m) => m.field)).toEqual(["volumetricWeight", "chargeableWeight"]);
  });

  it("marks text it can't read", () => {
    expect(buildCargoTable({ palletsDimensions: "3 – 27 x 15 x 11", grossWeight: null, volumetricWeight: null, chargeableWeight: null }).unreadable).toBe(true);
    expect(buildCargoTable({ palletsDimensions: "  ", grossWeight: null, volumetricWeight: null, chargeableWeight: null }).unreadable).toBe(false);
  });
});

describe("toNumber", () => {
  it("parses form strings", () => {
    expect(toNumber("1,978")).toBe(1978);
    expect(toNumber("")).toBeNull();
    expect(toNumber("abc")).toBeNull();
  });
});
