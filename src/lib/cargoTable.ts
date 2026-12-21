export type CargoUnit = "lbs" | "kg";

export interface CargoTableRow {
  pieces: number;
  length: number;
  width: number;
  height: number;
  grossWeight: number | null;
  volumetricWeight: number;
  chargeableWeight: number | null;
}

export interface CargoTableTotals {
  pieces: number;
  grossWeight: number | null;
  grossFromRows: boolean;
  volumetricWeight: number;
  chargeableWeight: number | null;
}

export interface CargoTableMismatch {
  field: "grossWeight" | "volumetricWeight" | "chargeableWeight";
  zoho: number;
  table: number;
}

export interface CargoTable {
  unit: CargoUnit;
  unitDetected: boolean;
  rows: CargoTableRow[];
  totals: CargoTableTotals;
  mismatches: CargoTableMismatch[];
  unreadable: boolean;
}

export interface CargoTableInput {
  palletsDimensions: string;
  grossWeight: number | null;
  volumetricWeight: number | null;
  chargeableWeight: number | null;
}

const DIVISOR: Record<CargoUnit, number> = { lbs: 166, kg: 366 };
const LBS_PER_KG = 2.20462262;
const TOLERANCE = 1;
const GROUP = /(\d+)\s*@\s*(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)\s*[x*]\s*(\d+(?:\.\d+)?)/gi;
const WEIGHT = /(\d+(?:\.\d+)?)\s*(lbs?|kgs?)\b(\s*each\b)?/i;

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const cleaned = value.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function detectUnit(cubicInches: number, zohoVolumetric: number | null): { unit: CargoUnit; detected: boolean } {
  if (!zohoVolumetric || zohoVolumetric <= 0 || cubicInches <= 0) return { unit: "lbs", detected: false };
  const offLbs = Math.abs(cubicInches / DIVISOR.lbs - zohoVolumetric);
  const offKg = Math.abs(cubicInches / DIVISOR.kg - zohoVolumetric);
  if (offKg < offLbs && offKg <= TOLERANCE) return { unit: "kg", detected: true };
  if (offLbs <= TOLERANCE) return { unit: "lbs", detected: true };
  return { unit: "lbs", detected: false };
}

function convertWeight(value: number, from: CargoUnit, to: CargoUnit): number {
  if (from === to) return value;
  return from === "kg" ? value * LBS_PER_KG : value / LBS_PER_KG;
}

export function buildCargoTable(input: CargoTableInput): CargoTable {
  const text = input.palletsDimensions ?? "";
  const matches = [...text.matchAll(GROUP)];
  const parsed = matches.map((m, i) => {
    const end = (m.index ?? 0) + m[0].length;
    const nextStart = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    const tail = text.slice(end, nextStart).split(/\r?\n/)[0];
    const w = WEIGHT.exec(tail);
    const pieces = Number(m[1]);
    return {
      pieces,
      length: Number(m[2]),
      width: Number(m[3]),
      height: Number(m[4]),
      cubicInches: pieces * Number(m[2]) * Number(m[3]) * Number(m[4]),
      weight: w ? { value: Number(w[1]) * (w[3] ? pieces : 1), unit: (w[2].toLowerCase().startsWith("kg") ? "kg" : "lbs") as CargoUnit } : null,
    };
  });

  const totalCubic = parsed.reduce((a, r) => a + r.cubicInches, 0);
  const { unit, detected } = detectUnit(totalCubic, input.volumetricWeight);
  const divisor = DIVISOR[unit];

  const rows: CargoTableRow[] = parsed.map((r) => {
    const volumetricWeight = round2(r.cubicInches / divisor);
    const grossWeight = r.weight ? round2(convertWeight(r.weight.value, r.weight.unit, unit)) : null;
    return {
      pieces: r.pieces,
      length: r.length,
      width: r.width,
      height: r.height,
      grossWeight,
      volumetricWeight,
      chargeableWeight: grossWeight === null ? null : Math.max(grossWeight, volumetricWeight),
    };
  });

  const grossFromRows = rows.length > 0 && rows.every((r) => r.grossWeight !== null);
  const grossWeight = grossFromRows ? round2(rows.reduce((a, r) => a + (r.grossWeight ?? 0), 0)) : input.grossWeight;
  const volumetricWeight = round2(totalCubic / divisor);
  const chargeableWeight = grossWeight === null ? null : round2(Math.max(grossWeight, volumetricWeight));

  const mismatches: CargoTableMismatch[] = [];
  const compare = (field: CargoTableMismatch["field"], zoho: number | null, table: number | null) => {
    if (zoho === null || table === null) return;
    if (Math.abs(zoho - table) > TOLERANCE) mismatches.push({ field, zoho, table });
  };
  if (rows.length > 0) {
    if (grossFromRows) compare("grossWeight", input.grossWeight, grossWeight);
    compare("volumetricWeight", input.volumetricWeight, volumetricWeight);
    compare("chargeableWeight", input.chargeableWeight, chargeableWeight);
  }

  return {
    unit,
    unitDetected: detected,
    rows,
    totals: {
      pieces: rows.reduce((a, r) => a + r.pieces, 0),
      grossWeight,
      grossFromRows,
      volumetricWeight,
      chargeableWeight,
    },
    mismatches,
    unreadable: rows.length === 0 && text.trim().length > 0,
  };
}
