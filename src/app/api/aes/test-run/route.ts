import { NextResponse } from "next/server";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { ShipmentStatus } from "@prisma/client";
import { getSession } from "@/lib/session";
import { getAesConfig } from "@/lib/aes/config";
import { resolveAppBaseUrl } from "@/lib/aes/aesHandoff";
import { loadTestRunItem, nextTestRunFiles, TEST_RUN_MAX_FILES } from "@/lib/aes/testRun";
import { parseTestFiles } from "@/lib/aes/testRunView";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    await requirePermission("aes.file");
  } catch (err) {
    return accessErrorResponse(err);
  }
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Your session has expired — sign in again." }, { status: 401, headers: NO_STORE });
  if (getAesConfig().environment !== "cert") {
    return NextResponse.json({ error: "AES tests are only available in the CBP test environment." }, { status: 403, headers: NO_STORE });
  }

  const params = new URL(request.url).searchParams;
  const next = params.get("next");
  try {
    if (next) {
      if (!(Object.values(ShipmentStatus) as string[]).includes(next)) {
        return NextResponse.json({ error: "Unknown shipment status." }, { status: 400, headers: NO_STORE });
      }
      const limit = Math.min(TEST_RUN_MAX_FILES, Math.max(1, Number(params.get("limit")) || 5));
      const files = await nextTestRunFiles(next as ShipmentStatus, limit, new Set(parseTestFiles(params.get("exclude"))));
      return NextResponse.json({ files }, { headers: NO_STORE });
    }
    const files = parseTestFiles(params.get("files")).slice(0, TEST_RUN_MAX_FILES);
    const baseUrl = resolveAppBaseUrl(request.headers);
    const items = await Promise.all(files.map((f) => loadTestRunItem(f, { userEmail: session.email, baseUrl })));
    return NextResponse.json({ items }, { headers: NO_STORE });
  } catch (err) {
    console.error("[aes-test] could not load the test run", err);
    return NextResponse.json({ error: "TMS couldn't load these shipments. Please try again in a moment." }, { status: 503, headers: NO_STORE });
  }
}
