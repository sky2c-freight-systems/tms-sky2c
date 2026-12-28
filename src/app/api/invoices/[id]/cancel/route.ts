import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { recomputeShipmentBillableStatus } from "@/lib/billing";
import { logActivity } from "@/lib/activity";

/**
 * POST /api/invoices/[id]/cancel — transitions an IN_PROGRESS invoice to CANCELLED.
 * Only valid on invoices that are NOT yet POSTED.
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
      { error: `Invoice must be IN_PROGRESS to cancel (current status: ${existing.status})` },
      { status: 400 }
    );
  }

  const invoice = await prisma.arInvoice.update({ where: { id }, data: { status: "CANCELLED" } });
  await logActivity({
    module: "invoice",
    action: "cancelled",
    recordType: "shipment",
    recordId: invoice.shipmentId,
    recordLabel: invoice.fileNumber,
    summary: `Cancelled invoice ${invoice.invoiceNo ?? ""} on shipment ${invoice.fileNumber}`.replace(/\s+/g, " "),
    detail: { invoiceId: invoice.id, invoiceNo: invoice.invoiceNo, amount: invoice.totalChargeCents / 100, status: invoice.status },
  });

  if (invoice.shipmentId) {
    await recomputeShipmentBillableStatus(invoice.shipmentId);
  }

  return NextResponse.json(invoice);
}
