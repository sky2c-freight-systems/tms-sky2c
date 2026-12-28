import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { recomputeShipmentBillableStatus } from "@/lib/billing";
import { generateInvoiceNumber } from "@/lib/numbering";
import { autoSyncInvoiceIfPosted } from "@/lib/qbo";
import { logActivity } from "@/lib/activity";
import { formatCents } from "@/lib/money";

/**
 * POST /api/invoices/[id]/post — transitions an IN_PROGRESS invoice to POSTED, then
 * auto-syncs it to QuickBooks (no separate manual "Sync Now" needed for this invoice).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission("invoices.post");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { id } = await params;
  const existing = await prisma.arInvoice.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  if (existing.status !== "IN_PROGRESS") {
    return NextResponse.json(
      { error: `Invoice must be IN_PROGRESS to post (current status: ${existing.status})` },
      { status: 400 }
    );
  }

  // Backfills invoiceNo for invoices created before auto-numbering existed.
  const invoiceNo = existing.invoiceNo ?? (await generateInvoiceNumber(existing.fileNumber));

  const invoice = await prisma.arInvoice.update({
    where: { id },
    data: { status: "POSTED", invoiceNo },
  });
  await logActivity({
    module: "invoice",
    action: "posted",
    recordType: "shipment",
    recordId: invoice.shipmentId,
    recordLabel: invoice.fileNumber,
    summary: `Posted invoice ${invoice.invoiceNo} (${formatCents(invoice.totalChargeCents)}) on shipment ${invoice.fileNumber}`,
    detail: { invoiceId: invoice.id, invoiceNo: invoice.invoiceNo, amount: invoice.totalChargeCents / 100, status: invoice.status },
  });

  if (invoice.shipmentId) {
    await recomputeShipmentBillableStatus(invoice.shipmentId);
  }

  const qboSyncError = await autoSyncInvoiceIfPosted(invoice.id, invoice.status);

  return NextResponse.json({ ...invoice, qboSyncError });
}
