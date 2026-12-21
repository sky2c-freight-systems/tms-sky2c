import { describe, expect, it } from "vitest";
import {
  aesDirectErrors,
  buildReportHtml,
  cbpPageKind,
  filingEligibility,
  REMEMBERED_RESULTS,
  type FilingCheck,
  isCbpProductionUrl,
  parseFileNumbers,
  isCbpTestUrl,
  parseCounts,
  pickCandidates,
  returnFromUrl,
  staToStatus,
  toCsv,
  type ListedShipment,
} from "@/lib/aesMonkey/logic";

const BASE = "https://qa-tms.example.com";

describe("pickCandidates", () => {
  const items: ListedShipment[] = [
    { fileNumber: "101063001", status: "OPEN", zohoLayoutName: "Via Warehouse" },
    { fileNumber: "101063002", status: "OPEN", zohoLayoutName: "Direct to Port" },
    { fileNumber: "101063003", status: "CLOSED", zohoLayoutName: "Via Warehouse" },
    { fileNumber: "101063004", status: "OPEN", zohoLayoutName: "Dispatch to Warehouse" },
    { fileNumber: "101063005-1", status: "OPEN", zohoLayoutName: "Via Warehouse", parentId: "p1" },
    { fileNumber: "101044400", status: "OPEN", zohoLayoutName: "Via Warehouse", importBatchId: "6b0d79fc62afaeebd80d61f3" },
  ];

  it("keeps open Air Ops parents and leaves out imported history", () => {
    expect(pickCandidates(items, { status: "OPEN", layouts: ["Via Warehouse", "Direct to Port"] }).map((s) => s.fileNumber)).toEqual(["101063001", "101063002"]);
  });

  it("can take any layout, another status, and skip ones already seen", () => {
    expect(pickCandidates(items, { status: "OPEN", layouts: null, exclude: new Set(["101063001"]) }).map((s) => s.fileNumber)).toEqual(["101063002", "101063004"]);
    expect(pickCandidates(items, { status: "CLOSED", layouts: null }).map((s) => s.fileNumber)).toEqual(["101063003"]);
  });

  it("takes every status when none is given, still leaving out houses and imported history", () => {
    expect(pickCandidates(items, { status: null, layouts: ["Via Warehouse", "Direct to Port"] }).map((s) => s.fileNumber)).toEqual(["101063001", "101063002", "101063003"]);
  });
});

describe("filingEligibility", () => {
  const item = (over: Partial<FilingCheck> = {}): FilingCheck => ({ fileNumber: "101063001", found: true, fieldsHash: "h1", label: null, itn: null, ...over });

  it("files shipments with no AES status or ITN in TMS", () => {
    expect(filingEligibility(item())).toEqual({ ok: true, reason: "No AES filing status yet" });
  });

  it("leaves out accepted ones, ones with an ITN and ones with another status", () => {
    expect(filingEligibility(item({ itn: "X20261212000001" })).ok).toBe(false);
    expect(filingEligibility(item({ label: "ACCEPTED" })).ok).toBe(false);
    expect(filingEligibility(item({ label: "REJECTED" }))).toEqual({ ok: false, reason: "Has an AES status (REJECTED)" });
    expect(filingEligibility(item({ found: false })).ok).toBe(false);
  });

  it("skips a shipment that had errors until its AES details change", () => {
    const remembered = { hash: "h1", status: "Errors in AESDirect", at: "2026-12-14T10:00:00Z" };
    expect(filingEligibility(item(), remembered)).toEqual({ ok: false, reason: "Errors in AESDirect last time, AES details unchanged" });
    expect(filingEligibility(item({ fieldsHash: "h2", label: "REJECTED" }), { ...remembered, status: "Rejected" })).toEqual({ ok: true, reason: "Rejected last time, AES details changed since" });
    expect(filingEligibility(item({ fieldsHash: "h2", itn: "X20261212000001" }), remembered).ok).toBe(false);
  });

  it("remembers only results that came back with errors or no answer", () => {
    expect([...REMEMBERED_RESULTS].sort()).toEqual(["Errors in AESDirect", "No answer", "No filing", "Rejected"]);
  });
});

describe("aesDirectErrors", () => {
  it("keeps AESDirect's error lines, once each", () => {
    const text = "TRAINING ENVIRONMENT\nStep 3: Commodities 2\nSchedule B: Field is required\n  Value of goods   is invalid \nSchedule B: Field is required\nSubmit Filing\nErrors";
    expect(aesDirectErrors(text)).toEqual(["Schedule B: Field is required", "Value of goods is invalid"]);
    expect(aesDirectErrors("All good\nSubmit Filing")).toEqual([]);
    expect(aesDirectErrors(Array.from({ length: 20 }, (_, i) => `Field ${i} is required`).join("\n"), 3)).toHaveLength(3);
  });
});

