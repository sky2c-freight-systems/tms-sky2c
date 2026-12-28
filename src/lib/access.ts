import { cache } from "react";
import { NextResponse } from "next/server";
import type { IronSession } from "iron-session";
import { prisma } from "@/lib/prisma";
import { getSession, type SessionData } from "@/lib/session";
import { readAccessCache, writeAccessCache } from "@/lib/accessCache";
import { ALL_PERMISSIONS, hasPermission, isPermission, type AccessInfo, type Permission } from "@/lib/permissions";

export interface CurrentUser extends AccessInfo {
  id: string;
  email: string;
  displayName: string;
  department: string | null;
  phone: string | null;
  roleId: string | null;
  roleName: string | null;
  mustChangePassword: boolean;
  bootstrap: boolean;
}

export class AccessError extends Error {
  constructor(
    public status: 401 | 403,
    message: string
  ) {
    super(message);
  }
}

export async function loadCurrentUser(userId: string | undefined): Promise<CurrentUser | null> {
  if (!userId || !/^[0-9a-f]{24}$/i.test(userId)) return null;
  const cached = readAccessCache<CurrentUser | null>(userId);
  if (cached !== undefined) return cached;
  const result = await readCurrentUser(userId);
  writeAccessCache(userId, result);
  return result;
}

async function readCurrentUser(userId: string): Promise<CurrentUser | null> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) return null;
  const role = user.roleId ? await prisma.role.findUnique({ where: { id: user.roleId } }) : null;
  const bootstrap = !role && (await prisma.role.count()) === 0;
  const fullAccess = bootstrap || !!role?.fullAccess;
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    department: user.department ?? null,
    phone: user.phone ?? null,
    roleId: role?.id ?? null,
    roleName: role?.name ?? (bootstrap ? "Admin (setup)" : null),
    mustChangePassword: user.mustChangePassword,
    bootstrap,
    fullAccess,
    permissions: fullAccess ? ALL_PERMISSIONS : (role?.permissions ?? []).filter(isPermission),
  };
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await getSession();
  return loadCurrentUser(session.userId);
});

export async function requireUser(options: { allowPasswordChange?: boolean } = {}): Promise<{
  session: IronSession<SessionData>;
  user: CurrentUser;
}> {
  const session = await getSession();
  if (!session.userId) throw new AccessError(401, "Unauthenticated");
  const user = await loadCurrentUser(session.userId);
  if (!user) throw new AccessError(401, "Your account is inactive or no longer exists. Sign in again.");
  if (user.mustChangePassword && !options.allowPasswordChange) {
    throw new AccessError(403, "Please change your password first (My Profile).");
  }
  return { session, user };
}

export async function requirePermission(permission: Permission | null): Promise<IronSession<SessionData>> {
  const { session, user } = await requireUser();
  if (permission && !hasPermission(user, permission)) {
    throw new AccessError(403, "You don't have access to this. Ask your administrator.");
  }
  return session;
}

export function accessErrorResponse(err: unknown): NextResponse {
  if (err instanceof AccessError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof Error && err.message === "UNAUTHENTICATED") {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }
  console.error("[access] check failed:", err);
  return NextResponse.json({ error: "Couldn't check your access right now. Try again." }, { status: 503 });
}
