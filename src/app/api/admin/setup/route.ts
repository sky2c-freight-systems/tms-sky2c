import { NextResponse } from "next/server";
import { adminActor, adminErrorResponse } from "@/lib/adminRoute";
import { applyDefaultRoles, planDefaultRoles } from "@/lib/userAdmin";

export async function GET() {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    return NextResponse.json({ data: await planDefaultRoles() });
  } catch (err) {
    return adminErrorResponse(err);
  }
}

export async function POST() {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    return NextResponse.json({ data: await applyDefaultRoles(actor) });
  } catch (err) {
    return adminErrorResponse(err);
  }
}
