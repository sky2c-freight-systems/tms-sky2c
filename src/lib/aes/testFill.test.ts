import { describe, expect, it } from "vitest";
import { testFillFields, TEST_SCHEDULE_B } from "@/lib/aes/testFill";
import type { AesMappingResult } from "@/lib/aes/weblinkFields";

function mapping(fields: Record<string, string>, lineCount: number): AesMappingResult {
  return { srn: fields.SRN ?? "101063720", fields, rows: [], advisories: [], lineCount, counts: { mapped: 0, derived: 0, missing: 0, "not-in-tms": 0, warning: 0 } };
}

const TODAY = new Date(Date.UTC(2026, 11, 12));

describe("testFillFields", () => {
  it("fills every empty required field for a truck filing and keeps what TMS sent", () => {
    const base = { SRN: "101063720", MOT: "30", COD: "HK", EDA: "12/20/26", AD1_3: "YCH GLOBAL LTD", isLine1: "Y", IT1_12: "GARMENTS", IT1_7: "250", IT1_1: "OS", IT1_21: "D", IT1_8: "C33", IT1_4: "3" };
    const { fields, filled } = testFillFields(mapping(base, 1), TODAY);
    expect(fields).toMatchObject({
      SRN: "101063720", MOT: "30", COD: "HK", EDA: "12/20/26", AD1_3: "YCH GLOBAL LTD", IT1_12: "GARMENTS", IT1_7: "250",
      POE: "0901", ST: "NY", SCAC: "TSTC", VN: "TEST CARRIER", AD0_2: "123456789", AD0_3: "E", AD1_12: "HK",
      IT1_2: "3000", IT1_13: TEST_SCHEDULE_B, IT1_3: "KG", IT1_4: "250",
    });
    const codes = filled.map((f) => f.code);
    expect(codes).not.toContain("SRN");
    expect(codes).not.toContain("EDA");
    expect(codes).not.toContain("AD1_3");
    expect(codes).toContain("IT1_13");
  });

  it("uses airport defaults for air and builds a goods line when there is none", () => {
    const { fields } = testFillFields(mapping({ SRN: "101063575", MOT: "40" }, 0), TODAY);
    expect(fields).toMatchObject({ POE: "2720", ST: "CA", SCAC: "AA", VN: "AMERICAN AIRLINES", COD: "CN", AD1_12: "CN", EDA: "12/15/26" });
    expect(fields).toMatchObject({ isLine1: "Y", IT1_12: "PARTS OF PUMPS", IT1_2: "3000", IT1_7: "100", IT1_13: TEST_SCHEDULE_B, IT1_3: "KG", IT1_4: "100", EP1_1: "N", AMS1_1: "N" });
  });

  it("moves a past export date to three days from today", () => {
    const { fields, filled } = testFillFields(mapping({ SRN: "1", MOT: "40", EDA: "10/23/26" }, 1), TODAY);
    expect(fields.EDA).toBe("12/15/26");
    expect(filled.find((f) => f.code === "EDA")?.label).toMatch(/past/);
    expect(testFillFields(mapping({ SRN: "1", MOT: "40", EDA: "12/20/26" }, 1), TODAY).fields.EDA).toBe("12/20/26");
  });

  it("changes nothing when TMS already has every field", () => {
    const full = testFillFields(mapping({ SRN: "1", MOT: "10", EDA: "12/20/26" }, 1), TODAY).fields;
    const again = testFillFields(mapping(full, 1), TODAY);
    expect(again.filled).toEqual([]);
    expect(again.fields).toEqual(full);
  });
});
