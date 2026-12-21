import { NextResponse } from "next/server";
import { resolveAppBaseUrl } from "@/lib/aes/aesHandoff";

const OUTCOMES = new Set(["success", "failure", "status"]);
const FILE_NUMBER = /^[A-Za-z0-9-]{1,30}$/;
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_]{0,30}$/;
const MAX_PARAMS = 25;
const MAX_VALUE_LEN = 200;

async function collectParams(request: Request): Promise<Array<[string, string]>> {
  const url = new URL(request.url);
  const params: Array<[string, string]> = [...url.searchParams.entries()];
  if (request.method === "POST") {
    const type = request.headers.get("content-type") ?? "";
    try {
      if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
        const form = await request.formData();
        for (const [k, v] of form.entries()) if (typeof v === "string") params.push([k, v]);
      }
    } catch {}
  }
  return params;
}

async function handle(request: Request, { params }: { params: Promise<{ outcome: string; fileNumber: string }> }) {
  const { outcome, fileNumber } = await params;
  const base = resolveAppBaseUrl(request.headers);

  if (!OUTCOMES.has(outcome) || !FILE_NUMBER.test(fileNumber)) {
    return NextResponse.redirect(new URL(`${base}/shipments`), 303);
  }

  const target = new URL(`${base}/shipments/${encodeURIComponent(fileNumber)}/aes`);
  target.searchParams.set("aes_return", outcome);

  let forwarded = 0;
  for (const [name, value] of await collectParams(request)) {
    if (forwarded >= MAX_PARAMS || !PARAM_NAME.test(name)) continue;
    target.searchParams.set(`cbp_${name}`, value.slice(0, MAX_VALUE_LEN));
    forwarded += 1;
  }

  console.info(`[aes] CBP ${outcome} return for ${fileNumber}`, [...target.searchParams.entries()]);
  return NextResponse.redirect(target, 303);
}

export const GET = handle;
export const POST = handle;
