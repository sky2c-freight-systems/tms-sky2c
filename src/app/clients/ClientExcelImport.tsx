"use client";

import Link from "next/link";
import { useMemo, useState, type DragEvent } from "react";
import { CheckCircle2, Download, FileSpreadsheet, TriangleAlert, Upload } from "lucide-react";
import Dialog from "@/components/Dialog";
import { CLIENT_COLUMNS } from "@/lib/clientExcel/columns";

type Action = "create" | "update" | "unchanged" | "error";
type Step = 1 | 2 | 3 | 4;

interface PreviewRow {
  rowNumber: number;
  name: string;
  action: Action;
  clientId: string | null;
  matchedBy: string | null;
  changed: string[];
  errors: string[];
  warnings: string[];
}

interface SheetColumn {
  index: number;
  header: string;
  auto: string | null;
  field: string | null;
  samples: string[];
}

interface Summary {
  fileName: string;
  fileHash: string;
  mode: "fill" | "replace";
  counts: Record<Action, number>;
  total: number;
  rows?: PreviewRow[];
  truncated?: boolean;
  created?: number;
  updated?: number;
}

const TEMPLATE_URL = "/api/clients/export?template=1";
const FIELD_LABEL: Record<string, string> = Object.fromEntries(CLIENT_COLUMNS.map((c) => [c.key, c.header]));
const STEPS: { step: Step; label: string }[] = [
  { step: 1, label: "Upload file" },
  { step: 2, label: "Map columns" },
  { step: 3, label: "Review" },
  { step: 4, label: "Done" },
];

const ACTION_LABEL: Record<Action, string> = { create: "New client", update: "Update", unchanged: "No change", error: "Error" };
const ACTION_CHIP: Record<Action, string> = {
  create: "bg-green-50 text-green-700 ring-green-600/20",
  update: "bg-blue-50 text-blue-700 ring-blue-600/20",
  unchanged: "bg-zinc-50 text-zinc-600 ring-zinc-500/20",
  error: "bg-red-50 text-red-700 ring-red-600/20",
};
const CARD: Record<Action, string> = {
  create: "border-green-200 bg-green-50 text-green-800",
  update: "border-blue-200 bg-blue-50 text-blue-800",
  unchanged: "border-zinc-200 bg-zinc-50 text-zinc-700",
  error: "border-red-200 bg-red-50 text-red-800",
};

const BTN_PRIMARY = "rounded-md bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50";
const BTN_SECONDARY = "rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50";

