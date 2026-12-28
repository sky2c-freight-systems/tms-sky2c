"use client";

import { useCallback, useState } from "react";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { PERMISSION_MODULES } from "@/lib/permissions";

export interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  fullAccess: boolean;
  isSystem: boolean;
  userCount: number;
}

interface Draft {
  id: string | null;
  name: string;
  description: string;
  permissions: Set<string>;
  fullAccess: boolean;
  isSystem: boolean;
  userCount: number;
}

async function api<T>(url: string, init?: RequestInit): Promise<{ data?: T; error?: string }> {
  try {
    const res = await fetch(url, { ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { error: body?.error ?? `Request failed (${res.status}).` };
    return { data: body?.data as T };
  } catch {
    return { error: "Couldn't reach the server. Try again." };
  }
}

function toDraft(role: RoleRow): Draft {
  return {
    id: role.id,
    name: role.name,
    description: role.description ?? "",
    permissions: new Set(role.permissions),
    fullAccess: role.fullAccess,
    isSystem: role.isSystem,
    userCount: role.userCount,
  };
}

const EMPTY_DRAFT: Draft = {
  id: null,
  name: "",
  description: "",
  permissions: new Set(),
  fullAccess: false,
  isSystem: false,
  userCount: 0,
};

const ALL_ACTIONS = Array.from(new Set(PERMISSION_MODULES.flatMap((m) => m.actions.map((a) => a.action))));

function fetchRoles() {
  return api<RoleRow[]>("/api/admin/roles");
}

export default function RolesAdminClient({ initialRoles }: { initialRoles: RoleRow[] }) {
  const [roles, setRoles] = useState<RoleRow[]>(initialRoles);
  const [draft, setDraft] = useState<Draft | null>(() =>
    initialRoles[0] ? toDraft(initialRoles[0]) : { ...EMPTY_DRAFT, permissions: new Set() }
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((res: { data?: RoleRow[]; error?: string }, selectId?: string | null) => {
    if (res.error) {
      setError(res.error);
      return;
    }
    const list = res.data ?? [];
    setRoles(list);
    const pick = list.find((r) => r.id === selectId) ?? list[0];
    setDraft(pick ? toDraft(pick) : { ...EMPTY_DRAFT, permissions: new Set() });
  }, []);

  const load = useCallback(async (selectId?: string | null) => apply(await fetchRoles(), selectId), [apply]);

  function select(role: RoleRow | null) {
    setError(null);
    setSaved(null);
    setDraft(role ? toDraft(role) : { ...EMPTY_DRAFT, permissions: new Set() });
  }

  function toggle(perm: string) {
    if (!draft || draft.fullAccess) return;
    const next = new Set(draft.permissions);
    if (next.has(perm)) next.delete(perm);
    else {
      next.add(perm);
      const [mod, action] = perm.split(".");
      if (action !== "view" && PERMISSION_MODULES.some((m) => m.module === mod && m.actions.some((a) => a.action === "view"))) {
        next.add(`${mod}.view`);
      }
    }
    setDraft({ ...draft, permissions: next });
  }

  function toggleModule(mod: (typeof PERMISSION_MODULES)[number]) {
    if (!draft || draft.fullAccess) return;
    const perms = mod.actions.map((a) => `${mod.module}.${a.action}`);
    const allOn = perms.every((p) => draft.permissions.has(p));
    const next = new Set(draft.permissions);
    for (const p of perms) {
      if (allOn) next.delete(p);
      else next.add(p);
    }
    setDraft({ ...draft, permissions: next });
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    const body = JSON.stringify({ name: draft.name, description: draft.description || null, permissions: [...draft.permissions] });
    const res = draft.id
      ? await api<RoleRow>(`/api/admin/roles/${draft.id}`, { method: "PATCH", body })
      : await api<RoleRow>("/api/admin/roles", { method: "POST", body });
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    await load(res.data?.id ?? draft.id);
    setSaved("Saved. Users with this role get the new access on their next page load.");
  }

  async function remove() {
    if (!draft?.id) return;
    if (!window.confirm(`Delete the role "${draft.name}"?`)) return;
    setBusy(true);
    const res = await api<unknown>(`/api/admin/roles/${draft.id}`, { method: "DELETE" });
    setBusy(false);
    if (res.error) setError(res.error);
    else await load();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
      <aside className="ui-card h-fit p-2">
        <ul className="space-y-0.5">
          {roles.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => select(r)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                  draft?.id === r.id ? "bg-brand/10 font-semibold text-brand" : "text-ink hover:bg-zinc-50"
                }`}
              >
                <span className="truncate">{r.name}</span>
                <span className="shrink-0 text-[11px] font-normal text-muted">{r.userCount} user{r.userCount === 1 ? "" : "s"}</span>
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => select(null)}
          className={`mt-2 flex w-full items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
            draft && !draft.id ? "bg-brand/10 text-brand" : "text-brand hover:bg-brand/10"
          }`}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New role
        </button>
      </aside>

      {draft && (
        <section className="ui-card space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="ui-label">Role name</span>
              <input
                className="ui-input"
                value={draft.name}
                disabled={draft.fullAccess}
                maxLength={60}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="ui-label">Description</span>
              <input
                className="ui-input"
                value={draft.description}
                maxLength={300}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </label>
          </div>

          {draft.fullAccess ? (
            <div className="flex items-center gap-2 rounded-lg bg-brand/10 px-3 py-2 text-sm text-brand">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              This role has full access to everything, including users and roles. It can&apos;t be narrowed.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-zinc-200 text-[12px] text-zinc-600">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Area</th>
                    {ALL_ACTIONS.map((a) => (
                      <th key={a} className="px-2 py-2 text-center font-medium capitalize">
                        {a}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERMISSION_MODULES.map((m) => (
                    <tr key={m.module} className="border-b border-zinc-100 last:border-0">
                      <td className="py-2 pr-3">
                        <button type="button" onClick={() => toggleModule(m)} className="text-left hover:text-brand" title="Tick or clear the whole row">
                          {m.label}
                        </button>
                      </td>
                      {ALL_ACTIONS.map((action) => {
                        const def = m.actions.find((a) => a.action === action);
                        if (!def) return <td key={action} />;
                        const perm = `${m.module}.${action}`;
                        return (
                          <td key={action} className="px-2 py-2 text-center">
                            <input
                              type="checkbox"
                              className="ui-check"
                              title={def.label}
                              aria-label={`${m.label}: ${def.label}`}
                              checked={draft.permissions.has(perm)}
                              onChange={() => toggle(perm)}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[12px] text-muted">Ticking an action also ticks View for that area. Click an area name to tick or clear the whole row.</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4">
            <div>
              {draft.id && !draft.isSystem && (
                <button
                  type="button"
                  onClick={remove}
                  disabled={busy || draft.userCount > 0}
                  title={draft.userCount > 0 ? "Move its users to another role first" : undefined}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Delete role
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              {error && <span className="text-sm text-red-700">{error}</span>}
              {saved && <span className="text-sm text-emerald-700">{saved}</span>}
              <button
                type="button"
                onClick={save}
                disabled={busy}
                className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60"
              >
                {busy ? "Saving…" : draft.id ? "Save role" : "Create role"}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
