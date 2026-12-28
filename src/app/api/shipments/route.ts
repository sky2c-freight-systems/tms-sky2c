import { NextResponse } from "next/server";
import { z } from "zod";
import { DomesticType, ShipmentStatus, IncoTerms, TypeOfService, PaymentMethod, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { generateShipmentFileNumber } from "@/lib/numbering";
import { ZOHO_DIVISION_ID, ZOHO_BUS_LINE } from "@/lib/zohoShipmentSync";
import { dollarsToCents } from "@/lib/money";
import { autoCreateInvoiceForShipment, computeShipmentTotalChargesCents } from "@/lib/billing";
import { buildZohoTicketUrl } from "@/lib/zohoTicketUrl";
import { sendOrderConfirmationEmail } from "@/lib/orderConfirmationEmail";
import { extraFieldsToPrismaData, extraFieldsZodShape } from "@/lib/shipmentZohoSections";
import { sanitizeZohoFields } from "@/lib/shipmentLayoutFields";
import { escapeRegex } from "@/lib/mongoText";
import { LAYOUT_GROUPS } from "@/lib/zohoLayouts";
import { labelClientRefs, logActivity, snapshotChanges } from "@/lib/activity";
import { contactBelongsTo } from "@/lib/clientContacts";
import { ensureCommodity } from "@/lib/commodities";

const DEPARTMENT_NAME_BY_ID = new Map(LAYOUT_GROUPS.map((g) => [g.zohoDepartmentId, g.department]));

const DOMESTIC_TYPE_VALUES = Object.values(DomesticType) as [DomesticType, ...DomesticType[]];
const SHIPMENT_STATUS_VALUES = Object.values(ShipmentStatus) as [ShipmentStatus, ...ShipmentStatus[]];
const INCOTERMS_VALUES = Object.values(IncoTerms) as [IncoTerms, ...IncoTerms[]];
const TYPE_OF_SERVICE_VALUES = Object.values(TypeOfService) as [TypeOfService, ...TypeOfService[]];
const PAYMENT_METHOD_VALUES = Object.values(PaymentMethod) as [PaymentMethod, ...PaymentMethod[]];

function isDomesticType(value: string | null): value is DomesticType {
  return !!value && (DOMESTIC_TYPE_VALUES as string[]).includes(value);
}

function isShipmentStatus(value: string | null): value is ShipmentStatus {
  return !!value && (SHIPMENT_STATUS_VALUES as string[]).includes(value);
}

const LIST_SELECT = {
  id: true,
  fileNumber: true,
  status: true,
  domesticType: true,
  origin: true,
  destination: true,
  shipAt: true,
  createdAt: true,
  parentId: true,
  zohoLayoutName: true,
  zohoDepartmentId: true,
  accountId: true,
  shipperId: true,
  consigneeId: true,
  dryRun: true,
  totalChargesCents: true,
} satisfies Prisma.DomesticWarehouseShipmentSelect;

type ListShipment = Prisma.DomesticWarehouseShipmentGetPayload<{ select: typeof LIST_SELECT }>;

async function findTicketFileNumbers(q: string): Promise<string[]> {
  if (!/^\d{3,}$/.test(q)) return [];
  const prefix = `^${escapeRegex(q)}`;
  const rows = (await prisma.zohoSync.findRaw({
    filter: {
      $or: [{ zohoTicketNumber: { $regex: prefix } }, { zohoTicketId: { $regex: prefix } }],
      fileNumber: { $type: "string" },
    },
    options: { projection: { fileNumber: 1 }, limit: 200 },
  })) as unknown as { fileNumber?: string }[];
  return rows.map((r) => r.fileNumber).filter((f): f is string => !!f);
}

async function findRefFileNumbers(q: string): Promise<string[]> {
  const rows = (await prisma.domesticWarehouseShipment.findRaw({
    filter: { "zohoFields.cf_ref_number": { $regex: escapeRegex(q), $options: "i" } },
    options: { projection: { fileNumber: 1 }, limit: 500 },
  })) as unknown as { fileNumber?: string }[];
  return rows.map((r) => r.fileNumber).filter((f): f is string => !!f);
}

async function loadZohoListFields(ids: string[]): Promise<Map<string, { ref: string | null; type: string | null }>> {
  if (!ids.length) return new Map();
  const rows = (await prisma.domesticWarehouseShipment.findRaw({
    filter: { _id: { $in: ids.map((id) => ({ $oid: id })) } },
    options: { projection: { "zohoFields.cf_ref_number": 1, "zohoFields.cf_shipment_type_1": 1 } },
  })) as unknown as { _id: { $oid: string }; zohoFields?: { cf_ref_number?: unknown; cf_shipment_type_1?: unknown } }[];
  const text = (v: unknown) => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null);
  return new Map(rows.map((r) => [r._id.$oid, { ref: text(r.zohoFields?.cf_ref_number), type: text(r.zohoFields?.cf_shipment_type_1) }]));
}

