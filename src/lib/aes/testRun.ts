import type { ShipmentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildAesHandoff } from "@/lib/aes/aesHandoff";
import { buildEffectiveHandoff } from "@/lib/aes/aesFiling";
import { getShipmentAudit } from "@/lib/aes/audit";
import { decodeSta, summarizeAesStatus } from "@/lib/aes/aesStatus";
import type { TestRunItem } from "@/lib/aes/testRunView";

export const TEST_RUN_LAYOUTS = ["Via Warehouse", "Direct to Port"];
export const TEST_RUN_MAX_FILES = 25;

export async function loadTestRunItem(fileNumber: string, opts: { userEmail: string | null | undefined; baseUrl: string }): Promise<TestRunItem> {
  const handoff = await buildEffectiveHandoff(() => buildAesHandoff(fileNumber, opts));
  if (!handoff) {
    return { fileNumber, found: false, fieldsHash: "", missing: 0, lineCount: 0, destination: "", label: null, sta: null, itn: null, returnedAt: null, lastFiledAt: null, pendingInquiryAt: null };
  }
  const audit = await getShipmentAudit(fileNumber);
  const summary = summarizeAesStatus(audit.submissions);
  return {
    fileNumber,
    found: true,
    fieldsHash: handoff.fieldsHash,
    missing: handoff.mapping.rows.filter((r) => r.required && (r.status === "missing" || r.status === "not-in-tms")).length,
    lineCount: handoff.mapping.lineCount,
    destination: handoff.mapping.fields.COD ?? "",
    label: summary.latest?.label ?? null,
    sta: summary.latest?.sta ?? null,
    itn: summary.itn,
    returnedAt: summary.latest?.returnedAt ?? null,
    lastFiledAt: summary.lastFiling?.createdAt ?? null,
    pendingInquiryAt: summary.pendingInquiry?.createdAt ?? null,
  };
}

export async function nextTestRunFiles(status: ShipmentStatus, limit: number, exclude: Set<string>): Promise<string[]> {
  const rows = await prisma.domesticWarehouseShipment.findMany({
    where: { status, zohoLayoutName: { in: TEST_RUN_LAYOUTS }, OR: [{ parentId: null }, { parentId: { isSet: false } }] },
    select: { fileNumber: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const candidates = rows.map((r) => r.fileNumber).filter((f) => !exclude.has(f));
  if (candidates.length === 0) return [];
  const answered = await prisma.aesSubmission.findMany({
    where: { fileNumber: { in: candidates }, returnedAt: { not: null } },
    select: { fileNumber: true, itnReported: true, staReported: true },
  });
  const accepted = new Set(answered.filter((s) => s.itnReported || decodeSta(s.staReported).label === "ACCEPTED").map((s) => s.fileNumber));
  return candidates.filter((f) => !accepted.has(f)).slice(0, limit);
}
