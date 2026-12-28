"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type MutableRefObject } from "react";
import { useRouter } from "next/navigation";
import { normalizeFieldValue, type FilingTabKey } from "@/lib/aes/filingCatalog";
import type { CardField, FilingCardModel } from "@/lib/aes/filingCard";
import FilingField from "./FilingField";
import ScheduleBSummary from "./ScheduleBSummary";

export interface FilingSaveOutcome {
  ok: boolean;
  fieldsHash?: string;
  error?: string;
}

interface Props {
  fileNumber: string;
  model: FilingCardModel;
  disabled?: boolean;
  onDirtyChange?: (count: number) => void;
  saveRef?: MutableRefObject<(() => Promise<FilingSaveOutcome>) | null>;
}

function allFields(model: FilingCardModel): CardField[] {
  return model.tabs.flatMap((t) => t.sections.flatMap((s) => s.fields));
}

function visible(field: CardField, values: Record<string, string>): boolean {
  if (!field.showWhen) return true;
  if (field.value) return true;
  if (field.showWhen === "inbond") {
    const ibt = values.IBT ?? "";
    return !!ibt && ibt !== "70";
  }
  const x = field.line ?? 0;
  if (field.showWhen === "vehicle") return (values[`IT${x}_15`] ?? "").toUpperCase() === "Y";
  if (field.showWhen === "itar") return (values[`IT${x}_8`] ?? "").toUpperCase().startsWith("S");
  return true;
}

