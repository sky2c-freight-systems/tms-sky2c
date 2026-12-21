import { describe, expect, it, vi } from "vitest";
import { buildWeblinkFields, type AesMappingInput, type AesParty } from "@/lib/aes/weblinkFields";
import type { AesHandoff } from "@/lib/aes/aesHandoff";
import { fieldsHash } from "@/lib/aes/audit";
import { applyFilingEdits, effectiveFrom, markFilingNotRequired, recordFilingSend, saveFilingChanges, type FilingDb, type FilingEdit } from "@/lib/aes/aesFiling";
import { filingStatusFromReturn, syncFilingFromReturn } from "@/lib/aes/filingReturn";
import { buildFilingCard } from "@/lib/aes/filingCard";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const party = (o: Partial<AesParty>): AesParty => ({
  clientId: "X1", name: "", street: null, addressLine1: null, addressLine2: null, city: null, state: null,
  zipCode: null, country: null, telephone: null, contact: null, contactLastName: null, ...o,
});

const input: AesMappingInput = {
  shipment: {
    fileNumber: "101064657", domesticType: "TRUCK", zohoLayoutName: null, serviceType: null, bolNumber: "BOL7700126", proNumber: "PRO7700126",
    country: "China", destination: "Shanghai, China", placeOfReceipt: "San Leandro, CA", origin: "Oakland, CA", placeOfDelivery: null,
    shipAt: new Date("2026-12-21T17:00:00Z"), preferredPickupAt: null, pickupScheduleAt: null, etaAt: null, cargoDescription: "Industrial pump parts",
    grossWeightLbs: 2200, carrierPicklist: null, zohoAwb: null, consigneeDetails: null, palletsDimensions: "4 @ 48x40x50",
  },
  shipper: null,
  account: party({ clientId: "A1", name: "AES TEST EXPORTER INC", street: "2200 Alvarado St", city: "San Leandro", state: "CA", zipCode: "94577", country: "US", telephone: "5105550142", contact: "Maria", contactLastName: "Lopez", idNumber: "123456789", idType: "E" }),
  consignee: party({ clientId: "B1", name: "AES TEST CONSIGNEE CO LTD", street: "1088 Pudong Avenue", addressLine2: "Building 3, Floor 12", city: "Shanghai", country: "China", zipCode: "200120", telephone: "862155550100", contact: "Wei", contactLastName: "Zhang" }),
  shipTo: null,
  carrier: party({ clientId: "T1", name: "Bay Trucking" }),
  forwarder: party({ clientId: "", name: "SKY 2 C FREIGHT SYSTEMS INC", street: "1500 ATLANTIC ST", city: "UNION CITY", state: "CA", zipCode: "94587", country: "US", telephone: "5107433300" }),
  filerId: "943355318",
  containers: [{ containerNumber: "MSKU1234567", seal1: "S1", items: [{ description: "Industrial pump parts", numberOfPieces: 4, pieceType: null, grossWeightLbs: 2200, grossWeightKgs: 997.9, declaredValueCents: 450000, isVehicle: false, vehicleMake: null, vehicleModel: null, vehicleTitle: null, vehicleState: null }] }],
  portOfExportCode: "2811",
  portOfUnladingCode: "57035",
  pickupLocation: { name: "San Leandro, CA", code: null, state: "CA", country: "US", matched: false },
  originPort: { name: "Oakland, CA", code: "2811", state: "CA", country: "US", matched: true },
  destinationPort: { name: "Shanghai, China", code: "57035", state: null, country: "China", matched: true },
  responseEmail: "ops@sky2c.com",
  successUrl: "https://tms/s",
  failureUrl: "https://tms/f",
  today: new Date("2026-12-17T00:00:00Z"),
};


