import type { DomesticWarehouseShipment, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { LAYOUT_GROUPS } from "@/lib/zohoLayouts";
import { asZohoFields } from "@/lib/shipmentLayoutFields";
import { awbShipmentUpdate, buildHawbData, formatMasterAwb, normalizeAwbForm, type AwbFormValues, type AwbKind } from "@/lib/pdf/hawbData";
import { hawb } from "@/lib/pdf/templates/hawb";
import { renderHtmlToPdf } from "@/lib/pdf/renderToPdf";
import { logActivity } from "@/lib/activity";

export const HAWB_DOC_TYPE = "hawb";
export const MAWB_DOC_TYPE = "mawb";
export const AWB_DOC_TYPE: Record<AwbKind, string> = { hawb: HAWB_DOC_TYPE, mawb: MAWB_DOC_TYPE };

const AIR_OPS_GROUP = LAYOUT_GROUPS.find((g) => g.department === "Air Ops");
const AIR_OPS_LAYOUT_NAMES = new Set(AIR_OPS_GROUP?.layouts.map((l) => l.name) ?? []);

export function isAirOpsShipment(s: Pick<DomesticWarehouseShipment, "zohoDepartmentId" | "zohoLayoutName">): boolean {
  if (AIR_OPS_GROUP && s.zohoDepartmentId === AIR_OPS_GROUP.zohoDepartmentId) return true;
  return !!s.zohoLayoutName && AIR_OPS_LAYOUT_NAMES.has(s.zohoLayoutName);
}

async function baseData(kind: AwbKind, shipment: DomesticWarehouseShipment, signedBy: string | null): Promise<AwbFormValues> {
  const ids = [shipment.shipperId, shipment.consigneeId].filter((id): id is string => !!id);
  const clients = ids.length
    ? await prisma.client.findMany({ where: { id: { in: ids } }, select: { id: true, clientId: true } })
    : [];
  const clientIdOf = (id: string | null) => clients.find((c) => c.id === id)?.clientId ?? null;
  return buildHawbData(
    shipment,
    signedBy,
    { shipperCode: clientIdOf(shipment.shipperId), consigneeCode: clientIdOf(shipment.consigneeId) },
    new Date(),
    kind
  );
}

export async function awbFormDefaults(kind: AwbKind, shipment: DomesticWarehouseShipment, signedBy: string | null): Promise<AwbFormValues> {
  return baseData(kind, shipment, signedBy);
}

export async function generateAwb(
  kind: AwbKind,
  shipment: DomesticWarehouseShipment,
  signedBy: string | null,
  userId?: string,
  form?: AwbFormValues
) {
  const initial = await baseData(kind, shipment, signedBy);
  const data = form ? normalizeAwbForm(form) : initial;
  const update = form ? awbShipmentUpdate(kind, initial, data) : null;
  if (update) {
    for (const [column, label] of [["shipperId", "Shipper (client)"], ["consigneeId", "Consignee (client)"]] as const) {
      const id = update.columns[column];
      if (!id) continue;
      const exists = await prisma.client.count({ where: { id } });
      if (!exists) {
        delete update.columns[column];
        update.saved = update.saved.filter((s) => s !== label);
      }
    }
  }

  const pdf = await renderHtmlToPdf(hawb(data, kind));
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const number = (kind === "mawb" ? formatMasterAwb(data.awb, data.departureAirport) : data.hawbNumber) || shipment.fileNumber;
  const fileName = `${kind.toUpperCase()}_${number.replace(/[^\w.-]+/g, "_")}_${stamp}.pdf`;

  const createDoc = prisma.generatedDocument.create({
    data: {
      shipmentId: shipment.id,
      fileNumber: shipment.fileNumber,
      docType: AWB_DOC_TYPE[kind],
      fileName,
      pdf: new Uint8Array(pdf),
      dataHash: "",
      source: "MANUAL",
      createdBy: userId,
    },
    select: { id: true, fileName: true, source: true, createdAt: true },
  });

  const log = (docId: string, saved: string[]) =>
    logActivity({
      module: "document",
      action: "generated",
      recordType: "shipment",
      recordId: shipment.id,
      recordLabel: shipment.fileNumber,
      summary: `Generated ${kind.toUpperCase()} ${fileName} for shipment ${shipment.fileNumber}${saved.length ? ` and saved ${saved.join(", ")} to the shipment` : ""}`,
      detail: { documentId: docId, fileName, kind },
    });

  if (!update || update.saved.length === 0) {
    const doc = await createDoc;
    await log(doc.id, []);
    return { doc, saved: [] as string[] };
  }

  const zohoFields =
    Object.keys(update.zohoFields).length > 0
      ? ({ ...asZohoFields(shipment.zohoFields), ...update.zohoFields } as Prisma.InputJsonValue)
      : undefined;
  const [doc] = await prisma.$transaction([
    createDoc,
    prisma.domesticWarehouseShipment.update({
      where: { id: shipment.id },
      data: { ...update.columns, ...(zohoFields ? { zohoFields } : {}), updatedBy: userId ?? null },
      select: { id: true },
    }),
  ]);
  await log(doc.id, update.saved);
  return { doc, saved: update.saved };
}

export async function listAwbs(kind: AwbKind, shipmentId: string) {
  return prisma.generatedDocument.findMany({
    where: { shipmentId, docType: AWB_DOC_TYPE[kind] },
    orderBy: { createdAt: "desc" },
    select: { id: true, fileName: true, source: true, createdAt: true },
  });
}
