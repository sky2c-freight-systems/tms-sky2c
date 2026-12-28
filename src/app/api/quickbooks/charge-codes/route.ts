import { NextResponse } from "next/server";
import { z } from "zod";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";

export async function GET() {
  try {
    await requirePermission("quickbooks.view");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const rows = await prisma.chargeCodeQboItemMap.findMany({
    orderBy: { chargeCode: "asc" },
  });
  return NextResponse.json({ rows });
}

const createSchema = z.object({
  chargeCode: z.string().min(1),
  qboItemId: z.string().min(1),
  qboItemName: z.string().optional(),
  isActive: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    await requirePermission("quickbooks.manage");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const body = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const row = await prisma.chargeCodeQboItemMap.create({
      data: {
        chargeCode: parsed.data.chargeCode,
        qboItemId: parsed.data.qboItemId,
        qboItemName: parsed.data.qboItemName,
        isActive: parsed.data.isActive ?? true,
      },
    });
    await logActivity({
      module: "quickbooks",
      action: "created",
      recordType: "charge-code-map",
      recordId: row.id,
      recordLabel: row.chargeCode,
      summary: `Mapped charge code ${row.chargeCode} to QuickBooks item ${row.qboItemName ?? row.qboItemId}`,
    });
    return NextResponse.json({ row }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create mapping (chargeCode may already exist)" },
      { status: 400 }
    );
  }
}
