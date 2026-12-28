import { NextResponse } from "next/server";
import { z } from "zod";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { ShipmentNotFoundError } from "@/lib/pdf/documentData";
import { renderDocumentPdf } from "@/lib/pdf/renderDocument";
import { docTypeLabel, isDocType } from "@/lib/pdf/documentTypes";
import { sendMail } from "@/lib/mailer";
import { logActivity } from "@/lib/activity";

interface RouteParams {
  params: Promise<{ fileNumber: string; docType: string }>;
}

const bodySchema = z.object({
  copies: z.number().int().positive().optional(),
});

/**
 * POST /api/shipments/[fileNumber]/documents/[docType]/email
 * Body: { copies?: number } — accepted for parity with Print/Save as PDF, unused for email.
 *
 * Emails the rendered PDF to the shipment's Account client's emailAddress.
 */
export async function POST(request: Request, { params }: RouteParams) {
  try {
    await requirePermission("documents.email");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { fileNumber, docType } = await params;

  if (!isDocType(docType)) {
    return NextResponse.json({ error: `Unknown document type: ${docType}` }, { status: 400 });
  }

  const parsedBody = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsedBody.success) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const { pdf, data } = await renderDocumentPdf(fileNumber, docType);

    const recipient = data.account?.emailAddress;
    if (!recipient) {
      return NextResponse.json(
        { error: "This shipment's Account client has no email address on file" },
        { status: 400 }
      );
    }

    const label = docTypeLabel(docType);
    await sendMail({
      to: recipient,
      subject: `${fileNumber}_${label}`,
      text: `Please find the ${label} for file ${fileNumber} attached.`,
      attachments: [
        {
          filename: `${fileNumber}_${docType}.pdf`,
          content: pdf,
          contentType: "application/pdf",
        },
      ],
    });

    await logActivity({
      module: "document",
      action: "emailed",
      recordType: "shipment",
      recordLabel: fileNumber,
      summary: `Emailed the ${label} for shipment ${fileNumber} to ${recipient}`,
      detail: { docType, to: recipient },
    });

    return NextResponse.json({ sent: true });
  } catch (err) {
    if (err instanceof ShipmentNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    console.error(`[documents/${docType}/email] failed for ${fileNumber}:`, err);
    return NextResponse.json({ error: "Failed to send email" }, { status: 500 });
  }
}
