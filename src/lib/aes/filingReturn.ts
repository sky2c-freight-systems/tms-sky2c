import type { AesFilingStatus, PrismaClient } from "@prisma/client";
import { decodeSta } from "@/lib/aes/aesStatus";

export type FilingReturnDb = Pick<PrismaClient, "aesFiling" | "aesFilingVersion">;

export interface FilingReturn {
  submissionId: string;
  shipmentId: string;
  kind: "FILING" | "INQUIRY";
  outcome: "SUCCESS" | "FAILURE" | "STATUS";
  itn: string | null;
  sta: string | null;
  returnedAt: Date;
}

export function filingStatusFromReturn(r: Pick<FilingReturn, "outcome" | "itn" | "sta">): AesFilingStatus | null {
  const label = decodeSta(r.sta).label;
  if (label === "ACCEPTED") return "ACCEPTED";
  if (label === "REJECTED") return "REJECTED";
  if (label === "OTHER") return "OTHER";
  if (r.itn) return "ACCEPTED";
  if (r.outcome === "FAILURE") return "OTHER";
  return null;
}

export async function syncFilingFromReturn(db: FilingReturnDb, r: FilingReturn): Promise<void> {
  const status = filingStatusFromReturn(r);
  const update = {
    ...(status ? { status } : {}),
    ...(r.itn ? { itn: r.itn } : {}),
    ...(r.sta !== null ? { sta: r.sta } : {}),
    returnedAt: r.returnedAt,
  };
  if (r.kind === "FILING") {
    await db.aesFilingVersion.updateMany({
      where: { submissionId: r.submissionId, event: "SENT" },
      data: { itn: r.itn, sta: r.sta, outcome: r.outcome, returnedAt: r.returnedAt },
    });
    await db.aesFiling.updateMany({ where: { shipmentId: r.shipmentId, lastSubmissionId: r.submissionId }, data: update });
    return;
  }
  await db.aesFiling.updateMany({ where: { shipmentId: r.shipmentId }, data: update });
}
