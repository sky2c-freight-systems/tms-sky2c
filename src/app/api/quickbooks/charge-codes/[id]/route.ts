import { NextResponse } from "next/server";
import { z } from "zod";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";

const patchSchema = z.object({
  chargeCode: z.string().min(1).optional(),
  qboItemId: z.string().min(1).optional(),
  qboItemName: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requirePermission("quickbooks.manage");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { id } = await params;
  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const row = await prisma.chargeCodeQboItemMap.update({
      where: { id },
      data: parsed.data,
    });
    await logActivity({
      module: "quickbooks",
      action: "updated",
      recordType: "charge-code-map",
      recordId: row.id,
      recordLabel: row.chargeCode,
      summary: `Edited the QuickBooks mapping for charge code ${row.chargeCode}`,
      detail: parsed.data,
    });
    return NextResponse.json({ row });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update mapping" },
      { status: 400 }
    );
  }
}
