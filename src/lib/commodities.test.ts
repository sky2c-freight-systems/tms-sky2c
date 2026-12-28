import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { commodityKey, commodityNameFromText, hsCodeFromText, planCommodityBackfill } from "@/lib/commodities";

describe("commodity backfill", () => {
  it("merges case and spacing variants and keeps the most used spelling", () => {
    const plan = planCommodityBackfill(
      [
        { text: "laptops", count: 3 },
        { text: "LAPTOPS ", count: 10 },
        { text: "Pump  parts", count: 2 },
        { text: "   ", count: 5 },
      ],
      new Set(),
    );
    expect(plan.distinct).toBe(2);
    expect(plan.shipmentsWithCommodity).toBe(15);
    expect(plan.toCreate[0]).toMatchObject({ name: "LAPTOPS", shipments: 13 });
    expect(plan.toCreate[1].name).toBe("Pump parts");
  });

  it("skips commodities already in the list", () => {
    const plan = planCommodityBackfill([{ text: "Paper", count: 4 }], new Set([commodityKey("PAPER")]));
    expect(plan.toCreate).toEqual([]);
    expect(plan.alreadyInList).toBe(1);
  });

  it("reads the HS code from the text", () => {
    expect(hsCodeFromText("LAPTOPS ... OVERPACK USED.HS CODE:8471.30.0100")).toBe("8471.30.0100");
    expect(hsCodeFromText("USED HSN CODE - 8471.30.0100")).toBe("8471.30.0100");
    expect(hsCodeFromText("HS Fiber")).toBeNull();
    expect(hsCodeFromText("PHS-WAAUA, Tungsten Metal Powder")).toBeNull();
  });

  it("keeps names on one line", () => {
    expect(commodityNameFromText(" Pump\nparts ")).toBe("Pump parts");
  });
});
