import { createInterface } from "readline/promises";
import { prisma } from "@/lib/prisma";
import { applyDefaultRoles, planDefaultRoles, type SetupPlan } from "@/lib/userAdmin";

const USAGE = `Usage:
  npm run roles:setup              dry run: shows what would change, writes nothing
  npm run roles:setup -- --commit  creates the missing default roles and makes every user without a role Admin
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

function printPlan(plan: SetupPlan) {
  console.log(`Roles already there: ${plan.rolesExisting.length ? plan.rolesExisting.join(", ") : "none"}`);
  console.log(`Roles to create:     ${plan.rolesToCreate.length ? plan.rolesToCreate.join(", ") : "none"}`);
  console.log(`Users without a role, to become Admin: ${plan.usersToMakeAdmin.length}`);
  for (const u of plan.usersToMakeAdmin) console.log(`  - ${u.displayName || "(no name)"} <${u.email}>`);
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
  const plan = await planDefaultRoles();
  printPlan(plan);
  if (!plan.rolesToCreate.length && !plan.usersToMakeAdmin.length) {
    console.log("Nothing to do.");
    return;
  }
  if (!commit) {
    console.log("\nDry run: nothing was written. Run again with --commit to apply.");
    return;
  }
  if (!argv.includes("--yes")) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("\nType SETUP to apply these changes: ");
    rl.close();
    if (answer.trim() !== "SETUP") {
      console.log("Cancelled. Nothing was written.");
      return;
    }
  }
  const done = await applyDefaultRoles({ id: "setup-script", name: "Roles setup script" });
  console.log(`Done: ${done.rolesToCreate.length} role(s) created, ${done.usersToMakeAdmin.length} user(s) made Admin.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