function baseHandoff(o: Partial<AesMappingInput> = {}): AesHandoff {
  const mapping = buildWeblinkFields({ ...input, ...o });
  return {
    fileNumber: "101064657",
    shipmentId: "ship1",
    fieldsHash: fieldsHash(mapping.fields),
    config: { enabled: true, environment: "cert", filingUrl: "https://x/cert/f", portalUrl: "https://ace-test.cbp.gov/", inquiryUrl: "https://x/cert/i", filerId: "943355318", forwarderClientId: "", notifyEmail: "", configError: null, configWarnings: [] },
    mapping,
    inquiry: null,
  };
}

const edit = (code: string, value: string, tmsValue = ""): FilingEdit => ({ code, value, tmsValue, by: "Admin", at: "2026-12-17T00:00:00.000Z" });

type Row = Record<string, unknown> & { id: string; shipmentId: string; updatedAt: Date };

function fakeDb() {
  const filings: Row[] = [];
  const versions: Array<Record<string, unknown>> = [];
  let n = 0;
  let clock = Date.UTC(2026, 11, 17);
  const tick = () => new Date((clock += 1000));
  const apply = (row: Row, data: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === "object" && "increment" in (v as object)) row[k] = ((row[k] as number) ?? 0) + (v as { increment: number }).increment;
      else row[k] = v;
    }
    row.updatedAt = tick();
  };
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) => Object.entries(where).every(([k, v]) => row[k] === v);
  const db = {
    aesFiling: {
      findUnique: async ({ where }: { where: { shipmentId: string } }) => filings.find((f) => f.shipmentId === where.shipmentId) ?? null,
      upsert: async ({ where, create, update }: { where: { shipmentId: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        let row = filings.find((f) => f.shipmentId === where.shipmentId);
        if (!row) {
          row = { id: `f${++n}`, shipmentId: where.shipmentId, updatedAt: tick(), sendCount: 0, itn: null, sta: null, returnedAt: null, lastSentAt: null, lastAction: null, updatedByName: null, exemption: null } as Row;
          apply(row, create);
          filings.push(row);
        } else apply(row, update);
        return row;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const hit = filings.filter((f) => matches(f, where));
        hit.forEach((f) => apply(f, data));
        return { count: hit.length };
      },
    },
    aesFilingVersion: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `v${versions.length + 1}`, ...data };
        versions.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const hit = versions.filter((v) => matches(v, where));
        hit.forEach((v) => Object.assign(v, data));
        return { count: hit.length };
      },
    },
  };
  return { db: db as unknown as FilingDb, filings, versions };
}

const ACTOR = { userId: "u1", email: "admin@sky2c.com", name: "Admin" };
const META = { ip: null, userAgent: null, refererHost: null };

