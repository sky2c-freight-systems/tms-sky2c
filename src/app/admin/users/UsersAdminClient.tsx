"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { History, Plus, ShieldCheck, X } from "lucide-react";
import { DEPARTMENTS } from "@/lib/permissions";

export interface UserRow {
  id: string;
  email: string;
  displayName: string;
  isActive: boolean;
  roleId: string | null;
  roleName: string | null;
  department: string | null;
  phone: string | null;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface RoleOption {
  id: string;
  name: string;
  fullAccess: boolean;
}

export interface SetupPlan {
  rolesToCreate: string[];
  rolesExisting: string[];
  usersToMakeAdmin: { id: string; email: string; displayName: string }[];
}

interface AuditRow {
  id: string;
  at: string;
  actorName: string | null;
  action: string;
  targetName: string | null;
  detail: unknown;
}

const ACTION_LABELS: Record<string, string> = {
  USER_CREATED: "User created",
  USER_UPDATED: "User changed",
  PASSWORD_RESET: "Password reset by admin",
  PASSWORD_CHANGED: "Password changed",
  USER_UNLOCKED: "User unlocked",
  LOGIN_LOCKED: "Locked after failed sign-ins",
  ROLE_CREATED: "Role created",
  ROLE_UPDATED: "Role changed",
  ROLE_DELETED: "Role deleted",
};

async function api<T>(url: string, init?: RequestInit): Promise<{ data?: T; error?: string }> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { error: body?.error ?? `Request failed (${res.status}).` };
    return { data: body?.data as T };
  } catch {
    return { error: "Couldn't reach the server. Try again." };
  }
}

function tempPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const all = letters + digits;
  const bytes = new Uint32Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => all[b % all.length]);
  chars[0] = letters[bytes[0] % letters.length];
  chars[5] = digits[bytes[5] % digits.length];
  return chars.join("");
}

function formatWhen(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
}

function isLocked(u: UserRow): boolean {
  return !!u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now();
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-16" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="ui-card w-full max-w-lg p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="ui-label">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

function DepartmentSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const options = DEPARTMENTS.includes(value as (typeof DEPARTMENTS)[number]) || !value ? DEPARTMENTS : [...DEPARTMENTS, value];
  return (
    <select className="ui-input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {options.map((d) => (
        <option key={d} value={d}>
          {d}
        </option>
      ))}
    </select>
  );
}

