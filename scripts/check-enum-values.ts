import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type Row = { _id: unknown; n: unknown };
type Delegate = { aggregateRaw?: (args: { pipeline: object[] }) => Promise<unknown> };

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

function count(n: unknown): string {
  if (n && typeof n === "object") return String(Object.values(n as Record<string, unknown>)[0]);
  return String(n);
}

async function main() {
  loadEnv();
  console.log(`Checking enum values in ${databaseLabel()} (read-only)`);
  const enums = new Map(Prisma.dmmf.datamodel.enums.map((e) => [e.name, new Set(e.values.map((v) => v.name))]));
  const delegates = prisma as unknown as Record<string, Delegate>;
  const unknown: string[] = [];
  let checked = 0;
  for (const model of Prisma.dmmf.datamodel.models) {
    const delegate = delegates[model.name[0].toLowerCase() + model.name.slice(1)];
    if (!delegate?.aggregateRaw) continue;
    for (const field of model.fields) {
      const known = field.kind === "enum" ? enums.get(field.type) : undefined;
      if (!known) continue;
      const path = `$${field.dbName ?? field.name}`;
      const pipeline: object[] = [...(field.isList ? [{ $unwind: path }] : []), { $group: { _id: path, n: { $sum: 1 } } }];
      const rows = (await delegate.aggregateRaw({ pipeline })) as Row[];
      checked++;
      for (const r of rows) {
        if (r._id === null || r._id === undefined) continue;
        const value = String(r._id);
        if (!known.has(value)) unknown.push(`${model.name}.${field.name} (${field.type}): ${value} · ${count(r.n)} record(s)`);
      }
    }
  }
  console.log(`${checked} enum fields checked.`);
  if (unknown.length) {
    console.log(`\nValues in the database that this code doesn't know (${unknown.length}):`);
    for (const line of unknown) console.log(`  ${line}`);
  } else {
    console.log("Every enum value in the database is known to this code.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