describe("returnFromUrl", () => {
  it("reads CBP's answer from the TMS AES page address", () => {
    expect(returnFromUrl(`${BASE}/shipments/101063001/aes?aes_return=success&aes_n=abc&cbp_STA=A&cbp_ITN=X20261203123456&cbp_SRN=101063001`, BASE, "101063001")).toEqual({
      outcome: "success",
      sta: "A",
      itn: "X20261203123456",
      srn: "101063001",
      status: "Accepted",
    });
    expect(returnFromUrl(`${BASE}/shipments/101063001/aes?aes_return=success&cbp_sta=R`, BASE, "101063001")?.status).toBe("Rejected");
    expect(returnFromUrl(`${BASE}/shipments/101063001/aes?aes_return=failure`, BASE, "101063001")?.status).toBe("No filing");
  });

  it("ignores other pages, other shipments and other hosts", () => {
    expect(returnFromUrl(`${BASE}/shipments/101063001/aes`, BASE, "101063001")).toBeNull();
    expect(returnFromUrl(`${BASE}/shipments/101063002/aes?aes_return=success&cbp_STA=A`, BASE, "101063001")).toBeNull();
    expect(returnFromUrl(`https://trade-test.cbp.dhs.gov/shipments/101063001/aes?aes_return=success`, BASE, "101063001")).toBeNull();
    expect(returnFromUrl("about:blank", BASE, "101063001")).toBeNull();
  });
});

describe("CBP environment guards", () => {
  it("tells the CBP test environment from production", () => {
    expect(isCbpTestUrl("https://trade-test.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/createWeblinkFiling")).toBe(true);
    expect(isCbpProductionUrl("https://trade-test.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/home")).toBe(false);
    expect(isCbpProductionUrl("https://trade.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/createWeblinkFiling")).toBe(true);
    expect(isCbpProductionUrl("https://ace-test.cbp.gov/")).toBe(false);
    expect(isCbpTestUrl("about:blank")).toBe(false);
  });
});

describe("status words and output", () => {
  it("maps CBP status codes like the AES page does", () => {
    expect(staToStatus("A")).toBe("Accepted");
    expect(staToStatus("ACCEPTED WITH WARNINGS")).toBe("Accepted");
    expect(staToStatus("NOT ACCEPTED")).toBe("Rejected");
    expect(staToStatus(null)).toBe("See CBP status");
  });

  it("reads the AES page counters and writes CSV", () => {
    expect(parseCounts(["Filled from TMS: 21", "Missing in TMS: 3", "Goods lines: 0"])).toEqual({ "Filled from TMS": 21, "Missing in TMS": 3, "Goods lines": 0 });
    expect(toCsv(["a", "b"], [{ a: "x, y", b: 'say "hi"' }])).toBe('a,b\r\n"x, y","say ""hi"""\r\n');
  });
});

describe("tester input and report", () => {
  it("reads file numbers typed with commas, spaces or new lines", () => {
    expect(parseFileNumbers("101062980, 101063517;101062980\n 101063488 ")).toEqual(["101062980", "101063517", "101063488"]);
    expect(parseFileNumbers("")).toEqual([]);
    expect(parseFileNumbers("yes please")).toEqual([]);
  });

  it("writes a results page with each shipment, its answer and screenshots, escaping text", () => {
    const html = buildReportHtml({
      tms: "https://tms-qa.demo.sky2c.com",
      finishedAt: "2026-12-12T10:00:00.000Z",
      stopped: null,
      rows: [
        { n: 1, fileNumber: "101062980", status: "Accepted", itn: "X20261212000001", notes: "Saved in TMS", missingRequired: "", screenshots: "101062980-1-tms-aes.png 101062980-4-cbp-status.png" },
        { n: 2, fileNumber: "101063517", status: "Rejected", itn: "", notes: "<b>bad</b>", missingRequired: "Line 1: Schedule B", screenshots: "" },
      ],
    });
    expect(html).toContain("Accepted: 1 · Rejected: 1");
    expect(html).toContain('<img src="101062980-4-cbp-status.png"');
    expect(html).toContain("X20261212000001");
    expect(html).toContain("&lt;b&gt;bad&lt;/b&gt;");
    expect(html).toContain("Empty in TMS: Line 1: Schedule B");
  });
});

describe("cbpPageKind", () => {
  it("tells AESDirect, the CBP sign-in and the ACE portal apart", () => {
    expect(cbpPageKind("https://trade-test.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/home")).toBe("aesdirect");
    expect(cbpPageKind("https://trade-test.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/createWeblinkFiling")).toBe("aesdirect");
    expect(cbpPageKind("https://cbplogin--sat.sandbox.my.site.com/s/login/?startURL=%2Fs%2F")).toBe("signin");
    expect(cbpPageKind("https://secure.login.gov/?request_id=1")).toBe("signin");
    expect(cbpPageKind("https://ace-test.cbp.gov/s/login?startURL=%2Fs%2F")).toBe("signin");
    expect(cbpPageKind("https://ace-test.cbp.gov/s/")).toBe("portal");
    expect(cbpPageKind("https://ace-test.cbp.gov/s/exporter-accounts?tab=aes&authorized=1")).toBe("portal");
    expect(cbpPageKind("https://trade.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/home")).toBe("production");
    expect(cbpPageKind("about:blank")).toBe("other");
  });
});
