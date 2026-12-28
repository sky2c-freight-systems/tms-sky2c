import { NextResponse } from "next/server";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { getAuthorizationUri } from "@/lib/qbo";

export async function GET() {
  try {
    await requirePermission("quickbooks.manage");
  } catch (err) {
    return accessErrorResponse(err);
  }

  return NextResponse.redirect(getAuthorizationUri(), { status: 302 });
}
