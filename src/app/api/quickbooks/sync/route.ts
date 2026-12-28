import { NextResponse } from "next/server";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { syncAllPendingInvoices } from "@/lib/qbo";
import { logActivity } from "@/lib/activity";

/** Manual "Sync Now" — same logic as the periodic background retry, run on demand. */
export async function POST() {
  try {
    await requirePermission("quickbooks.manage");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const results = await syncAllPendingInvoices();
  await logActivity({
    module: "quickbooks",
    action: "synced",
    recordType: "quickbooks",
    summary: "Ran QuickBooks Sync now",
    detail: { results: Array.isArray(results) ? results.length : results } as Record<string, unknown>,
  });
  return NextResponse.json({ results });
}
