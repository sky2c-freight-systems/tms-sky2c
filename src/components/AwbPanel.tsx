"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import Spinner from "@/components/Spinner";
import ClientLookupField from "@/components/ClientLookupField";
import CommodityLookupField from "@/components/CommodityLookupField";
import {
  SAVED_FIELDS,
  awbTotals,
  emptyAwbLine,
  lineVolumeM3,
  toNum,
  type AwbFormValues,
  type AwbKind,
  type AwbLine,
  type AwbTextKey,
} from "@/lib/pdf/hawbData";
import { bookingDateText, flightDateText, type AwbBooking } from "@/lib/pdf/awbBooking";

interface AwbRow {
  id: string;
  fileName: string;
  createdAt: string;
}

const TITLES: Record<AwbKind, string> = { hawb: "House Air Waybill", mawb: "Master Air Waybill" };

const SPAN: Record<number, string> = {
  1: "col-span-6 sm:col-span-3 lg:col-span-1",
  2: "col-span-6 sm:col-span-3 lg:col-span-2",
  3: "col-span-12 sm:col-span-6 lg:col-span-3",
  4: "col-span-12 sm:col-span-6 lg:col-span-4",
  6: "col-span-12 lg:col-span-6",
  12: "col-span-12",
};

const inputClass = "ui-input ui-input-sm w-full";
const cellInputClass = "ui-input ui-input-sm h-7 w-full min-w-0 px-1.5";

function formatWhen(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", { month: "short", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
}

function sumOrNull(lines: AwbLine[], key: "grossKg" | "chargeableKg"): string | null {
  const values = lines.map((l) => toNum(l[key]));
  if (values.length === 0 || values.some((v) => v === null)) return null;
  return (values as number[]).reduce((a, b) => a + b, 0).toFixed(1);
}

