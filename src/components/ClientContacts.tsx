"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, Pencil, Phone, Plus, Smartphone, Star, Trash2, Users } from "lucide-react";
import { useCan } from "@/components/AccessProvider";
import ContactDialog, { contactLabel, type ClientContact } from "@/components/ContactDialog";

export default function ClientContacts({ clientId, clientName }: { clientId: string; clientName?: string | null }) {
  const canEdit = useCan("clients.edit");
  const [items, setItems] = useState<ClientContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<ClientContact | "new" | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/clients/${clientId}/contacts`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? `Couldn't load the contacts (${res.status}).`);
      else {
        setError("");
        setItems(data.items);
      }
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/clients/${clientId}/contacts`, { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }))
      .then(({ ok, status, data }) => {
        if (cancelled) return;
        if (!ok) setError(data.error ?? `Couldn't load the contacts (${status}).`);
        else setItems(data.items);
      })
      .catch(() => !cancelled && setError("Couldn't reach the server."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  async function remove(c: ClientContact) {
    if (!window.confirm(`Delete ${contactLabel(c)}? This can't be undone.`)) return;
    setBusyId(c.id);
    try {
      const res = await fetch(`/api/clients/${clientId}/contacts/${c.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? `Couldn't delete the contact (${res.status}).`);
      else await load();
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setBusyId(null);
    }
  }

  const inactiveCount = items.filter((c) => !c.isActive).length;
  const visible = showInactive ? items : items.filter((c) => c.isActive);

  return (
    <section className="mt-6 overflow-hidden rounded-lg border border-zinc-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-4 py-3">
        <Users className="h-4 w-4 text-zinc-500" />
        <h2 className="text-sm font-semibold text-ink">Contacts</h2>
        <span className="text-xs text-zinc-500">({items.filter((c) => c.isActive).length})</span>
        {inactiveCount > 0 && (
          <label className="ml-3 inline-flex items-center gap-1.5 text-xs text-zinc-600">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            Show inactive ({inactiveCount})
          </label>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="ml-auto inline-flex items-center gap-1 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-dark"
          >
            <Plus className="h-3.5 w-3.5" /> Add contact
          </button>
        )}
      </div>

      {error && <p className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">{error}</p>}
      {loading && <p className="px-4 py-4 text-sm text-zinc-500">Loading…</p>}
      {!loading && visible.length === 0 && (
        <p className="px-4 py-6 text-center text-sm text-zinc-500">No contacts yet.{canEdit ? " Add the people you deal with at this company." : ""}</p>
      )}

      {visible.length > 0 && (
        <ul className="divide-y divide-zinc-100">
          {visible.map((c) => (
            <li key={c.id} className={`flex items-start gap-3 px-4 py-3 ${c.isActive ? "" : "opacity-60"}`}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-semibold uppercase text-brand">
                {(c.firstName[0] ?? "") + (c.lastName?.[0] ?? "")}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-ink">{contactLabel(c)}</span>
                  {c.title && <span className="text-xs text-zinc-500">{c.title}</span>}
                  {c.isPrimary && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-px text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20">
                      <Star className="h-2.5 w-2.5" /> Primary
                    </span>
                  )}
                  {!c.isActive && <span className="rounded-full bg-zinc-100 px-1.5 py-px text-[10px] font-medium text-zinc-600">Inactive</span>}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-zinc-600">
                  {c.email && (
                    <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-brand">
                      <Mail className="h-3 w-3" /> {c.email}
                    </a>
                  )}
                  {c.phone && (
                    <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 hover:text-brand">
                      <Phone className="h-3 w-3" /> {c.phone}
                    </a>
                  )}
                  {c.mobile && (
                    <a href={`tel:${c.mobile}`} className="inline-flex items-center gap-1 hover:text-brand">
                      <Smartphone className="h-3 w-3" /> {c.mobile}
                    </a>
                  )}
                </div>
                {c.notes && <p className="mt-1 whitespace-pre-line text-xs text-zinc-500">{c.notes}</p>}
              </div>
              {canEdit && (
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" title="Edit" onClick={() => setEditing(c)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-ink">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete"
                    disabled={busyId === c.id}
                    onClick={() => void remove(c)}
                    className="rounded p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ContactDialog
          clientId={clientId}
          clientName={clientName}
          contact={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </section>
  );
}
