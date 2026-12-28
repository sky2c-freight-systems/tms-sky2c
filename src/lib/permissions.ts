export interface PermissionModule {
  module: string;
  label: string;
  actions: readonly { action: string; label: string }[];
}

export const PERMISSION_MODULES = [
  {
    module: "shipments",
    label: "Shipments",
    actions: [
      { action: "view", label: "View" },
      { action: "create", label: "Create" },
      { action: "edit", label: "Edit" },
    ],
  },
  {
    module: "documents",
    label: "Documents (BOL, HAWB, MAWB, PDFs, attachments)",
    actions: [
      { action: "view", label: "View" },
      { action: "generate", label: "Generate" },
      { action: "email", label: "Email" },
    ],
  },
  {
    module: "cargo",
    label: "Cargo and delivery orders",
    actions: [
      { action: "view", label: "View" },
      { action: "edit", label: "Edit" },
    ],
  },
  {
    module: "quotes",
    label: "Quotes",
    actions: [
      { action: "view", label: "View" },
      { action: "create", label: "Create" },
      { action: "edit", label: "Edit" },
    ],
  },
  {
    module: "invoices",
    label: "Invoices and billing",
    actions: [
      { action: "view", label: "View" },
      { action: "create", label: "Create" },
      { action: "edit", label: "Edit" },
      { action: "post", label: "Post / adjust / reverse / cancel" },
    ],
  },
  {
    module: "clients",
    label: "Clients",
    actions: [
      { action: "view", label: "View" },
      { action: "create", label: "Create" },
      { action: "edit", label: "Edit" },
      { action: "import", label: "Import Excel" },
      { action: "export", label: "Export Excel" },
    ],
  },
  {
    module: "locations",
    label: "Locations",
    actions: [
      { action: "view", label: "View" },
      { action: "create", label: "Create" },
      { action: "edit", label: "Edit" },
    ],
  },
  {
    module: "lookups",
    label: "Lookups",
    actions: [
      { action: "view", label: "View" },
      { action: "edit", label: "Edit" },
    ],
  },
  {
    module: "aes",
    label: "AES export filing",
    actions: [
      { action: "view", label: "View" },
      { action: "file", label: "File / check status" },
      { action: "audit", label: "Audit log" },
    ],
  },
  {
    module: "quickbooks",
    label: "QuickBooks",
    actions: [
      { action: "view", label: "View" },
      { action: "manage", label: "Connect / sync / mappings" },
    ],
  },
  {
    module: "zoho",
    label: "Zoho sync",
    actions: [{ action: "view", label: "View" }],
  },
  {
    module: "freightDesk",
    label: "Freight Desk",
    actions: [{ action: "view", label: "View" }],
  },
  {
    module: "settings",
    label: "App settings",
    actions: [{ action: "edit", label: "Edit" }],
  },
  {
    module: "users",
    label: "Users and roles",
    actions: [{ action: "manage", label: "Manage" }],
  },
  {
    module: "activity",
    label: "Activity log",
    actions: [{ action: "view", label: "View" }],
  },
] as const satisfies readonly PermissionModule[];

type ModuleDef = (typeof PERMISSION_MODULES)[number];
export type Permission = {
  [M in ModuleDef as M["module"]]: `${M["module"]}.${M["actions"][number]["action"]}`;
}[ModuleDef["module"]];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_MODULES.flatMap((m) =>
  m.actions.map((a) => `${m.module}.${a.action}` as Permission)
);

const PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

export interface AccessInfo {
  fullAccess: boolean;
  permissions: readonly string[];
}

export function hasPermission(access: AccessInfo | null | undefined, permission: Permission): boolean {
  if (!access) return false;
  return access.fullAccess || access.permissions.includes(permission);
}

export const DEPARTMENTS = ["Air Ops", "US Dispatch Team", "US Air Booking", "Accounts", "Management"] as const;

export interface DefaultRole {
  name: string;
  description: string;
  fullAccess: boolean;
  permissions: Permission[];
}

const VIEW_ALL = ALL_PERMISSIONS.filter((p) => p.endsWith(".view") && p !== "activity.view");

export const DEFAULT_ROLES: DefaultRole[] = [
  { name: "Admin", description: "Everything, including users and roles.", fullAccess: true, permissions: [] },
  {
    name: "Operations",
    description: "Shipments, documents, cargo, quotes, clients and AES filing. Invoices read-only.",
    fullAccess: false,
    permissions: [
      "shipments.view",
      "shipments.create",
      "shipments.edit",
      "documents.view",
      "documents.generate",
      "documents.email",
      "cargo.view",
      "cargo.edit",
      "quotes.view",
      "quotes.create",
      "quotes.edit",
      "invoices.view",
      "clients.view",
      "clients.create",
      "clients.edit",
      "clients.export",
      "locations.view",
      "locations.create",
      "locations.edit",
      "lookups.view",
      "aes.view",
      "aes.file",
      "aes.audit",
      "zoho.view",
      "freightDesk.view",
    ],
  },
  {
    name: "Accounts",
    description: "Invoices, billing and QuickBooks. Shipments read-only.",
    fullAccess: false,
    permissions: [
      "shipments.view",
      "documents.view",
      "cargo.view",
      "quotes.view",
      "invoices.view",
      "invoices.create",
      "invoices.edit",
      "invoices.post",
      "clients.view",
      "clients.create",
      "clients.edit",
      "clients.export",
      "locations.view",
      "lookups.view",
      "quickbooks.view",
      "quickbooks.manage",
      "zoho.view",
    ],
  },
  { name: "Viewer", description: "Read-only access to everything except users and roles.", fullAccess: false, permissions: VIEW_ALL },
];

const PAGE_RULES: { prefix: string; permission: Permission }[] = [
  { prefix: "/admin", permission: "users.manage" },
  { prefix: "/shipments/new", permission: "shipments.create" },
  { prefix: "/quotes/new", permission: "quotes.create" },
  { prefix: "/quotes", permission: "quotes.view" },
  { prefix: "/invoices", permission: "invoices.view" },
  { prefix: "/activity", permission: "activity.view" },
  { prefix: "/clients/imports", permission: "clients.import" },
  { prefix: "/clients/new", permission: "clients.create" },
  { prefix: "/clients", permission: "clients.view" },
  { prefix: "/locations", permission: "locations.view" },
  { prefix: "/lookups", permission: "lookups.view" },
  { prefix: "/quickbooks", permission: "quickbooks.view" },
  { prefix: "/zoho-sync", permission: "zoho.view" },
  { prefix: "/aes-audit", permission: "aes.audit" },
  { prefix: "/aes-test", permission: "aes.file" },
  { prefix: "/freight-desk", permission: "freightDesk.view" },
];

const SHIPMENT_SUBPAGES: Record<string, Permission> = {
  billing: "invoices.view",
  cargo: "cargo.view",
  "delivery-orders": "cargo.view",
  attachments: "documents.view",
  print: "documents.view",
  aes: "aes.view",
};

export function pagePermission(pathname: string): Permission | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  const matches = (prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
  for (const rule of PAGE_RULES) if (matches(rule.prefix)) return rule.permission;
  if (matches("/shipments")) {
    const sub = path.split("/")[3];
    return (sub && SHIPMENT_SUBPAGES[sub]) || "shipments.view";
  }
  return null;
}
