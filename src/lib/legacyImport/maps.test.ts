import { describe, expect, it } from "vitest";
import { getLayout } from "@/lib/zohoLayouts";
import { CARRIER_NAME_BY_IATA, DESTINATION_BY_NAME, DESTINATION_CODE_FIX, DESTINATION_COUNTRY, ORIGIN_BY_NAME } from "@/lib/legacyImport/maps";
import { IMPORT_LAYOUT_NAME } from "@/lib/legacyImport/normalize";

describe("legacy import lookup tables", () => {
  it("uses a layout that exists and carrier names from its Carrier-Name list", () => {
    const layout = getLayout(IMPORT_LAYOUT_NAME);
    expect(layout).toBeDefined();
    const field = layout!.sections.flatMap((s) => s.fields).find((f) => f.apiName === "cf_carrier_picklist");
    const options = new Set((field as { options?: string[] }).options ?? []);
    for (const name of Object.values(CARRIER_NAME_BY_IATA)) expect(options.has(name), name).toBe(true);
  });

  it("maps every origin to a 3-letter code and every destination fix to a known country", () => {
    for (const info of Object.values(ORIGIN_BY_NAME)) expect(info.code).toMatch(/^[A-Z]{3}$/);
    for (const fix of Object.values(DESTINATION_CODE_FIX)) expect(DESTINATION_COUNTRY[fix.code]).toMatch(/^[A-Z]{2}$/);
    for (const code of Object.values(DESTINATION_BY_NAME)) expect(DESTINATION_COUNTRY[code]).toMatch(/^[A-Z]{2}$/);
  });
});
