import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { buildAesHandoff, resolveAppBaseUrl } from "@/lib/aes/aesHandoff";
import { requestMeta } from "@/lib/aes/audit";
import { processHandoffRequest, type HandoffRequestBody } from "@/lib/aes/handoffRequest";
import { buildEffectiveHandoff, recordFilingSend } from "@/lib/aes/aesFiling";

export async function POST(request: Request) {
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    return NextResponse.json({ error: "Expected application/json." }, { status: 415 });
  }
  let body: HandoffRequestBody;
  try {
    body = (await request.json()) as HandoffRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });

  const session = await getSession();
  const actor = session.userId
    ? { userId: session.userId, email: session.email ?? "", name: session.displayName ?? session.email ?? "" }
    : null;
  const baseUrl = resolveAppBaseUrl(request.headers);

  try {
    const result = await processHandoffRequest(body, actor, requestMeta(request.headers), {
      buildHandoff: (fileNumber, nonce) => buildEffectiveHandoff(() => buildAesHandoff(fileNumber, { userEmail: session.email, baseUrl, nonce })),
      recordFilingSend: (handoff, send) => recordFilingSend(handoff, send),
    });
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[aes-audit] hand-off request failed", err);
    return NextResponse.json(
      { error: "TMS couldn't get this ready, so nothing was sent to CBP. Please try again in a moment.", reason: "serverError" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