function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function ClientExcelImport({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const [step, setStep] = useState<Step>(1);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mode, setMode] = useState<"fill" | "replace">("fill");
  const [busy, setBusy] = useState<"" | "columns" | "preview" | "commit">("");
  const [error, setError] = useState("");
  const [columns, setColumns] = useState<SheetColumn[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [rowCount, setRowCount] = useState(0);
  const [preview, setPreview] = useState<Summary | null>(null);
  const [result, setResult] = useState<Summary | null>(null);
  const [filter, setFilter] = useState<Action | "all">("all");

  async function post(body: FormData): Promise<Record<string, unknown> | null> {
    try {
      const res = await fetch("/api/clients/import", { method: "POST", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError((data.error as string) ?? `Something went wrong (${res.status}).`);
        return null;
      }
      return data;
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
      return null;
    }
  }

  async function chooseFile(f: File | null) {
    setError("");
    setPreview(null);
    setColumns([]);
    setFile(f);
    if (!f) return;
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      setError("Use an .xlsx or .csv file. Old .xls files: open in Excel and Save As .xlsx.");
      return;
    }
    setBusy("columns");
    const body = new FormData();
    body.set("file", f);
    body.set("step", "columns");
    const data = await post(body);
    setBusy("");
    if (!data) return;
    const cols = data.columns as SheetColumn[];
    setColumns(cols);
    setRowCount(data.rowCount as number);
    setMapping(Object.fromEntries(cols.map((c) => [String(c.index), c.field ?? ""])));
    setStep(2);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    chooseFile(e.dataTransfer.files?.[0] ?? null);
  }

  function setField(index: number, field: string) {
    setMapping((m) => {
      const next = { ...m };
      if (field) for (const k of Object.keys(next)) if (next[k] === field) next[k] = "";
      next[String(index)] = field;
      return next;
    });
  }

  async function runPreview() {
    if (!file) return;
    setBusy("preview");
    setError("");
    const body = new FormData();
    body.set("file", file);
    body.set("mode", mode);
    body.set("mapping", JSON.stringify(mapping));
    const data = (await post(body)) as Summary | null;
    setBusy("");
    if (!data) return;
    setPreview(data);
    setFilter(data.counts.error > 0 ? "error" : "all");
    setStep(3);
  }

  async function runImport() {
    if (!file || !preview) return;
    setBusy("commit");
    setError("");
    const body = new FormData();
    body.set("file", file);
    body.set("mode", mode);
    body.set("mapping", JSON.stringify(mapping));
    body.set("commit", "1");
    body.set("fileHash", preview.fileHash);
    const data = (await post(body)) as Summary | null;
    setBusy("");
    if (!data) return;
    setResult(data);
    setStep(4);
    onImported();
  }

  const nameMapped = Object.values(mapping).includes("name");
  const mappedCount = Object.values(mapping).filter(Boolean).length;
  const rows = useMemo(() => (preview?.rows ?? []).filter((r) => filter === "all" || r.action === filter), [preview, filter]);
  const toSave = preview ? preview.counts.create + preview.counts.update : 0;

  const stepper = (
    <ol className="flex items-center gap-2 text-xs">
      {STEPS.map((s, i) => {
        const done = step > s.step;
        const active = step === s.step;
        return (
          <li key={s.step} className="flex items-center gap-2">
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                done ? "bg-brand text-white" : active ? "bg-brand/10 text-brand ring-1 ring-brand" : "bg-zinc-100 text-zinc-400"
              }`}
            >
              {done ? "✓" : s.step}
            </span>
            <span className={active ? "font-medium text-ink" : done ? "text-zinc-600" : "text-zinc-400"}>{s.label}</span>
            {i < STEPS.length - 1 && <span className="mx-1 h-px w-6 bg-zinc-200 sm:w-10" />}
          </li>
        );
      })}
    </ol>
  );

  let footer = null;
  if (step === 1) {
    footer = (
      <button type="button" className={BTN_SECONDARY} onClick={onClose}>
        Cancel
      </button>
    );
  } else if (step === 2) {
    footer = (
      <>
        {!nameMapped && <span className="mr-auto text-xs text-amber-700">Map one column to Name to continue.</span>}
        <button type="button" className={BTN_SECONDARY} disabled={!!busy} onClick={() => setStep(1)}>
          Back
        </button>
        <button type="button" className={BTN_PRIMARY} disabled={!!busy || !nameMapped} onClick={runPreview}>
          {busy === "preview" ? "Checking…" : "Next: Review"}
        </button>
      </>
    );
  } else if (step === 3 && preview) {
    footer = (
      <>
        {preview.counts.error > 0 && (
          <span className="mr-auto text-xs text-red-700">{preview.counts.error.toLocaleString()} rows with errors will be skipped.</span>
        )}
        <button type="button" className={BTN_SECONDARY} disabled={!!busy} onClick={() => setStep(2)}>
          Back
        </button>
        <button type="button" className={BTN_PRIMARY} disabled={toSave === 0 || !!busy} onClick={runImport}>
          {busy === "commit" ? "Importing…" : `Import ${toSave.toLocaleString()} clients`}
        </button>
      </>
    );
  } else if (step === 4) {
    footer = (
      <>
        <Link href="/clients/imports" className={`${BTN_SECONDARY} mr-auto`}>
          View import history
        </Link>
        <button type="button" className={BTN_PRIMARY} onClick={onClose}>
          Done
        </button>
      </>
    );
  }

  return (
    <Dialog
      title="Import clients"
      subtitle={file && step > 1 ? `${file.name} · ${rowCount.toLocaleString()} rows` : "Add or update clients from an Excel or CSV file"}
      onClose={onClose}
      locked={busy === "commit"}
      size="xl"
      header={stepper}
      footer={footer}
    >
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-red-800">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-10 text-center transition ${
              dragging ? "border-brand bg-brand/5" : "border-zinc-300 hover:border-brand/60 hover:bg-zinc-50"
            }`}
          >
            <input
              type="file"
              accept=".xlsx,.csv"
              className="sr-only"
              disabled={!!busy}
              onChange={(e) => {
                chooseFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
            {busy === "columns" ? (
              <>
                <FileSpreadsheet className="h-9 w-9 animate-pulse text-brand" />
                <p className="font-medium text-ink">Reading {file?.name}…</p>
              </>
            ) : (
              <>
                <Upload className="h-9 w-9 text-zinc-400" />
                <p className="font-medium text-ink">
                  Drag and drop your file here, or <span className="text-brand underline">browse</span>
                </p>
                <p className="text-xs text-zinc-500">.xlsx or .csv · up to 100,000 rows · 15 MB</p>
                {file && (
                  <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-xs text-zinc-700">
                    <FileSpreadsheet className="h-3.5 w-3.5" /> {file.name} · {fileSize(file.size)}
                  </p>
                )}
              </>
            )}
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-zinc-200 p-4">
              <p className="mb-2 font-medium text-ink">How rows are matched</p>
              <ul className="list-disc space-y-1 pl-4 text-xs text-zinc-600">
                <li>Same TMS Client ID, Descartes ID or exact name updates that client.</li>
                <li>No match adds a new client with a new TMS code.</li>
                <li>Empty cells never clear anything in TMS.</li>
              </ul>
            </div>
            <div className="rounded-lg border border-zinc-200 p-4">
              <p className="mb-2 font-medium text-ink">Need a starting file?</p>
              <p className="mb-3 text-xs text-zinc-600">Only Name is required. Columns are matched to TMS fields automatically in the next step.</p>
              <a href={TEMPLATE_URL} download className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline">
                <Download className="h-3.5 w-3.5" /> Download the import template
              </a>
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <div>
            <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="font-medium text-ink">Match your columns to TMS fields</p>
                <p className="text-xs text-zinc-500">
                  {mappedCount} of {columns.length} columns will be imported. Change any match that is wrong.
                </p>
              </div>
              <button
                type="button"
                className="text-xs font-medium text-brand hover:underline"
                onClick={() => setMapping(Object.fromEntries(columns.map((c) => [String(c.index), c.auto ?? ""])))}
              >
                Reset to automatic
              </button>
            </div>
            <div className="overflow-hidden rounded-lg border border-zinc-200">
              <div className="max-h-[42vh] overflow-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-10 bg-zinc-50 text-zinc-600">
                    <tr>
                      <th className="w-[26%] px-3 py-2 text-left font-medium">Column in your file</th>
                      <th className="px-3 py-2 text-left font-medium">Sample values</th>
                      <th className="w-[30%] px-3 py-2 text-left font-medium">TMS field</th>
                      <th className="w-24 px-3 py-2 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {columns.map((c) => {
                      const field = mapping[String(c.index)] ?? "";
                      const tag = !field ? "Skipped" : field === c.auto ? "Auto" : "Changed";
                      const tagClass = !field
                        ? "bg-zinc-50 text-zinc-500 ring-zinc-500/20"
                        : field === c.auto
                          ? "bg-green-50 text-green-700 ring-green-600/20"
                          : "bg-blue-50 text-blue-700 ring-blue-600/20";
                      return (
                        <tr key={c.index} className={field ? "" : "bg-zinc-50/60"}>
                          <td className="px-3 py-2 font-medium text-ink">{c.header}</td>
                          <td className="max-w-0 px-3 py-2 text-zinc-500">
                            <span className="block truncate" title={c.samples.join(" | ")}>
                              {c.samples.length ? c.samples.join(" · ") : "(empty)"}
                            </span>
                          </td>
                          <td className="px-3 py-1.5">
                            <select
                              className="w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                              value={field}
                              disabled={!!busy}
                              onChange={(e) => setField(c.index, e.target.value)}
                            >
                              <option value="">— Don&apos;t import —</option>
                              {CLIENT_COLUMNS.map((f) => {
                                const taken = Object.entries(mapping).some(([k, v]) => v === f.key && k !== String(c.index));
                                return (
                                  <option key={f.key} value={f.key}>
                                    {FIELD_LABEL[f.key]}
                                    {taken ? "  (used by another column)" : ""}
                                  </option>
                                );
                              })}
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${tagClass}`}>{tag}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div>
            <p className="mb-2 font-medium text-ink">For clients already in TMS</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["fill", "Fill empty fields only", "Keeps every value already in TMS. Recommended."],
                  ["replace", "Replace with the Excel values", "Overwrites TMS values with non-empty Excel cells, including Y/N flags."],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${mode === value ? "border-brand bg-brand/5 ring-1 ring-brand" : "border-zinc-200 hover:bg-zinc-50"}`}
                >
                  <input type="radio" name="import-mode" className="mt-0.5 accent-[var(--color-brand)]" checked={mode === value} onChange={() => setMode(value)} />
                  <span>
                    <span className="block font-medium text-ink">{label}</span>
                    <span className="block text-xs text-zinc-500">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {step === 3 && preview && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(["create", "update", "unchanged", "error"] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setFilter(filter === a ? "all" : a)}
                className={`rounded-lg border p-3 text-left transition ${CARD[a]} ${filter === a ? "ring-2 ring-brand/60" : "hover:shadow-sm"}`}
              >
                <span className="block text-xl font-semibold">{preview.counts[a].toLocaleString()}</span>
                <span className="block text-xs">{a === "error" ? "Errors (skipped)" : a === "unchanged" ? "No change" : a === "create" ? "New clients" : "Updates"}</span>
              </button>
            ))}
          </div>

          {busy === "commit" && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-900">
              Importing {toSave.toLocaleString()} clients. Large files can take a few minutes; keep this window open.
            </div>
          )}

          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>
              {filter === "all" ? "All rows" : ACTION_LABEL[filter]} · {rows.length.toLocaleString()} shown
              {preview.truncated ? " (first 2,000 rows, errors first)" : ""}
            </span>
            {filter !== "all" && (
              <button type="button" className="font-medium text-brand hover:underline" onClick={() => setFilter("all")}>
                Show all rows
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-lg border border-zinc-200">
            <div className="max-h-[44vh] overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10 bg-zinc-50 text-zinc-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Row</th>
                    <th className="px-3 py-2 text-left font-medium">Name</th>
                    <th className="px-3 py-2 text-left font-medium">Result</th>
                    <th className="px-3 py-2 text-left font-medium">TMS code</th>
                    <th className="px-3 py-2 text-left font-medium">Fields changed</th>
                    <th className="px-3 py-2 text-left font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {rows.map((r) => (
                    <tr key={r.rowNumber} className="align-top">
                      <td className="px-3 py-2 tabular-nums text-zinc-400">{r.rowNumber}</td>
                      <td className="px-3 py-2 text-ink">{r.name || <span className="text-zinc-400">(no name)</span>}</td>
                      <td className="px-3 py-2">
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${ACTION_CHIP[r.action]}`}>
                          {ACTION_LABEL[r.action]}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-zinc-600">
                        {r.clientId ?? (r.action === "create" ? <span className="font-sans text-zinc-400">new</span> : "")}
                        {r.matchedBy && <span className="block font-sans text-[10px] text-zinc-400">by {r.matchedBy}</span>}
                      </td>
                      <td className="px-3 py-2 text-zinc-600">{r.changed.join(", ")}</td>
                      <td className="px-3 py-2">
                        {r.errors.map((m) => (
                          <div key={m} className="text-red-700">
                            {m}
                          </div>
                        ))}
                        {r.warnings.map((m) => (
                          <div key={m} className="text-amber-700">
                            {m}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-zinc-400">
                        No rows here.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {step === 4 && result && (
        <div className="flex flex-col items-center py-6 text-center">
          <CheckCircle2 className="h-12 w-12 text-green-600" />
          <p className="mt-3 text-lg font-semibold text-ink">Import finished</p>
          <p className="text-zinc-500">{result.fileName}</p>
          <div className="mt-6 grid w-full max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["Added", result.created ?? 0, CARD.create],
                ["Updated", result.updated ?? 0, CARD.update],
                ["No change", result.counts.unchanged, CARD.unchanged],
                ["Skipped", result.counts.error, CARD.error],
              ] as const
            ).map(([label, n, cls]) => (
              <div key={label} className={`rounded-lg border p-3 ${cls}`}>
                <span className="block text-xl font-semibold">{n.toLocaleString()}</span>
                <span className="block text-xs">{label}</span>
              </div>
            ))}
          </div>
          <p className="mt-6 max-w-md text-xs text-zinc-500">Made a mistake? Open the import history to undo this import.</p>
        </div>
      )}
    </Dialog>
  );
}
