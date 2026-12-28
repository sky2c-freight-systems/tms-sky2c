import { describe, expect, it } from "vitest";
import { buildWeblinkFields, type AesMappingInput, type AesParty } from "@/lib/aes/weblinkFields";
import { fieldAllowed, fieldDef, filingFields, normalizeFieldValue } from "@/lib/aes/filingCatalog";

const party = (o: Partial<AesParty>): AesParty => ({
  clientId: "X1", name: "", street: null, addressLine1: null, addressLine2: null, city: null, state: null,
  zipCode: null, country: null, telephone: null, contact: null, contactLastName: null, ...o,
});

const input: AesMappingInput = {
  shipment: {
    fileNumber: "101064657", domesticType: "TRUCK", zohoLayoutName: null, serviceType: null, bolNumber: "BOL7700126", proNumber: "PRO7700126",
    country: "China", destination: "Shanghai, China", placeOfReceipt: "San Leandro, CA", origin: "Oakland, CA", placeOfDelivery: null,
    shipAt: new Date("2026-12-21T17:00:00Z"), preferredPickupAt: null, pickupScheduleAt: null, etaAt: null, cargoDescription: "Industrial pump parts",
    grossWeightLbs: 2200, carrierPicklist: null, zohoAwb: null, consigneeDetails: null, palletsDimensions: "4 @ 48x40x50",
  },
  shipper: null,
  account: party({ clientId: "A1", name: "AES TEST EXPORTER INC", street: "2200 Alvarado St", city: "San Leandro", state: "CA", zipCode: "94577", country: "US", telephone: "5105550142", contact: "Maria", contactLastName: "Lopez", idNumber: "123456789", idType: "E" }),
  consignee: party({ clientId: "B1", name: "AES TEST CONSIGNEE CO LTD", street: "1088 Pudong Avenue", addressLine2: "Building 3, Floor 12", city: "Shanghai", country: "China", zipCode: "200120", telephone: "862155550100", contact: "Wei", contactLastName: "Zhang" }),
  shipTo: null,
  carrier: party({ clientId: "T1", name: "Bay Trucking" }),
  forwarder: party({ clientId: "", name: "SKY 2 C FREIGHT SYSTEMS INC", street: "1500 ATLANTIC ST", city: "UNION CITY", state: "CA", zipCode: "94587", country: "US", telephone: "5107433300" }),
  filerId: "943355318",
  containers: [{ containerNumber: "MSKU1234567", seal1: "S1", items: [{ description: "Industrial pump parts", numberOfPieces: 4, pieceType: null, grossWeightLbs: 2200, grossWeightKgs: 997.9, declaredValueCents: 450000, isVehicle: false, vehicleMake: null, vehicleModel: null, vehicleTitle: null, vehicleState: null }] }],
  portOfExportCode: "2811",
  portOfUnladingCode: "57035",
  pickupLocation: { name: "San Leandro, CA", code: null, state: "CA", country: "US", matched: false },
  originPort: { name: "Oakland, CA", code: "2811", state: "CA", country: "US", matched: true },
  destinationPort: { name: "Shanghai, China", code: "57035", state: null, country: "China", matched: true },
  responseEmail: "ops@sky2c.com",
  successUrl: "https://tms/s",
  failureUrl: "https://tms/f",
  today: new Date("2026-12-17T00:00:00Z"),
};

const SYSTEM = /^(wl_success_url|wl_nosed_url|FAC|isLine\d+)$/;

describe("field catalogue", () => {
  it("has an entry for every code the mapping sends", () => {
    const m = buildWeblinkFields(input);
    const missing = Object.keys(m.fields).filter((c) => !SYSTEM.test(c) && !fieldDef(c));
    expect(missing).toEqual([]);
  });

  it("accepts every value TMS fills in, unchanged", () => {
    const m = buildWeblinkFields(input);
    const changed = Object.entries(m.fields)
      .filter(([c]) => fieldDef(c)?.editable)
      .map(([c, v]) => [c, v, normalizeFieldValue(c, v)] as const)
      .filter(([, v, r]) => r.error || r.value !== v);
    expect(changed).toEqual([]);
  });

  it("covers the four tabs, lines and containers", () => {
    const defs = filingFields(2, 1);
    expect(new Set(defs.map((d) => d.tab))).toEqual(new Set(["shipment", "parties", "commodities", "transportation"]));
    expect(defs.some((d) => d.code === "IT2_13")).toBe(true);
    expect(defs.some((d) => d.code === "IT3_13")).toBe(false);
    expect(defs.some((d) => d.code === "EQ1")).toBe(true);
  });

  it("keeps the reference number and Sky2C's own details read-only", () => {
    expect(fieldAllowed("SRN", 1, 0)).toBe(false);
    expect(fieldAllowed("AD3_4", 1, 0)).toBe(false);
    expect(fieldAllowed("POE", 1, 0)).toBe(true);
    expect(fieldAllowed("IT2_13", 1, 0)).toBe(false);
    expect(fieldAllowed("EQ1", 1, 0)).toBe(false);
    expect(fieldAllowed("wl_success_url", 1, 0)).toBe(false);
  });

  it("checks values the way AESDirect does", () => {
    expect(normalizeFieldValue("IT1_13", "8413.91.9520")).toEqual({ value: "8413919520", error: null });
    expect(normalizeFieldValue("IT1_13", "84139195").error).toMatch(/10 digits/);
    expect(normalizeFieldValue("POE", "28110").error).toMatch(/4 digits/);
    expect(normalizeFieldValue("ORIG_ITN", "x20261124279549")).toEqual({ value: "X20261124279549", error: null });
    expect(normalizeFieldValue("ORIG_ITN", "X123").error).toMatch(/14 digits/);
    expect(normalizeFieldValue("COD", "China")).toEqual({ value: "CN", error: null });
    expect(normalizeFieldValue("ST", "California")).toEqual({ value: "CA", error: null });
    expect(normalizeFieldValue("EDA", "2026-12-22")).toEqual({ value: "12/22/26", error: null });
    expect(normalizeFieldValue("EDA", "02/30/27").error).toMatch(/doesn't exist/);
    expect(normalizeFieldValue("RT", "maybe").error).toBeTruthy();
    expect(normalizeFieldValue("SCAC", "cosu")).toEqual({ value: "COSU", error: null });
    expect(normalizeFieldValue("EMAIL", "a@b.com, c@d.org")).toEqual({ value: "a@b.com,c@d.org", error: null });
    expect(normalizeFieldValue("POE", "")).toEqual({ value: "", error: null });
    expect(normalizeFieldValue("NOPE", "1").error).toBeTruthy();
  });
});
