import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requireUser } from "@/lib/access";
import { hasPermission } from "@/lib/permissions";
import { commodityInputSchema, commodityKey, findCommodityByName, searchCommodities } from "@/lib/commodities";
import { logActivity, snapshotChanges } from "@/lib/activity";

export async function GET(request: Request) {
  try {
    await requireUser();
  } catch (err) {
    return accessErrorResponse(err);
  }
  const params = new URL(request.url).searchParams;
  const items = await searchCommodities(params.get("q") ?? "", {
    activeOnly: params.get("active") === "1",
    limit: Number(params.get("limit")) || 20,
  });
  return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  let user;
  try {
    ({ user } = await requireUser());
  } catch (err) {
    return accessErrorResponse(err);
  }
  if (!hasPermission(user, "lookups.edit") && !hasPermission(user, "shipments.edit")) {
    return NextResponse.json({ error: "You don't have access to this. Ask your administrator." }, { status: 403 });
  }
  const parsed = commodityInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid commodity", issues: parsed.error.issues }, { status: 400 });
  }
  const existing = await findCommodityByName(parsed.data.name);
  if (existing) {
    return NextResponse.json({ error: `"${existing.name}" is already in the list.`, existing }, { status: 409 });
  }
  const commodity = await prisma.commodity.create({
    data: {
      name: parsed.data.name,
      nameKey: commodityKey(parsed.data.name),
      hsCode: parsed.data.hsCode,
      description: parsed.data.description,
      isActive: parsed.data.isActive ?? true,
      createdBy: user.displayName || user.email,
    },
  });
  await logActivity({
    module: "lookup",
    action: "created",
    recordType: "commodity",
    recordId: commodity.id,
    recordLabel: commodity.name,
    summary: `Added commodity ${commodity.name}${commodity.hsCode ? ` (HS ${commodity.hsCode})` : ""}`,
    changes: snapshotChanges(commodity as unknown as Record<string, unknown>, ["nameKey", "createdBy"]),
  });
  return NextResponse.json(commodity, { status: 201 });
}
