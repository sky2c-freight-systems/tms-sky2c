import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({ users: [] as Row[], roles: [] as Row[], audit: [] as Row[], seq: 0 }));

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === "OR") return (cond as Row[]).some((c) => matches(row, c));
    const value = row[key];
    if (cond === null) return value === null || value === undefined;
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Row;
      if ("isSet" in c) return c.isSet ? value !== undefined : value === undefined;
      if ("in" in c) return (c.in as unknown[]).includes(value);
      if ("not" in c) return value !== c.not;
      if ("equals" in c) return String(value).toLowerCase() === String(c.equals).toLowerCase();
    }
    return value === cond;
  });
}

function table(name: "users" | "roles") {
  return {
    findUnique: async ({ where }: { where: Row }) => db[name].find((r) => matches(r, where)) ?? null,
    findFirst: async ({ where }: { where?: Row } = {}) => db[name].find((r) => matches(r, where)) ?? null,
    findMany: async ({ where }: { where?: Row } = {}) => db[name].filter((r) => matches(r, where)),
    count: async ({ where }: { where?: Row } = {}) => db[name].filter((r) => matches(r, where)).length,
    create: async ({ data }: { data: Row }) => {
      const row = { id: (++db.seq).toString(16).padStart(24, "0"), ...data };
      db[name].push(row);
      return row;
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = db[name].find((r) => matches(r, where))!;
      Object.assign(row, data);
      return row;
    },
    delete: async ({ where }: { where: Row }) => {
      db[name] = db[name].filter((r) => !matches(r, where));
    },
  };
}

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: table("users"),
    role: table("roles"),
    userAuditEvent: { create: async ({ data }: { data: Row }) => db.audit.push(data) },
  },
}));

import { applyDefaultRoles, createUser, deleteRole, passwordProblem, planDefaultRoles, updateRole, updateUser } from "@/lib/userAdmin";

const actor = { id: "", name: "Boss" };

async function seed() {
  await applyDefaultRoles(null);
  const admin = db.roles.find((r) => r.name === "Admin")!;
  const viewer = db.roles.find((r) => r.name === "Viewer")!;
  return { admin: admin.id as string, viewer: viewer.id as string };
}

function addUser(email: string, roleId: string | null, isActive = true) {
  const row: Row = { id: (++db.seq).toString(16).padStart(24, "0"), email, displayName: email.split("@")[0], isActive, mustChangePassword: false };
  if (roleId) row.roleId = roleId;
  db.users.push(row);
  return row.id as string;
}

beforeEach(() => {
  db.users = [];
  db.roles = [];
  db.audit = [];
  db.seq = 0;
});

describe("password rules", () => {
  it("needs 8 characters with a letter and a number", () => {
    expect(passwordProblem("short1")).toMatch(/8 characters/);
    expect(passwordProblem("onlyletters")).toMatch(/letter and one number/);
    expect(passwordProblem("12345678")).toMatch(/letter and one number/);
    expect(passwordProblem("goodpass1")).toBeNull();
  });
});

describe("default roles setup", () => {
  it("creates the four roles once and makes users without a role Admin", async () => {
    const a = addUser("a@x.com", null);
    const plan = await planDefaultRoles();
    expect(plan.rolesToCreate).toEqual(["Admin", "Operations", "Accounts", "Viewer"]);
    expect(plan.usersToMakeAdmin.map((u) => u.id)).toEqual([a]);
    await applyDefaultRoles(null);
    expect(db.roles).toHaveLength(4);
    expect(db.users[0].roleId).toBe(db.roles.find((r) => r.name === "Admin")!.id);
    const again = await planDefaultRoles();
    expect(again.rolesToCreate).toEqual([]);
    expect(again.usersToMakeAdmin).toEqual([]);
  });
});

describe("users", () => {
  it("creates a user that must change the temporary password", async () => {
    const { viewer } = await seed();
    const u = await createUser(actor, { email: " New@X.com ", displayName: "New", password: "temp1234", roleId: viewer });
    const row = db.users.find((r) => r.id === u.id)!;
    expect(row.email).toBe("new@x.com");
    expect(row.mustChangePassword).toBe(true);
    expect(row.passwordHash).not.toBe("temp1234");
    await expect(createUser(actor, { email: "NEW@x.com", displayName: "Again", password: "temp1234", roleId: viewer })).rejects.toThrow(/already exists/);
  });

  it("won't let an admin remove their own Admin access or deactivate themselves", async () => {
    const { admin, viewer } = await seed();
    const me = addUser("me@x.com", admin);
    addUser("other@x.com", admin);
    const self = { id: me, name: "Me" };
    await expect(updateUser(self, me, { roleId: viewer })).rejects.toThrow(/your own Admin/);
    await expect(updateUser(self, me, { isActive: false })).rejects.toThrow(/your own account/);
  });

  it("keeps at least one active Admin", async () => {
    const { admin, viewer } = await seed();
    const only = addUser("only@x.com", admin);
    await expect(updateUser(actor, only, { roleId: viewer })).rejects.toThrow(/last Admin/);
    await expect(updateUser(actor, only, { isActive: false })).rejects.toThrow(/last Admin/);
    addUser("second@x.com", admin);
    await updateUser(actor, only, { roleId: viewer });
    expect(db.users.find((u) => u.id === only)!.roleId).toBe(viewer);
  });

  it("a password reset forces a change and unlocks", async () => {
    const { viewer } = await seed();
    const id = addUser("u@x.com", viewer);
    Object.assign(db.users.find((u) => u.id === id)!, { failedLoginCount: 5, lockedUntil: new Date(Date.now() + 60000) });
    await updateUser(actor, id, { newPassword: "fresh123" });
    expect(db.users.find((u) => u.id === id)).toMatchObject({ mustChangePassword: true, failedLoginCount: 0, lockedUntil: null });
    expect(db.audit.map((a) => a.action)).toContain("PASSWORD_RESET");
  });
});

describe("roles", () => {
  it("drops unknown permissions and won't rename Admin", async () => {
    const { admin, viewer } = await seed();
    const r = await updateRole(actor, viewer, { name: "Viewer", permissions: ["shipments.view", "bogus.perm"] });
    expect(r.permissions).toEqual(["shipments.view"]);
    await expect(updateRole(actor, admin, { name: "Boss", permissions: [] })).rejects.toThrow(/can't be renamed/);
  });

  it("won't delete a built-in role or a role still in use", async () => {
    const { viewer } = await seed();
    await expect(deleteRole(actor, viewer)).rejects.toThrow(/Built-in/);
    const custom = (await table("roles").create({ data: { name: "Temp", permissions: [], fullAccess: false, isSystem: false } })).id as string;
    addUser("t@x.com", custom);
    await expect(deleteRole(actor, custom)).rejects.toThrow(/still have this role/);
    db.users = [];
    await deleteRole(actor, custom);
    expect(db.roles.find((r) => r.id === custom)).toBeUndefined();
  });
});
