import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { dollarsToCents } from "@/lib/money";
import { logActivity, shipmentRef, snapshotChanges } from "@/lib/activity";

const createItemSchema = z.object({
  description: z.string().nullish(),
  numberOfPieces: z.number().int().nullish(),
  pieceType: z.string().nullish(),
  grossWeightLbs: z.number().nullish(),
  grossWeightKgs: z.number().nullish(),
  grossSizeCft: z.number().nullish(),
  grossSizeCbm: z.number().nullish(),
  declaredValue: z.union([z.string(), z.number()]).nullish(), // dollar amount, converted to cents below
  isVehicle: z.boolean().optional(),
  vehicleMake: z.string().nullish(),
  vehicleModel: z.string().nullish(),
  vehicleTitle: z.string().nullish(),
  vehicleState: z.string().nullish(),
});

/** POST /api/cargo-containers/[id]/items — create a new CargoItem under this container. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("cargo.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { id } = await params;
  const container = await prisma.cargoContainer.findUnique({ where: { id } });
  if (!container) {
    return NextResponse.json({ error: "Container not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = createItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body", issues: parsed.error.issues }, { status: 400 });
  }
  const data = parsed.data;

  let declaredValueCents: number | null;
  try {
    declaredValueCents = dollarsToCents(data.declaredValue ?? undefined);
  } catch {
    return NextResponse.json({ error: "Invalid declared value amount" }, { status: 400 });
  }

  const item = await prisma.cargoItem.create({
    data: {
      containerId: id,
      description: data.description ?? undefined,
      numberOfPieces: data.numberOfPieces ?? undefined,
      pieceType: data.pieceType ?? undefined,
      grossWeightLbs: data.grossWeightLbs ?? undefined,
      grossWeightKgs: data.grossWeightKgs ?? undefined,
      grossSizeCft: data.grossSizeCft ?? undefined,
      grossSizeCbm: data.grossSizeCbm ?? undefined,
      declaredValueCents: declaredValueCents ?? undefined,
      isVehicle: data.isVehicle ?? false,
      vehicleMake: data.vehicleMake ?? undefined,
      vehicleModel: data.vehicleModel ?? undefined,
      vehicleTitle: data.vehicleTitle ?? undefined,
      vehicleState: data.vehicleState ?? undefined,
    },
  });

  const ref = await shipmentRef(container.shipmentId);
  await logActivity({
    module: "cargo",
    action: "created",
    ...ref,
    summary: `Added a cargo item to shipment ${ref.recordLabel ?? ""}`.trim(),
    changes: snapshotChanges(item as unknown as Record<string, unknown>, ["containerId"]),
  });

  return NextResponse.json({ data: item }, { status: 201 });
}