function SetupCard({ plan, onApplied }: { plan: SetupPlan; onApplied: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function apply() {
    if (!window.confirm("Create the default roles and make the listed users Admin?")) return;
    setBusy(true);
    const res = await api<SetupPlan>("/api/admin/setup", { method: "POST" });
    setBusy(false);
    if (res.error) setError(res.error);
    else onApplied();
  }
  return (
    <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex items-center gap-2 font-semibold">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        Finish setting up roles
      </div>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {plan.rolesToCreate.length > 0 && <li>Create the default roles: {plan.rolesToCreate.join(", ")}</li>}
        {plan.usersToMakeAdmin.length > 0 && (
          <li>
            Make these {plan.usersToMakeAdmin.length} user(s) without a role Admin:{" "}
            {plan.usersToMakeAdmin.map((u) => u.displayName || u.email).join(", ")}
          </li>
        )}
        <li>Afterwards, change each user to the right role below.</li>
      </ul>
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={apply}
          disabled={busy}
          className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60"
        >
          {busy ? "Setting up…" : "Set up roles"}
        </button>
        {error && <span className="text-red-700">{error}</span>}
      </div>
    </div>
  );
}

function CreateUserModal({ roles, onClose, onCreated }: { roles: RoleOption[]; onClose: () => void; onCreated: (pw: string, email: string) => void }) {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState(roles.find((r) => r.name === "Viewer")?.id ?? "");
  const [department, setDepartment] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState(tempPassword);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await api<UserRow>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ displayName, email, roleId, department: department || null, phone: phone || null, password }),
    });
    setBusy(false);
    if (res.error) setError(res.error);
    else onCreated(password, email.trim().toLowerCase());
  }

  return (
    <Modal title="Add user" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <input className="ui-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={120} />
          </Field>
          <Field label="Email (sign-in)">
            <input type="email" className="ui-input" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} />
          </Field>
          <Field label="Role">
            <select className="ui-input" value={roleId} onChange={(e) => setRoleId(e.target.value)} required>
              <option value="">Choose…</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Department">
            <DepartmentSelect value={department} onChange={setDepartment} />
          </Field>
          <Field label="Phone">
            <input className="ui-input" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Temporary password" hint="The user must change it at first sign-in.">
            <div className="flex gap-2">
              <input className="ui-input min-w-0 flex-1 font-mono" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button type="button" onClick={() => setPassword(tempPassword())} className="rounded-lg border border-zinc-300 px-2 text-[12px] hover:bg-zinc-50">
                New
              </button>
            </div>
          </Field>
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-100">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
            {busy ? "Adding…" : "Add user"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditUserModal({
  user,
  roles,
  isMe,
  onClose,
  onSaved,
}: {
  user: UserRow;
  roles: RoleOption[];
  isMe: boolean;
  onClose: () => void;
  onSaved: (newPassword: string | null) => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [roleId, setRoleId] = useState(user.roleId ?? "");
  const [department, setDepartment] = useState(user.department ?? "");
  const [phone, setPhone] = useState(user.phone ?? "");
  const [isActive, setIsActive] = useState(user.isActive);
  const [resetPw, setResetPw] = useState(false);
  const [password, setPassword] = useState(tempPassword);
  const [unlock, setUnlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = isLocked(user);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const body: Record<string, unknown> = { displayName, department: department || null, phone: phone || null, isActive };
    if (roleId && roleId !== user.roleId) body.roleId = roleId;
    if (resetPw) body.newPassword = password;
    if (unlock) body.unlock = true;
    const res = await api<UserRow>(`/api/admin/users/${user.id}`, { method: "PATCH", body: JSON.stringify(body) });
    setBusy(false);
    if (res.error) setError(res.error);
    else onSaved(resetPw ? password : null);
  }

  return (
    <Modal title={`Edit ${user.displayName || user.email}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[13px] text-muted">{user.email}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <input className="ui-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={120} />
          </Field>
          <Field label="Role">
            <select className="ui-input" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
              {!user.roleId && <option value="">No role</option>}
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Department">
            <DepartmentSelect value={department} onChange={setDepartment} />
          </Field>
          <Field label="Phone">
            <input className="ui-input" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="ui-check" checked={isActive} disabled={isMe} onChange={(e) => setIsActive(e.target.checked)} />
          Active (can sign in)
        </label>
        {locked && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="ui-check" checked={unlock} onChange={(e) => setUnlock(e.target.checked)} />
            Unlock (locked after too many wrong passwords until {formatWhen(user.lockedUntil)})
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="ui-check" checked={resetPw} onChange={(e) => setResetPw(e.target.checked)} />
          Reset password
        </label>
        {resetPw && (
          <Field label="New temporary password" hint="The user must change it at next sign-in.">
            <div className="flex gap-2">
              <input className="ui-input min-w-0 flex-1 font-mono" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button type="button" onClick={() => setPassword(tempPassword())} className="rounded-lg border border-zinc-300 px-2 text-[12px] hover:bg-zinc-50">
                New
              </button>
            </div>
          </Field>
        )}
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-100">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function StatusChip({ user }: { user: UserRow }) {
  if (!user.isActive) return <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600">Inactive</span>;
  if (isLocked(user)) return <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] text-red-700">Locked</span>;
  if (user.mustChangePassword) return <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">Must set password</span>;
  return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">Active</span>;
}

function fetchAll() {
  return Promise.all([
    api<UserRow[]>("/api/admin/users"),
    api<RoleOption[]>("/api/admin/roles"),
    api<SetupPlan>("/api/admin/setup"),
  ]);
}

export default function UsersAdminClient({
  myId,
  initialUsers,
  initialRoles,
  initialPlan,
}: {
  myId: string;
  initialUsers: UserRow[];
  initialRoles: RoleOption[];
  initialPlan: SetupPlan | null;
}) {
  const [users, setUsers] = useState<UserRow[]>(initialUsers);
  const [roles, setRoles] = useState<RoleOption[]>(initialRoles);
  const [plan, setPlan] = useState<SetupPlan | null>(initialPlan);
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const apply = useCallback(([u, r, s]: Awaited<ReturnType<typeof fetchAll>>) => {
    setLoading(false);
    setError(u.error ?? r.error ?? null);
    if (u.data) setUsers(u.data);
    if (r.data) setRoles(r.data);
    setPlan(s.data ?? null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    apply(await fetchAll());
  }, [apply]);

  const loadAudit = useCallback(async () => {
    const res = await api<AuditRow[]>("/api/admin/audit?limit=100");
    setAudit(res.data ?? []);
  }, []);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return users;
    return users.filter((u) =>
      [u.displayName, u.email, u.roleName, u.department].some((v) => v?.toLowerCase().includes(term))
    );
  }, [users, q]);

  const needsSetup = plan && (plan.rolesToCreate.length > 0 || plan.usersToMakeAdmin.length > 0);

  return (
    <div className="space-y-4">
      {needsSetup && <SetupCard plan={plan} onApplied={() => void load()} />}

      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="text-emerald-700">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <input className="ui-input w-full max-w-xs" placeholder="Search name, email, role, department" value={q} onChange={(e) => setQ(e.target.value)} />
        <button
          type="button"
          onClick={() => setCreating(true)}
          disabled={roles.length === 0}
          title={roles.length === 0 ? "Set up roles first" : undefined}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add user
        </button>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}

      <div className="ui-card overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-[12px] text-zinc-600">
            <tr>
              <th className="px-3 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Email</th>
              <th className="px-3 py-2 font-medium">Role</th>
              <th className="px-3 py-2 font-medium">Department</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Last sign-in</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {loading && users.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">
                  Loading…
                </td>
              </tr>
            )}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">
                  No users found.
                </td>
              </tr>
            )}
            {filtered.map((u) => (
              <tr key={u.id} className={`border-b border-zinc-100 last:border-0 ${u.isActive ? "" : "text-zinc-400"}`}>
                <td className="px-3 py-2 font-medium">
                  {u.displayName || "—"}
                  {u.id === myId && <span className="ml-1 text-[11px] text-muted">(you)</span>}
                </td>
                <td className="px-3 py-2">{u.email}</td>
                <td className="px-3 py-2">{u.roleName ?? <span className="text-amber-700">No role</span>}</td>
                <td className="px-3 py-2">{u.department ?? "—"}</td>
                <td className="px-3 py-2">
                  <StatusChip user={u} />
                </td>
                <td className="whitespace-nowrap px-3 py-2">{formatWhen(u.lastLoginAt)}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" onClick={() => setEditing(u)} className="rounded-md px-2 py-1 text-[12px] font-medium text-brand hover:bg-brand/10">
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details
        className="ui-card p-4"
        onToggle={(e) => {
          if ((e.currentTarget as HTMLDetailsElement).open && audit === null) void loadAudit();
        }}
      >
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
          <History className="h-4 w-4 text-brand" aria-hidden="true" />
          Activity (last 100)
        </summary>
        <div className="mt-3 overflow-x-auto">
          {audit === null ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : audit.length === 0 ? (
            <p className="text-sm text-muted">No activity yet.</p>
          ) : (
            <table className="w-full text-left text-[12px]">
              <thead className="text-zinc-500">
                <tr>
                  <th className="py-1 pr-3 font-medium">When</th>
                  <th className="py-1 pr-3 font-medium">By</th>
                  <th className="py-1 pr-3 font-medium">What</th>
                  <th className="py-1 pr-3 font-medium">Who / which</th>
                  <th className="py-1 font-medium">Details</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id} className="border-t border-zinc-100 align-top">
                    <td className="whitespace-nowrap py-1 pr-3">{formatWhen(a.at)}</td>
                    <td className="py-1 pr-3">{a.actorName ?? "—"}</td>
                    <td className="py-1 pr-3">{ACTION_LABELS[a.action] ?? a.action}</td>
                    <td className="py-1 pr-3">{a.targetName ?? "—"}</td>
                    <td className="max-w-xs break-words py-1 font-mono text-[11px] text-zinc-500">{a.detail ? JSON.stringify(a.detail) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </details>

      {creating && (
        <CreateUserModal
          roles={roles}
          onClose={() => setCreating(false)}
          onCreated={(pw, email) => {
            setCreating(false);
            setNotice(`User ${email} added. Temporary password: ${pw} — share it privately; they must change it at first sign-in.`);
            setAudit(null);
            void load();
          }}
        />
      )}
      {editing && (
        <EditUserModal
          user={editing}
          roles={roles}
          isMe={editing.id === myId}
          onClose={() => setEditing(null)}
          onSaved={(pw) => {
            setNotice(pw ? `Saved. New temporary password for ${editing.email}: ${pw}` : `Saved ${editing.email}.`);
            setEditing(null);
            setAudit(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
