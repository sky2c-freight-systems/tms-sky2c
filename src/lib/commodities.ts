import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { escapeRegex } from "@/lib/mongoText";

export function commodityKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function cleanHsCode(value: string | null | undefined): string | null {
  const v = (value ?? "").replace(/[^0-9A-Za-z.\-]/g, "").slice(0, 20);
  return v || null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const commodityInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(500)
    .transform((v) => v.replace(/\s+/g, " ")),
  hsCode: z
    .string()
    .nullish()
    .transform((v) => cleanHsCode(v)),
  description: optionalText(1000),
  isActive: z.boolean().optional(),
});

export const commodityPatchSchema = commodityInputSchema.partial();

export type CommodityInput = z.infer<typeof commodityInputSchema>;

export function searchCommodities(q: string, opts: { activeOnly?: boolean; limit?: number } = {}) {
  const text = q.trim();
  return prisma.commodity.findMany({
    where: {
      ...(opts.activeOnly ? { isActive: true } : {}),
      ...(text
        ? {
            OR: [
              { name: { contains: escapeRegex(text), mode: "insensitive" } },
              { hsCode: { startsWith: escapeRegex(text.replace(/\s+/g, "")) } },
            ],
          }
        : {}),
    },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    take: Math.min(Math.max(opts.limit ?? 20, 1), 500),
  });
}

export function commodityNameFromText(text: string | null | undefined): string {
  return (text ?? "").trim().replace(/\s+/g, " ").slice(0, 500);
}

export function hsCodeFromText(text: string | null | undefined): string | null {
  const m = (text ?? "").match(/\b(?:HSN?|HTS)\s*(?:CODE|NO\.?|#)\s*[:#.\-]?\s*([0-9][0-9.]{3,14}[0-9])/i);
  return m ? cleanHsCode(m[1]) : null;
}

export async function ensureCommodity(text: string | null | undefined, createdBy: string | null = null): Promise<void> {
  const name = commodityNameFromText(text);
  if (!name) return;
  try {
    await prisma.commodity.upsert({
      where: { nameKey: commodityKey(name) },
      create: { name, nameKey: commodityKey(name), hsCode: hsCodeFromText(name), createdBy },
      update: {},
    });
  } catch (err) {
    console.warn("[commodities] couldn't add commodity to the list", err instanceof Error ? err.message : err);
  }
}

export async function findCommodityByName(name: string) {
  return prisma.commodity.findUnique({ where: { nameKey: commodityKey(name) } });
}

export interface CommodityBackfillPlan {
  shipmentsWithCommodity: number;
  distinct: number;
  alreadyInList: number;
  toCreate: { name: string; nameKey: string; hsCode: string | null; shipments: number }[];
}

export function planCommodityBackfill(values: { text: string; count: number }[], existingKeys: Set<string>): CommodityBackfillPlan {
  const byKey = new Map<string, { name: string; nameKey: string; shipments: number; best: number }>();
  let total = 0;
  for (const v of values) {
    const name = commodityNameFromText(v.text);
    if (!name) continue;
    total += v.count;
    const key = commodityKey(name);
    const cur = byKey.get(key);
    if (!cur) byKey.set(key, { name, nameKey: key, shipments: v.count, best: v.count });
    else {
      cur.shipments += v.count;
      if (v.count > cur.best) {
        cur.name = name;
        cur.best = v.count;
      }
    }
  }
  const all = [...byKey.values()];
  const toCreate = all
    .filter((c) => !existingKeys.has(c.nameKey))
    .sort((a, b) => b.shipments - a.shipments || a.name.localeCompare(b.name))
    .map(({ name, nameKey, shipments }) => ({ name, nameKey, hsCode: hsCodeFromText(name), shipments }));
  return { shipmentsWithCommodity: total, distinct: all.length, alreadyInList: all.length - toCreate.length, toCreate };
}

export async function loadCommodityBackfillPlan(): Promise<CommodityBackfillPlan> {
  const rows = (await prisma.domesticWarehouseShipment.aggregateRaw({
    pipeline: [{ $match: { cargoDescription: { $type: "string", $ne: "" } } }, { $group: { _id: "$cargoDescription", n: { $sum: 1 } } }],
  })) as unknown as { _id: string; n: number | { $numberInt?: string; $numberLong?: string } }[];
  const values = rows.map((r) => ({
    text: String(r._id ?? ""),
    count: typeof r.n === "number" ? r.n : Number(r.n.$numberInt ?? r.n.$numberLong ?? 0),
  }));
  const existing = await prisma.commodity.findMany({ select: { nameKey: true } });
  return planCommodityBackfill(values, new Set(existing.map((e) => e.nameKey)));
}

export async function applyCommodityBackfill(plan: CommodityBackfillPlan, createdBy: string): Promise<number> {
  let created = 0;
  for (let i = 0; i < plan.toCreate.length; i += 500) {
    const chunk = plan.toCreate.slice(i, i + 500);
    try {
      const r = await prisma.commodity.createMany({ data: chunk.map((c) => ({ name: c.name, nameKey: c.nameKey, hsCode: c.hsCode, createdBy })) });
      created += r.count;
    } catch {
      for (const c of chunk) {
        const before = await prisma.commodity.findUnique({ where: { nameKey: c.nameKey }, select: { id: true } });
        if (before) continue;
        await ensureCommodity(c.name, createdBy);
        created += 1;
      }
    }
  }
  return created;
}
