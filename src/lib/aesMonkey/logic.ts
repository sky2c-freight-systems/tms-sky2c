import { isCertUrl } from "@/lib/aes/config";

export const AIR_OPS_LAYOUTS = ["Via Warehouse", "Direct to Port"];

export type MonkeyStatus =
  | "Accepted"
  | "Rejected"
  | "No filing"
  | "Errors in AESDirect"
  | "See CBP status"
  | "No answer"
  | "Not submitted"
  | "Not sent"
  | "Skipped";

export const REMEMBERED_RESULTS: ReadonlySet<MonkeyStatus> = new Set(["Rejected", "No filing", "Errors in AESDirect", "No answer"]);

export interface FilingCheck {
  fileNumber: string;
  found: boolean;
  fieldsHash: string;
  label: string | null;
  itn: string | null;
}

export interface RememberedFiling {
  hash: string;
  status: string;
  at: string;
}

export function filingEligibility(item: FilingCheck, remembered?: RememberedFiling): { ok: boolean; reason: string } {
  if (!item.found) return { ok: false, reason: "Not found in TMS" };
  if (item.itn) return { ok: false, reason: `Has an ITN (${item.itn})` };
  if (item.label === "ACCEPTED") return { ok: false, reason: "Accepted by CBP" };
  if (remembered) {
    return remembered.hash === item.fieldsHash
      ? { ok: false, reason: `${remembered.status} last time, AES details unchanged` }
      : { ok: true, reason: `${remembered.status} last time, AES details changed since` };
  }
  if (item.label) return { ok: false, reason: `Has an AES status (${item.label})` };
  return { ok: true, reason: "No AES filing status yet" };
}

export function aesDirectErrors(text: string, max = 8): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line || line.length > 200) continue;
    if (!/(is required|is invalid|invalid|must be|cannot|not allowed|error)/i.test(line)) continue;
    if (/^(errors?|error messages?)$/i.test(line)) continue;
    if (!out.includes(line)) out.push(line);
    if (out.length >= max) break;
  }
  return out;
}

export interface ListedShipment {
  fileNumber: string;
  status: string;
  parentId?: string | null;
  zohoLayoutName?: string | null;
  importBatchId?: string | null;
  refNumber?: string | null;
  shipperName?: string | null;
  accountName?: string | null;
  origin?: string | null;
  destination?: string | null;
}

export interface PickOptions {
  status: string | null;
  layouts: string[] | null;
  exclude?: Set<string>;
}

export interface CbpReturn {
  outcome: "success" | "failure" | "status";
  sta: string | null;
  itn: string | null;
  srn: string | null;
  status: MonkeyStatus;
}

export function pickCandidates(items: ListedShipment[], opts: PickOptions): ListedShipment[] {
  return items.filter(
    (s) =>
      !s.parentId &&
      (opts.status === null || s.status === opts.status) &&
      !s.importBatchId &&
      (!opts.layouts || opts.layouts.includes(s.zohoLayoutName ?? "")) &&
      !opts.exclude?.has(s.fileNumber)
  );
}

export function staToStatus(sta: string | null | undefined): MonkeyStatus {
  const s = (sta ?? "").trim().toUpperCase();
  if (!s) return "See CBP status";
  if (s === "R" || s.includes("REJECT") || s.includes("NOT ACCEPT")) return "Rejected";
  if (s === "A" || s.includes("ACCEPT")) return "Accepted";
  return "See CBP status";
}

function param(u: URL, name: string): string | null {
  for (const [k, v] of u.searchParams.entries()) if (k.toLowerCase() === name.toLowerCase()) return v;
  return null;
}

export function returnFromUrl(url: string, base: string, fileNumber: string): CbpReturn | null {
  let u: URL;
  let b: URL;
  try {
    u = new URL(url);
    b = new URL(base);
  } catch {
    return null;
  }
  if (u.host !== b.host) return null;
  if (decodeURIComponent(u.pathname) !== `/shipments/${fileNumber}/aes`) return null;
  const outcome = param(u, "aes_return");
  if (outcome !== "success" && outcome !== "failure" && outcome !== "status") return null;
  const sta = param(u, "cbp_STA");
  return {
    outcome,
    sta,
    itn: param(u, "cbp_ITN"),
    srn: param(u, "cbp_SRN"),
    status: outcome === "failure" && !sta ? "No filing" : staToStatus(sta),
  };
}

