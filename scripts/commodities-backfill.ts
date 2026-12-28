import { createInterface } from "readline/promises";
import { prisma } from "@/lib/prisma";
import { applyCommodityBackfill, loadCommodityBackfillPlan } from "@/lib/commodities";

const USAGE = `Usage:
  npm run commodities:backfill              dry run: lists the shipment commodities missing from the Commodity list, writes nothing
  npm run commodities:backfill -- --commit  adds them to the Commodity list (shipments are not changed)
Options: --yes (no prompt)`;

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
  try {
    const u = new URL(process.env.DATABASE_URL ?? "");
    return `${u.host}${u.pathname}`;
  } catch {
    return "the database in DATABASE_URL";
  }
}

async function main() {
  loadEnv();
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return;
  }
  const commit = argv.includes("--commit");
  console.log(`Database: ${databaseLabel()}`);
  const plan = await loadCommodityBackfillPlan();
  console.log(`Shipments with a commodity: ${plan.shipmentsWithCommodity}`);
  console.log(`Different commodities:      ${plan.distinct}`);
  console.log(`Already in the list:        ${plan.alreadyInList}`);
  console.log(`To add to the list:         ${plan.toCreate.length}`);
  console.log(`  of which HS code read from the text: ${plan.toCreate.filter((c) => c.hsCode).length}`);
  for (const c of plan.toCreate.slice(0, 20)) console.log(`  ${String(c.shipments).padStart(6)}  ${c.name.slice(0, 100)}`);
  if (plan.toCreate.length > 20) console.log(`  … and ${plan.toCreate.length - 20} more`);
  if (!plan.toCreate.length) {
    console.log("Nothing to do.");
    return;
  }
  if (!commit) {
    console.log("\nDry run: nothing was written. Run again with --commit to add them.");
    return;
  }
  if (!argv.includes("--yes")) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`\nType ADD to add ${plan.toCreate.length} commodities to the list: `);
    rl.close();
    if (answer.trim() !== "ADD") {
      console.log("Cancelled. Nothing was written.");
      return;
    }
  }
  const created = await applyCommodityBackfill(plan, "Added from existing shipments");
  console.log(`Done: ${created} commodities added. No shipment was changed.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
