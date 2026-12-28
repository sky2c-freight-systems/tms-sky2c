import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requireUser } from "@/lib/access";
import { clearAccessCache } from "@/lib/accessCache";
import { diffChanges, logActivity } from "@/lib/activity";

const profileSchema = z.object({
  displayName: z.string().max(120).optional(),
  phone: z.string().max(40).nullish(),
});

export async function GET() {
  try {
    const { user } = await requireUser({ allowPasswordChange: true });
    return NextResponse.json({ data: user });
  } catch (err) {
    return accessErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  let ctx;
  try {
    ctx = await requireUser({ allowPasswordChange: true });
  } catch (err) {
    return accessErrorResponse(err);
  }
  const parsed = profileSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Some fields are invalid." }, { status: 400 });
  const name = parsed.data.displayName?.trim();
  if (parsed.data.displayName !== undefined && !name) return NextResponse.json({ error: "Enter your name." }, { status: 400 });
  await prisma.user.update({
    where: { id: ctx.user.id },
    data: {
      ...(name ? { displayName: name } : {}),
      ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone?.trim() || null } : {}),
    },
  });
  clearAccessCache();
  const changes = diffChanges(
    { displayName: ctx.user.displayName, phone: ctx.user.phone },
    { ...(name ? { displayName: name } : {}), ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone?.trim() || null } : {}) },
  );
  if (changes.length) {
    await logActivity({
      module: "profile",
      action: "updated",
      recordType: "user",
      recordId: ctx.user.id,
      recordLabel: ctx.user.email,
      summary: `${name ?? ctx.user.displayName} edited their profile`,
      changes,
    });
  }
  if (name) {
    ctx.session.displayName = name;
    await ctx.session.save();
  }
  return NextResponse.json({ ok: true });
}
