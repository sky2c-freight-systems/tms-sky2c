import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requireUser } from "@/lib/access";
import { clearAccessCache } from "@/lib/accessCache";
import { audit, hashPassword, passwordProblem } from "@/lib/userAdmin";

const schema = z.object({ currentPassword: z.string().max(200), newPassword: z.string().max(200) });

export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await requireUser({ allowPasswordChange: true });
  } catch (err) {
    return accessErrorResponse(err);
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your current and new password." }, { status: 400 });
  const { currentPassword, newPassword } = parsed.data;
  const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return NextResponse.json({ error: "Your current password is wrong." }, { status: 400 });
  }
  const problem = passwordProblem(newPassword);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  if (newPassword === currentPassword) return NextResponse.json({ error: "Choose a password different from the current one." }, { status: 400 });
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false, failedLoginCount: 0, lockedUntil: null },
  });
  clearAccessCache();
  await audit({ id: user.id, name: user.displayName }, "PASSWORD_CHANGED", "USER", { id: user.id, name: `${user.displayName} <${user.email}>` });
  return NextResponse.json({ ok: true });
}
