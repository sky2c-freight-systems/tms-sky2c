import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import type { Permission } from "@/lib/permissions";
import { AWB_DOC_TYPE, awbFormDefaults, generateAwb, isAirOpsShipment, listAwbs } from "@/lib/hawb";
import { AWB_FORM_KEYS, AWB_LINE_KEYS, type AwbFormValues, type AwbKind } from "@/lib/pdf/hawbData";

const lineSchema = z.object(Object.fromEntries(AWB_LINE_KEYS.map((k) => [k, z.string().max(500).default("")])) as Record<(typeof AWB_LINE_KEYS)[number], z.ZodDefault<z.ZodString>>);

const formSchema = z.object({
  ...(Object.fromEntries(AWB_FORM_KEYS.map((k) => [k, z.string().max(2000)])) as Record<(typeof AWB_FORM_KEYS)[number], z.ZodString>),
  lines: z.array(lineSchema).max(40),
});

const bodySchema = z.object({ form: formSchema.optional() });

async function session(permission: Permission) {
  try {
    return { s: await requirePermission(permission), denied: null };
  } catch (err) {
    return { s: null, denied: accessErrorResponse(err) };
  }
}

export async function awbList(kind: AwbKind, fileNumber: string) {
  const { s, denied } = await session("documents.view");
  if (!s) return denied;
  const shipment = await prisma.domesticWarehouseShipment.findUnique({ where: { fileNumber } });
  if (!shipment) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const signedBy = s.displayName ?? s.email ?? null;
  const [data, { form, booking }] = await Promise.all([listAwbs(kind, shipment.id), awbFormDefaults(kind, shipment, signedBy)]);
  return NextResponse.json({ data, form, booking });
}

export async function awbGenerate(kind: AwbKind, request: Request, fileNumber: string) {
  const { s, denied } = await session("documents.generate");
  if (!s) return denied;
  const label = kind.toUpperCase();
  const raw = await request.text();
  let parsed: z.infer<typeof bodySchema> = {};
  if (raw.trim()) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const result = bodySchema.safeParse(json);
    if (!result.success) return NextResponse.json({ error: "Some fields are too long or invalid" }, { status: 400 });
    parsed = result.data;
  }
  const shipment = await prisma.domesticWarehouseShipment.findUnique({ where: { fileNumber } });
  if (!shipment) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!isAirOpsShipment(shipment)) {
    return NextResponse.json({ error: `${label} generation is only for Air Ops shipments` }, { status: 400 });
  }
  try {
    const { doc, saved } = await generateAwb(
      kind,
      shipment,
      s.displayName ?? s.email ?? null,
      s.userId,
      parsed.form as AwbFormValues | undefined
    );
    return NextResponse.json({ data: doc, saved }, { status: 201 });
  } catch (err) {
    console.error(`[${kind}] generation failed for ${fileNumber}:`, err);
    return NextResponse.json({ error: `Failed to generate ${label}` }, { status: 500 });
  }
}

export async function awbPdf(kind: AwbKind, request: Request, fileNumber: string, id: string) {
  const { s, denied } = await session("documents.view");
  if (!s) return denied;
  if (!/^[0-9a-f]{24}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const doc = await prisma.generatedDocument.findFirst({
    where: { id, fileNumber, docType: AWB_DOC_TYPE[kind] },
    select: { fileName: true, pdf: true },
  });
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new NextResponse(new Uint8Array(doc.pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${doc.fileName}"`,
    },
  });
}
