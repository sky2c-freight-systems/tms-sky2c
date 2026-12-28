import { describe, expect, it, vi } from "vitest";
import { recordReturn, type AuditDb } from "@/lib/aes/audit";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const NONCE = "abcdefghijklmnopqrstuv";

function db(withFiling: boolean) {
  const events: Array<Record<string, unknown>> = [];
  const filingUpdates: Array<Record<string, unknown>> = [];
  const versionUpdates: Array<Record<string, unknown>> = [];
  const base = {
    aesSubmission: {
      findUnique: async () => ({ id: "sub1", fileNumber: "101064657", kind: "FILING", srn: "101064657", shipmentId: "ship1", environment: "cert" }),
      updateMany: async () => ({ count: 1 }),
    },
    aesAuditEvent: { create: async ({ data }: { data: Record<string, unknown> }) => events.push(data) },
    $transaction: async () => undefined,
  };
  const filing = {
    aesFiling: { updateMany: async (a: Record<string, unknown>) => { filingUpdates.push(a); return { count: 1 }; } },
    aesFilingVersion: { updateMany: async (a: Record<string, unknown>) => { versionUpdates.push(a); return { count: 1 }; } },
  };
  return { db: (withFiling ? { ...base, ...filing } : base) as unknown as AuditDb, events, filingUpdates, versionUpdates };
}

const META = { ip: null, userAgent: null, refererHost: null };

describe("CBP return and the AES filing record", () => {
  it("copies the ITN and status onto AesFiling and the send version", async () => {
    const d = db(true);
    const r = await recordReturn({ nonce: NONCE, outcome: "success", fileNumber: "101064657", method: "GET", params: [["ITN", "X20261217000001"], ["STA", "A"]], meta: META }, d.db);
    expect(r).toMatchObject({ matched: true, first: true });
    expect(d.versionUpdates[0]).toMatchObject({ where: { submissionId: "sub1", event: "SENT" }, data: { itn: "X20261217000001", sta: "A", outcome: "SUCCESS" } });
    expect(d.filingUpdates[0]).toMatchObject({ where: { shipmentId: "ship1", lastSubmissionId: "sub1" }, data: { status: "ACCEPTED", itn: "X20261217000001", sta: "A" } });
    expect(d.events[0].type).toBe("CBP_RETURN");
  });

  it("works exactly as before without the filing collections", async () => {
    const d = db(false);
    const r = await recordReturn({ nonce: NONCE, outcome: "success", fileNumber: "101064657", method: "GET", params: [["ITN", "X20261217000001"]], meta: META }, d.db);
    expect(r).toMatchObject({ matched: true, first: true, capped: false, submissionId: "sub1" });
    expect(d.events).toHaveLength(1);
  });
});
