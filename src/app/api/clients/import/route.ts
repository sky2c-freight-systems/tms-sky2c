import { NextResponse } from "next/server";
import { accessErrorResponse, getCurrentUser, requirePermission } from "@/lib/access";
import { buildImportPlan, type ImportMode } from "@/lib/clientExcel/plan";
import { readClientSheet, type ColumnMapping } from "@/lib/clientExcel/xlsx";
import { isColumnKey } from "@/lib/clientExcel/columns";
import { commitClientImport, loadExistingClients, sha256 } from "@/lib/clientExcel/db";
import { logActivity } from "@/lib/activity";

const MAX_BYTES = 15 * 1024 * 1024;
const PREVIEW_ROWS = 2000;

export async function POST(request: Request) {
  try {
    await requirePermission("clients.import");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) {
    return NextResponse.json({ error: "Choose an Excel file to import." }, { status: 400 });
  }
  if (!/\.(xlsx|csv)$/i.test(file.name)) {
    return NextResponse.json({ error: "Use an .xlsx or .csv file. Old .xls files: open in Excel and Save As .xlsx." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "The file is larger than 15 MB. Split it into smaller files." }, { status: 400 });
  }
  const mode: ImportMode = form.get("mode") === "replace" ? "replace" : "fill";
  const commit = form.get("commit") === "1";
  const columnsOnly = form.get("step") === "columns";
  let mapping: ColumnMapping | undefined;
  const mappingRaw = form.get("mapping");
  if (typeof mappingRaw === "string" && mappingRaw) {
    try {
      const parsed = JSON.parse(mappingRaw) as Record<string, unknown>;
      mapping = {};
      for (const [col, field] of Object.entries(parsed)) {
        if (!/^\d+$/.test(col) || typeof field !== "string" || (field !== "" && !isColumnKey(field))) throw new Error();
        mapping[col] = field as ColumnMapping[string];
      }
    } catch {
      return NextResponse.json({ error: "The column mapping is not valid. Choose the file again." }, { status: 400 });
    }
  }
  const expectedHash = String(form.get("fileHash") ?? "");

  const data = await file.arrayBuffer();
  const fileHash = sha256(data);
  if (commit && expectedHash && expectedHash !== fileHash) {
    return NextResponse.json({ error: "The file changed since the preview. Preview it again." }, { status: 409 });
  }

  let sheet;
  try {
    sheet = await readClientSheet(data, file.name, mapping);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't read the file." }, { status: 400 });
  }
  if (columnsOnly) {
    return NextResponse.json({ fileName: file.name, fileHash, sheetName: sheet.sheetName, headerRow: sheet.headerRow, rowCount: sheet.rows.length, columns: sheet.columns });
  }
  if (!sheet.headers.includes("name")) {
    return NextResponse.json({ error: "Map one column to Name. Every client needs a name." }, { status: 400 });
  }
  if (sheet.rows.length === 0) {
    return NextResponse.json({ error: "The file has a header row but no clients." }, { status: 400 });
  }

  const existing = await loadExistingClients();
  const plan = buildImportPlan(sheet.rows, existing, mode, sheet.headers, sheet.unknownColumns);

  const summary = {
    fileName: file.name,
    fileHash,
    sheetName: sheet.sheetName,
    mode,
    counts: plan.counts,
    total: plan.rows.length,
    missingColumns: plan.missingColumns,
    unknownColumns: plan.unknownColumns,
    warnings: plan.rows.reduce((n, r) => n + r.warnings.length, 0),
  };

  if (!commit) {
    const ordered = [...plan.rows].sort((a, b) => rank(a) - rank(b) || a.rowNumber - b.rowNumber);
    return NextResponse.json({ ...summary, rows: ordered.slice(0, PREVIEW_ROWS), truncated: ordered.length > PREVIEW_ROWS });
  }

  const user = await getCurrentUser();
  try {
    const result = await commitClientImport(plan, {
      fileName: file.name,
      fileSha256: fileHash,
      startedBy: user ? `${user.displayName} <${user.email}>` : null,
      mode,
    });
    await logActivity({
      module: "import",
      action: "imported",
      recordType: "client-import",
      recordId: result.batchId,
      recordLabel: file.name,
      summary: `Imported clients from ${file.name}: ${result.created} added, ${result.updated} updated, ${plan.counts.error} skipped`,
      detail: { mode, rows: plan.rows.length, ...plan.counts },
    });
    return NextResponse.json({ ...summary, committed: true, ...result });
  } catch (err) {
    console.error("[clients-import] commit failed:", err);
    return NextResponse.json({ error: "The import stopped with an error. Some rows may already be saved; preview the file again to see what's left." }, { status: 500 });
  }
}

function rank(r: { action: string; warnings: string[] }): number {
  if (r.action === "error") return 0;
  if (r.warnings.length > 0) return 1;
  return { create: 2, update: 3, unchanged: 4 }[r.action] ?? 5;
}
