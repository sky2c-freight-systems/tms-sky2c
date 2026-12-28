import { NextResponse } from "next/server";
import { z } from "zod";
import { adminActor, adminErrorResponse } from "@/lib/adminRoute";
import { createRole, listRoles } from "@/lib/userAdmin";

const roleSchema = z.object({
  name: z.string().max(60),
  description: z.string().max(300).nullish(),
  permissions: z.array(z.string().max(60)).max(200),
});

export async function GET() {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    return NextResponse.json({ data: await listRoles() });
  } catch (err) {
    return adminErrorResponse(err);
  }
}

export async function POST(request: Request) {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    return NextResponse.json({ data: await createRole(actor, roleSchema.parse(await request.json())) }, { status: 201 });
  } catch (err) {
    return adminErrorResponse(err);
  }
}
