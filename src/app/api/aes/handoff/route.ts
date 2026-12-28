import { NextResponse } from "next/server";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { getSession } from "@/lib/session";
import { buildAesHandoff, resolveAppBaseUrl } from "@/lib/aes/aesHandoff";
import { requestMeta } from "@/lib/aes/audit";
import { processHandoffRequest, type HandoffRequestBody } from "@/lib/aes/handoffRequest";
import { logActivity } from "@/lib/activity";
import { buildEffectiveHandoff, recordFilingSend } from "@/lib/aes/aesFiling";

export async function POST(request: Request) {
  try {
    await requirePermission("aes.file");
  } catch (err) {
    return accessErrorResponse(err);
  }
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
    if (result.status === 200 && "kind" in result.body) {
      const fileNumber = String((body as { fileNumber?: unknown }).fileNumber ?? "");
      await logActivity({
        module: "aes",
        action: result.body.kind === "FILING" ? "filing_sent" : "status_checked",
        recordType: "shipment",
        recordLabel: fileNumber || null,
        summary:
          result.body.kind === "FILING"
            ? `Sent the AES filing for shipment ${fileNumber} to AESDirect`
            : `Checked the AES status of shipment ${fileNumber} with CBP`,
        detail: { submissionId: result.body.submissionId },
      });
    }
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[aes-audit] hand-off request failed", err);
    return NextResponse.json(
      { error: "TMS couldn't get this ready, so nothing was sent to CBP. Please try again in a moment.", reason: "serverError" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
