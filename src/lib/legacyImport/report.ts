import ExcelJS from "exceljs";
import type { ClientCreated, VerifyCheck, VerifyDiff } from "@/lib/legacyImport/db";
import type { ImportPlan, RoleFlag } from "@/lib/legacyImport/plan";

const ROLE_LABEL: Record<RoleFlag, string> = {
  isShipper: "Shipper",
  isConsignee: "Consignee",
  isCustomer: "Account",
  isNotify: "Notify",
};

export interface ReportInput {
  title: string;
  summary: [string, string | number][];
  plan: ImportPlan;
  createdClients?: ClientCreated[];
  checks?: VerifyCheck[];
  diffs?: VerifyDiff[];
}

function addSheet(wb: ExcelJS.Workbook, name: string, headers: string[], widths: number[], rows: (string | number | null)[][]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = headers.map((h, i) => ({ header: h, width: widths[i] ?? 18 }));
  const head = ws.getRow(1);
  head.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3864" } };
  for (const r of rows) ws.addRow(r);
  ws.eachRow((row, n) => {
    if (n > 1) row.font = { name: "Arial", size: 10 };
    row.alignment = { vertical: "top", wrapText: true };
  });
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  return ws;
}

export async function writeReport(path: string, input: ReportInput): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const { plan } = input;

  const summary = addSheet(wb, "Summary", ["Item", "Value"], [48, 60], [[input.title, ""], ...input.summary]);
  summary.getRow(2).font = { name: "Arial", bold: true, size: 12 };

  if (input.checks) {
    const ws = addSheet(
      wb,
      "Checks",
      ["Check", "Expected", "In TMS", "Result"],
      [44, 22, 22, 10],
      input.checks.map((c) => [c.check, c.expected, c.actual, c.ok ? "OK" : "MISMATCH"])
    );
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const ok = row.getCell(4).value === "OK";
      row.getCell(4).fill = { type: "pattern", pattern: "solid", fgColor: { argb: ok ? "FFC6E0B4" : "FFF8CBAD" } };
    });
  }

  if (input.diffs) {
    addSheet(
      wb,
      "Read-back differences",
      ["TMS file #", "Field", "From the file", "In TMS"],
      [16, 24, 50, 50],
      input.diffs.map((d) => [d.fileNumber, d.field, d.expected, d.actual])
    );
  }

  addSheet(
    wb,
    "Rows",
    ["Sheet", "Excel row", "Ref No.", "File type", "Action", "TMS file #", "Parent", "Fields filled", "Notes"],
    [8, 9, 15, 9, 15, 15, 15, 40, 90],
    plan.rows.map((r) => [r.sheet || null, r.sheetRow, r.ref, r.fileType, r.action, r.tmsFileNumber, r.parentFileNumber, r.filled.join(", "), r.notes.join(" | ")])
  );

  const diffRows: (string | number | null)[][] = [];
  for (const r of plan.rows) for (const d of r.differences) diffRows.push([r.tmsFileNumber, r.ref, d.field, d.tms, d.legacy]);
  addSheet(wb, "Differences with TMS", ["TMS file #", "Ref No.", "Field", "In TMS (kept)", "In the file"], [15, 15, 20, 40, 40], diffRows);

  const clientIdById = new Map((input.createdClients ?? []).map((c) => [c.id, c.clientId]));
  const clientRows: (string | number | null)[][] = [
    ...plan.newClients.map((c) => [
      "New",
      clientIdById.get(c.id) ?? "(assigned on import)",
      c.name,
      c.legacyIds.join(", "),
      [...c.flags].map((f) => ROLE_LABEL[f]).join(", "),
      null,
    ]),
    ...plan.clientPatches.map((p) => [
      "Existing, updated",
      p.clientId,
      p.name,
      p.addLegacyIds.join(", "),
      p.addFlags.map((f) => ROLE_LABEL[f]).join(", "),
      p.sameNameCount > 1 ? `${p.sameNameCount} TMS clients have this name; the oldest was used` : null,
    ]),
  ];
  addSheet(wb, "Clients", ["Action", "TMS client ID", "Name", "Legacy IDs added", "Roles added", "Note"], [18, 16, 44, 30, 26, 50], clientRows);

  await wb.xlsx.writeFile(path);
}
