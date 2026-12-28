import { describe, expect, it } from "vitest";
import type { DomesticWarehouseShipment } from "@prisma/client";
import { buildHawbData, normalizeAwbForm, type AwbLine } from "./hawbData";
import { hawb } from "./templates/hawb";

const PUMP = /PUMP PARTS/g;

const shipment = {
  fileNumber: "101064897",
  origin: "ATL",
  destination: "DEL",
  palletsDimensions: "1@48x40x56\n2@48x40x32",
  grossWeight: 1978,
  chargeableWeight: 1978,
  cargoDescription: "PUMP PARTS",
  cargoHsCodes: ["8413.91", "8413.91"],
  zohoFields: {},
} as unknown as DomesticWarehouseShipment;

const codes = { shipperCode: "", consigneeCode: "" };

describe("AWB HS codes", () => {
  it("takes each line's HS code from the shipment", () => {
    const d = buildHawbData(shipment, "Ayush", codes, new Date(2026, 11, 21));
    expect(d.lines.map((l) => l.hsCode)).toEqual(["8413.91", "8413.91"]);
  });

  it("prints the HS code once under the commodity", () => {
    const d = buildHawbData(shipment, "Ayush", codes, new Date(2026, 11, 21));
    const html = hawb(d);
    expect(html.match(/HS CODE: 8413\.91/g)?.length).toBe(html.match(PUMP)?.length);
  });

  it("accepts saved lines from before HS codes existed", () => {
    const d = buildHawbData({ ...shipment, cargoHsCodes: [] } as DomesticWarehouseShipment, "Ayush", codes, new Date(2026, 11, 21));
    const old = d.lines.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => k !== "hsCode"))) as unknown as AwbLine[];
    const out = normalizeAwbForm({ ...d, lines: old });
    expect(out.lines[0].hsCode).toBe("");
  });
});