export function isCbpTestUrl(url: string): boolean {
  return /^https?:/.test(url) && isCertUrl(url);
}

export function isCbpProductionUrl(url: string): boolean {
  try {
    const host = new URL(url).host.toLowerCase();
    return (host.endsWith("cbp.dhs.gov") || host.endsWith("cbp.gov")) && !isCertUrl(url) && !host.startsWith("ace-test.");
  } catch {
    return false;
  }
}

export function parseCounts(chips: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const chip of chips) {
    const m = /^(.+?):\s*(\d+)$/.exec(chip.trim());
    if (m) out[m[1].trim()] = Number(m[2]);
  }
  return out;
}

export function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: Record<string, unknown>[]): string {
  return [headers.map(csvCell).join(","), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(","))].join("\r\n") + "\r\n";
}

export function parseFileNumbers(text: string | null | undefined): string[] {
  return [...new Set((text ?? "").split(/[\s,;]+/).map((t) => t.trim()).filter((t) => /^(?=.*\d)[A-Za-z0-9-]{5,30}$/.test(t)))];
}

export interface ReportRow {
  n: number;
  fileNumber: string;
  status: string;
  itn: string;
  notes: string;
  missingRequired: string;
  screenshots: string;
}

const STATUS_COLOR: Record<string, string> = { Accepted: "#166534", Rejected: "#b91c1c", "Errors in AESDirect": "#b91c1c", Skipped: "#525252" };

function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

export function buildReportHtml(run: { tms: string; finishedAt: string; stopped: string | null; rows: ReportRow[] }): string {
  const tally = new Map<string, number>();
  for (const r of run.rows) tally.set(r.status, (tally.get(r.status) ?? 0) + 1);
  const summary = [...tally.entries()].map(([k, v]) => `${esc(k)}: ${v}`).join(" · ") || "Nothing filed";
  const rows = run.rows
    .map((r) => {
      const shots = r.screenshots.split(/\s+/).filter(Boolean)
        .map((s) => `<a href="${esc(s)}" target="_blank"><img src="${esc(s)}" alt="${esc(s)}" loading="lazy"></a>`).join("");
      return `<tr><td>${r.n}</td><td><b>${esc(r.fileNumber)}</b></td><td style="color:${STATUS_COLOR[r.status] ?? "#92400e"};font-weight:600">${esc(r.status)}</td><td>${esc(r.itn)}</td><td>${esc(r.notes)}${r.missingRequired ? `<div class="m">Empty in TMS: ${esc(r.missingRequired)}</div>` : ""}</td><td class="s">${shots}</td></tr>`;
    })
    .join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AES test monkey results</title>
<style>body{font-family:Segoe UI,Arial,sans-serif;margin:24px;color:#171717;background:#fff}h1{font-size:20px;margin:0 0 4px}p{margin:4px 0;color:#404040}table{border-collapse:collapse;width:100%;margin-top:16px;font-size:14px}th,td{border:1px solid #d4d4d4;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f5f5f5}.m{color:#737373;font-size:12px;margin-top:4px}.s img{height:70px;margin:0 4px 4px 0;border:1px solid #e5e5e5}.stop{color:#b91c1c;font-weight:600}</style></head>
<body><h1>AES test monkey results</h1><p>TMS: ${esc(run.tms)} · finished ${esc(run.finishedAt)}</p><p><b>${summary}</b></p>${run.stopped ? `<p class="stop">Stopped: ${esc(run.stopped)}</p>` : ""}
<table><thead><tr><th>#</th><th>Shipment</th><th>Result</th><th>ITN</th><th>Notes</th><th>Screenshots</th></tr></thead><tbody>
${rows}
</tbody></table></body></html>
`;
}

export type CbpPageKind = "aesdirect" | "signin" | "portal" | "production" | "other";

export function cbpPageKind(url: string): CbpPageKind {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "other";
  }
  const host = u.host.toLowerCase();
  const path = u.pathname.toLowerCase();
  if (isCbpProductionUrl(url)) return "production";
  if (isCbpTestUrl(url)) return "aesdirect";
  if (host.endsWith(".my.site.com") || host.endsWith("login.gov") || /\/(login|signin|sso|oauth|authorize|idp)(\/|$)/.test(path)) return "signin";
  if (host.endsWith("cbp.gov") || host.endsWith("cbp.dhs.gov")) return "portal";
  return "other";
}
