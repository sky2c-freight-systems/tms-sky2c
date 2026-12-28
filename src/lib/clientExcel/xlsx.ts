import ExcelJS from "exceljs";
import { CLIENT_COLUMNS, columnForHeader, flagText, type ColumnKey } from "@/lib/clientExcel/columns";
import type { ImportRow } from "@/lib/clientExcel/plan";

export const MAX_IMPORT_ROWS = 100000;

export interface SheetColumn {
  index: number;
  header: string;
  auto: ColumnKey | null;
  field: ColumnKey | null;
  samples: string[];
}

export type ColumnMapping = Record<string, ColumnKey | "">;

export interface ParsedSheet {
  sheetName: string;
  headerRow: number;
  columns: SheetColumn[];
  headers: ColumnKey[];
  unknownColumns: string[];
  rows: ImportRow[];
}

function cellValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date || typeof value !== "object") return value;
  const v = value as Record<string, unknown>;
  if (Array.isArray(v.richText)) return (v.richText as { text?: string }[]).map((p) => p.text ?? "").join("");
  if ("result" in v) return cellValue(v.result);
  if (typeof v.text === "string") return v.text;
  if ("error" in v) return null;
  return String(value);
}

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === "string" && !v.trim());
}

async function loadWorkbook(data: ArrayBuffer, fileName: string): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  if (/\.csv$/i.test(fileName)) {
    const { Readable } = await import("stream");
    await wb.csv.read(Readable.from([Buffer.from(data).toString("utf8").replace(/^\uFEFF/, "")]), { map: (value: unknown) => value });
  } else {
    await wb.xlsx.load(data);
  }
  return wb;
}

function autoMap(headers: { index: number; header: string }[]): Map<number, ColumnKey> {
  const map = new Map<number, ColumnKey>();
  const used = new Set<ColumnKey>();
  for (const h of headers) {
    const key = columnForHeader(h.header);
    if (key && !used.has(key)) {
      map.set(h.index, key);
      used.add(key);
    }
  }
  return map;
}

function headerCells(row: ExcelJS.Row): { index: number; header: string }[] {
  const out: { index: number; header: string }[] = [];
  row.eachCell((cell, col) => {
    const header = String(cellValue(cell.value) ?? "").replace(/\s+/g, " ").trim();
    if (header) out.push({ index: col, header });
  });
  return out;
}

export async function readClientSheet(data: ArrayBuffer, fileName: string, mapping?: ColumnMapping): Promise<ParsedSheet> {
  const wb = await loadWorkbook(data, fileName);
  const sheet = wb.worksheets.find((ws) => ws.actualRowCount > 0);
  if (!sheet) throw new Error("The file has no data.");

  let headerRow = 0;
  let headers: { index: number; header: string }[] = [];
  let firstNonEmpty = 0;
  for (let r = 1; r <= Math.min(10, sheet.rowCount) && headerRow === 0; r++) {
    const cells = headerCells(sheet.getRow(r));
    if (cells.length === 0) continue;
    if (!firstNonEmpty) firstNonEmpty = r;
    if ([...autoMap(cells).values()].includes("name")) {
      headerRow = r;
      headers = cells;
    }
  }
  if (!headerRow) {
    if (!firstNonEmpty) throw new Error("The file has no header row.");
    headerRow = firstNonEmpty;
    headers = headerCells(sheet.getRow(headerRow));
  }

  const auto = autoMap(headers);
  const columns: SheetColumn[] = headers.map((h) => {
    const a = auto.get(h.index) ?? null;
    const chosen = mapping ? mapping[String(h.index)] : undefined;
    return { index: h.index, header: h.header, auto: a, field: chosen === undefined ? a : chosen || null, samples: [] };
  });
  const used = new Map<ColumnKey, string>();
  for (const c of columns) {
    if (!c.field) continue;
    const prev = used.get(c.field);
    if (prev) throw new Error(`"${c.header}" and "${prev}" are both mapped to the same TMS field. Pick one.`);
    used.set(c.field, c.header);
  }

  const mapped = columns.filter((c) => c.field);
  const rows: ImportRow[] = [];
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const values: ImportRow["values"] = {};
    let any = false;
    for (const c of columns) {
      const v = cellValue(row.getCell(c.index).value);
      if (isBlank(v)) continue;
      any = true;
      if (c.samples.length < 3) c.samples.push(String(v instanceof Date ? v.toISOString().slice(0, 10) : v).slice(0, 60));
    }
    if (!any) continue;
    for (const c of mapped) values[c.field!] = cellValue(row.getCell(c.index).value);
    rows.push({ rowNumber: r, values });
    if (rows.length > MAX_IMPORT_ROWS) throw new Error(`The file has more than ${MAX_IMPORT_ROWS.toLocaleString()} rows. Split it into smaller files.`);
  }
  return {
    sheetName: sheet.name,
    headerRow,
    columns,
    headers: mapped.map((c) => c.field!),
    unknownColumns: columns.filter((c) => !c.field).map((c) => c.header),
    rows,
  };
}

export type ExportClient = Record<string, unknown> & { clientId: string; legacyIds: string[] };

export async function buildClientWorkbook(clients: ExportClient[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sky2C TMS";
  const ws = wb.addWorksheet("Clients", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = CLIENT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  for (const c of clients) {
    const descartes = c.legacyIds.filter((id) => id.startsWith("descartes:")).map((id) => id.slice("descartes:".length));
    const row: Record<string, unknown> = {};
    for (const col of CLIENT_COLUMNS) {
      if (col.key === "descartesId") row[col.key] = descartes.join(", ");
      else if (col.kind === "flag") row[col.key] = flagText(Boolean(c[col.key]));
      else row[col.key] = (c[col.key] as string | null) ?? "";
    }
    ws.addRow(row);
  }
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D2946" } };
  header.alignment = { vertical: "middle" };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: CLIENT_COLUMNS.length } };
  for (let i = 1; i <= CLIENT_COLUMNS.length; i++) ws.getColumn(i).numFmt = "@";
  return Buffer.from(await wb.xlsx.writeBuffer());
}
