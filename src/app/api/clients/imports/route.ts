import { NextResponse } from "next/server";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { listClientImports } from "@/lib/clientExcel/db";

export async function GET() {
  try {
    await requirePermission("clients.import");
  } catch (err) {
    return accessErrorResponse(err);
  }
  return NextResponse.json({ items: await listClientImports() });
}
