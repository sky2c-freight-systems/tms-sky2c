export const LOW_VALUE_LIMIT_USD = 2500;
export const LOW_VALUE_EXEMPTION = "NOEEI 30.37(a)";
export const ALWAYS_FILE_COUNTRIES: Record<string, string> = { CU: "Cuba", IR: "Iran", KP: "North Korea", SY: "Syria" };
const ROUGH_DIAMONDS = ["710210", "710221", "710231"];
const NO_LICENCE = "C33";

export interface RequirementGroup {
  scheduleB: string;
  origin: string;
  lines: number[];
  valueUsd: number;
  overLimit: boolean;
}

export interface FilingRequirement {
  decided: boolean;
  required: boolean;
  exemption: string | null;
  totalValueUsd: number;
  groups: RequirementGroup[];
  reasons: string[];
  undecidedReason: string | null;
}

function lineValue(fields: Record<string, string>, code: string): string {
  return (fields[code] ?? "").trim().toUpperCase();
}

export function filingRequirement(fields: Record<string, string>, lineCount: number): FilingRequirement {
  const reasons: string[] = [];
  const byKey = new Map<string, RequirementGroup>();
  let total = 0;
  let missingValue = 0;
  const destination = lineValue(fields, "COD");
  if (ALWAYS_FILE_COUNTRIES[destination]) reasons.push(`Destination ${ALWAYS_FILE_COUNTRIES[destination]} always needs a filing`);

  for (let x = 1; x <= lineCount; x++) {
    const raw = lineValue(fields, `IT${x}_2`);
    const value = /^\d+$/.test(raw) ? Number(raw) : 0;
    if (value <= 0) missingValue += 1;
    total += value;
    const scheduleB = lineValue(fields, `IT${x}_13`).replace(/[.\s-]/g, "");
    const origin = lineValue(fields, `IT${x}_21`) || "D";
    const licence = lineValue(fields, `IT${x}_8`);
    if (licence && licence !== NO_LICENCE) reasons.push(`Line ${x}: licence type ${licence}`);
    if (lineValue(fields, `IT${x}_15`) === "Y") reasons.push(`Line ${x}: used vehicle`);
    if ([1, 2, 3, 4, 5, 6, 7].some((n) => lineValue(fields, `ODTC${x}_${n}`))) reasons.push(`Line ${x}: ITAR (DDTC) details`);
    if (ROUGH_DIAMONDS.some((p) => scheduleB.startsWith(p))) reasons.push(`Line ${x}: rough diamonds (Schedule B ${scheduleB})`);
    const key = `${scheduleB}|${origin}`;
    const group = byKey.get(key) ?? { scheduleB, origin, lines: [], valueUsd: 0, overLimit: false };
    group.lines.push(x);
    group.valueUsd += value;
    byKey.set(key, group);
  }

  const groups = [...byKey.values()].map((g) => ({ ...g, overLimit: g.valueUsd > LOW_VALUE_LIMIT_USD }));
  for (const g of groups) {
    if (g.overLimit) reasons.push(`${g.scheduleB ? `Schedule B ${g.scheduleB}` : "Lines without a Schedule B number"} (${g.origin === "F" ? "foreign" : "domestic"}): $${g.valueUsd.toLocaleString("en-US")} is over $2,500`);
  }

  const base = { totalValueUsd: total, groups, reasons };
  if (reasons.length > 0) return { ...base, decided: true, required: true, exemption: null, undecidedReason: null };
  if (lineCount === 0) return { ...base, decided: false, required: true, exemption: null, undecidedReason: "No goods lines yet" };
  if (missingValue > 0) {
    return { ...base, decided: false, required: true, exemption: null, undecidedReason: `Value of goods missing on ${missingValue} line${missingValue === 1 ? "" : "s"}` };
  }
  return { ...base, decided: true, required: false, exemption: LOW_VALUE_EXEMPTION, undecidedReason: null };
}

export function requirementSummary(r: FilingRequirement): string {
  if (!r.decided) return r.undecidedReason ?? "Not decided";
  if (r.required) return r.reasons.join("; ");
  return `No AES filing needed: no Schedule B number is over $2,500 (15 CFR 30.37(a)). Put ${LOW_VALUE_EXEMPTION} on the AWB or BOL.`;
}
