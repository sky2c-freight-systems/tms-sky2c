"use client";

import { buildCargoTable, toNumber, type CargoTableMismatch } from "@/lib/cargoTable";

const FIELD_LABEL: Record<CargoTableMismatch["field"], string> = {
  grossWeight: "Gross Weight",
  volumetricWeight: "Volumetric Weight",
  chargeableWeight: "Chargeable Weight",
};

function fmt(n: number | null): string {
  if (n === null) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export default function CargoDetailsTable({
  palletsDimensions,
  grossWeight,
  volumetricWeight,
  chargeableWeight,
  commodity,
  stackable,
  hsCodes = [],
  onHsCodesChange,
  disabled,
}: {
  palletsDimensions: string;
  grossWeight: string;
  volumetricWeight: string;
  chargeableWeight: string;
  commodity: string;
  stackable: string;
  hsCodes?: string[];
  onHsCodesChange?: (codes: string[]) => void;
  disabled?: boolean;
}) {
  if (!palletsDimensions.trim()) return null;

  const table = buildCargoTable({
    palletsDimensions,
    grossWeight: toNumber(grossWeight),
    volumetricWeight: toNumber(volumetricWeight),
    chargeableWeight: toNumber(chargeableWeight),
  });
  const unit = table.unit;
  const tags = stackable.split(";").map((s) => s.trim()).filter(Boolean);
  const th = "px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500";
  const td = "px-2 py-1.5 align-top";
  const setHsCode = (index: number, value: string) => {
    if (!onHsCodesChange) return;
    const next = table.rows.map((_, i) => hsCodes[i] ?? "");
    next[index] = value.replace(/[^0-9A-Za-z.\-\s]/g, "").slice(0, 20);
    while (next.length > 0 && !next[next.length - 1].trim()) next.pop();
    onHsCodesChange(next);
  };

  return (
    <div className="col-span-full space-y-2" data-testid="cargo-details-table">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xs font-semibold text-zinc-700">Cargo lines (read from Pallets x Dimensions)</span>
        <span className="text-[11px] text-zinc-500">
          Weights in {unit}
          {table.unitDetected ? "" : " (assumed)"} · volumetric = L × W × H in inches ÷ {unit === "kg" ? 366 : 166}
        </span>
      </div>

      {table.unreadable ? (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Couldn&apos;t read the pallet lines. Expected one line per size, like 1@48x40x56.
        </p>
      ) : (
        <div className="overflow-x-auto rounded border border-zinc-200">
          <table className="w-full min-w-[840px] border-collapse text-xs">
            <thead className="bg-zinc-50">
              <tr className="border-b border-zinc-200">
                <th className={th}>#</th>
                <th className={`${th} text-right`}>Pallets</th>
                <th className={th}>L × W × H (in)</th>
                <th className={`${th} text-right`}>Gross Wt ({unit})</th>
                <th className={`${th} text-right`}>Volumetric ({unit})</th>
                <th className={`${th} text-right`}>Chargeable ({unit})</th>
                <th className={th}>Commodity</th>
                <th className={th}>HS Code</th>
                <th className={th}>Stackable</th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className="border-b border-zinc-100">
                  <td className={`${td} text-zinc-500`}>{i + 1}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.pieces}</td>
                  <td className={`${td} whitespace-nowrap tabular-nums`}>
                    {fmt(r.length)} × {fmt(r.width)} × {fmt(r.height)}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{fmt(r.grossWeight)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmt(r.volumetricWeight)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmt(r.chargeableWeight)}</td>
                  <td className={`${td} max-w-[18rem]`}>
                    <span className="line-clamp-2" title={commodity}>
                      {commodity || "—"}
                    </span>
                  </td>
                  <td className={`${td} w-32`}>
                    {onHsCodesChange ? (
                      <input
                        className="ui-input h-7 w-full min-w-[7rem] px-1.5 py-0.5 font-mono text-xs"
                        value={hsCodes[i] ?? ""}
                        onChange={(e) => setHsCode(i, e.target.value)}
                        placeholder="e.g. 8413.91"
                        maxLength={20}
                        disabled={disabled}
                        aria-label={`HS Code for line ${i + 1}`}
                      />
                    ) : (
                      <span className="font-mono">{hsCodes[i] || "—"}</span>
                    )}
                  </td>
                  <td className={td}>
                    {tags.length ? (
                      <div className="flex flex-wrap gap-1">
                        {tags.map((t) => (
                          <span key={t} className="whitespace-nowrap rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-700">
                            {t}
                          </span>
                        ))}
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-zinc-50 font-semibold">
                <td className={td}>Total</td>
                <td className={`${td} text-right tabular-nums`}>{table.totals.pieces}</td>
                <td className={td} />
                <td className={`${td} text-right tabular-nums`}>
                  {fmt(table.totals.grossWeight)}
                  {!table.totals.grossFromRows && table.totals.grossWeight !== null && (
                    <span className="ml-1 font-normal text-zinc-500">(Zoho)</span>
                  )}
                </td>
                <td className={`${td} text-right tabular-nums`}>{fmt(table.totals.volumetricWeight)}</td>
                <td className={`${td} text-right tabular-nums`}>{fmt(table.totals.chargeableWeight)}</td>
                <td className={td} colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {table.mismatches.length > 0 && (
        <ul className="space-y-0.5 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {table.mismatches.map((m) => (
            <li key={m.field}>
              ⚠ {FIELD_LABEL[m.field]}: table total {fmt(m.table)}, Zoho says {fmt(m.zoho)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
