import { NextResponse } from "next/server";
import { z } from "zod";
import { adminActor, adminErrorResponse } from "@/lib/adminRoute";
import { updateUser } from "@/lib/userAdmin";

const updateSchema = z.object({
  displayName: z.string().max(120).optional(),
  roleId: z.string().max(40).optional(),
  department: z.string().max(80).nullish(),
  phone: z.string().max(40).nullish(),
  isActive: z.boolean().optional(),
  newPassword: z.string().max(200).optional(),
  unlock: z.boolean().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    const { id } = await params;
    const input = updateSchema.parse(await request.json());
    return NextResponse.json({ data: await updateUser(actor, id, input) });
  } catch (err) {
    return adminErrorResponse(err);
  }
}
