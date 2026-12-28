import { describe, expect, it } from "vitest";
import { buildImportPlan, type ExistingClient, type ImportRow } from "@/lib/clientExcel/plan";
import { columnForHeader, parseFlag } from "@/lib/clientExcel/columns";
import { buildClientWorkbook, readClientSheet } from "@/lib/clientExcel/xlsx";

function client(over: Partial<ExistingClient>): ExistingClient {
  return {
    id: "id1",
    clientId: "Acme1",
    legacyIds: [],
    printableAddress: null,
    name: "Acme Corp",
    street: null,
    addressLine2: null,
    city: null,
    state: null,
    zipCode: null,
    country: null,
    telephone: null,
    fax: null,
    emailAddress: null,
    contact: null,
    contactLastName: null,
    accountingEmailAddress: null,
    exporterIdNumber: null,
    scacCode: null,
    isSoldTo: false,
    isShipTo: false,
    isNonUS: false,
    isShipper: false,
    isConsignee: false,
    isCarrier: false,
    isNotify: false,
    isCustomer: false,
    isVendor: false,
    isActive: true,
    ...over,
  };
}

const row = (rowNumber: number, values: ImportRow["values"]): ImportRow => ({ rowNumber, values });

describe("columns", () => {
  it("maps the Descartes headers", () => {
    expect(columnForHeader("Descartes ID")).toBe("descartesId");
    expect(columnForHeader("Street / Address Line 1")).toBe("street");
    expect(columnForHeader("Account (Customer) (Y/N)")).toBe("isCustomer");
    expect(columnForHeader("Notify Party (Y/N)")).toBe("isNotify");
    expect(columnForHeader("Non-US (Y/N)")).toBe("isNonUS");
    expect(columnForHeader("Zip Code")).toBe("zipCode");
    expect(columnForHeader("Something else")).toBeNull();
  });

  it("reads Y/N cells", () => {
    expect(parseFlag("Y")).toBe(true);
    expect(parseFlag(" yes ")).toBe(true);
    expect(parseFlag("N")).toBe(false);
    expect(parseFlag("")).toBeNull();
    expect(parseFlag("maybe")).toBe("invalid");
  });
});

describe("buildImportPlan", () => {
  it("creates a new client with flags and the Descartes ID", () => {
    const plan = buildImportPlan([row(2, { descartesId: "D100", name: "New Co", city: "Oakland", isShipper: "Y", isActive: "Y" })], [], "fill");
    expect(plan.counts.create).toBe(1);
    expect(plan.creates[0].data).toMatchObject({ name: "New Co", city: "Oakland", isShipper: true, isConsignee: false, isActive: true, legacyIds: ["descartes:D100"] });
    expect(plan.creates[0].data.printableAddress).toBe("New Co\nOakland");
  });

  it("matches by name case-insensitively and fills only empty fields", () => {
    const existing = [client({ city: "Union City", isShipper: true })];
    const plan = buildImportPlan([row(2, { name: "ACME  corp", city: "Dallas", telephone: "555", isShipper: "N", isCustomer: "Y" })], existing, "fill");
    expect(plan.rows[0]).toMatchObject({ action: "update", matchedBy: "Name", clientId: "Acme1" });
    expect(plan.updates[0].data).toEqual({ telephone: "555", isCustomer: true });
  });

  it("replace mode overwrites values and flags but never clears with empty cells", () => {
    const existing = [client({ city: "Union City", telephone: "111", isShipper: true })];
    const plan = buildImportPlan([row(2, { name: "Acme Corp", city: "Dallas", telephone: "", isShipper: "N", isActive: "N" })], existing, "replace");
    expect(plan.updates[0].data).toMatchObject({ city: "Dallas", isShipper: false, isActive: false });
    expect(plan.updates[0].data).not.toHaveProperty("telephone");
    expect(plan.updates[0].before).toMatchObject({ city: "Union City", isShipper: true, isActive: true });
  });

  it("matches by Descartes ID before name, and by TMS Client ID first", () => {
    const existing = [client({ id: "a", clientId: "Acme1", legacyIds: ["descartes:D1"] }), client({ id: "b", clientId: "Acme2", name: "Other" })];
    const plan = buildImportPlan(
      [row(2, { descartesId: "d1", name: "Renamed" }), row(3, { clientId: "acme2", name: "Other" })],
      existing,
      "fill",
    );
    expect(plan.rows[0]).toMatchObject({ matchedBy: "Descartes ID", clientId: "Acme1", action: "unchanged" });
    expect(plan.rows[1]).toMatchObject({ matchedBy: "TMS Client ID", clientId: "Acme2" });
  });

  it("does not merge a name match that already has a different Descartes ID", () => {
    const existing = [client({ legacyIds: ["descartes:D1"] })];
    const plan = buildImportPlan([row(2, { descartesId: "D2", name: "Acme Corp" })], existing, "fill");
    expect(plan.rows[0].action).toBe("create");
  });

  it("links the first same-name Descartes row and creates the others", () => {
    const plan = buildImportPlan([row(2, { descartesId: "D1", name: "Acme Corp" }), row(3, { descartesId: "D2", name: "ACME CORP" })], [client({})], "fill");
    expect(plan.rows.map((r) => r.action)).toEqual(["update", "create"]);
    expect(plan.creates[0].data.legacyIds).toEqual(["descartes:D2"]);
  });

  it("adds the Descartes ID to a client matched by name", () => {
    const plan = buildImportPlan([row(2, { descartesId: "D9", name: "Acme Corp" })], [client({})], "fill");
    expect(plan.updates[0].data.legacyIds).toEqual(["descartes:D9"]);
    expect(plan.rows[0].changed).toEqual(["Descartes ID"]);
  });

  it("flags errors: no name, unknown TMS ID, repeats in the file", () => {
    const plan = buildImportPlan(
      [
        row(2, { city: "X" }),
        row(3, { clientId: "Nope1", name: "A" }),
        row(4, { descartesId: "D1", name: "B" }),
        row(5, { descartesId: "D1", name: "C" }),
        row(6, { name: "Same" }),
        row(7, { name: "same" }),
        row(8, { name: "Acme Corp", city: "A" }),
        row(9, { name: "Acme Corp", city: "B" }),
      ],
      [client({})],
      "fill",
    );
    const errs = Object.fromEntries(plan.rows.map((r) => [r.rowNumber, r.errors[0] ?? r.action]));
    expect(errs[2]).toBe("Name is empty");
    expect(errs[3]).toMatch(/not found/);
    expect(errs[4]).toBe("create");
    expect(errs[5]).toMatch(/already on row 4/);
    expect(errs[6]).toBe("create");
    expect(errs[7]).toMatch(/Same name as row 6/);
    expect(errs[8]).toBe("update");
    expect(errs[9]).toMatch(/Same client as row 8/);
    expect(plan.counts).toEqual({ create: 2, update: 1, unchanged: 0, error: 5 });
  });

  it("pads a US ZIP that Excel stored as a number", () => {
    const plan = buildImportPlan([row(2, { name: "Z", zipCode: 2134 }), row(3, { name: "Y", zipCode: 2134, country: "India" })], [], "fill");
    expect(plan.creates[0].data.zipCode).toBe("02134");
    expect(plan.creates[1].data.zipCode).toBe("2134");
  });

  it("warns about bad Y/N values and emails without blocking the row", () => {
    const plan = buildImportPlan([row(2, { name: "W", isShipper: "maybe", emailAddress: "not-an-email" })], [], "fill");
    expect(plan.rows[0].action).toBe("create");
    expect(plan.rows[0].warnings).toHaveLength(2);
  });
});

