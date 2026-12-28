"use client";

import type { CardField } from "@/lib/aes/filingCard";

interface Props {
  field: CardField;
  value: string;
  saved: string;
  error: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
  onUseTms: () => void;
}

function toIsoDate(aes: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(aes);
  return m ? `20${m[3]}-${m[1]}-${m[2]}` : "";
}

function fromIsoDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[2]}/${m[3]}/${m[1].slice(2)}` : "";
}

export default function FilingField({ field, value, saved, error, disabled, onChange, onBlur, onUseTms }: Props) {
  const id = `aes-field-${field.code}`;
  const describedBy = `${id}-source${error ? ` ${id}-error` : ""}`;
  const unsaved = value !== saved;
  const showUseTms = field.editable && value !== field.tmsValue && (field.edited || unsaved);
  const inputClass = `w-full rounded border px-2 py-1.5 text-sm ${error ? "border-red-400 bg-red-50" : field.edited || unsaved ? "border-violet-300 bg-violet-50" : "border-zinc-300"} disabled:bg-zinc-100`;

  let control;
  if (!field.editable) {
    control = <div id={id} className="rounded border border-zinc-200 bg-zinc-50 px-2 py-1.5 font-mono text-xs text-zinc-700">{value || "—"}</div>;
  } else if (field.input === "select" || field.input === "yn") {
    const options = field.input === "yn" ? [["Y", "Y Yes"], ["N", "N No"]] : field.options ?? [];
    const known = options.some(([c]) => c === value);
    control = (
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} aria-invalid={!!error} aria-describedby={describedBy} className={inputClass}>
        <option value="">—</option>
        {!known && value && <option value={value}>{value}</option>}
        {options.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select>
    );
  } else if (field.input === "date") {
    control = (
      <input id={id} type="date" value={toIsoDate(value)} disabled={disabled} onChange={(e) => onChange(fromIsoDate(e.target.value))} onBlur={onBlur} aria-invalid={!!error} aria-describedby={describedBy} className={inputClass} />
    );
  } else {
    control = (
      <input id={id} type="text" value={value} maxLength={field.maxLength} disabled={disabled} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} aria-invalid={!!error} aria-describedby={describedBy} autoComplete="off" spellCheck={false} className={inputClass} />
    );
  }

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-zinc-700">
        {field.label}
        {field.required && <span className="ml-0.5 text-red-500" title="Required by CBP">*</span>}
      </label>
      {control}
      <div id={`${id}-source`} className="text-xs text-zinc-500">
        {unsaved ? (
          <span className="text-violet-800">Not saved yet (TMS: {field.tmsValue || "blank"})</span>
        ) : field.edited ? (
          <span className="text-violet-800">Changed on this page (TMS: {field.tmsValue || "blank"})</span>
        ) : (
          <span>{field.source}</span>
        )}
        {field.edited && field.tmsChanged && !unsaved && <span className="block text-amber-800">TMS now says {field.tmsValue || "blank"} (was {field.savedTmsValue || "blank"} when changed)</span>}
        {showUseTms && (
          <button type="button" onClick={onUseTms} disabled={disabled} className="ml-2 text-blue-700 underline hover:text-blue-900 disabled:opacity-50">
            Use TMS value
          </button>
        )}
        {!field.edited && !unsaved && field.note && <span className="block">{field.note}</span>}
        {field.help && !field.note && <span className="block text-zinc-400">{field.help}</span>}
      </div>
      {error && <p id={`${id}-error`} className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
