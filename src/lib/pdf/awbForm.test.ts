import { describe, expect, it } from "vitest";
import type { DomesticWarehouseShipment } from "@prisma/client";
import { awbShipmentUpdate, awbTotals, buildHawbData, formatMasterAwb, normalizeAwbForm } from "./hawbData";
import { hawb } from "./templates/hawb";

const shipment = {
  fileNumber: "101064897",
  origin: "ATL",
  destination: "DEL",
  country: "India",
  placeOfReceipt: "JETSTREAM OF HOUSTON, 4135 DAYCO ST, HOUSTON, TX 77092",
  carrierPicklist: "Air India",
  palletsDimensions: "1@48x40x56\n2@48x40x32",
  grossWeight: 1978,
  chargeableWeight: 1978,
  cargoDescription: "PUMP PARTS",
  zohoFields: { cf_awb: "098-32105640", cf_ref_number: "101057962", cf_consignee_details: "SSAI LOGISTICS PVT.LTD.\nDWARKA, NEW DELHI-110075" },
} as unknown as DomesticWarehouseShipment;

const now = new Date(2026, 11, 21);
const codes = { shipperCode: "JETST2", consigneeCode: "SSAIL2" };

describe("buildHawbData", () => {
  it("fills the form from the shipment with one cargo row per pallet line", () => {
    const d = buildHawbData(shipment, "Ayush", codes, now);
    expect(d.hawbNumber).toBe("101057962-01");
    expect(d.accountingInfo).toBe("101057962-01");
    expect(d.issuedBy).toBe("AIR INDIA");
    expect(d.lines.map((l) => [l.pieces, l.length, l.width, l.height, l.grossKg, l.total])).toEqual([
      ["1", "48", "40", "56", "", "AS AGREED"],
      ["2", "48", "40", "32", "", ""],
    ]);
    expect(d.grossWeightKg).toBe("897.2");
    expect(d.declaredCarriage).toBe("NVD");
    expect(d.executedOn).toBe("21-DEC-26");
    expect(awbTotals(d).pieces).toBe(3);
    expect(awbTotals(d).volumeM3).toBeCloseTo(3.7756, 4);
  });

  it("puts the weights on the only row and the master number in Accounting Information for a MAWB", () => {
    const d = buildHawbData({ ...shipment, palletsDimensions: "1@48x38x60" } as DomesticWarehouseShipment, null, codes, now, "mawb");
    expect(d.lines[0].grossKg).toBe("897.2");
    expect(d.accountingInfo).toBe("098 ATL 32105640");
  });
});

describe("awbShipmentUpdate", () => {
  const initial = buildHawbData(shipment, "Ayush", codes, now);

  it("saves nothing when nothing changed", () => {
    expect(awbShipmentUpdate("hawb", initial, normalizeAwbForm(initial))).toEqual({ columns: {}, zohoFields: {}, saved: [] });
  });

  it("saves only the changed mapped fields", () => {
    const u = awbShipmentUpdate("hawb", initial, {
      ...initial,
      awb: "098-11112222",
      destinationAirport: "BOM",
      grossWeightKg: "100",
      handling: "KEEP DRY",
      flightDate: "AI 122/22",
    });
    expect(u.columns).toEqual({ destination: "BOM", grossWeight: 220.46 });
    expect(u.zohoFields).toEqual({ cf_awb: "098-11112222" });
    expect(u.saved).toEqual(["Airport of Destination", "AWB", "Gross Weight"]);
  });

  it("clears an emptied field and never saves the HAWB # from a MAWB", () => {
    const u = awbShipmentUpdate("mawb", initial, { ...initial, hawbNumber: "X", currency: " ", chargeableWeightKg: "" });
    expect(u.zohoFields).toEqual({ cf_currency_type: null });
    expect(u.columns).toEqual({ chargeableWeight: null });
  });
});

describe("awbShipmentUpdate clients", () => {
  const initial = buildHawbData({ ...shipment, shipperId: "aaaaaaaaaaaaaaaaaaaaaaaa", consigneeId: null } as unknown as DomesticWarehouseShipment, null, codes, now);

  it("saves a newly picked shipper or consignee client", () => {
    expect(initial.shipperId).toBe("aaaaaaaaaaaaaaaaaaaaaaaa");
    const u = awbShipmentUpdate("hawb", initial, { ...initial, shipperId: "bbbbbbbbbbbbbbbbbbbbbbbb", consigneeId: "cccccccccccccccccccccccc", shipperCode: "NEW1" });
    expect(u.columns).toEqual({ shipperId: "bbbbbbbbbbbbbbbbbbbbbbbb", consigneeId: "cccccccccccccccccccccccc" });
    expect(u.saved).toEqual(["Shipper (client)", "Consignee (client)"]);
  });

  it("clears a removed client and ignores an id that isn't an ObjectId", () => {
    expect(awbShipmentUpdate("hawb", initial, { ...initial, shipperId: "" }).columns).toEqual({ shipperId: null });
    expect(awbShipmentUpdate("hawb", initial, { ...initial, consigneeId: "x" }).saved).toEqual([]);
  });
});

describe("normalizeAwbForm", () => {
  it("trims values and drops empty cargo rows", () => {
    const d = buildHawbData(shipment, "Ayush", codes, now);
    const n = normalizeAwbForm({ ...d, issuedBy: " finnair ", lines: [...d.lines, { ...d.lines[0], pieces: " ", length: "", width: "", height: "", grossKg: "", total: "", commodity: "" }] });
    expect(n.issuedBy).toBe("FINNAIR");
    expect(n.lines).toHaveLength(2);
  });
});

describe("hawb template", () => {
  it("prints every row and the edited boxes", () => {
    const d = buildHawbData(shipment, "Ayush", codes, now);
    const html = hawb({ ...d, flightDate: "AI 122/22", handling: "KEEP DRY", wtVal: "P", lines: d.lines.map((l) => ({ ...l, grossKg: "400" })) }, "mawb");
    expect(html).toContain("Master AWB#");
    expect(html).toContain("1 @ 48x40x56 IN");
    expect(html).toContain("2 @ 48x40x32 IN");
    expect(html).toContain("AI 122/22");
    expect(html).toContain("KEEP DRY");
    expect(html).toContain('class="sel">P');
    expect(html.match(/PUMP PARTS/g)).toHaveLength(3);
  });

  it("formats the master AWB with the departure airport", () => {
    expect(formatMasterAwb("098 – 3210 5640", "ATL")).toBe("098 ATL 32105640");
    expect(formatMasterAwb("FX 1234", "ORD")).toBe("FX 1234");
  });
});
