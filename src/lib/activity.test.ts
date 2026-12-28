import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/session", () => ({ getCurrentUser: async () => null }));

import { diffChanges } from "@/lib/activity";
import { activityWhere, parseActivityFilters } from "@/lib/activityQuery";

describe("diffChanges", () => {
  it("lists only changed fields and skips internal ones", () => {
    const out = diffChanges({ name: "A", city: "X", updatedAt: new Date(1) }, { name: "B", city: "X", updatedAt: new Date(2) });
    expect(out).toEqual([{ field: "name", from: "A", to: "B" }]);
  });

  it("shows cents fields as dollars", () => {
    const out = diffChanges({ totalChargesCents: 1000 }, { totalChargesCents: 2550 });
    expect(out).toHaveLength(1);
    expect(out[0].field).not.toMatch(/Cents$/);
  });

  it("diffs nested objects key by key", () => {
    const out = diffChanges({ zohoFields: { a: 1, b: 2 } }, { zohoFields: { a: 1, b: 3 } });
    expect(out).toEqual([{ field: "zohoFields.b", from: 2, to: 3 }]);
  });

  it("ignores undefined and extra skipped fields", () => {
    expect(diffChanges({ a: 1 }, { a: undefined, updatedBy: "x" }, ["updatedBy"])).toEqual([]);
  });
});

describe("activity filters", () => {
  it("drops bad dates and ids and caps the page size", () => {
    const f = parseActivityFilters(new URLSearchParams("from=2026-13&recordId=zz&pageSize=999"));
    expect(f.from).toBeUndefined();
    expect(f.recordId).toBeUndefined();
    expect(f.pageSize).toBe(200);
  });

  it("escapes regex in search text", () => {
    const where = activityWhere(parseActivityFilters(new URLSearchParams("q=a.b(")));
    expect(JSON.stringify(where)).toContain("a\\\\.b\\\\(");
  });

  it("matches a record by id or label", () => {
    const where = activityWhere(parseActivityFilters(new URLSearchParams("recordType=shipment&recordLabel=101060000")));
    expect(where).toEqual({ AND: [{ OR: [{ recordType: "shipment", recordLabel: "101060000" }] }] });
  });
});
