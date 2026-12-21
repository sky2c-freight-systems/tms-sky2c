import { createHash } from "crypto";
import { readFile } from "fs/promises";
import ExcelJS from "exceljs";
import { headerKey, type Cell, type RawRow } from "@/lib/legacyImport/normalize";

export interface SheetRows {
  sheetName: string;
  headers: string[];
  rows: { sheetRow: number; values: RawRow }[];
}

export async function fileSha256(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

function toCell(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) return (v.richText as { text?: string }[]).map((p) => p.text ?? "").join("");
    if ("result" in v) return toCell(v.result);
    if (typeof v.text === "string") return v.text;
    if ("error" in v) return null;
  }
  return String(value);
}

export async function readFirstSheet(path: string): Promise<SheetRows> {
  const sheets = await readAllSheets(path, 1);
  if (sheets.length === 0) throw new Error(`No worksheet found in ${path}`);
  return sheets[0];
}

export async function readAllSheets(path: string, limit = Infinity): Promise<SheetRows[]> {
  const out: SheetRows[] = [];
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, {
    worksheets: "emit",
    sharedStrings: "cache",
    styles: "cache",
    hyperlinks: "ignore",
  });
  for await (const sheet of reader) {
    let headers: string[] = [];
    const rows: SheetRows["rows"] = [];
    for await (const row of sheet) {
      const values = (row.values as unknown[]) ?? [];
      if (headers.length === 0) {
        const seen = new Map<string, number>();
        for (let c = 1; c < values.length; c++) {
          const base = headerKey(String(toCell(values[c]) ?? `Column ${c}`));
          const n = (seen.get(base) ?? 0) + 1;
          seen.set(base, n);
          headers[c] = n === 1 ? base : `${base} (${n})`;
        }
        headers = headers.map((h, i) => h ?? `Column ${i}`);
        continue;
      }
      const record: RawRow = {};
      let any = false;
      for (let c = 1; c < headers.length; c++) {
        const cell = toCell(values[c]);
        record[headers[c]] = cell;
        if (cell !== null && !(typeof cell === "string" && !cell.trim())) any = true;
      }
      if (any) rows.push({ sheetRow: row.number, values: record });
    }
    const sheetName = (sheet as unknown as { name?: string }).name ?? `Sheet${out.length + 1}`;
    out.push({ sheetName, headers: headers.filter(Boolean), rows });
    if (out.length >= limit) break;
  }
  return out;
}
