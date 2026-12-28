import { NextResponse } from "next/server";
import { z } from "zod";
import { adminActor, adminErrorResponse } from "@/lib/adminRoute";
import { deleteRole, updateRole } from "@/lib/userAdmin";

const roleSchema = z.object({
  name: z.string().max(60),
  description: z.string().max(300).nullish(),
  permissions: z.array(z.string().max(60)).max(200),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    const { id } = await params;
    return NextResponse.json({ data: await updateRole(actor, id, roleSchema.parse(await request.json())) });
  } catch (err) {
    return adminErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    const { id } = await params;
    await deleteRole(actor, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return adminErrorResponse(err);
  }
}