export async function GET(request: Request) {
  try {
    await requirePermission("shipments.view");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status");
  const domesticTypeParam = searchParams.get("domesticType");
  const departmentParam = searchParams.get("department");
  const shipmentTypeParam = searchParams.get("shipmentType")?.trim().slice(0, 100) || null;
  const q = searchParams.get("q")?.trim().slice(0, 100) || undefined;
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const pageSize = Math.min(200, Math.max(1, Number(searchParams.get("pageSize") ?? "50") || 50));

  const filterWhere: Prisma.DomesticWarehouseShipmentWhereInput = {};
  if (isShipmentStatus(statusParam)) filterWhere.status = statusParam;
  if (isDomesticType(domesticTypeParam)) filterWhere.domesticType = domesticTypeParam;
  if (departmentParam === "NONE") {
    filterWhere.OR = [{ zohoDepartmentId: null }, { zohoDepartmentId: { isSet: false } }];
  } else if (departmentParam && DEPARTMENT_NAME_BY_ID.has(departmentParam)) {
    filterWhere.zohoDepartmentId = departmentParam;
  }

  const typeIdsPromise = shipmentTypeParam
    ? (prisma.domesticWarehouseShipment.findRaw({
        filter: {
          $and: [
            shipmentTypeParam === "NONE"
              ? { $or: [{ "zohoFields.cf_shipment_type_1": null }, { "zohoFields.cf_shipment_type_1": "" }] }
              : { "zohoFields.cf_shipment_type_1": shipmentTypeParam },
            { $or: [{ parentId: null }, { parentId: { $exists: false } }] },
          ],
        },
        options: { projection: { _id: 1 } },
      }) as unknown as Promise<{ _id: { $oid: string } }[]>)
    : null;

  const textWhere: Prisma.DomesticWarehouseShipmentWhereInput | null = q
    ? {
        OR: [
          { fileNumber: { contains: escapeRegex(q), mode: "insensitive" } },
          { origin: { contains: escapeRegex(q), mode: "insensitive" } },
          { destination: { contains: escapeRegex(q), mode: "insensitive" } },
        ],
      }
    : null;

  const [typeRows, ticketFiles, refFiles, matchingChildren] = await Promise.all([
    typeIdsPromise,
    q ? findTicketFileNumbers(q) : [],
    q ? findRefFileNumbers(q) : [],
    textWhere
      ? prisma.domesticWarehouseShipment.findMany({
          where: { AND: [textWhere, { parentId: { not: null } }] },
          select: { parentId: true },
          take: 500,
        })
      : [],
  ]);
  if (typeRows) filterWhere.id = { in: typeRows.map((r) => r._id.$oid) };

  const where: Prisma.DomesticWarehouseShipmentWhereInput = {};
  if (textWhere) {
    const extraFiles = [...new Set([...ticketFiles, ...refFiles])];
    where.OR = [...(textWhere.OR as Prisma.DomesticWarehouseShipmentWhereInput[]), ...(extraFiles.length ? [{ fileNumber: { in: extraFiles } }] : [])];
  }

  const isTopLevel: Prisma.DomesticWarehouseShipmentWhereInput = {
    OR: [{ parentId: null }, { parentId: { isSet: false } }],
  };
  const parentIds = [...new Set(matchingChildren.map((c) => c.parentId as string))];
  const topLevelWhere: Prisma.DomesticWarehouseShipmentWhereInput = parentIds.length
    ? { AND: [isTopLevel, filterWhere, { OR: [where, { id: { in: parentIds } }] }] }
    : { AND: [where, filterWhere, isTopLevel] };

  const [parents, total] = await Promise.all([
    prisma.domesticWarehouseShipment.findMany({
      where: topLevelWhere,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: LIST_SELECT,
    }),
    prisma.domesticWarehouseShipment.count({ where: topLevelWhere }),
  ]);
  const children: ListShipment[] = parents.length
    ? await prisma.domesticWarehouseShipment.findMany({
        where: { parentId: { in: parents.map((p) => p.id) } },
        orderBy: { createdAt: "asc" },
        select: LIST_SELECT,
      })
    : [];
  const items = [...parents, ...children];

  const clientIds = new Set<string>();
  for (const s of items) {
    if (s.shipperId) clientIds.add(s.shipperId);
    if (s.consigneeId) clientIds.add(s.consigneeId);
    if (s.accountId) clientIds.add(s.accountId);
  }
  const fileNumbers = items.map((s) => s.fileNumber);
  const [clients, zohoSyncRows, invoiceCounts, zohoListFields] = await Promise.all([
    clientIds.size
      ? prisma.client.findMany({ where: { id: { in: [...clientIds] } }, select: { id: true, name: true } })
      : [],
    fileNumbers.length
      ? prisma.zohoSync.findMany({
          where: { fileNumber: { in: fileNumbers } },
          select: { fileNumber: true, zohoTicketNumber: true, zohoTicketId: true },
        })
      : [],
    fileNumbers.length
      ? prisma.arInvoice.groupBy({ by: ["fileNumber"], where: { fileNumber: { in: fileNumbers } }, _count: { _all: true } })
      : [],
    loadZohoListFields(items.map((s) => s.id)),
  ]);
  const nameById = new Map(clients.map((c) => [c.id, c.name]));
  const zohoTicketByFileNumber = new Map(zohoSyncRows.map((z) => [z.fileNumber, z.zohoTicketNumber || z.zohoTicketId]));
  const zohoTicketIdByFileNumber = new Map(zohoSyncRows.map((z) => [z.fileNumber, z.zohoTicketId]));
  const invoiceCountByFileNumber = new Map(invoiceCounts.map((i) => [i.fileNumber, i._count._all]));

  const toRow = (s: ListShipment) => ({
    ...s,
    shipperName: s.shipperId ? (nameById.get(s.shipperId) ?? null) : null,
    consigneeName: s.consigneeId ? (nameById.get(s.consigneeId) ?? null) : null,
    accountName: s.accountId ? (nameById.get(s.accountId) ?? null) : null,
    zohoTicketNumber: zohoTicketByFileNumber.get(s.fileNumber) ?? null,
    zohoTicketUrl: buildZohoTicketUrl(zohoTicketIdByFileNumber.get(s.fileNumber)),
    invoiceCount: invoiceCountByFileNumber.get(s.fileNumber) ?? 0,
    departmentName: s.zohoDepartmentId ? (DEPARTMENT_NAME_BY_ID.get(s.zohoDepartmentId) ?? null) : null,
    quoteAmountCents: computeShipmentTotalChargesCents(s.dryRun, s.totalChargesCents),
    refNumber: zohoListFields.get(s.id)?.ref ?? null,
    shipmentType: zohoListFields.get(s.id)?.type ?? null,
  });
  const data = parents.map((p) => ({
    ...toRow(p),
    children: children.filter((c) => c.parentId === p.id).map(toRow),
  }));

  return NextResponse.json({ items: data, total, page, pageSize });
}

const dollarAmount = z.union([z.string(), z.number()]).nullish();

const createShipmentSchema = z.object({
  domesticType: z.enum(DOMESTIC_TYPE_VALUES),
  divisionId: z.number().int().nullish(),
  busLine: z.number().int().nullish(),
  accountId: z.string().nullish(),
  contactId: z.string().nullish(),
  cargoHsCodes: z.array(z.string().trim().max(20)).max(200).optional(),
  shipperId: z.string().nullish(),
  consigneeId: z.string().nullish(),
  notifyPartyId: z.string().nullish(),
  soldToId: z.string().nullish(),
  shipToId: z.string().nullish(),
  carrierId: z.string().nullish(),
  placeOfReceipt: z.string().nullish(),
  origin: z.string().nullish(),
  destination: z.string().nullish(),
  country: z.string().nullish(),
  placeOfDelivery: z.string().nullish(),
  incoTerms: z.enum(INCOTERMS_VALUES).nullish(),
  proNumber: z.string().nullish(),
  bolNumber: z.string().nullish(),
  typeOfService: z.enum(TYPE_OF_SERVICE_VALUES).nullish(),
  otherReference: z.string().nullish(),
  paymentMethod: z.enum(PAYMENT_METHOD_VALUES).nullish(),
  transitStartAt: z.string().nullish(),
  transitEndAt: z.string().nullish(),
  shipAt: z.string().nullish(),
  cutoffAt: z.string().nullish(),
  etaAt: z.string().nullish(),
  atdAt: z.string().nullish(),
  cargoDescription: z.string().nullish(),
  insurance: z.string().nullish(),
  insuranceValue: dollarAmount,
  codFee: dollarAmount,
  dryRun: z.string().nullish(),
  totalCharges: dollarAmount,
  serviceLevel: z.string().nullish(),
  ...extraFieldsZodShape,
  zohoLayoutName: z.string().nullish(),
  zohoFields: z.record(z.string(), z.unknown()).nullish(),
});

function toDateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date value: ${value}`);
  return d;
}

/**
 * POST /api/shipments — create. divisionId/busLine default to 20/65 (see
 * src/lib/zohoShipmentSync.ts, shared with the Zoho webhook). Dollar amounts (insuranceValue/codFee/totalCharges) are
 * accepted as strings and converted to cents here — the client-side conversion, if any,
 * is never trusted. status always starts SCHEDULED; createdBy/username come from the session.
 */
export async function POST(request: Request) {
  let session;
  try {
    session = await requirePermission("shipments.create");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const body = await request.json().catch(() => null);
  const parsed = createShipmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body", issues: parsed.error.issues }, { status: 400 });
  }
  const data = parsed.data;

  let insuranceValueCents: number | null;
  let codFeeCents: number | null;
  let totalChargesCents: number | null;
  let transitStartAt: Date | null;
  let transitEndAt: Date | null;
  let shipAt: Date | null;
  let cutoffAt: Date | null;
  let etaAt: Date | null;
  let atdAt: Date | null;
  let extraData: Record<string, unknown>;
  try {
    extraData = extraFieldsToPrismaData(data);
    insuranceValueCents = dollarsToCents(data.insuranceValue ?? undefined);
    codFeeCents = dollarsToCents(data.codFee ?? undefined);
    totalChargesCents = dollarsToCents(data.totalCharges ?? undefined);
    transitStartAt = toDateOrNull(data.transitStartAt);
    transitEndAt = toDateOrNull(data.transitEndAt);
    shipAt = toDateOrNull(data.shipAt);
    cutoffAt = toDateOrNull(data.cutoffAt);
    etaAt = toDateOrNull(data.etaAt);
    atdAt = toDateOrNull(data.atdAt);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Invalid value" }, { status: 400 });
  }

  const divisionId = data.divisionId ?? ZOHO_DIVISION_ID;
  const busLine = data.busLine ?? ZOHO_BUS_LINE;
  // Same series as Zoho-created shipments (101060000, ...), whatever the division/bus line.
  if (data.contactId && !(await contactBelongsTo(data.contactId, data.accountId))) {
    return NextResponse.json({ error: "The contact must belong to the shipment's Account." }, { status: 400 });
  }
  const fileNumber = await generateShipmentFileNumber();

  const shipment = await prisma.domesticWarehouseShipment.create({
    data: {
      fileNumber,
      divisionId,
      busLine,
      username: session.displayName ?? session.email,
      status: "SCHEDULED",
      domesticType: data.domesticType,
      accountId: data.accountId ?? undefined,
      contactId: data.contactId ?? undefined,
      cargoHsCodes: data.cargoHsCodes ?? [],
      shipperId: data.shipperId ?? undefined,
      consigneeId: data.consigneeId ?? undefined,
      notifyPartyId: data.notifyPartyId ?? undefined,
      soldToId: data.soldToId ?? undefined,
      shipToId: data.shipToId ?? undefined,
      carrierId: data.carrierId ?? undefined,
      placeOfReceipt: data.placeOfReceipt ?? undefined,
      origin: data.origin ?? undefined,
      destination: data.destination ?? undefined,
      country: data.country ?? undefined,
      placeOfDelivery: data.placeOfDelivery ?? undefined,
      incoTerms: data.incoTerms ?? undefined,
      proNumber: data.proNumber ?? undefined,
      bolNumber: data.bolNumber ?? undefined,
      typeOfService: data.typeOfService ?? undefined,
      otherReference: data.otherReference ?? undefined,
      paymentMethod: data.paymentMethod ?? undefined,
      transitStartAt: transitStartAt ?? undefined,
      transitEndAt: transitEndAt ?? undefined,
      shipAt: shipAt ?? undefined,
      cutoffAt: cutoffAt ?? undefined,
      etaAt: etaAt ?? undefined,
      atdAt: atdAt ?? undefined,
      cargoDescription: data.cargoDescription ?? undefined,
      insurance: data.insurance ?? undefined,
      dryRun: data.dryRun ?? undefined,
      insuranceValueCents: insuranceValueCents ?? undefined,
      codFeeCents: codFeeCents ?? undefined,
      totalChargesCents: totalChargesCents ?? undefined,
      serviceLevel: data.serviceLevel ?? undefined,
      zohoLayoutName: data.zohoLayoutName ?? undefined,
      zohoFields: data.zohoFields ? sanitizeZohoFields(data.zohoFields) : undefined,
      ...(extraData as Partial<Prisma.DomesticWarehouseShipmentCreateInput>),
      createdBy: session.userId,
    },
  });
  await ensureCommodity(shipment.cargoDescription, session.displayName ?? session.email ?? null);

  await logActivity({
    module: "shipment",
    action: "created",
    recordId: shipment.id,
    recordLabel: shipment.fileNumber,
    summary: `Created shipment ${shipment.fileNumber}`,
    changes: await labelClientRefs(snapshotChanges(shipment as unknown as Record<string, unknown>, ["fileNumber", "createdBy", "divisionId", "busLine", "username"])),
  });

  await autoCreateInvoiceForShipment(shipment);

  await sendOrderConfirmationEmail(shipment, {});

  return NextResponse.json({ data: shipment }, { status: 201 });
}
