import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { diffChanges, logActivity } from "@/lib/activity";

const updateLookupSchema = z.object({
  category: z.string().min(1).optional(),
  value: z.string().min(1).optional(),
  label: z.string().min(1).optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

/** PATCH /api/lookups/[id] — partial update (also used to reactivate a soft-deleted row). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("lookups.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { id } = await params;
  const existing = await prisma.lookupValue.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Lookup value not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateLookupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body", issues: parsed.error.issues }, { status: 400 });
  }
  const data = parsed.data;

  const lookup = await prisma.lookupValue.update({
    where: { id },
    data: {
      category: data.category,
      value: data.value,
      label: data.label,
      sortOrder: data.sortOrder,
      isActive: data.isActive,
    },
  });
  await logActivity({
    module: "lookup",
    action: "updated",
    recordId: lookup.id,
    recordLabel: `${lookup.category}: ${lookup.value}`,
    summary: `Edited ${lookup.category} value ${lookup.value}`,
    changes: diffChanges(existing as unknown as Record<string, unknown>, data as Record<string, unknown>),
  });

  return NextResponse.json(lookup);
}

/** DELETE /api/lookups/[id] — soft delete (sets isActive: false; rows are never hard-deleted). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("lookups.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { id } = await params;
  const existing = await prisma.lookupValue.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Lookup value not found" }, { status: 404 });
  }

  const lookup = await prisma.lookupValue.update({ where: { id }, data: { isActive: false } });
  await logActivity({
    module: "lookup",
    action: "deactivated",
    recordId: lookup.id,
    recordLabel: `${lookup.category}: ${lookup.value}`,
    summary: `Deactivated ${lookup.category} value ${lookup.value}`,
  });
  return NextResponse.json(lookup);
}
