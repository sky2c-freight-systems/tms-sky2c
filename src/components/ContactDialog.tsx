"use client";

import { useState } from "react";
import Dialog from "@/components/Dialog";

export interface ClientContact {
  id: string;
  clientId: string;
  firstName: string;
  lastName: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  notes: string | null;
  isPrimary: boolean;
  isActive: boolean;
}

interface Draft {
  firstName: string;
  lastName: string;
  title: string;
  email: string;
  phone: string;
  mobile: string;
  notes: string;
  isPrimary: boolean;
  isActive: boolean;
}

export function contactLabel(c: Pick<ClientContact, "firstName" | "lastName">): string {
  return [c.firstName, c.lastName].filter(Boolean).join(" ");
}

function toDraft(c: ClientContact | null): Draft {
  return {
    firstName: c?.firstName ?? "",
    lastName: c?.lastName ?? "",
    title: c?.title ?? "",
    email: c?.email ?? "",
    phone: c?.phone ?? "",
    mobile: c?.mobile ?? "",
    notes: c?.notes ?? "",
    isPrimary: c?.isPrimary ?? false,
    isActive: c?.isActive ?? true,
  };
}

const BTN_PRIMARY = "rounded-md bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50";
const BTN_SECONDARY = "rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50";

export default function ContactDialog({
  clientId,
  clientName,
  contact,
  onClose,
  onSaved,
}: {
  clientId: string;
  clientName?: string | null;
  contact: ClientContact | null;
  onClose: () => void;
  onSaved: (c: ClientContact) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(contact));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const field = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, [k]: e.target.value });
  const check = (k: "isPrimary" | "isActive") => (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [k]: e.target.checked });

  async function save() {
    if (!draft.firstName.trim()) {
      setError("First name is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const url = contact ? `/api/clients/${clientId}/contacts/${contact.id}` : `/api/clients/${clientId}/contacts`;
      const res = await fetch(url, {
        method: contact ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? `Couldn't save the contact (${res.status}).`);
        return;
      }
      onSaved(data as ClientContact);
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={contact ? "Edit contact" : "New contact"}
      subtitle={clientName ?? undefined}
      onClose={onClose}
      locked={saving}
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className={BTN_PRIMARY} onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : contact ? "Save contact" : "Add contact"}
          </button>
        </div>
      }
    >
      <div
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            void save();
          }
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="ui-label">
            First name <span className="text-red-500">*</span>
          </span>
          <input className="ui-input" value={draft.firstName} onChange={field("firstName")} autoFocus maxLength={100} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="ui-label">Last name</span>
          <input className="ui-input" value={draft.lastName} onChange={field("lastName")} maxLength={100} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="ui-label">Title</span>
          <input className="ui-input" value={draft.title} onChange={field("title")} placeholder="e.g. Logistics Manager" maxLength={100} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="ui-label">Email</span>
          <input className="ui-input" type="email" value={draft.email} onChange={field("email")} maxLength={200} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="ui-label">Phone</span>
          <input className="ui-input" value={draft.phone} onChange={field("phone")} maxLength={40} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="ui-label">Mobile</span>
          <input className="ui-input" value={draft.mobile} onChange={field("mobile")} maxLength={40} />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="ui-label">Notes</span>
          <textarea className="ui-input min-h-[4.5rem]" value={draft.notes} onChange={field("notes")} maxLength={1000} />
        </label>
        <div className="flex flex-wrap gap-5 sm:col-span-2">
          <label className="inline-flex items-center gap-2 text-sm text-zinc-700">
            <input type="checkbox" checked={draft.isPrimary} onChange={check("isPrimary")} disabled={!draft.isActive} />
            Primary contact
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-zinc-700">
            <input type="checkbox" checked={draft.isActive} onChange={check("isActive")} />
            Active
          </label>
        </div>
        {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 sm:col-span-2">{error}</p>}
      </div>
    </Dialog>
  );
}