describe("laying card changes over the TMS values", () => {
  it("changes nothing when there are no saved changes", () => {
    const base = baseHandoff();
    const eff = effectiveFrom(base, null);
    expect(eff.mapping).toBe(base.mapping);
    expect(eff.fieldsHash).toBe(base.fieldsHash);
    expect(eff.editedCount).toBe(0);
    expect(eff.requirement).toMatchObject({ decided: true, required: true });
  });

  it("sends the changed values and marks their rows", () => {
    const base = baseHandoff();
    const o = applyFilingEdits(base.mapping, [edit("POE", "2809", "2811"), edit("IT1_13", "8413919520"), edit("SCAC", "COSU")]);
    expect(o.mapping.fields).toMatchObject({ POE: "2809", IT1_13: "8413919520", SCAC: "COSU" });
    expect(base.mapping.fields.POE).toBe("2811");
    const poe = o.mapping.rows.find((r) => r.code === "POE");
    expect(poe).toMatchObject({ value: "2809", source: "Edited on AES page", edited: { tmsValue: "2811" } });
    expect(o.editedCount).toBe(3);
    expect(o.mapping.counts["not-in-tms"]).toBe(base.mapping.counts["not-in-tms"] - 2);
    expect(fieldsHash(o.mapping.fields)).not.toBe(base.fieldsHash);
  });

  it("adds rows for codes TMS never fills, and clears a value", () => {
    const base = baseHandoff();
    const o = applyFilingEdits(base.mapping, [edit("FTZ", "12345"), edit("AD1_9", "", "Building 3, Floor 12")]);
    expect(o.mapping.rows.find((r) => r.code === "FTZ")).toMatchObject({ group: "Shipment", value: "12345" });
    expect(o.mapping.fields.AD1_9).toBeUndefined();
    expect(o.mapping.rows.find((r) => r.code === "AD1_9")?.status).toBe("missing");
  });

  it("drops changes for lines or containers that no longer exist", () => {
    const base = baseHandoff();
    const o = applyFilingEdits(base.mapping, [edit("IT2_13", "8413919520"), edit("EQ2", "ABCU1234567"), edit("SRN", "X")]);
    expect(o.dropped).toEqual(["IT2_13", "EQ2", "SRN"]);
    expect(o.mapping).toBe(base.mapping);
  });

  it("flags a field whose TMS value changed after it was edited", () => {
    const base = baseHandoff();
    const eff = effectiveFrom(base, { id: "f1", status: "DRAFT", edits: [edit("POE", "2809", "2704")], updatedAt: "x", updatedByName: null, itn: null, sta: null, returnedAt: null, lastSentAt: null, lastAction: null, sendCount: 0, filingRequired: true, exemption: null });
    expect(eff.edited[0]).toMatchObject({ code: "POE", tmsNow: "2811", tmsChanged: true });
    const card = buildFilingCard(eff);
    const poe = card.tabs.find((t) => t.key === "shipment")?.sections.flatMap((s) => s.fields).find((f) => f.code === "POE");
    expect(poe).toMatchObject({ value: "2809", tmsValue: "2811", edited: true, tmsChanged: true });
  });

  it("runs the $2,500 rule on the values that will be sent", () => {
    const base = baseHandoff();
    const eff = effectiveFrom(base, { id: "f1", status: "DRAFT", edits: [edit("IT1_2", "2400", "4500")], updatedAt: "x", updatedByName: null, itn: null, sta: null, returnedAt: null, lastSentAt: null, lastAction: null, sendCount: 0, filingRequired: true, exemption: null });
    expect(eff.requirement).toMatchObject({ decided: true, required: false, exemption: "NOEEI 30.37(a)" });
  });
});

