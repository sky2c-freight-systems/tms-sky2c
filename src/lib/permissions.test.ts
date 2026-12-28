import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, DEFAULT_ROLES, hasPermission, isPermission, pagePermission } from "@/lib/permissions";

describe("permissions", () => {
  it("lists every permission once", () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
    expect(ALL_PERMISSIONS).toContain("users.manage");
    expect(isPermission("shipments.view")).toBe(true);
    expect(isPermission("shipments.delete")).toBe(false);
  });

  it("default roles only use known permissions and give view with every action", () => {
    expect(DEFAULT_ROLES.map((r) => r.name)).toEqual(["Admin", "Operations", "Accounts", "Viewer"]);
    for (const role of DEFAULT_ROLES) {
      for (const p of role.permissions) {
        expect(isPermission(p)).toBe(true);
        const [mod] = p.split(".");
        if (ALL_PERMISSIONS.includes(`${mod}.view` as never)) expect(role.permissions).toContain(`${mod}.view`);
      }
      if (!role.fullAccess) expect(role.permissions).not.toContain("users.manage");
    }
    expect(DEFAULT_ROLES.filter((r) => r.fullAccess).map((r) => r.name)).toEqual(["Admin"]);
  });

  it("checks permissions with full access", () => {
    expect(hasPermission({ fullAccess: true, permissions: [] }, "users.manage")).toBe(true);
    expect(hasPermission({ fullAccess: false, permissions: ["shipments.view"] }, "shipments.view")).toBe(true);
    expect(hasPermission({ fullAccess: false, permissions: ["shipments.view"] }, "shipments.edit")).toBe(false);
    expect(hasPermission(null, "shipments.view")).toBe(false);
  });

  it("maps pages to permissions", () => {
    expect(pagePermission("/")).toBeNull();
    expect(pagePermission("/login")).toBeNull();
    expect(pagePermission("/profile")).toBeNull();
    expect(pagePermission("/tracking/101060000")).toBeNull();
    expect(pagePermission("/shipments")).toBe("shipments.view");
    expect(pagePermission("/shipments/")).toBe("shipments.view");
    expect(pagePermission("/shipments/new")).toBe("shipments.create");
    expect(pagePermission("/shipments/new/form")).toBe("shipments.create");
    expect(pagePermission("/shipments/101060000")).toBe("shipments.view");
    expect(pagePermission("/shipments/101060000/billing")).toBe("invoices.view");
    expect(pagePermission("/shipments/101060000/aes")).toBe("aes.view");
    expect(pagePermission("/shipments/101060000/cargo")).toBe("cargo.view");
    expect(pagePermission("/clients/new")).toBe("clients.create");
    expect(isPermission("clients.import")).toBe(true);
    expect(isPermission("clients.export")).toBe(true);
    expect(pagePermission("/clients/abc")).toBe("clients.view");
    expect(pagePermission("/admin/users")).toBe("users.manage");
    expect(pagePermission("/administrator")).toBeNull();
    expect(pagePermission("/aes-audit")).toBe("aes.audit");
  });
});

const PUBLIC_OR_SELF_AUTH = [
  /^aes\/return\//,
  /^aes\/weblink\/return\//,
  /^auth\/(login|logout)\//,
  /^customer\//,
  /^quickbooks\/callback\//,
  /^tracking\//,
  /^webhooks\/(aftership|zoho\/ticket-created|zoho\/ticket-updated)\//,
  /^zoho\/(bol|bols)\//,
];

function routeFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full, base);
    return name === "route.ts" ? [full.slice(base.length + 1).replace(/\\/g, "/")] : [];
  });
}

describe("staff API routes", () => {
  const apiDir = join(process.cwd(), "src", "app", "api");
  const files = routeFiles(apiDir);

  it("finds the route files", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("every staff route checks the user's access", () => {
    const unchecked = files.filter((f) => {
      if (PUBLIC_OR_SELF_AUTH.some((re) => re.test(f))) return false;
      const src = readFileSync(join(apiDir, f), "utf8");
      return !/requirePermission\(|adminActor\(|requireUser\(|awb(List|Generate|Pdf)\(/.test(src);
    });
    expect(unchecked).toEqual([]);
  });

  it("no staff route uses the old session-only check", () => {
    const old = files.filter((f) => /requireSession\(/.test(readFileSync(join(apiDir, f), "utf8")));
    expect(old).toEqual([]);
  });
});
