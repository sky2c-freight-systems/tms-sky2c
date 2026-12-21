import { basename, dirname, join, resolve } from "path";
import { createInterface } from "readline/promises";
import { prisma } from "@/lib/prisma";
import { buildLegacyShipment, LEGACY_SOURCE, type LegacyShipment } from "@/lib/legacyImport/normalize";
import { buildPlan, dedupeShipments, newObjectId, type ImportPlan, type PlannedRow } from "@/lib/legacyImport/plan";
import { commitPlan, finishBatch, guardCounts, loadExisting, rollbackBatch, startBatch, verifyBatch } from "@/lib/legacyImport/db";
import { fileSha256, readAllSheets } from "@/lib/legacyImport/readXlsx";
import { writeReport } from "@/lib/legacyImport/report";

interface Args {
  file?: string;
  commit: boolean;
  rollback?: string;
  force: boolean;
  yes: boolean;
  out?: string;
  by?: string;
}

const USAGE = `Usage:
  npm run legacy:import -- --file "<export.xlsx>"            dry run: reads TMS, writes nothing, saves a report
  npm run legacy:import -- --file "<export.xlsx>" --commit   imports, then reads everything back and checks it
  npm run legacy:import -- --rollback <batchId>              removes what that import created or filled
Options: --out <folder> (report folder, default: the export's folder), --by <name>, --yes (no prompt), --force (rollback even if imported shipments were used since)`;

function parseArgs(argv: string[]): Args {
  const args: Args = { commit: false, force: false, yes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (!v) throw new Error(`${a} needs a value\n${USAGE}`);
      return v;
    };
    if (a === "--file") args.file = next();
    else if (a === "--commit") args.commit = true;
    else if (a === "--rollback") args.rollback = next();
    else if (a === "--force") args.force = true;
    else if (a === "--yes") args.yes = true;
    else if (a === "--out") args.out = next();
    else if (a === "--by") args.by = next();
    else if (a === "--dry-run") args.commit = false;
    else throw new Error(`Unknown option ${a}\n${USAGE}`);
  }
  return args;
}

function loadEnv() {
  const loader = (process as unknown as { loadEnvFile?: (path?: string) => void }).loadEnvFile;
  if (!process.env.DATABASE_URL && loader) {
    try {
      loader(".env");
    } catch {
      return;
    }
  }
}

function databaseLabel(): string {
  const url = process.env.DATABASE_URL;
  if (!url) return "the database in DATABASE_URL";
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return "the database in DATABASE_URL";
  }
}

