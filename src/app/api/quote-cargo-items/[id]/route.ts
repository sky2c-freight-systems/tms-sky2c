import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { dollarsToCents } from "@/lib/money";
import { diffChanges, logActivity, snapshotChanges } from "@/lib/activity";

const updateCargoItemSchema = z.object({
  description: z.string().nullish(),
  numberOfPieces: z.number().int().nullish(),
  pieceType: z.string().nullish(),
  grossWeightLbs: z.number().nullish(),
  grossSizeCft: z.number().nullish(),
  declaredValue: z.union([z.string(), z.number()]).nullish(),
});

/** PATCH /api/quote-cargo-items/[id] — update a single QuoteCargoItem row. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("quotes.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { id } = await params;
  const existing = await prisma.quoteCargoItem.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Cargo item not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateCargoItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body", issues: parsed.error.issues }, { status: 400 });
  }
  const data = parsed.data;

  let declaredValueCents: number | null | undefined;
  try {
    if ("declaredValue" in data) declaredValueCents = dollarsToCents(data.declaredValue ?? undefined);
  } catch {
    return NextResponse.json({ error: "Invalid declared value" }, { status: 400 });
  }

  const update: Prisma.QuoteCargoItemUpdateInput = {
    description: data.description,
    numberOfPieces: data.numberOfPieces,
    pieceType: data.pieceType,
    grossWeightLbs: data.grossWeightLbs,
    grossSizeCft: data.grossSizeCft,
  };
  if (declaredValueCents !== undefined) update.declaredValueCents = declaredValueCents;

  for (const key of Object.keys(update) as (keyof typeof update)[]) {
    if (update[key] === undefined) delete update[key];
  }

  const item = await prisma.quoteCargoItem.update({ where: { id }, data: update });
  await logActivity({
    module: "quote",
    action: "cargo_updated",
    recordType: "quote",
    recordId: existing.quoteId,
    summary: "Edited a cargo line on a quote",
    changes: diffChanges(existing as unknown as Record<string, unknown>, update as Record<string, unknown>),
  });
  return NextResponse.json(item);
}

/** DELETE /api/quote-cargo-items/[id] — remove a single QuoteCargoItem row. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("quotes.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { id } = await params;
  const existing = await prisma.quoteCargoItem.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Cargo item not found" }, { status: 404 });
  }

  await prisma.quoteCargoItem.delete({ where: { id } });
  await logActivity({
    module: "quote",
    action: "cargo_deleted",
    recordType: "quote",
    recordId: existing.quoteId,
    summary: "Deleted a cargo line from a quote",
    changes: snapshotChanges(existing as unknown as Record<string, unknown>, ["quoteId"]),
  });
  return NextResponse.json({ ok: true });
}
