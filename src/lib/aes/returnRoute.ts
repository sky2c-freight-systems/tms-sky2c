import { NONCE_PATTERN, recordReturn, requestMeta, type ReturnOutcome, type ReturnResult } from "@/lib/aes/audit";
import { resolveAppBaseUrl } from "@/lib/aes/aesHandoff";

const OUTCOMES = new Set<ReturnOutcome>(["success", "failure", "status"]);
const FILE_NUMBER = /^[A-Za-z0-9-]{1,30}$/;
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_]{0,30}$/;
const MAX_PARAMS = 25;
const MAX_VALUE_LEN = 200;

export async function collectReturnParams(request: Request): Promise<Array<[string, string]>> {
  const url = new URL(request.url);
  const raw: Array<[string, string]> = [...url.searchParams.entries()];
  if (request.method === "POST") {
    const type = request.headers.get("content-type") ?? "";
    try {
      if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
        const form = await request.formData();
        for (const [k, v] of form.entries()) if (typeof v === "string") raw.push([k, v]);
      }
    } catch {}
  }
  const out: Array<[string, string]> = [];
  const seen = new Set<string>();
  for (const [name, value] of raw) {
    if (out.length >= MAX_PARAMS || !PARAM_NAME.test(name) || seen.has(name)) continue;
    seen.add(name);
    out.push([name, value.slice(0, MAX_VALUE_LEN)]);
  }
  return out;
}

export interface ReturnRouteDeps {
  recordReturn?: (input: Parameters<typeof recordReturn>[0]) => Promise<ReturnResult>;
}

export async function processNonceReturn(
  request: Request,
  route: { outcome: string; fileNumber: string; nonce: string },
  deps: ReturnRouteDeps = {}
): Promise<{ location: URL; result: ReturnResult | null }> {
  const base = resolveAppBaseUrl(request.headers);
  const { outcome, fileNumber, nonce } = route;

  if (!OUTCOMES.has(outcome as ReturnOutcome) || !FILE_NUMBER.test(fileNumber)) {
    return { location: new URL(`${base}/shipments`), result: null };
  }

  const params = await collectReturnParams(request);
  let result: ReturnResult | null = null;
  try {
    result = await (deps.recordReturn ?? recordReturn)({
      nonce,
      outcome: outcome as ReturnOutcome,
      fileNumber,
      method: request.method,
      params,
      meta: requestMeta(request.headers),
    });
  } catch (err) {
    console.error("[aes-audit] return recording failed", fileNumber, err);
  }

  const target = new URL(`${base}/shipments/${encodeURIComponent(fileNumber)}/aes`);
  target.searchParams.set("aes_return", outcome);
  if (NONCE_PATTERN.test(nonce)) target.searchParams.set("aes_n", nonce);
  for (const [name, value] of params) target.searchParams.set(`cbp_${name}`, value);
  return { location: target, result };
}