async function confirm(word: string, message: string, yes: boolean): Promise<boolean> {
  if (yes) return true;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${message}\nType ${word} to continue: `);
  rl.close();
  return answer.trim() === word;
}

function stamp(): string {
  return new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
}

function countBy<T>(items: T[], key: (t: T) => string): string {
  const m = new Map<string, number>();
  for (const i of items) m.set(key(i), (m.get(key(i)) ?? 0) + 1);
  return [...m.entries()].sort().map(([k, v]) => `${k} ${v.toLocaleString("en-US")}`).join(" · ");
}

function summarize(file: string, sha: string, shipments: LegacyShipment[], plan: ImportPlan, extra: [string, string | number][]): [string, string | number][] {
  const created = plan.creates.map((c) => c.row);
  const sum = (rows: LegacyShipment[], f: (r: LegacyShipment) => number | null) => rows.reduce((s, r) => s + (f(r) ?? 0), 0);
  const issues = shipments.flatMap((s) => s.issues);
  return [
    ["File", file],
    ["SHA-256", sha],
    ["Database", databaseLabel()],
    ["Rows read", shipments.length],
    ["Rows by sheet", countBy(shipments, (s) => s.sheet || "(first sheet)")],
    ["Rows by file type", countBy(shipments, (s) => s.fileType)],
    ["Actions", countBy(plan.rows, (r) => r.action)],
    ["New shipments by file type", countBy(created, (r) => r.fileType)],
    ["New shipments by status", countBy(created, (r) => r.status)],
    ["Houses placed under a master", plan.creates.filter((c) => c.parentId).length],
    ["Existing TMS shipments filled (link or update)", plan.updates.length],
    ["Fields filled on existing shipments", plan.updates.reduce((s, u) => s + u.filled.length, 0)],
    ["Differences with existing TMS shipments (TMS kept)", plan.rows.reduce((s, r) => s + r.differences.length, 0)],
    ["New clients", plan.newClients.length],
    ["Existing clients reused", plan.clientPatches.length],
    ["Pieces on new shipments (file)", sum(created, (r) => r.details.pieces)],
    ["Kg on new shipments (file)", Math.round(sum(created, (r) => r.details.kg) * 10) / 10],
    ["Freight billed on new shipments (file, legacy details only)", Math.round(sum(created, (r) => r.details.freightBilled) * 100) / 100],
    ["Rows with notes from the checks", shipments.filter((s) => s.issues.length).length],
    ["Notes by check", countBy(issues, (i) => i.code)],
    ...extra,
  ];
}

async function runImport(args: Args) {
  const file = resolve(args.file!);
  const outDir = args.out ? resolve(args.out) : dirname(file);
  console.log(`Reading ${file} ...`);
  const sheets = await readAllSheets(file);
  const sha = await fileSha256(file);
  let order = 0;
  const shipments = sheets.flatMap((sheet) =>
    sheet.rows.map((r) => buildLegacyShipment(r.values, r.sheetRow, basename(file), sheets.length > 1 ? sheet.sheetName : "", ++order))
  );
  const missingIds = shipments.filter((s) => !s.legacyShipmentId);
  if (missingIds.length) throw new Error(`${missingIds.length} row(s) have no Shipment ID (first: ${missingIds[0].sheet ? `sheet ${missingIds[0].sheet} ` : ""}Excel row ${missingIds[0].sheetRow})`);
  const { keep, rows: duplicateRows } = dedupeShipments(shipments);
  console.log(`${shipments.length} rows read from ${sheets.map((s) => `${s.sheetName} (${s.rows.length})`).join(", ")}; ${duplicateRows.length} repeated rows set aside. Loading TMS data from ${databaseLabel()} ...`);
  const existing = await loadExisting(prisma, keep);
  const withDuplicates = (p: ImportPlan): ImportPlan => {
    const rows: PlannedRow[] = [...p.rows, ...duplicateRows].sort((a, b) => a.order - b.order);
    return { ...p, rows };
  };
  const previous = await prisma.legacyImportBatch.findFirst({ where: { fileSha256: sha, status: { startsWith: "committed" } }, orderBy: { startedAt: "desc" } });
  const previousNote: [string, string][] = previous ? [["Imported before", `batch ${previous.id} on ${previous.startedAt.toISOString()}: rows already imported only get empty fields filled`]] : [];

  if (!args.commit) {
    const plan = withDuplicates(buildPlan(keep, existing, newObjectId()));
    const path = join(outDir, `legacy-import-dry-run-${stamp()}.xlsx`);
    const summary = summarize(file, sha, shipments, plan, [["Mode", "Dry run: nothing written"], ...previousNote]);
    await writeReport(path, { title: "Previous system import: dry run", summary, plan });
    for (const [k, v] of summary) console.log(`${k}: ${v}`);
    console.log(`\nDry run report: ${path}`);
    return;
  }

  const preview = buildPlan(keep, existing, newObjectId());
  const ok = await confirm(
    "IMPORT",
    `About to write to ${databaseLabel()}: ${preview.creates.length} new shipments, ${preview.updates.length} existing shipments filled, ${preview.newClients.length} new clients, ${preview.clientPatches.length} existing clients updated.`,
    args.yes
  );
  if (!ok) {
    console.log("Cancelled, nothing written.");
    return;
  }

  const before = await guardCounts(prisma);
  const batchId = await startBatch(prisma, { source: LEGACY_SOURCE, fileName: basename(file), fileSha256: sha, rowCount: shipments.length, startedBy: args.by ?? null });
  console.log(`Batch ${batchId} started.`);
  const plan = withDuplicates(buildPlan(keep, existing, batchId));
  try {
    const createdClients = await commitPlan(prisma, plan, batchId, (m) => console.log(`  ${m}`));
    console.log("Reading everything back to check it ...");
    const { checks, diffs } = await verifyBatch(prisma, plan, batchId, before, createdClients.length);
    const allOk = checks.every((c) => c.ok) && diffs.length === 0;
    const summary = summarize(file, sha, shipments, plan, [
      ["Mode", "Commit"],
      ["Batch ID (for rollback)", batchId],
      ["Result", allOk ? "All checks passed" : "MISMATCH: see sheet Checks"],
      ...previousNote,
    ]);
    await finishBatch(prisma, batchId, allOk ? "committed" : "committed-with-mismatches", {
      summary: Object.fromEntries(summary),
    });
    const path = join(outDir, `legacy-import-${batchId}-${stamp()}.xlsx`);
    await writeReport(path, { title: "Previous system import: committed", summary, plan, createdClients, checks, diffs });
    for (const c of checks) console.log(`${c.ok ? "OK      " : "MISMATCH"} ${c.check}: expected ${c.expected}, TMS ${c.actual}`);
    console.log(`\n${allOk ? "All checks passed." : "Some checks failed: see the report."} Batch ${batchId}. Report: ${path}`);
    console.log(`To undo: npm run legacy:import -- --rollback ${batchId}`);
  } catch (err) {
    await finishBatch(prisma, batchId, "failed", { error: err instanceof Error ? err.message : String(err) });
    console.error(`Import failed; batch ${batchId} marked failed. Undo what was written with: npm run legacy:import -- --rollback ${batchId} --force`);
    throw err;
  }
}

async function runRollback(args: Args) {
  const batchId = args.rollback!;
  const batch = await prisma.legacyImportBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw new Error(`Batch ${batchId} not found`);
  const ok = await confirm("ROLLBACK", `About to undo batch ${batchId} (${batch.fileName}, ${batch.status}) in ${databaseLabel()}.`, args.yes);
  if (!ok) {
    console.log("Cancelled, nothing changed.");
    return;
  }
  const result = await rollbackBatch(prisma, batchId, args.force);
  if (result.blockers.length && !args.force) {
    console.log(`Not rolled back: ${result.blockers.join("; ")}. Add --force to roll back anyway.`);
    return;
  }
  console.log(
    `Rolled back: ${result.shipmentsDeleted} shipments, ${result.containersDeleted} cargo containers and ${result.itemsDeleted} cargo lines deleted; ` +
      `${result.shipmentsRestored} existing shipments restored; ${result.clientsDeleted} clients deleted, ${result.clientsRestored} clients restored.`
  );
  if (result.clientsKept.length) console.log(`Clients kept because shipments now use them: ${result.clientsKept.join(", ")}`);
}

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.rollback) await runRollback(args);
  else if (args.file) await runImport(args);
  else console.log(USAGE);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