describe("saving card changes", () => {
  const deps = (db: FilingDb, base = baseHandoff()) => ({ buildHandoff: async () => base, db, recordSaved: vi.fn(async () => undefined), recordExempt: vi.fn(async () => undefined) });

  it("saves only real changes, keeps the TMS value next to each, and logs it", async () => {
    const { db, filings, versions } = fakeDb();
    const d = deps(db);
    const r = await saveFilingChanges({ fileNumber: "101064657", changes: { POE: "2809", IT1_13: "8413.91.9520", COD: "CN" }, reset: null, baseUpdatedAt: null, actor: ACTOR, meta: META }, d);
    expect(r.status).toBe(200);
    expect(filings).toHaveLength(1);
    expect(filings[0].edits).toEqual([
      expect.objectContaining({ code: "POE", value: "2809", tmsValue: "2811" }),
      expect.objectContaining({ code: "IT1_13", value: "8413919520", tmsValue: "" }),
    ]);
    expect(filings[0]).toMatchObject({ status: "DRAFT", editedCount: 2, filingRequired: true });
    expect((filings[0].values as Record<string, string>).POE).toBe("2809");
    expect((filings[0].tmsValues as Record<string, string>).POE).toBe("2811");
    expect(versions[0]).toMatchObject({ event: "SAVED", filingId: filings[0].id, editedCount: 2 });
    expect(d.recordSaved).toHaveBeenCalledWith(expect.objectContaining({ changed: ["POE", "IT1_13"] }));
  });

  it("refuses bad values and saves nothing", async () => {
    const { db, filings } = fakeDb();
    const r = await saveFilingChanges({ fileNumber: "101064657", changes: { POE: "28", SRN: "X" }, reset: null, baseUpdatedAt: null, actor: ACTOR, meta: META }, deps(db));
    expect(r.status).toBe(400);
    if (r.status !== 400) return;
    expect(Object.keys(r.body.fieldErrors ?? {})).toEqual(["POE", "SRN"]);
    expect(filings).toHaveLength(0);
  });

  it("creates nothing when nothing differs from TMS", async () => {
    const { db, filings } = fakeDb();
    const r = await saveFilingChanges({ fileNumber: "101064657", changes: { POE: "2811" }, reset: null, baseUpdatedAt: null, actor: ACTOR, meta: META }, deps(db));
    expect(r).toMatchObject({ status: 200, body: { changed: 0 } });
    expect(filings).toHaveLength(0);
  });

  it("asks to reload when someone else saved in between", async () => {
    const { db } = fakeDb();
    await saveFilingChanges({ fileNumber: "101064657", changes: { POE: "2809" }, reset: null, baseUpdatedAt: null, actor: ACTOR, meta: META }, deps(db));
    const r = await saveFilingChanges({ fileNumber: "101064657", changes: { POE: "2704" }, reset: null, baseUpdatedAt: null, actor: ACTOR, meta: META }, deps(db));
    expect(r).toMatchObject({ status: 409, body: { reason: "conflict" } });
  });

  it("puts a field back to TMS when its TMS value is saved, and resets everything", async () => {
    const { db, filings, versions } = fakeDb();
    await saveFilingChanges({ fileNumber: "101064657", changes: { POE: "2809", SCAC: "COSU" }, reset: null, baseUpdatedAt: null, actor: ACTOR, meta: META }, deps(db));
    let updatedAt = (filings[0].updatedAt as Date).toISOString();
    await saveFilingChanges({ fileNumber: "101064657", changes: { POE: "2811" }, reset: null, baseUpdatedAt: updatedAt, actor: ACTOR, meta: META }, deps(db));
    expect((filings[0].edits as FilingEdit[]).map((e) => e.code)).toEqual(["SCAC"]);
    updatedAt = (filings[0].updatedAt as Date).toISOString();
    await saveFilingChanges({ fileNumber: "101064657", changes: {}, reset: true, baseUpdatedAt: updatedAt, actor: ACTOR, meta: META }, deps(db));
    expect(filings[0].edits).toEqual([]);
    expect(versions.at(-1)).toMatchObject({ event: "RESET" });
  });
});

describe("recording no filing needed", () => {
  const lowValue = () => baseHandoff({ containers: [{ containerNumber: null, seal1: null, items: [{ description: "Pump parts", numberOfPieces: 1, pieceType: null, grossWeightLbs: null, grossWeightKgs: 10, declaredValueCents: 120000, isVehicle: false, vehicleMake: null, vehicleModel: null, vehicleTitle: null, vehicleState: null }] }] });

  it("records the exemption when no Schedule B number is over $2,500", async () => {
    const { db, filings, versions } = fakeDb();
    const base = lowValue();
    const recordExempt = vi.fn(async () => undefined);
    const r = await markFilingNotRequired({ fileNumber: "101064657", expectedHash: base.fieldsHash, actor: ACTOR, meta: META }, { buildHandoff: async () => base, db, recordExempt });
    expect(r.status).toBe(200);
    expect(filings[0]).toMatchObject({ status: "NOT_REQUIRED", exemption: "NOEEI 30.37(a)", filingRequired: false, totalValueUsd: 1200 });
    expect(versions[0]).toMatchObject({ event: "NOT_REQUIRED" });
    expect(recordExempt).toHaveBeenCalled();
  });

  it("refuses when a filing is needed or the page is out of date", async () => {
    const { db } = fakeDb();
    const high = baseHandoff();
    expect((await markFilingNotRequired({ fileNumber: "101064657", expectedHash: high.fieldsHash, actor: ACTOR, meta: META }, { buildHandoff: async () => high, db })).status).toBe(409);
    const low = lowValue();
    expect(await markFilingNotRequired({ fileNumber: "101064657", expectedHash: "0".repeat(64), actor: ACTOR, meta: META }, { buildHandoff: async () => low, db })).toMatchObject({ status: 409, body: { reason: "stale" } });
  });
});

