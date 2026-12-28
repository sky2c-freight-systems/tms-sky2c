"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { useCan } from "@/components/AccessProvider";
import ContactDialog, { contactLabel, type ClientContact } from "@/components/ContactDialog";

export default function ContactPickerField({
  label = "Contact",
  accountId,
  value,
  onChange,
  disabled,
}: {
  label?: string;
  accountId: string | null;
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}) {
  const canAdd = useCan("clients.edit");
  const [contacts, setContacts] = useState<ClientContact[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    fetch(`/api/clients/${accountId}/contacts`, { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }))
      .then(({ ok, status, data }) => {
        if (cancelled) return;
        if (!ok) setError(data.error ?? `Couldn't load contacts (${status}).`);
        else {
          setError("");
          setContacts(data.items);
        }
        setLoadedFor(accountId);
      })
      .catch(() => !cancelled && setError("Couldn't reach the server."));
    return () => {
      cancelled = true;
    };
  }, [accountId, reload]);

  const ready = !!accountId && loadedFor === accountId;
  const list = ready ? contacts : [];
  const options = list.filter((c) => c.isActive || c.id === value);
  const selected = list.find((c) => c.id === value) ?? null;
  const detail = selected ? [selected.email, selected.phone || selected.mobile].filter(Boolean).join(" · ") : "";

  let placeholder = "Select a contact";
  if (!accountId) placeholder = "Pick an Account first";
  else if (!ready) placeholder = "Loading…";
  else if (options.length === 0) placeholder = "No contacts for this Account";

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <label className="ui-label">{label}</label>
        {accountId && canAdd && !disabled && (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-0.5 text-xs font-medium text-brand hover:underline">
            <Plus className="h-3 w-3" /> New
          </button>
        )}
      </div>
      <select
        className="ui-input"
        value={value && (options.some((c) => c.id === value) || !ready) ? value : ""}
        onChange={(e) => onChange(e.target.value || null)}
        disabled={disabled || !accountId || !ready}
      >
        <option value="">{placeholder}</option>
        {value && !ready && <option value={value}>Loading…</option>}
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {contactLabel(c)}
            {c.title ? ` (${c.title})` : ""}
            {c.isPrimary ? " ★" : ""}
            {c.isActive ? "" : " (inactive)"}
          </option>
        ))}
      </select>
      {detail && <p className="truncate text-xs text-zinc-500">{detail}</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {adding && accountId && (
        <ContactDialog
          clientId={accountId}
          contact={null}
          onClose={() => setAdding(false)}
          onSaved={(c) => {
            setAdding(false);
            setReload((n) => n + 1);
            onChange(c.id);
          }}
        />
      )}
    </div>
  );
}