describe("Excel round trip", () => {
  it("exports and reads back the same columns", async () => {
    const buf = await buildClientWorkbook([
      { clientId: "Acme1", legacyIds: ["descartes:D1"], name: "Acme Corp", city: "Oakland", zipCode: "94607", isShipper: true, isActive: true },
    ]);
    const sheet = await readClientSheet(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, "clients.xlsx");
    expect(sheet.unknownColumns).toEqual([]);
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.rows[0].values).toMatchObject({ clientId: "Acme1", descartesId: "D1", name: "Acme Corp", zipCode: "94607", isShipper: "Y", isConsignee: "N" });
    const plan = buildImportPlan(sheet.rows, [client({ legacyIds: ["descartes:D1"], city: "Oakland", zipCode: "94607", isShipper: true })], "replace", sheet.headers);
    expect(plan.rows[0].action).toBe("unchanged");
  });

  it("reads a CSV with the Descartes headers", async () => {
    const csv = "Descartes ID,Name,City,Zip Code,Shipper (Y/N),Active (Y/N)\nD5,Beta LLC,Dallas,02134,Y,Y\n";
    const data = new TextEncoder().encode(csv).buffer as ArrayBuffer;
    const sheet = await readClientSheet(data, "c.csv");
    expect(sheet.rows[0].values).toMatchObject({ descartesId: "D5", name: "Beta LLC", city: "Dallas", zipCode: "02134", isShipper: "Y" });
  });
});

describe("suffixSeeds", () => {
  it("finds the highest number per code prefix", async () => {
    const { suffixSeeds } = await import("@/lib/clientExcel/db");
    const seeds = suffixSeeds(["Imaan1", "Imaan12", "Imaan3", "AB12x", "Air1", "Air10"]);
    expect(seeds.get("Imaan")).toBe(12);
    expect(seeds.get("Air")).toBe(10);
    expect(seeds.get("AB12x")).toBeUndefined();
  });
});

describe("column mapping", () => {
  const csv = "Code,Company Name,Phone No,Remarks,SCAC\nD7,Gamma Inc,555-1,hello,abcd\n";
  const data = () => new TextEncoder().encode(csv).buffer as ArrayBuffer;

  it("maps columns automatically and lists the rest", async () => {
    const sheet = await readClientSheet(data(), "m.csv");
    expect(sheet.columns.map((c) => [c.header, c.auto])).toEqual([
      ["Code", null],
      ["Company Name", "name"],
      ["Phone No", "telephone"],
      ["Remarks", null],
      ["SCAC", "scacCode"],
    ]);
    expect(sheet.columns[1].samples).toEqual(["Gamma Inc"]);
    const plan = buildImportPlan(sheet.rows, [], "fill", sheet.headers);
    expect(plan.creates[0].data).toMatchObject({ name: "Gamma Inc", telephone: "555-1", scacCode: "ABCD" });
  });

  it("uses the mapping the user chose", async () => {
    const sheet = await readClientSheet(data(), "m.csv", { "1": "descartesId", "2": "name", "3": "", "4": "contact", "5": "" });
    expect(sheet.rows[0].values).toEqual({ descartesId: "D7", name: "Gamma Inc", contact: "hello" });
  });

  it("refuses two columns on one field", async () => {
    await expect(readClientSheet(data(), "m.csv", { "1": "name", "2": "name" })).rejects.toThrow(/same TMS field/);
  });
});
