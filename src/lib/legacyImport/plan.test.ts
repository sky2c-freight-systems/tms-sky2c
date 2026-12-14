import { describe, expect, it } from "vitest";
import { buildLegacyShipment } from "@/lib/legacyImport/normalize";
import { buildPlan, dedupeShipments, type ClientSnapshot, type ExistingData } from "@/lib/legacyImport/plan";
import { legacyRow, tms } from "@/lib/legacyImport/testRows";
import type { TmsShipmentSnapshot } from "@/lib/legacyImport/match";

const BATCH = "6b0000000000000000000001";

function existing(shipments: TmsShipmentSnapshot[] = [], clients: ClientSnapshot[] = [], taken: [string, string][] = []): ExistingData {
  const byRef = new Map<string, TmsShipmentSnapshot[]>();
  const byLegacyId = new Map<string, TmsShipmentSnapshot>();
  for (const s of shipments) {
    const ref = s.zohoFields.cf_ref_number as string | undefined;
    if (ref) byRef.set(ref, [...(byRef.get(ref) ?? []), s]);
    if (s.legacyShipmentId) byLegacyId.set(s.legacyShipmentId, s);
  }
  return { byRef, byLegacyId, takenFileNumbers: new Map(taken), clients };
}

function client(overrides: Partial<ClientSnapshot>): ClientSnapshot {
  return {
    id: "c0",
    clientId: "FULLC1",
    name: "Full Circle Electronics",
    isActive: true,
    legacyIds: [],
    isShipper: true,
    isConsignee: false,
    isCustomer: false,
    isNotify: false,
    createdAt: new Date(Date.UTC(2026, 9, 1)),
    ...overrides,
  };
}

const row = (overrides = {}, sheetRow = 2) => buildLegacyShipment(legacyRow(overrides), sheetRow, "x.xlsx");

describe("buildPlan", () => {
  it("creates master and house with the house under its master, and a direct file on its own", () => {
    const m = row({ "Ref No.": 101049284, "File Type": "M", "Shipper Name": "SKY 2 C FREIGHT SYSTEMS, INC", "Shipper ID": "10" });
    const h = row({ "Ref No.": "101049284-01", "File Type": "H" });
    const d = row({ "Ref No.": 101049290 });
    const plan = buildPlan([h, m, d], existing(), BATCH);
    expect(plan.creates.map((c) => c.data.fileNumber)).toEqual(["101049284", "101049290", "101049284-01"]);
    const master = plan.creates.find((c) => c.data.fileNumber === "101049284")!;
    const house = plan.creates.find((c) => c.data.fileNumber === "101049284-01")!;
    expect(house.data.parentId).toBe(master.id);
    expect(master.data).toMatchObject({ status: "CLOSED", domesticType: "OTHER", zohoLayoutName: "Via Warehouse", importBatchId: BATCH, legacyFileType: "M" });
    expect(master.data.createdAt).toEqual(new Date(Date.UTC(2026, 0, 5)));
    expect(master.data).not.toHaveProperty("parentId");
    expect(plan.rows.map((r) => r.action)).toEqual(["create", "create", "create"]);
  });

  it("places a house file without a house number under the master named in NVOCC Ref.", () => {
    const m = row({ "Ref No.": 101046304, "File Type": "M" });
    const h = row({ "Ref No.": 101046487, "File Type": "H", "NVOCC Ref.": "101046304-02" });
    const plan = buildPlan([m, h], existing(), BATCH);
    const house = plan.creates.find((c) => c.data.fileNumber === "101046487")!;
    expect(house.parentId).toBe(plan.creates.find((c) => c.data.fileNumber === "101046304")!.id);
  });

  it("links a TMS shipment with the same Ref Number and AWB, fills its empty fields and puts the house under it", () => {
    const t = tms();
    const m = row({ "Ref No.": 101049284, "File Type": "M", "Shipper Name": "SKY 2 C FREIGHT SYSTEMS, INC", "Shipper ID": "10" });
    const h = row({ "Ref No.": "101049284-01", "File Type": "H" });
    const plan = buildPlan([m, h], existing([t]), BATCH);
    expect(plan.rows.find((r) => r.ref === "101049284")?.action).toBe("link");
    expect(plan.updates).toHaveLength(1);
    const u = plan.updates[0];
    expect(u.id).toBe(t.id);
    expect(u.setLegacy).toBe(true);
    expect(u.addCargo).not.toBeNull();
    expect(u.data).not.toHaveProperty("accountId");
    const shipperId = u.data.shipperId as string;
    expect(plan.newClients.find((c) => c.id === shipperId)?.name).toBe("FULL CIRCLE ELECTRONICS");
    const house = plan.creates.find((c) => c.data.fileNumber === "101049284-01")!;
    expect(house.parentId).toBe(t.id);
    expect(plan.creates.find((c) => c.data.fileNumber === "101049284")).toBeUndefined();
  });

  it("imports on its own when the Ref Number points at a different shipment", () => {
    const t = tms({ origin: "DFW", zohoFields: { cf_ref_number: "101045260", cf_awb: "932-77762495", cf_etd: "2026-11-24" } });
    const d = row({ "Ref No.": 101045260 });
    const plan = buildPlan([d], existing([t]), BATCH);
    expect(plan.rows[0].action).toBe("create-separate");
    expect(plan.rows[0].notes[0]).toMatch(/TMS 101063036 has the same Ref Number but/);
    expect(plan.updates).toHaveLength(0);
  });

  it("reuses an existing client with the same name and adds the legacy ID and role", () => {
    const c = client({ id: "c9" });
    const d = row({});
    const plan = buildPlan([d], existing([], [c]), BATCH);
    expect(plan.creates[0].data.shipperId).toBe("c9");
    expect(plan.creates[0].data.accountId).toBe("c9");
    expect(plan.clientPatches).toEqual([
      expect.objectContaining({ id: "c9", addLegacyIds: ["FULCIR01"], addFlags: ["isCustomer"] }),
    ]);
    expect(plan.newClients.map((n) => n.name)).toEqual(["FOXWAY CIRCULAR UK LTD"]);
  });

  it("gives two legacy IDs with the same name one new client", () => {
    const a = row({ "Shipper ID": "ABCINC01", "Shipper Name": "ABC INC", "Account ID": "ABCINC01", "Account Name": "ABC INC" });
    const b = row({ "Shipper ID": "ABCINC02", "Shipper Name": "ABC  INC", "Account ID": "ABCINC02", "Account Name": "ABC INC" });
    const plan = buildPlan([a, b], existing(), BATCH);
    const abc = plan.newClients.filter((n) => n.name === "ABC INC");
    expect(abc).toHaveLength(1);
    expect(abc[0].legacyIds).toEqual(["ABCINC01", "ABCINC02"]);
    expect([...abc[0].flags].sort()).toEqual(["isCustomer", "isShipper"]);
  });

  it("re-running fills only what is still empty", () => {
    const d = row({});
    const mine = tms({ id: "s1", fileNumber: d.ref, legacyShipmentId: d.legacyShipmentId, hasCargo: true, zohoFields: { ...d.zohoFields }, accountId: "a", shipperId: "b", consigneeId: "c", origin: "ATL", destination: "LHR", country: "GB", shipAt: d.shipAt, etaAt: d.etaAt, grossWeight: 1128.77, volumetricWeight: 1139.06, chargeableWeight: 1139.79, divisionId: 10, busLine: 10 });
    const plan = buildPlan([d], existing([mine]), BATCH);
    expect(plan.rows[0].action).toBe("unchanged");
    expect(plan.creates).toHaveLength(0);
    expect(plan.updates).toHaveLength(0);
  });

  it("never reuses a file number another TMS shipment already has", () => {
    const d = row({ "Ref No.": 101060001 });
    const plan = buildPlan([d], existing([], [], [["101060001", "101060001"]]), BATCH);
    expect(plan.rows[0].action).toBe("blocked");
    expect(plan.creates).toHaveLength(0);
  });

  it("leaves out ocean files", () => {
    const plan = buildPlan([row({ Module: "OE" })], existing(), BATCH);
    expect(plan.rows[0].action).toBe("excluded");
    expect(plan.creates).toHaveLength(0);
  });
});