describe("recording sends and CBP answers", () => {
  it("records each send with its submission and keeps the return URLs out", async () => {
    const { db, filings, versions } = fakeDb();
    const base = baseHandoff();
    const fields = { ...base.mapping.fields, FAC: "A" };
    await recordFilingSend(effectiveFrom(base, null), { submissionId: "sub1", action: "A", fields, payloadHash: base.fieldsHash, testValues: null, actor: ACTOR }, db);
    await recordFilingSend(base, { submissionId: "sub2", action: "R", fields, payloadHash: base.fieldsHash, testValues: ["IT1_13=8413919520"], actor: ACTOR }, db);
    expect(filings[0]).toMatchObject({ status: "SENT", lastSubmissionId: "sub2", lastAction: "R", sendCount: 2 });
    expect(filings[0].values).not.toHaveProperty("wl_success_url");
    expect(versions.map((v) => [v.event, v.submissionId])).toEqual([["SENT", "sub1"], ["SENT", "sub2"]]);
    expect(versions[1].testValues).toEqual(["IT1_13=8413919520"]);
  });

  it("stores CBP's ITN and status on the send and on the filing", async () => {
    const { db, filings, versions } = fakeDb();
    const base = baseHandoff();
    await recordFilingSend(base, { submissionId: "sub1", action: "A", fields: base.mapping.fields, payloadHash: base.fieldsHash, testValues: null, actor: ACTOR }, db);
    const when = new Date("2026-12-17T10:00:00Z");
    await syncFilingFromReturn(db, { submissionId: "sub1", shipmentId: "ship1", kind: "FILING", outcome: "SUCCESS", itn: "X20261217000001", sta: "A", returnedAt: when });
    expect(versions[0]).toMatchObject({ itn: "X20261217000001", sta: "A", outcome: "SUCCESS", returnedAt: when });
    expect(filings[0]).toMatchObject({ status: "ACCEPTED", itn: "X20261217000001", sta: "A" });
    await syncFilingFromReturn(db, { submissionId: "inq1", shipmentId: "ship1", kind: "INQUIRY", outcome: "STATUS", itn: null, sta: "R", returnedAt: when });
    expect(filings[0]).toMatchObject({ status: "REJECTED", itn: "X20261217000001", sta: "R" });
  });

  it("ignores an answer for an older send", async () => {
    const { db, filings } = fakeDb();
    const base = baseHandoff();
    await recordFilingSend(base, { submissionId: "sub1", action: "A", fields: base.mapping.fields, payloadHash: base.fieldsHash, testValues: null, actor: ACTOR }, db);
    await recordFilingSend(base, { submissionId: "sub2", action: "A", fields: base.mapping.fields, payloadHash: base.fieldsHash, testValues: null, actor: ACTOR }, db);
    await syncFilingFromReturn(db, { submissionId: "sub1", shipmentId: "ship1", kind: "FILING", outcome: "SUCCESS", itn: "X20261217000001", sta: "A", returnedAt: new Date() });
    expect(filings[0]).toMatchObject({ status: "SENT", itn: null });
  });

  it("reads CBP's status the same way as the status card", () => {
    expect(filingStatusFromReturn({ outcome: "SUCCESS", itn: null, sta: "A" })).toBe("ACCEPTED");
    expect(filingStatusFromReturn({ outcome: "SUCCESS", itn: null, sta: "R" })).toBe("REJECTED");
    expect(filingStatusFromReturn({ outcome: "SUCCESS", itn: "X20261217000001", sta: null })).toBe("ACCEPTED");
    expect(filingStatusFromReturn({ outcome: "SUCCESS", itn: null, sta: null })).toBeNull();
    expect(filingStatusFromReturn({ outcome: "FAILURE", itn: null, sta: null })).toBe("OTHER");
  });
});