export default function AesFilingCard({ fileNumber, model, disabled = false, onDirtyChange, saveRef }: Props) {
  const router = useRouter();
  const fields = useMemo(() => allFields(model), [model]);
  const initial = useMemo(() => Object.fromEntries(fields.map((f) => [f.code, f.value])), [fields]);
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [active, setActive] = useState<FilingTabKey>("shipment");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const dirtyCodes = useMemo(() => fields.filter((f) => f.editable && (values[f.code] ?? "") !== (initial[f.code] ?? "")).map((f) => f.code), [fields, values, initial]);
  const dirty = dirtyCodes.length;
  const changedTotal = model.tabs.reduce((n, t) => n + t.changed, 0);
  const toFillTotal = model.tabs.reduce((n, t) => n + t.toFill, 0);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (dirty === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function setValue(code: string, value: string) {
    setValues((v) => ({ ...v, [code]: value }));
    setMessage(null);
    if (errors[code]) setErrors((e) => {
      const next = { ...e };
      delete next[code];
      return next;
    });
  }

  function check(code: string) {
    const { error } = normalizeFieldValue(code, values[code] ?? "");
    setErrors((e) => {
      const next = { ...e };
      if (error) next[code] = error;
      else delete next[code];
      return next;
    });
  }

  function showFirstError(codes: string[]) {
    const first = fields.find((f) => codes.includes(f.code));
    if (first) setActive(first.tab);
  }

  async function send(body: Record<string, unknown>): Promise<FilingSaveOutcome> {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/aes/filing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileNumber, baseUpdatedAt: model.updatedAt, ...body }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; fieldErrors?: Record<string, string>; fieldsHash?: string; changed?: number } | null;
      if (!res.ok || !data) {
        if (data?.fieldErrors) {
          setErrors(data.fieldErrors);
          showFirstError(Object.keys(data.fieldErrors));
        }
        const error = data?.error ?? "Couldn't save the AES details. Please try again in a moment.";
        setMessage({ kind: "error", text: error });
        return { ok: false, error };
      }
      setMessage({ kind: "ok", text: data.changed ? "Saved. The details below now show what will be sent." : "Nothing to save." });
      router.refresh();
      return { ok: true, fieldsHash: data.fieldsHash };
    } catch {
      const error = "Couldn't reach TMS, so nothing was saved. Check your connection and try again.";
      setMessage({ kind: "error", text: error });
      return { ok: false, error };
    } finally {
      setSaving(false);
    }
  }

  async function save(): Promise<FilingSaveOutcome> {
    if (dirty === 0) return { ok: true, fieldsHash: model.fieldsHash };
    const found: Record<string, string> = {};
    for (const code of dirtyCodes) {
      const { error } = normalizeFieldValue(code, values[code] ?? "");
      if (error) found[code] = error;
    }
    if (Object.keys(found).length > 0) {
      setErrors(found);
      showFirstError(Object.keys(found));
      const error = "Please fix the highlighted items on the AES filing details card.";
      setMessage({ kind: "error", text: error });
      return { ok: false, error };
    }
    return send({ changes: Object.fromEntries(dirtyCodes.map((c) => [c, values[c] ?? ""])) });
  }

  useEffect(() => {
    if (saveRef) saveRef.current = save;
  });

  function discard() {
    setValues(initial);
    setErrors({});
    setMessage(null);
  }

  async function resetAll() {
    setConfirmReset(false);
    await send({ reset: true });
  }

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = model.tabs[(index + (e.key === "ArrowRight" ? 1 : model.tabs.length - 1)) % model.tabs.length];
    setActive(next.key);
    document.getElementById(`aes-filing-tab-${next.key}`)?.focus();
  }

  const tab = model.tabs.find((t) => t.key === active) ?? model.tabs[0];
  const tabDirty = (key: FilingTabKey) => fields.filter((f) => f.tab === key && dirtyCodes.includes(f.code)).length;
  const tabErrors = (key: FilingTabKey) => fields.filter((f) => f.tab === key && errors[f.code]).length;

  return (
    <section data-testid="aes-filing-card" aria-labelledby="aes-filing-card-title" className="rounded border border-zinc-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-200 px-4 py-3">
        <div>
          <h2 id="aes-filing-card-title" className="text-base font-semibold">AES filing details</h2>
          <p className="text-xs text-zinc-500">Filled from TMS. Changes here apply to this filing only; the shipment and client records stay as they are.</p>
        </div>
        <p className="text-xs text-zinc-600" aria-live="polite">
          {changedTotal} changed · {toFillTotal} to fill{dirty > 0 ? ` · ${dirty} not saved` : ""}
        </p>
      </div>

      <div role="tablist" aria-label="AES filing sections" className="flex gap-1 overflow-x-auto border-b border-zinc-200 px-2 pt-2">
        {model.tabs.map((t, i) => {
          const selected = t.key === tab.key;
          const unsaved = tabDirty(t.key);
          const bad = tabErrors(t.key);
          return (
            <button
              key={t.key}
              id={`aes-filing-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`aes-filing-panel-${t.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(t.key)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={`-mb-px shrink-0 whitespace-nowrap rounded-t border px-3 py-2 text-sm ${selected ? "border-zinc-200 border-b-white bg-white font-semibold text-zinc-900" : "border-transparent text-zinc-600 hover:bg-zinc-50"}`}
            >
              {t.label}
              {(t.toFill > 0 || t.changed > 0 || unsaved > 0 || bad > 0) && (
                <span className="ml-2 text-xs font-normal text-zinc-500">
                  {[bad > 0 ? `${bad} to fix` : "", t.toFill > 0 ? `${t.toFill} to fill` : "", t.changed > 0 ? `${t.changed} changed` : "", unsaved > 0 ? `${unsaved} not saved` : ""].filter(Boolean).join(" · ")}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`aes-filing-panel-${tab.key}`} aria-labelledby={`aes-filing-tab-${tab.key}`} className="space-y-5 p-4">
        {tab.key === "commodities" && <ScheduleBSummary requirement={model.requirement} lineCount={model.lineCount} />}
        {tab.key === "commodities" && model.lineCount === 0 && (
          <p className="text-sm text-zinc-600">No goods lines yet. Add cargo items, or the Commodity Detail, on the shipment.</p>
        )}
        {tab.sections.map((section) => {
          const shown = section.fields.filter((f) => visible({ ...f, value: values[f.code] ?? "" }, values));
          if (shown.length === 0) return null;
          return (
            <fieldset key={section.title} className="space-y-3">
              <legend className="text-sm font-semibold text-zinc-800">{section.title}</legend>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((f) => (
                  <FilingField
                    key={f.code}
                    field={f}
                    value={values[f.code] ?? ""}
                    saved={initial[f.code] ?? ""}
                    error={errors[f.code] ?? null}
                    disabled={disabled || saving}
                    onChange={(v) => setValue(f.code, v)}
                    onBlur={() => check(f.code)}
                    onUseTms={() => setValue(f.code, f.tmsValue)}
                  />
                ))}
              </div>
            </fieldset>
          );
        })}
        {model.dropped.length > 0 && (
          <p className="text-xs text-amber-800">Some earlier changes no longer apply because the goods lines or containers changed: {model.dropped.join(", ")}.</p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-4 py-3">
        <p className="text-xs text-zinc-500">To fix a value for every future filing, change the shipment or client record instead.</p>
        <div className="flex flex-wrap items-center gap-2">
          {message && (
            <span role={message.kind === "error" ? "alert" : "status"} className={`text-sm ${message.kind === "error" ? "text-red-700" : "text-green-700"}`}>
              {message.text}
            </span>
          )}
          {confirmReset ? (
            <>
              <span className="text-sm text-zinc-700">Put every field back to the TMS value?</span>
              <button type="button" onClick={resetAll} disabled={saving} className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-800 hover:bg-red-50 disabled:opacity-50">Yes, reset</button>
              <button type="button" onClick={() => setConfirmReset(false)} className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50">Keep</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmReset(true)} disabled={disabled || saving || changedTotal === 0} className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50">
              Reset all to TMS
            </button>
          )}
          <button type="button" onClick={discard} disabled={saving || dirty === 0} className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50">
            Discard
          </button>
          <button type="button" onClick={() => void save()} disabled={disabled || saving || dirty === 0} className="rounded bg-brand px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </section>
  );
}
