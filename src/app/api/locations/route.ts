import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { escapeRegex } from "@/lib/mongoText";
import { logActivity, snapshotChanges } from "@/lib/activity";

/** GET /api/locations?q=&isActive=&page=&pageSize= — full list for the /locations admin page. */
export async function GET(request: Request) {
  try {
    await requirePermission(null);
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  const isActiveParam = searchParams.get("isActive");
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const pageSize = Math.min(500, Math.max(1, Number(searchParams.get("pageSize") ?? "100") || 100));

  const where: Prisma.LocationWhereInput = {};
  if (isActiveParam === "true") where.isActive = true;
  else if (isActiveParam === "false") where.isActive = false;
  if (q) {
    where.OR = [
      { name: { contains: escapeRegex(q), mode: "insensitive" } },
      { city: { contains: escapeRegex(q), mode: "insensitive" } },
      { state: { contains: escapeRegex(q), mode: "insensitive" } },
      { code: { contains: escapeRegex(q), mode: "insensitive" } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.location.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.location.count({ where }),
  ]);

  return NextResponse.json({ items, total, page, pageSize });
}

const createLocationSchema = z.object({
  name: z.string().min(1),
  code: z.string().nullish(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  country: z.string().nullish(),
});

/** POST /api/locations — create a new Location row. */
export async function POST(request: Request) {
  try {
    await requirePermission("locations.create");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const body = await request.json().catch(() => null);
  const parsed = createLocationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body", issues: parsed.error.issues }, { status: 400 });
  }
  const data = parsed.data;

  const location = await prisma.location.create({
    data: {
      name: data.name.trim(),
      code: data.code ?? undefined,
      city: data.city ?? undefined,
      state: data.state ?? undefined,
      country: data.country ?? undefined,
      isActive: true,
    },
  });

  await logActivity({
    module: "location",
    action: "created",
    recordId: location.id,
    recordLabel: location.name,
    summary: `Created location ${location.name}`,
    changes: snapshotChanges(location as unknown as Record<string, unknown>, []),
  });

  return NextResponse.json(location, { status: 201 });
}
