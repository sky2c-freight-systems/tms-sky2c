import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { commodityKey, commodityPatchSchema, findCommodityByName } from "@/lib/commodities";
import { diffChanges, logActivity } from "@/lib/activity";

const ID_RE = /^[0-9a-f]{24}$/i;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("lookups.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }
  const { id } = await params;
  const before = ID_RE.test(id) ? await prisma.commodity.findUnique({ where: { id } }) : null;
  if (!before) return NextResponse.json({ error: "Commodity not found" }, { status: 404 });

  const parsed = commodityPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid commodity", issues: parsed.error.issues }, { status: 400 });
  }
  const data: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) {
    const clash = await findCommodityByName(parsed.data.name);
    if (clash && clash.id !== id) return NextResponse.json({ error: `"${clash.name}" is already in the list.` }, { status: 409 });
    data.name = parsed.data.name;
    data.nameKey = commodityKey(parsed.data.name);
  }
  if (parsed.data.hsCode !== undefined) data.hsCode = parsed.data.hsCode;
  if (parsed.data.description !== undefined) data.description = parsed.data.description;
  if (parsed.data.isActive !== undefined) data.isActive = parsed.data.isActive;

  const commodity = await prisma.commodity.update({ where: { id }, data });
  const changes = diffChanges(before as unknown as Record<string, unknown>, commodity as unknown as Record<string, unknown>, ["nameKey", "createdBy"]);
  if (changes.length > 0) {
    await logActivity({
      module: "lookup",
      action: "updated",
      recordType: "commodity",
      recordId: commodity.id,
      recordLabel: commodity.name,
      summary: `Updated commodity ${commodity.name}`,
      changes,
    });
  }
  return NextResponse.json(commodity);
}
