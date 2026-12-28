import { describe, expect, it } from "vitest";
import { filingRequirement, requirementSummary } from "@/lib/aes/filingRequirement";

function lines(...items: Array<{ value?: string; sb?: string; origin?: string; licence?: string; vehicle?: string; itar?: string }>) {
  const f: Record<string, string> = { COD: "CN" };
  items.forEach((it, i) => {
    const x = i + 1;
    f[`isLine${x}`] = "Y";
    if (it.value !== undefined) f[`IT${x}_2`] = it.value;
    if (it.sb) f[`IT${x}_13`] = it.sb;
    if (it.origin) f[`IT${x}_21`] = it.origin;
    f[`IT${x}_8`] = it.licence ?? "C33";
    if (it.vehicle) f[`IT${x}_15`] = it.vehicle;
    if (it.itar) f[`ODTC${x}_1`] = it.itar;
  });
  return { fields: f, count: items.length };
}

describe("$2,500 rule", () => {
  it("treats exactly $2,500 as exempt", () => {
    const { fields, count } = lines({ value: "2500", sb: "8413919520" });
    const r = filingRequirement(fields, count);
    expect(r).toMatchObject({ decided: true, required: false, exemption: "NOEEI 30.37(a)", totalValueUsd: 2500 });
    expect(requirementSummary(r)).toMatch(/NOEEI 30.37\(a\)/);
  });

  it("needs a filing over $2,500", () => {
    const { fields, count } = lines({ value: "2501", sb: "8413919520" });
    expect(filingRequirement(fields, count)).toMatchObject({ decided: true, required: true, exemption: null });
  });

  it("looks at each Schedule B number, not the total", () => {
    const { fields, count } = lines({ value: "2000", sb: "8413919520" }, { value: "2000", sb: "8481804090" });
    expect(filingRequirement(fields, count)).toMatchObject({ decided: true, required: false, totalValueUsd: 4000 });
  });

  it("adds up lines under the same Schedule B number", () => {
    const { fields, count } = lines({ value: "1500", sb: "8413919520" }, { value: "1500", sb: "8413.91.9520" });
    const r = filingRequirement(fields, count);
    expect(r.required).toBe(true);
    expect(r.groups).toHaveLength(1);
  });

  it("counts domestic and foreign goods apart", () => {
    const { fields, count } = lines({ value: "2000", sb: "8413919520", origin: "D" }, { value: "2000", sb: "8413919520", origin: "F" });
    expect(filingRequirement(fields, count)).toMatchObject({ decided: true, required: false });
  });

  it("groups lines without a Schedule B number together", () => {
    const { fields, count } = lines({ value: "1500" }, { value: "1500" });
    expect(filingRequirement(fields, count).required).toBe(true);
  });

  it("always needs a filing for a licence, ITAR, a used vehicle or rough diamonds", () => {
    expect(filingRequirement(...Object.values(lines({ value: "100", licence: "C30" })) as [Record<string, string>, number]).required).toBe(true);
    expect(filingRequirement(...Object.values(lines({ value: "100", itar: "123" })) as [Record<string, string>, number]).required).toBe(true);
    expect(filingRequirement(...Object.values(lines({ value: "100", vehicle: "Y" })) as [Record<string, string>, number]).required).toBe(true);
    expect(filingRequirement(...Object.values(lines({ value: "100", sb: "7102100000" })) as [Record<string, string>, number]).required).toBe(true);
  });

  it("always needs a filing for Cuba, Iran, North Korea and Syria", () => {
    const { fields, count } = lines({ value: "100" });
    expect(filingRequirement({ ...fields, COD: "IR" }, count)).toMatchObject({ decided: true, required: true });
  });

  it("doesn't decide while a value is missing or there are no lines", () => {
    const { fields, count } = lines({ value: "100" }, {});
    expect(filingRequirement(fields, count)).toMatchObject({ decided: false, required: true });
    expect(filingRequirement({}, 0)).toMatchObject({ decided: false, required: true });
  });
});