export default function AwbPanel({ kind, fileNumber, onSaved }: { kind: AwbKind; fileNumber: string; onSaved?: () => void }) {
  const label = kind.toUpperCase();
  const base = `/api/shipments/${fileNumber}/${kind}`;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<AwbRow[]>([]);
  const [form, setForm] = useState<AwbFormValues | null>(null);
  const [booking, setBooking] = useState<AwbBooking | null>(null);
  const [opening, setOpening] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pdfUrl = (id: string, download = false) => `${base}/${id}${download ? "?download=1" : ""}`;

  const load = useCallback(async () => {
    const res = await fetch(base);
    if (!res.ok) throw new Error(`Failed to load ${label}`);
    const body = await res.json();
    setRows(body.data);
    setBooking((body.booking as AwbBooking | null) ?? null);
    return body.form as AwbFormValues;
  }, [base, label]);

  useEffect(() => {
    void (async () => {
      await Promise.resolve();
      await load().catch(() => undefined);
    })();
  }, [load]);

  async function handleOpen() {
    setOpening(true);
    setError(null);
    setNotice(null);
    setFormError(null);
    try {
      setForm(await load());
      dialogRef.current?.showModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to load ${label}`);
    } finally {
      setOpening(false);
    }
  }

  function close() {
    dialogRef.current?.close();
  }

  async function handleGenerate() {
    if (!form) return;
    setGenerating(true);
    setFormError(null);
    const tab = window.open("", "_blank");
    try {
      const res = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ form }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Failed to generate ${label}`);
      if (tab) tab.location.href = pdfUrl(body.data.id);
      close();
      const saved: string[] = body.saved ?? [];
      setNotice(saved.length ? `${label} generated. Saved to the shipment: ${saved.join(", ")}.` : `${label} generated.`);
      await load().catch(() => undefined);
      if (saved.length) onSaved?.();
    } catch (err) {
      tab?.close();
      setFormError(err instanceof Error ? err.message : `Failed to generate ${label}`);
    } finally {
      setGenerating(false);
    }
  }

  function setField(key: AwbTextKey, value: string) {
    setForm((f) => (f ? { ...f, [key]: value } : f));
  }

  function setLines(update: (lines: AwbLine[]) => AwbLine[], recalc: boolean) {
    setForm((f) => {
      if (!f) return f;
      const lines = update(f.lines);
      const next = { ...f, lines };
      if (recalc) {
        const gross = sumOrNull(lines, "grossKg");
        const chargeable = sumOrNull(lines, "chargeableKg");
        if (gross !== null) next.grossWeightKg = gross;
        if (chargeable !== null) next.chargeableWeightKg = chargeable;
      }
      return next;
    });
  }

  function setLine(index: number, key: keyof AwbLine, value: string) {
    setLines((lines) => lines.map((l, i) => (i === index ? { ...l, [key]: value } : l)), key === "grossKg" || key === "chargeableKg");
  }

  function field(key: AwbTextKey, title: string, span: number, opts: { rows?: number; select?: string[] } = {}): ReactNode {
    if (!form) return null;
    const saves = SAVED_FIELDS.includes(key) && !(kind === "mawb" && key === "hawbNumber");
    return (
      <label key={key} className={`${SPAN[span]} flex flex-col gap-0.5 border-b border-r border-zinc-200 p-1.5`}>
        <span className="flex items-center gap-1.5 text-[11px] text-zinc-600">
          <span className="truncate">{title}</span>
          {saves && <span className="shrink-0 text-[10px] font-semibold text-brand" title="Saved to the shipment when changed">●</span>}
        </span>
        {opts.select ? (
          <select className={inputClass} value={form[key]} onChange={(e) => setField(key, e.target.value)} disabled={generating}>
            {opts.select.map((o) => (
              <option key={o} value={o}>
                {o || "—"}
              </option>
            ))}
          </select>
        ) : opts.rows ? (
          <textarea rows={opts.rows} className={inputClass} value={form[key]} onChange={(e) => setField(key, e.target.value)} disabled={generating} />
        ) : (
          <input className={inputClass} value={form[key]} onChange={(e) => setField(key, e.target.value)} disabled={generating} />
        )}
      </label>
    );
  }

  async function pickParty(party: "shipper" | "consignee", id: string | null) {
    const idKey = party === "shipper" ? "shipperId" : "consigneeId";
    const codeKey = party === "shipper" ? "shipperCode" : "consigneeCode";
    if (!id) {
      setForm((f) => (f ? { ...f, [idKey]: "", [codeKey]: "" } : f));
      return;
    }
    try {
      const res = await fetch(`/api/clients/${id}`);
      if (!res.ok) throw new Error();
      const c = await res.json();
      const text = (c.printableAddress as string | null)?.trim() || (c.name as string);
      setForm((f) => (f ? { ...f, [idKey]: id, [codeKey]: c.clientId ?? "", [party]: text } : f));
    } catch {
      setForm((f) => (f ? { ...f, [idKey]: id } : f));
    }
  }

  function partyCell(party: "shipper" | "consignee", title: string, rows: number): ReactNode {
    if (!form) return null;
    const idKey = party === "shipper" ? "shipperId" : "consigneeId";
    return (
      <div className={`${SPAN[4]} flex flex-col gap-1.5 border-b border-r border-zinc-200 p-1.5`}>
        <ClientLookupField
          label={title}
          role={party === "shipper" ? "SHIPPER" : "CONSIGNEE"}
          value={form[idKey] || null}
          onChange={(id) => void pickParty(party, id)}
          disabled={generating}
        />
        <label className="flex flex-col gap-0.5">
          <span className="flex items-center gap-1.5 text-[11px] text-zinc-600">
            {title} as printed
            <span className="shrink-0 text-[10px] font-semibold text-brand" title="Saved to the shipment when changed">●</span>
          </span>
          <textarea rows={rows} className={inputClass} value={form[party]} onChange={(e) => setField(party, e.target.value)} disabled={generating} />
        </label>
      </div>
    );
  }

  function section(title: string, children: ReactNode) {
    return (
      <div>
        <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h4>
        <div className="grid grid-cols-12 overflow-hidden rounded border-l border-t border-zinc-200">{children}</div>
      </div>
    );
  }

  const totals = form ? awbTotals(form) : { pieces: 0, volumeM3: 0 };
  const lineCols: { key: keyof AwbLine; title: string; width: string }[] = [
    { key: "pieces", title: "Pcs", width: "w-12" },
    { key: "length", title: "L (in)", width: "w-14" },
    { key: "width", title: "W (in)", width: "w-14" },
    { key: "height", title: "H (in)", width: "w-14" },
    { key: "grossKg", title: "Gross kg", width: "w-20" },
    { key: "rateClass", title: "Rate class", width: "w-16" },
    { key: "itemNo", title: "Item no.", width: "w-16" },
    { key: "chargeableKg", title: "Chargeable kg", width: "w-20" },
    { key: "rate", title: "Rate / Charge", width: "w-20" },
    { key: "total", title: "Total", width: "w-24" },
    { key: "commodity", title: "Commodity (nature of goods)", width: "min-w-[14rem]" },
    { key: "hsCode", title: "HS Code", width: "w-24" },
  ];

  return (
    <div className="ui-card mb-4 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-zinc-700">{TITLES[kind]}</h2>
        <button
          type="button"
          onClick={handleOpen}
          disabled={opening || generating}
          className="inline-flex items-center gap-1.5 rounded bg-brand px-3 py-1.5 text-sm text-white hover:bg-brand-dark disabled:opacity-50"
        >
          {opening && <Spinner className="h-3.5 w-3.5" />}
          {label} Form
        </button>
      </div>

      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      {notice && <p className="mt-2 text-xs text-emerald-700">{notice}</p>}

      {rows.length > 0 ? (
        <ul className="mt-3 divide-y divide-zinc-100">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <a href={pdfUrl(r.id)} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-blue-600 hover:underline">
                {r.fileName}
              </a>
              <span className="text-xs text-zinc-500">{formatWhen(r.createdAt)}</span>
              <a href={pdfUrl(r.id, true)} className="ml-auto text-xs text-zinc-500 hover:text-blue-600 hover:underline">
                Download
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-zinc-500">No {label} generated yet.</p>
      )}

      <dialog
        ref={dialogRef}
        className="m-auto max-h-[94vh] w-[min(84rem,calc(100vw-1.5rem))] rounded-lg p-0 shadow-xl backdrop:bg-black/40"
        onCancel={(e) => {
          if (generating) e.preventDefault();
        }}
      >
        {form && (
          <form
            className="flex max-h-[94vh] flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              void handleGenerate();
            }}
          >
            <div className="border-b border-zinc-200 px-5 py-3">
              <h3 className="text-base font-semibold text-zinc-800">
                {label} · {fileNumber}
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Same boxes as the printed waybill. Fields marked <span className="font-semibold text-brand">●</span> are also saved to
                the shipment when you change them; everything else only changes this PDF.
              </p>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {booking && <BookingBox booking={booking} />}
              {section(
                "Parties and air waybill",
                <>
                  {partyCell("shipper", "Shipper", 3)}
                  {field("shipperCode", "Shipper Code", 2)}
                  {kind === "hawb" ? (
                    <>
                      {field("awb", "Master AWB (e.g. 098-32105640)", 3)}
                      {field("hawbNumber", "House AWB #", 3)}
                    </>
                  ) : (
                    field("awb", "Master AWB (e.g. 098-32105640)", 6)
                  )}
                  {partyCell("consignee", "Consignee", 4)}
                  {field("consigneeCode", "Consignee Code", 2)}
                  {field("issuedBy", "Issued by (airline)", 6)}
                  {field("issuingAgent", "Issuing Carrier's Agent Name and City", 6, { rows: 3 })}
                  {field("accountingInfo", "Accounting Information", 6, { rows: 3 })}
                  {field("agentIataCode", "Agent's IATA Code", 3)}
                  {field("accountNo", "Account No.", 3)}
                  {field("departureAirport", "Airport of Departure (and Requested Routing)", 6)}
                </>
              )}

              {section(
                "Routing and values",
                <>
                  {field("routeTo1", "To", 1)}
                  {field("routeBy1", "By First Carrier", 2)}
                  {field("routeTo2", "to", 1)}
                  {field("routeBy2", "by", 1)}
                  {field("routeTo3", "to", 1)}
                  {field("routeBy3", "by", 1)}
                  {field("currency", "Currency", 1)}
                  {field("wtVal", "WT/VAL", 1, { select: ["", "P", "C"] })}
                  {field("other", "Other", 1, { select: ["", "P", "C"] })}
                  {field("declaredCarriage", "Decl. Value Carriage", 1)}
                  {field("declaredCustoms", "Decl. Value Customs", 1)}
                  {field("destinationAirport", "Airport of Destination", 3)}
                  {field("flightDate", "Flight/Date", 3)}
                  {field("carrierFlightDate", "For Carrier Use Only Flight/Date", 3)}
                  {field("insurance", "Amount of Insurance", 3)}
                  {field("handling", "Handling Information", 12, { rows: 2 })}
                  {field("destinationCountry", "Licensed for ultimate destination", 4)}
                </>
              )}

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Cargo (pallets, commodity, weights)</h4>
                  <button
                    type="button"
                    onClick={() => setLines((lines) => [...lines, { ...emptyAwbLine(), commodity: lines[lines.length - 1]?.commodity ?? "", hsCode: lines[lines.length - 1]?.hsCode ?? "" }], false)}
                    disabled={generating}
                    className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add row
                  </button>
                </div>
                <div className="overflow-x-auto rounded border border-zinc-200">
                  <table className="w-full border-collapse text-xs">
                    <thead className="bg-zinc-50">
                      <tr className="border-b border-zinc-200">
                        <th className="px-1.5 py-1.5 text-left font-semibold text-zinc-500">#</th>
                        {lineCols.map((c) => (
                          <th key={c.key} className="whitespace-nowrap px-1 py-1.5 text-left font-semibold text-zinc-500">
                            {c.title}
                          </th>
                        ))}
                        <th className="whitespace-nowrap px-1 py-1.5 text-right font-semibold text-zinc-500">Vol m³</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {form.lines.map((l, i) => {
                        const vol = lineVolumeM3(l);
                        return (
                          <tr key={i} className="border-b border-zinc-100">
                            <td className="px-1.5 py-1 text-zinc-500">{i + 1}</td>
                            {lineCols.map((c) => (
                              <td key={c.key} className={`px-1 py-1 ${c.width}`}>
                                {c.key === "commodity" ? (
                                  <CommodityLookupField
                                    value={l.commodity}
                                    onChange={(v) => setLine(i, "commodity", v)}
                                    onPick={(cm) =>
                                      setLines((lines) => lines.map((x, j) => (j === i ? { ...x, commodity: cm.name, hsCode: cm.hsCode ?? x.hsCode } : x)), false)
                                    }
                                    hsCode={l.hsCode}
                                    disabled={generating}
                                    ariaLabel={`${c.title} row ${i + 1}`}
                                  />
                                ) : (
                                  <input
                                    className={`${cellInputClass}${c.key === "hsCode" ? " font-mono" : ""}`}
                                    value={l[c.key] ?? ""}
                                    onChange={(e) => setLine(i, c.key, e.target.value)}
                                    disabled={generating}
                                    aria-label={`${c.title} row ${i + 1}`}
                                  />
                                )}
                              </td>
                            ))}
                            <td className="whitespace-nowrap px-1 py-1 text-right tabular-nums text-zinc-600">{vol ? vol.toFixed(3) : "—"}</td>
                            <td className="px-1 py-1">
                              <button
                                type="button"
                                onClick={() => setLines((lines) => lines.filter((_, j) => j !== i), true)}
                                disabled={generating}
                                className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                                aria-label={`Delete row ${i + 1}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-zinc-50 font-semibold">
                        <td className="px-1.5 py-1.5">Total</td>
                        <td className="px-1 py-1.5 tabular-nums">{totals.pieces || ""}</td>
                        <td colSpan={3} />
                        <td className="px-1 py-1">
                          <input
                            className={cellInputClass}
                            value={form.grossWeightKg}
                            onChange={(e) => setField("grossWeightKg", e.target.value)}
                            disabled={generating}
                            aria-label="Total gross kg"
                            title="Total gross kg (saved to the shipment when changed)"
                          />
                        </td>
                        <td colSpan={2} className="px-1 text-[10px] font-normal text-brand">● saves</td>
                        <td className="px-1 py-1">
                          <input
                            className={cellInputClass}
                            value={form.chargeableWeightKg}
                            onChange={(e) => setField("chargeableWeightKg", e.target.value)}
                            disabled={generating}
                            aria-label="Total chargeable kg"
                            title="Total chargeable kg (saved to the shipment when changed)"
                          />
                        </td>
                        <td colSpan={4} />
                        <td className="whitespace-nowrap px-1 py-1.5 text-right tabular-nums">{totals.volumeM3 ? totals.volumeM3.toFixed(3) : "—"}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Totals fill in from the rows once every row has a weight; you can also type them. Dimensions print as &quot;N @ LxWxH
                  IN&quot; and the HS code as &quot;HS CODE: …&quot; under the commodity.
                </p>
                <div className="mt-2 grid grid-cols-12 overflow-hidden rounded border-l border-t border-zinc-200">
                  {field("goodsNote", "Extra lines for Nature and Quantity of Goods (e.g. HS code, marks)", 12, { rows: 2 })}
                </div>
              </div>

              {section(
                "Charges",
                <>
                  {field("weightChargePrepaid", "Weight Charge · Prepaid", 3)}
                  {field("weightChargeCollect", "Weight Charge · Collect", 3)}
                  {field("otherCharges", "Other Charges", 6, { rows: 2 })}
                  {field("valuationPrepaid", "Valuation Charge · Prepaid", 3)}
                  {field("valuationCollect", "Valuation Charge · Collect", 3)}
                  {field("taxPrepaid", "Tax · Prepaid", 3)}
                  {field("taxCollect", "Tax · Collect", 3)}
                  {field("dueAgentPrepaid", "Total Other Charges Due Agent · Prepaid", 3)}
                  {field("dueAgentCollect", "Total Other Charges Due Agent · Collect", 3)}
                  {field("dueCarrierPrepaid", "Total Other Charges Due Carrier · Prepaid", 3)}
                  {field("dueCarrierCollect", "Total Other Charges Due Carrier · Collect", 3)}
                  {field("totalPrepaid", "Total Prepaid", 3)}
                  {field("totalCollect", "Total Collect", 3)}
                  {field("currencyConversion", "Currency Conversion Rates", 3)}
                  {field("ccCharges", "CC Charges in Dest Currency", 3)}
                  {field("chargesAtDestination", "Charges at Destination", 3)}
                  {field("totalCollectCharges", "Total Collect Charges", 3)}
                </>
              )}

              {section(
                "Signatures",
                <>
                  {field("shipperSignature", "Signature of Shipper or his Agent", 12)}
                  {field("executedOn", "Executed on (date)", 4)}
                  {field("executedAt", "at (place)", 4)}
                  {field("signedBy", "Signature of Issuing Carrier or its Agent", 4)}
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-5 py-3">
              {formError && <p className="mr-auto text-xs text-red-600">{formError}</p>}
              <button
                type="button"
                onClick={close}
                disabled={generating}
                className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={generating}
                className="inline-flex items-center gap-1.5 rounded bg-brand px-3 py-1.5 text-sm text-white hover:bg-brand-dark disabled:opacity-50"
              >
                {generating && <Spinner className="h-3.5 w-3.5" />}
                {generating ? "Generating..." : `Generate ${label}`}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}

function BookingBox({ booking }: { booking: AwbBooking }) {
  const source = [booking.source.ticketNumber && `ticket #${booking.source.ticketNumber}`, booking.source.fileNumber].filter(Boolean).join(" · ");
  return (
    <div className="rounded border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-zinc-700">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold uppercase tracking-wide text-sky-800">Booking from Zoho</h4>
        <span className="text-zinc-500">
          {source}
          {booking.status && <> · Status: <span className="font-medium text-zinc-700">{booking.status}</span></>}
        </span>
      </div>
      <p className="mt-0.5 text-zinc-500">Empty boxes below were filled from this booking (routing, flight/date, airports, airline). You can still change them.</p>
      {booking.legs.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-zinc-500">
              <tr>
                <th className="pr-3 font-medium">Flight</th>
                <th className="pr-3 font-medium">Route</th>
                <th className="pr-3 font-medium">Departs</th>
                <th className="pr-3 font-medium">Arrives</th>
                <th className="pr-3 font-medium">On AWB</th>
                <th className="font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {booking.legs.map((leg, i) => (
                <tr key={i} className="border-t border-sky-100">
                  <td className="pr-3 font-mono">{leg.flightNo}</td>
                  <td className="pr-3">
                    {leg.from} → {leg.to}
                  </td>
                  <td className="pr-3">{bookingDateText(leg.departDate, leg.departTime)}</td>
                  <td className="pr-3">{bookingDateText(leg.arriveDate, leg.arriveTime)}</td>
                  <td className="pr-3 font-mono">{i < 2 ? flightDateText(leg) : "-"}</td>
                  <td>{leg.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {booking.warnings.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-amber-700">
          {booking.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {booking.notes.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-zinc-500">Notes ({booking.notes.length})</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {booking.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
