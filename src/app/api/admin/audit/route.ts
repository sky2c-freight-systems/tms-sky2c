import { NextResponse } from "next/server";
import { adminActor, adminErrorResponse } from "@/lib/adminRoute";
import { listUserAudit } from "@/lib/userAdmin";

export async function GET(request: Request) {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    const limit = Number(new URL(request.url).searchParams.get("limit") ?? 100);
    return NextResponse.json({ data: await listUserAudit(Number.isFinite(limit) ? limit : 100) });
  } catch (err) {
    return adminErrorResponse(err);
  }
}
