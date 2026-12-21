import { NextResponse } from "next/server";
import { resolveAppBaseUrl } from "@/lib/aes/aesHandoff";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const base = resolveAppBaseUrl(request.headers);
  const fileNumber = url.searchParams.get("fn") ?? "";
  const outcome = url.searchParams.get("o") === "failure" ? "failure" : "success";

  if (!/^[A-Za-z0-9-]{1,30}$/.test(fileNumber)) {
    return NextResponse.redirect(new URL(`${base}/shipments`), 303);
  }

  const target = new URL(`${base}/api/aes/return/${outcome}/${encodeURIComponent(fileNumber)}`);
  for (const [name, value] of url.searchParams) {
    if (name !== "fn" && name !== "o") target.searchParams.append(name, value);
  }
  return NextResponse.redirect(target, 303);
}