describe("several sheets and repeated rows", () => {
  it("skips exact copies, blocks a different file with the same Shipment ID, and keeps the order across sheets", () => {
    const a = buildLegacyShipment(legacyRow({ "Shipment ID": "S1", "Ref No.": "101050001" }), 2, "x.xlsx", "2026", 1);
    const copy = buildLegacyShipment(legacyRow({ "Shipment ID": "S1", "Ref No.": "101050001" }), 9, "x.xlsx", "2026", 2);
    const clash = buildLegacyShipment(legacyRow({ "Shipment ID": "S1", "Ref No.": "101050001", "Shipper Name": "OTHER CO" }), 3, "x.xlsx", "2025", 3);
    const other = buildLegacyShipment(legacyRow({ "Shipment ID": "S2", "Ref No.": "101040002" }), 2, "x.xlsx", "2025", 4);
    const { keep, rows } = dedupeShipments([a, copy, clash, other]);
    expect(keep.map((k) => k.legacyShipmentId)).toEqual(["S1", "S2"]);
    expect(rows.map((r) => [r.sheet, r.sheetRow, r.action])).toEqual([["2026", 9, "duplicate"], ["2025", 3, "blocked"]]);
    expect(rows[0].notes[0]).toMatch(/Exact copy of sheet 2026 row 2/);
    expect(rows[1].notes[0]).toMatch(/different data/);
  });

  it("blocks a second file that uses the same file number and says which row has it", () => {
    const d = buildLegacyShipment(legacyRow({ "Shipment ID": "S1", "Ref No.": "102006320", "File Type": "D" }), 9029, "x.xlsx", "2025", 2);
    const h = buildLegacyShipment(legacyRow({ "Shipment ID": "S2", "Ref No.": "102006320", "File Type": "D" }), 9028, "x.xlsx", "2025", 1);
    const plan = buildPlan([h, d], existing(), BATCH);
    expect(plan.rows.map((r) => r.action)).toEqual(["create", "blocked"]);
    expect(plan.rows[1].notes[0]).toMatch(/also used by sheet 2025 row 9028/);
  });
});
