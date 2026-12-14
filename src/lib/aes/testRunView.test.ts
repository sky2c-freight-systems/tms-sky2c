import { describe, expect, it } from "vitest";
import { parseTestFiles, testRunCsv, testRunState, type TestRunItem } from "@/lib/aes/testRunView";

const base: TestRunItem = {
  fileNumber: "101062980",
  found: true,
  fieldsHash: "h",
  missing: 4,
  lineCount: 1,
  destination: "CN",
  label: null,
  sta: null,
  itn: null,
  returnedAt: null,
  lastFiledAt: null,
  pendingInquiryAt: null,
};

describe("testRunState", () => {
  it("follows a shipment from not filed to CBP's answer", () => {
    expect(testRunState(base)).toBe("Not filed");
    expect(testRunState({ ...base, lastFiledAt: "2026-12-12T09:00:00.000Z" })).toBe("Waiting for CBP");
    expect(testRunState({ ...base, lastFiledAt: "2026-12-12T09:00:00.000Z", returnedAt: "2026-12-12T09:02:00.000Z", label: "ACCEPTED", sta: "A", itn: "X20261212000001" })).toBe("Accepted");
    expect(testRunState({ ...base, lastFiledAt: "2026-12-12T09:00:00.000Z", returnedAt: "2026-12-12T09:02:00.000Z", label: "REJECTED", sta: "R" })).toBe("Rejected");
    expect(testRunState({ ...base, found: false })).toBe("Not found");
  });

  it("shows a new filing after a rejection as waiting, not rejected", () => {
    expect(testRunState({ ...base, label: "REJECTED", returnedAt: "2026-12-12T09:02:00.000Z", lastFiledAt: "2026-12-12T09:10:00.000Z" })).toBe("Waiting for CBP");
  });

  it("names the other CBP answers", () => {
    expect(testRunState({ ...base, label: "FAILED", returnedAt: "2026-12-12T09:02:00.000Z", lastFiledAt: "2026-12-12T09:00:00.000Z" })).toBe("No filing");
    expect(testRunState({ ...base, label: "OTHER", sta: "P", returnedAt: "2026-12-12T09:02:00.000Z", lastFiledAt: "2026-12-12T09:00:00.000Z" })).toBe("CBP status");
  });
});

describe("typed file numbers and CSV", () => {
  it("reads file numbers separated by commas, spaces or lines", () => {
    expect(parseTestFiles("101062980, 101063517\n101062980 hello")).toEqual(["101062980", "101063517"]);
  });

  it("writes one CSV row per shipment", () => {
    const csv = testRunCsv([{ ...base, label: "ACCEPTED", itn: "X20261212000001", sta: "A", returnedAt: "2026-12-12T09:02:00.000Z", lastFiledAt: "2026-12-12T09:00:00.000Z" }]);
    expect(csv).toBe(
      "fileNumber,result,itn,cbpStatus,answeredAt,lastFiledAt,emptyInTms,destination\r\n101062980,Accepted,X20261212000001,A,2026-12-12T09:02:00.000Z,2026-12-12T09:00:00.000Z,4,CN\r\n"
    );
  });
});
