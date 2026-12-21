import { describe, expect, it, vi } from "vitest";
import type { AesHandoff } from "@/lib/aes/aesHandoff";
import { fieldsHash, type BlockedInput, type HandoffInput } from "@/lib/aes/audit";
import { processHandoffRequest } from "@/lib/aes/handoffRequest";
import { TEST_SCHEDULE_B } from "@/lib/aes/testFill";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const ACTOR = { userId: "u1", email: "admin@sky2c.com", name: "Admin" };
const META = { ip: null, userAgent: null, refererHost: null };

function handoff(environment: "cert" | "production"): AesHandoff {
  const fields = { SRN: "101063720", MOT: "30", COD: "HK", EDA: "12/20/26", isLine1: "Y", IT1_12: "GARMENTS", IT1_7: "250" };
  return {
    fileNumber: "101063720",
    shipmentId: "s1",
    fieldsHash: fieldsHash(fields),
    config: {
      enabled: true,
      environment,
      filingUrl: environment === "cert" ? "https://trade-test.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/createWeblinkFiling" : "https://trade.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/createWeblinkFiling",
      portalUrl: "https://ace-test.cbp.gov/",
      inquiryUrl: "https://trade-test.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/weblinkFilingInquiry",
      filerId: "943355318",
      forwarderClientId: "",
      notifyEmail: "",
      configError: null,
      configWarnings: [],
    },
    mapping: { srn: "101063720", fields, rows: [], advisories: [], lineCount: 1, counts: { mapped: 0, derived: 0, missing: 0, "not-in-tms": 0, warning: 0 } },
    inquiry: null,
  };
}

function run(environment: "cert" | "production", body: Record<string, unknown>) {
  const created: HandoffInput[] = [];
  const blocked: BlockedInput[] = [];
  const h = handoff(environment);
  const result = processHandoffRequest({ fileNumber: "101063720", kind: "FILING", action: "A", expectedHash: h.fieldsHash, ...body }, ACTOR, META, {
    buildHandoff: async () => h,
    createHandoff: async (input) => {
      created.push(input);
      return { submissionId: "sub1" };
    },
    recordBlocked: async (input) => {
      blocked.push(input);
    },
    newNonce: () => "nonce",
    now: () => new Date(Date.UTC(2026, 11, 12)),
  });
  return { result, created, blocked, h };
}

describe("test values on a filing", () => {
  it("sends TMS's fields unchanged when test values aren't asked for", async () => {
    const { result, created, h } = run("cert", {});
    const r = await result;
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    expect(r.body.fields).toEqual({ ...h.mapping.fields, FAC: "A" });
    expect(created[0].payloadHash).toBe(h.fieldsHash);
  });

  it("fills empty required fields with test values for the CBP test environment and records them", async () => {
    const { result, created } = run("cert", { testFill: true });
    const r = await result;
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    expect(r.body.fields).toMatchObject({ SRN: "101063720", COD: "HK", EDA: "12/20/26", IT1_12: "GARMENTS", IT1_13: TEST_SCHEDULE_B, AD0_2: "123456789", POE: "0901", FAC: "A" });
    const sent = Object.fromEntries(Object.entries(r.body.fields).filter(([k]) => k !== "FAC"));
    expect(created[0].payloadHash).toBe(fieldsHash(sent));
    expect(created[0].summary).toMatch(/with \d+ test values sent to CBP staging/);
    expect(created[0].advisories.join(" ")).toMatch(/Test values \(CBP test environment only\)/);
    expect(JSON.stringify(created[0].detail)).toContain(`IT1_13=${TEST_SCHEDULE_B}`);
  });

  it("refuses test values for CBP production and sends nothing", async () => {
    const { result, created, blocked } = run("production", { testFill: true, prodAcknowledged: true });
    const r = await result;
    expect(r.status).toBe(409);
    expect(r.status === 409 && r.body.reason).toBe("testFillLive");
    expect(created).toHaveLength(0);
    expect(blocked[0].summary).toMatch(/refused/);
  });
});

describe("no filing needed ($2,500 rule)", () => {
  const notNeeded = { decided: true, required: false, exemption: "NOEEI 30.37(a)", totalValueUsd: 1200, groups: [], reasons: [], undecidedReason: null };

  function runWith(body: Record<string, unknown>, extra: Record<string, unknown>, recordFilingSend?: (h: unknown, s: unknown) => Promise<void>) {
    const created: HandoffInput[] = [];
    const blocked: BlockedInput[] = [];
    const h = { ...handoff("cert"), ...extra };
    const result = processHandoffRequest({ fileNumber: "101063720", kind: "FILING", action: "A", expectedHash: h.fieldsHash, ...body }, ACTOR, META, {
      buildHandoff: async () => h,
      createHandoff: async (input) => {
        created.push(input);
        return { submissionId: "sub1" };
      },
      recordBlocked: async (input) => {
        blocked.push(input);
      },
      ...(recordFilingSend ? { recordFilingSend } : {}),
      newNonce: () => "nonce",
      now: () => new Date(Date.UTC(2026, 11, 12)),
    });
    return { result, created, blocked };
  }

  it("refuses to send and records why when no filing is needed", async () => {
    const { result, created, blocked } = runWith({}, { requirement: notNeeded });
    const r = await result;
    expect(r).toMatchObject({ status: 409, body: { reason: "notRequired" } });
    expect(created).toHaveLength(0);
    expect(blocked[0].type).toBe("HANDOFF_BLOCKED");
  });

  it("sends when File anyway is chosen, and notes it", async () => {
    const { result, created } = runWith({ fileAnyway: true }, { requirement: notNeeded });
    expect((await result).status).toBe(200);
    expect(JSON.stringify(created[0].detail)).toContain("fileAnyway");
  });

  it("never blocks test-value filings, so the AES Tests page and monkey work as before", async () => {
    const { result } = runWith({ testFill: true }, { requirement: notNeeded });
    expect((await result).status).toBe(200);
  });

  it("sends as today when a filing is needed or the rule can't decide", async () => {
    expect((await runWith({}, { requirement: { ...notNeeded, required: true, exemption: null } }).result).status).toBe(200);
    expect((await runWith({}, { requirement: { ...notNeeded, decided: false, required: true } }).result).status).toBe(200);
  });

  it("records the send in AesFiling, and still sends if that record fails", async () => {
    const seen: unknown[] = [];
    const ok = runWith({}, {}, async (_h, s) => {
      seen.push(s);
    });
    expect((await ok.result).status).toBe(200);
    expect(seen[0]).toMatchObject({ submissionId: "sub1", action: "A" });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing = runWith({}, {}, async () => {
      throw new Error("db down");
    });
    expect((await failing.result).status).toBe(200);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
