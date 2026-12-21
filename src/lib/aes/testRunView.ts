import type { AesStatusLabel } from "@/lib/aes/aesStatus";

export interface TestRunItem {
  fileNumber: string;
  found: boolean;
  fieldsHash: string;
  missing: number;
  lineCount: number;
  destination: string;
  label: AesStatusLabel | null;
  sta: string | null;
  itn: string | null;
  returnedAt: string | null;
  lastFiledAt: string | null;
  pendingInquiryAt: string | null;
}

export type TestRunState = "Not found" | "Not filed" | "Waiting for CBP" | "Accepted" | "Rejected" | "No filing" | "CBP status";

export function testRunState(item: TestRunItem): TestRunState {
  if (!item.found) return "Not found";
  if (item.label === "ACCEPTED" || item.itn) {
    if (!item.lastFiledAt || !item.returnedAt || item.lastFiledAt <= item.returnedAt) return "Accepted";
  }
  if (item.lastFiledAt && (!item.returnedAt || item.lastFiledAt > item.returnedAt)) return "Waiting for CBP";
  if (item.label === "ACCEPTED") return "Accepted";
  if (item.label === "REJECTED") return "Rejected";
  if (item.label === "FAILED") return "No filing";
  if (item.label === "SUBMITTED" || item.label === "OTHER") return "CBP status";
  return "Not filed";
}

export function parseTestFiles(text: string | null | undefined): string[] {
  return [...new Set((text ?? "").split(/[\s,;]+/).map((t) => t.trim()).filter((t) => /^(?=.*\d)[A-Za-z0-9-]{5,30}$/.test(t)))];
}

function cell(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function testRunCsv(items: TestRunItem[]): string {
  const head = ["fileNumber", "result", "itn", "cbpStatus", "answeredAt", "lastFiledAt", "emptyInTms", "destination"];
  const rows = items.map((i) => [i.fileNumber, testRunState(i), i.itn ?? "", i.sta ?? "", i.returnedAt ?? "", i.lastFiledAt ?? "", i.missing, i.destination]);
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
