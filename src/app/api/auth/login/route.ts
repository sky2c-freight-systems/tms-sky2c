import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { audit } from "@/lib/userAdmin";
import { logActivity } from "@/lib/activity";

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const { email, password } = parsed.data;

  let user;
  try {
    user = await prisma.user.findUnique({ where: { email } });
    if (!user) user = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
  } catch (err) {
    console.error("Login failed: could not reach the database.", err);
    return NextResponse.json(
      { error: "Can't reach the database right now. Check DATABASE_URL and that MongoDB is running, then try again." },
      { status: 503 }
    );
  }

  if (!user || !user.isActive) {
    await logActivity({
      module: "auth",
      action: "sign_in_failed",
      recordType: "user",
      recordId: user?.id ?? null,
      recordLabel: email.slice(0, 120),
      summary: `Failed sign-in for ${email.slice(0, 120)} (${user ? "inactive account" : "unknown email"})`,
      actor: { type: "user", id: user?.id ?? null, name: user?.displayName ?? email.slice(0, 120), email: email.slice(0, 120) },
    });
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const minutes = Math.max(1, Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000));
    return NextResponse.json(
      { error: `Too many wrong passwords. This account is locked for ${minutes} more minute${minutes === 1 ? "" : "s"}, or ask your administrator to unlock it.` },
      { status: 423 }
    );
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);

  if (!passwordMatches) {
    const failed = (user.failedLoginCount ?? 0) + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await prisma.user
      .update({
        where: { id: user.id },
        data: lock ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60000) } : { failedLoginCount: failed },
      })
      .catch((err) => console.error("[login] could not record failed attempt:", err));
    if (lock) {
      await audit(null, "LOGIN_LOCKED", "USER", { id: user.id, name: `${user.displayName} <${user.email}>` }, { minutes: LOCK_MINUTES });
      return NextResponse.json(
        { error: `Too many wrong passwords. This account is locked for ${LOCK_MINUTES} minutes, or ask your administrator to unlock it.` },
        { status: 423 }
      );
    }
    await logActivity({
      module: "auth",
      action: "sign_in_failed",
      recordType: "user",
      recordId: user.id,
      recordLabel: user.email,
      summary: `Wrong password for ${user.displayName} (${failed} of ${MAX_FAILED_LOGINS})`,
      actor: { type: "user", id: user.id, name: user.displayName, email: user.email },
    });
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  await prisma.user
    .update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now } })
    .catch((err) => console.error("[login] could not record login:", err));

  const session = await getSession();
  session.userId = user.id;
  session.email = user.email;
  session.displayName = user.displayName;
  await session.save();
  await logActivity({
    module: "auth",
    action: "signed_in",
    recordType: "user",
    recordId: user.id,
    recordLabel: user.email,
    summary: `${user.displayName} signed in`,
    actor: { type: "user", id: user.id, name: user.displayName, email: user.email },
  });

  return NextResponse.json({ ok: true, mustChangePassword: user.mustChangePassword });
}
