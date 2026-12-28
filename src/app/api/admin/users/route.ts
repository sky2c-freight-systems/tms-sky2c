import { NextResponse } from "next/server";
import { z } from "zod";
import { adminActor, adminErrorResponse } from "@/lib/adminRoute";
import { createUser, listUsers } from "@/lib/userAdmin";

const createSchema = z.object({
  email: z.string().max(200),
  displayName: z.string().max(120),
  password: z.string().max(200),
  roleId: z.string().max(40),
  department: z.string().max(80).nullish(),
  phone: z.string().max(40).nullish(),
});

export async function GET() {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    return NextResponse.json({ data: await listUsers() });
  } catch (err) {
    return adminErrorResponse(err);
  }
}

export async function POST(request: Request) {
  const { actor, denied } = await adminActor();
  if (!actor) return denied!;
  try {
    const input = createSchema.parse(await request.json());
    return NextResponse.json({ data: await createUser(actor, input) }, { status: 201 });
  } catch (err) {
    return adminErrorResponse(err);
  }
}
