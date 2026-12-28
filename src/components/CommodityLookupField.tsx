"use client";

import { useEffect, useRef, useState } from "react";
import Dialog from "@/components/Dialog";
import { LookupActions, LookupBox, LookupDropdown, LookupOption, lookupInputClass } from "@/components/LookupFieldParts";

export interface CommodityOption {
  id: string;
  name: string;
  hsCode: string | null;
  description: string | null;
  isActive: boolean;
}

const BTN_PRIMARY = "rounded-md bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50";
const BTN_SECONDARY = "rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50";

async function fetchCommodities(q: string, limit: number): Promise<CommodityOption[]> {
  const params = new URLSearchParams({ active: "1", limit: String(limit) });
  if (q.trim()) params.set("q", q.trim());
  const res = await fetch(`/api/commodities?${params}`, { cache: "no-store" });
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({}));
  return data.items ?? [];
}

function OptionRow({ c }: { c: CommodityOption }) {
  return (
    <span className="flex items-center justify-between gap-3">
      <span className="min-w-0 truncate">{c.name}</span>
      <span className="shrink-0 font-mono text-xs text-zinc-500">{c.hsCode ? `HS ${c.hsCode}` : "no HS code"}</span>
    </span>
  );
}

export function AddCommodityDialog({
  initialName,
  initialHsCode,
  onClose,
  onSaved,
}: {
  initialName: string;
  initialHsCode?: string;
  onClose: () => void;
  onSaved: (c: CommodityOption) => void;
}) {
  const [name, setName] = useState(initialName.trim());
  const [hsCode, setHsCode] = useState(initialHsCode ?? "");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/commodities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, hsCode, description }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.existing) {
        onSaved(data.existing as CommodityOption);
        return;
      }
      if (!res.ok) {
        setError(data.error ?? `Couldn't save the commodity (${res.status}).`);
        return;
      }
      onSaved(data as CommodityOption);
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Add New Commodity"
      onClose={onClose}
      locked={saving}
      size="sm"
      footer={
        <>
          <button type="button" className={BTN_SECONDARY} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className={BTN_PRIMARY} onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Create Commodity"}
          </button>
        </>
      }
    >
      <div
        className="flex flex-col gap-3"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            void save();
          }
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="ui-label">
            Commodity <span className="text-red-500">*</span>
          </span>
          <input className="ui-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={300} autoFocus />
        </label>
        <label className="flex flex-col gap-1">
          <span className="ui-label">HS Code</span>
          <input className="ui-input font-mono" value={hsCode} onChange={(e) => setHsCode(e.target.value)} placeholder="e.g. 8413.91" maxLength={20} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="ui-label">Description</span>
          <textarea className="ui-input min-h-[4rem]" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </label>
        {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      </div>
    </Dialog>
  );
}

function CommoditySearchDialog({ onClose, onPick }: { onClose: () => void; onPick: (c: CommodityOption) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CommodityOption[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(() => {
      fetchCommodities(q, 100)
        .then((items) => !cancelled && setResults(items))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [q]);

  return (
    <Dialog title="Search Commodities" onClose={onClose} size="lg">
      <input
        autoFocus
        className="ui-input mb-3 w-full"
        placeholder="Search by name or HS code..."
        value={q}
        onChange={(e) => {
          setLoading(true);
          setQ(e.target.value);
        }}
      />
      <div className="max-h-96 overflow-auto rounded border border-zinc-200">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-zinc-50">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Commodity</th>
              <th className="px-3 py-2 text-left font-medium">HS Code</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {results.map((c) => (
              <tr key={c.id} className="border-t border-zinc-100">
                <td className="px-3 py-2">{c.name}</td>
                <td className="px-3 py-2 font-mono">{c.hsCode ?? "—"}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" onClick={() => onPick(c)} className="rounded border border-zinc-300 px-2 py-0.5 text-xs hover:bg-zinc-100">
                    Select
                  </button>
                </td>
              </tr>
            ))}
            {!loading && results.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-4 text-center text-zinc-500">
                  No commodities found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}

export default function CommodityLookupField({
  label,
  value,
  onChange,
  onPick,
  hsCode,
  disabled,
  ariaLabel,
}: {
  label?: string;
  value: string;
  onChange: (text: string) => void;
  onPick: (c: CommodityOption) => void;
  hsCode?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [suggestions, setSuggestions] = useState<CommodityOption[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!value.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const handle = setTimeout(() => {
      fetchCommodities(value, 10)
        .then((items) => !cancelled && setSuggestions(items))
        .catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [value]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      const t = e.target as Node;
      if (!containerRef.current?.contains(t) && !dropdownRef.current?.contains(t)) setShowSuggestions(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const dropdownOpen =
    showSuggestions && value.trim() !== "" && suggestions.length > 0 && !(suggestions.length === 1 && suggestions[0].name === value);

  useEffect(() => {
    if (!dropdownOpen) return;
    const place = () => {
      const r = containerRef.current?.getBoundingClientRect();
      if (r) setPos({ left: r.left, top: r.bottom, width: Math.max(r.width, 320) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [dropdownOpen]);

  function pick(c: CommodityOption) {
    onPick(c);
    setSuggestions([]);
    setShowSuggestions(false);
  }

  function openSearch() {
    setShowSuggestions(false);
    setSearchOpen(true);
  }

  function openAdd() {
    setShowSuggestions(false);
    setAddOpen(true);
  }

  const box = (
    <div className="relative" ref={containerRef}>
      <LookupBox disabled={disabled}>
        <input
          className={lookupInputClass}
          value={value}
          disabled={disabled}
          placeholder="Search or type a commodity..."
          title={value || undefined}
          aria-label={ariaLabel ?? label}
          onChange={(e) => {
            onChange(e.target.value);
            setShowSuggestions(true);
          }}
          onFocus={() => setShowSuggestions(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && dropdownOpen) {
              e.preventDefault();
              e.stopPropagation();
              setShowSuggestions(false);
            }
          }}
        />
        <LookupActions noun="commodity" showClear={Boolean(value)} onClear={() => onChange("")} onBrowse={openSearch} onAdd={openAdd} disabled={disabled} />
      </LookupBox>
      {dropdownOpen && pos && (
        <div ref={dropdownRef} style={{ position: "fixed", left: pos.left, top: pos.top, width: pos.width }} className="z-[60]">
          <LookupDropdown noun="commodity" query={value.trim()} empty={false} onBrowse={openSearch} onAdd={openAdd}>
            {suggestions.map((c) => (
              <LookupOption key={c.id} onPick={() => pick(c)}>
                <OptionRow c={c} />
              </LookupOption>
            ))}
          </LookupDropdown>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-1">
      {label && <label className="ui-label">{label}</label>}
      {box}
      {searchOpen && (
        <CommoditySearchDialog
          onClose={() => setSearchOpen(false)}
          onPick={(c) => {
            pick(c);
            setSearchOpen(false);
          }}
        />
      )}
      {addOpen && (
        <AddCommodityDialog
          initialName={value}
          initialHsCode={hsCode}
          onClose={() => setAddOpen(false)}
          onSaved={(c) => {
            pick(c);
            setAddOpen(false);
          }}
        />
      )}
    </div>
  );
}
