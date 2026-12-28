import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_ROLES, isPermission } from "@/lib/permissions";
import { clearAccessCache } from "@/lib/accessCache";
import { logActivity, SYSTEM_ACTOR } from "@/lib/activity";

export interface Actor {
  id: string;
  name: string;
}

export class UserAdminError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 | 409 = 400
  ) {
    super(message);
  }
}

export const MIN_PASSWORD_LENGTH = 8;

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Password must contain at least one letter and one number.";
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function audit(
  actor: Actor | null,
  action: string,
  targetType: "USER" | "ROLE",
  target: { id?: string | null; name?: string | null },
  detail?: Record<string, unknown>
) {
  try {
    await prisma.userAuditEvent.create({
      data: {
        actorId: actor?.id ?? null,
        actorName: actor?.name ?? null,
        action,
        targetType,
        targetId: target.id ?? null,
        targetName: target.name ?? null,
        detail: (detail ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (err) {
    console.error("[user-audit] write failed:", err);
  }
  const who = target.name ?? "";
  const summaries: Record<string, string> = {
    USER_CREATED: `Created user ${who}`,
    USER_UPDATED: `Edited user ${who}`,
    PASSWORD_RESET: `Reset the password of ${who}`,
    PASSWORD_CHANGED: `${who} changed their password`,
    USER_UNLOCKED: `Unlocked ${who}`,
    LOGIN_LOCKED: `${who} was locked out after too many wrong passwords`,
    ROLE_CREATED: `Created role ${who}`,
    ROLE_UPDATED: `Edited role ${who}`,
    ROLE_DELETED: `Deleted role ${who}`,
  };
  await logActivity({
    module: targetType === "ROLE" ? "role" : action === "LOGIN_LOCKED" ? "auth" : "user",
    action: action.toLowerCase(),
    recordType: targetType === "ROLE" ? "role" : "user",
    recordId: target.id ?? null,
    recordLabel: target.name ?? null,
    summary: summaries[action] ?? `${action.toLowerCase().replace(/_/g, " ")} ${who}`.trim(),
    detail,
    actor: actor ? { type: "user", id: actor.id, name: actor.name } : SYSTEM_ACTOR,
  });
}

const USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  isActive: true,
  roleId: true,
  department: true,
  phone: true,
  mustChangePassword: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

export async function listUsers() {
  const [users, roles] = await Promise.all([
    prisma.user.findMany({ select: USER_SELECT, orderBy: [{ isActive: "desc" }, { displayName: "asc" }] }),
    prisma.role.findMany({ select: { id: true, name: true } }),
  ]);
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  return users.map((u) => ({ ...u, roleName: u.roleId ? (roleName.get(u.roleId) ?? null) : null }));
}

async function fullAccessRoleIds(): Promise<string[]> {
  return (await prisma.role.findMany({ where: { fullAccess: true }, select: { id: true } })).map((r) => r.id);
}

async function activeAdminCount(excludeUserId?: string): Promise<number> {
  const ids = await fullAccessRoleIds();
  if (ids.length === 0) return 0;
  return prisma.user.count({
    where: { isActive: true, roleId: { in: ids }, ...(excludeUserId ? { id: { not: excludeUserId } } : {}) },
  });
}

async function assertRole(roleId: string) {
  if (!/^[0-9a-f]{24}$/i.test(roleId)) throw new UserAdminError("Choose a role.");
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw new UserAdminError("That role no longer exists.");
  return role;
}

export interface CreateUserInput {
  email: string;
  displayName: string;
  password: string;
  roleId: string;
  department?: string | null;
  phone?: string | null;
}

export async function createUser(actor: Actor, input: CreateUserInput) {
  const email = input.email.trim().toLowerCase();
  const displayName = input.displayName.trim();
  if (!displayName) throw new UserAdminError("Enter the user's name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserAdminError("Enter a valid email address.");
  const problem = passwordProblem(input.password);
  if (problem) throw new UserAdminError(problem);
  const role = await assertRole(input.roleId);
  const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
  if (existing) throw new UserAdminError("A user with this email already exists.", 409);
  const user = await prisma.user.create({
    data: {
      email,
      displayName,
      passwordHash: await hashPassword(input.password),
      roleId: role.id,
      department: input.department?.trim() || null,
      phone: input.phone?.trim() || null,
      mustChangePassword: true,
      isActive: true,
      createdBy: actor.id,
    },
    select: USER_SELECT,
  });
  await audit(actor, "USER_CREATED", "USER", { id: user.id, name: `${displayName} <${email}>` }, { role: role.name, department: user.department });
  return user;
}

export interface UpdateUserInput {
  displayName?: string;
  roleId?: string;
  department?: string | null;
  phone?: string | null;
  isActive?: boolean;
  newPassword?: string;
  unlock?: boolean;
}

export async function updateUser(actor: Actor, userId: string, input: UpdateUserInput) {
  if (!/^[0-9a-f]{24}$/i.test(userId)) throw new UserAdminError("User not found.", 404);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new UserAdminError("User not found.", 404);
  const data: Prisma.UserUpdateInput = {};
  const changes: Record<string, unknown> = {};
  const label = `${user.displayName} <${user.email}>`;
  const adminIds = await fullAccessRoleIds();
  const isAdminNow = user.isActive && !!user.roleId && adminIds.includes(user.roleId);

  if (input.displayName !== undefined) {
    const name = input.displayName.trim();
    if (!name) throw new UserAdminError("Enter the user's name.");
    if (name !== user.displayName) {
      data.displayName = name;
      changes.displayName = { from: user.displayName, to: name };
    }
  }
  if (input.department !== undefined && (input.department?.trim() || null) !== (user.department ?? null)) {
    data.department = input.department?.trim() || null;
    changes.department = { from: user.department ?? null, to: data.department };
  }
  if (input.phone !== undefined && (input.phone?.trim() || null) !== (user.phone ?? null)) {
    data.phone = input.phone?.trim() || null;
    changes.phone = true;
  }
  if (input.roleId !== undefined && input.roleId !== user.roleId) {
    const role = await assertRole(input.roleId);
    if (isAdminNow && !role.fullAccess) {
      if (userId === actor.id) throw new UserAdminError("You can't remove your own Admin access.");
      if ((await activeAdminCount(userId)) === 0) throw new UserAdminError("This is the last Admin. Make someone else Admin first.");
    }
    data.roleId = role.id;
    const oldRole = user.roleId ? await prisma.role.findUnique({ where: { id: user.roleId }, select: { name: true } }) : null;
    changes.role = { from: oldRole?.name ?? null, to: role.name };
  }
  if (input.isActive !== undefined && input.isActive !== user.isActive) {
    if (!input.isActive) {
      if (userId === actor.id) throw new UserAdminError("You can't deactivate your own account.");
      if (isAdminNow && (await activeAdminCount(userId)) === 0) throw new UserAdminError("This is the last Admin. Make someone else Admin first.");
    }
    data.isActive = input.isActive;
    changes.isActive = input.isActive;
  }
  if (input.newPassword !== undefined) {
    const problem = passwordProblem(input.newPassword);
    if (problem) throw new UserAdminError(problem);
    data.passwordHash = await hashPassword(input.newPassword);
    data.mustChangePassword = true;
    data.failedLoginCount = 0;
    data.lockedUntil = null;
  }
  if (input.unlock) {
    data.failedLoginCount = 0;
    data.lockedUntil = null;
  }
  if (Object.keys(data).length === 0) return prisma.user.findUnique({ where: { id: userId }, select: USER_SELECT });

  const updated = await prisma.user.update({ where: { id: userId }, data, select: USER_SELECT });
  clearAccessCache();
  if (Object.keys(changes).length) await audit(actor, "USER_UPDATED", "USER", { id: userId, name: label }, changes);
  if (input.newPassword !== undefined) await audit(actor, "PASSWORD_RESET", "USER", { id: userId, name: label });
  if (input.unlock && input.newPassword === undefined) await audit(actor, "USER_UNLOCKED", "USER", { id: userId, name: label });
  return updated;
}

export async function listRoles() {
  const [roles, counts] = await Promise.all([
    prisma.role.findMany({ orderBy: [{ isSystem: "desc" }, { name: "asc" }] }),
    prisma.user.groupBy({ by: ["roleId"], _count: { _all: true } }),
  ]);
  const count = new Map(counts.map((c) => [c.roleId, c._count._all]));
  return roles.map((r) => ({ ...r, userCount: count.get(r.id) ?? 0 }));
}

export interface RoleInput {
  name: string;
  description?: string | null;
  permissions: string[];
}

function cleanRole(input: RoleInput) {
  const name = input.name.trim();
  if (!name) throw new UserAdminError("Enter a role name.");
  if (name.length > 60) throw new UserAdminError("Role name is too long.");
  return {
    name,
    description: input.description?.trim() || null,
    permissions: [...new Set(input.permissions.filter(isPermission))].sort(),
  };
}

async function assertRoleNameFree(name: string, exceptId?: string) {
  const clash = await prisma.role.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (clash) throw new UserAdminError("A role with this name already exists.", 409);
}

export async function createRole(actor: Actor, input: RoleInput) {
  const data = cleanRole(input);
  await assertRoleNameFree(data.name);
  const role = await prisma.role.create({ data: { ...data, fullAccess: false, isSystem: false } });
  await audit(actor, "ROLE_CREATED", "ROLE", { id: role.id, name: role.name }, { permissions: role.permissions });
  return role;
}

export async function updateRole(actor: Actor, roleId: string, input: RoleInput) {
  if (!/^[0-9a-f]{24}$/i.test(roleId)) throw new UserAdminError("Role not found.", 404);
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw new UserAdminError("Role not found.", 404);
  const data = cleanRole(input);
  if (role.fullAccess && data.name !== role.name) throw new UserAdminError("The Admin role can't be renamed.");
  await assertRoleNameFree(data.name, roleId);
  const updated = await prisma.role.update({
    where: { id: roleId },
    data: role.fullAccess ? { description: data.description } : data,
  });
  clearAccessCache();
  const added = data.permissions.filter((p) => !role.permissions.includes(p));
  const removed = role.permissions.filter((p) => !(data.permissions as string[]).includes(p));
  await audit(actor, "ROLE_UPDATED", "ROLE", { id: roleId, name: updated.name }, {
    ...(role.name !== updated.name ? { name: { from: role.name, to: updated.name } } : {}),
    ...(role.fullAccess ? {} : { added, removed }),
  });
  return updated;
}

export async function deleteRole(actor: Actor, roleId: string) {
  if (!/^[0-9a-f]{24}$/i.test(roleId)) throw new UserAdminError("Role not found.", 404);
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw new UserAdminError("Role not found.", 404);
  if (role.isSystem) throw new UserAdminError("Built-in roles can't be deleted.");
  const users = await prisma.user.count({ where: { roleId } });
  if (users > 0) throw new UserAdminError(`${users} user(s) still have this role. Move them to another role first.`);
  await prisma.role.delete({ where: { id: roleId } });
  clearAccessCache();
  await audit(actor, "ROLE_DELETED", "ROLE", { id: roleId, name: role.name });
}

export interface SetupPlan {
  rolesToCreate: string[];
  rolesExisting: string[];
  usersToMakeAdmin: { id: string; email: string; displayName: string }[];
}

export async function planDefaultRoles(): Promise<SetupPlan> {
  const existing = await prisma.role.findMany({ select: { name: true } });
  const names = new Set(existing.map((r) => r.name.toLowerCase()));
  const users = await prisma.user.findMany({
    where: { OR: [{ roleId: null }, { roleId: { isSet: false } }] },
    select: { id: true, email: true, displayName: true },
  });
  return {
    rolesToCreate: DEFAULT_ROLES.filter((r) => !names.has(r.name.toLowerCase())).map((r) => r.name),
    rolesExisting: DEFAULT_ROLES.filter((r) => names.has(r.name.toLowerCase())).map((r) => r.name),
    usersToMakeAdmin: users,
  };
}

export async function applyDefaultRoles(actor: Actor | null): Promise<SetupPlan> {
  const plan = await planDefaultRoles();
  for (const name of plan.rolesToCreate) {
    const def = DEFAULT_ROLES.find((r) => r.name === name)!;
    const role = await prisma.role.create({
      data: { name: def.name, description: def.description, fullAccess: def.fullAccess, permissions: def.permissions, isSystem: true },
    });
    await audit(actor, "ROLE_CREATED", "ROLE", { id: role.id, name: role.name }, { setup: true });
  }
  const admin = await prisma.role.findFirst({ where: { name: "Admin", fullAccess: true }, select: { id: true } });
  if (!admin) throw new UserAdminError("The Admin role is missing and couldn't be created.");
  for (const u of plan.usersToMakeAdmin) {
    await prisma.user.update({ where: { id: u.id }, data: { roleId: admin.id } });
    await audit(actor, "USER_UPDATED", "USER", { id: u.id, name: `${u.displayName} <${u.email}>` }, { role: { from: null, to: "Admin" }, setup: true });
  }
  clearAccessCache();
  return plan;
}

export async function listUserAudit(limit = 100) {
  return prisma.userAuditEvent.findMany({ orderBy: { at: "desc" }, take: Math.min(Math.max(limit, 1), 500) });
}
