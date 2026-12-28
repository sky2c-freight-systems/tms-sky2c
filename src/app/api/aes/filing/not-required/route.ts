import { NextResponse } from "next/server";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { getSession } from "@/lib/session";
import { buildAesHandoff, resolveAppBaseUrl } from "@/lib/aes/aesHandoff";
import { requestMeta } from "@/lib/aes/audit";
import { markFilingNotRequired } from "@/lib/aes/aesFiling";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  try {
    await requirePermission("aes.file");
  } catch (err) {
    return accessErrorResponse(err);
  }
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    return NextResponse.json({ error: "Expected application/json." }, { status: 415 });
  }
  let body: { fileNumber?: unknown; expectedHash?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });

  const session = await getSession();
  const actor = session.userId
    ? { userId: session.userId, email: session.email ?? "", name: session.displayName ?? session.email ?? "" }
    : null;
  const baseUrl = resolveAppBaseUrl(request.headers);
  const fileNumber = typeof body.fileNumber === "string" ? body.fileNumber.trim() : "";

  try {
    const result = await markFilingNotRequired(
      { fileNumber, expectedHash: body.expectedHash, actor, meta: requestMeta(request.headers) },
      { buildHandoff: (f) => buildAesHandoff(f, { userEmail: session.email, baseUrl }) }
    );
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch (err) {
    console.error("[aes-filing] not-needed record failed", fileNumber, err);
    return NextResponse.json({ error: "Couldn't record this. Please try again in a moment." }, { status: 503, headers: NO_STORE });
  }
}
