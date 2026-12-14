"use client";

type Value = string | number | boolean | null | undefined;

interface Party {
  id?: string | null;
  name?: string | null;
}

interface Leg {
  to?: string | null;
  by?: string | null;
  flight?: string | null;
}

type Legacy = Record<string, unknown>;

const money = (v: unknown) =>
  typeof v === "number" ? v.toLocaleString("en-US", { style: "currency", currency: "USD" }) : (v as Value);

const party = (v: unknown) => {
  const p = v as Party | null;
  if (!p || (!p.name && !p.id)) return null;
  return p.id && p.name ? `${p.name} (${p.id})` : (p.name ?? p.id);
};

const legs = (v: unknown) => {
  const list = Array.isArray(v) ? (v as Leg[]) : [];
  return list.length ? list.map((l) => [l.to, l.by, l.flight].filter(Boolean).join(" · ")).join(" → ") : null;
};

const SECTIONS: { title: string; rows: [string, (l: Legacy) => Value][] }[] = [
  {
    title: "File",
    rows: [
      ["Ref No.", (l) => l.ref as Value],
      ["File type", (l) => ({ D: "Direct", H: "House", M: "Master", F: "F" })[String(l.fileType)] ?? (l.fileType as Value)],
      ["Shipment ID", (l) => l.shipmentId as Value],
      ["Division", (l) => l.division as Value],
      ["Controller", (l) => l.controller as Value],
      ["Opened", (l) => l.opened as Value],
      ["Status", (l) => l.status as Value],
      ["Last event", (l) => [l.lastEvent, l.lastEventDate, l.lastEventPlace].filter(Boolean).join(" · ") || null],
    ],
  },
  {
    title: "Parties",
    rows: [
      ["Shipper", (l) => party(l.shipper)],
      ["Consignee", (l) => party(l.consignee)],
      ["Account", (l) => party(l.account)],
      ["Notify", (l) => party(l.notify)],
      ["Agent", (l) => party(l.agent)],
      ["Forwarder", (l) => party(l.forwarder)],
    ],
  },
  {
    title: "Flight",
    rows: [
      ["Carrier", (l) => [l.carrierName, l.carrierId].filter(Boolean).join(" · ") || null],
      ["AWB", (l) => l.awb as Value],
      ["Master AWB", (l) => l.masterAwb as Value],
      ["Customer ref.", (l) => l.custRef as Value],
      ["Flight", (l) => l.flight as Value],
      ["Routing", (l) => legs(l.routing)],
      ["Origin", (l) => [l.origin, l.originState].filter(Boolean).join(" · ") || null],
      ["Destination", (l) => l.destination as Value],
      ["Flight date", (l) => l.flightDate as Value],
      ["Arrival date", (l) => l.arrivalDate as Value],
      ["Transit days", (l) => l.transitDays as Value],
      ["AWB executed", (l) => l.awbExecutedDate as Value],
    ],
  },
  {
    title: "Cargo",
    rows: [
      ["Pieces", (l) => l.pieces as Value],
      ["Gross kg", (l) => l.kg as Value],
      ["Gross lbs", (l) => l.lbs as Value],
      ["Chargeable kg", (l) => l.chargeableKg as Value],
      ["Volumetric kg", (l) => l.volumetricKg as Value],
      ["Cbm", (l) => l.cbm as Value],
      ["Cft", (l) => l.cft as Value],
    ],
  },
  {
    title: "AES",
    rows: [
      ["AES status", (l) => l.aesStatus as Value],
      ["ITN", (l) => l.aesItn as Value],
    ],
  },
  {
    title: "Billing (previous system, not in TMS invoices)",
    rows: [
      ["Billing status", (l) => l.billingStatus as Value],
      ["Freight billed", (l) => money(l.freightBilled)],
      ["Freight cost", (l) => money(l.freightCost)],
      ["Profit", (l) => money(l.profit)],
      ["Uninvoiced revenue", (l) => money(l.uninvoicedRevenue)],
      ["Billed to account", (l) => money(l.totalBilledToAccount)],
      ["Date invoiced", (l) => l.dateInvoiced as Value],
    ],
  },
  {
    title: "EDI and notes",
    rows: [
      ["FWB status", (l) => l.airFwbStatus as Value],
      ["FWB accepted", (l) => l.ediAccepted as Value],
      ["FWB rejected", (l) => l.ediRejected as Value],
      ["Sales rep", (l) => l.salesRep as Value],
      ["Notes", (l) => l.webNotes as Value],
    ],
  },
];

export default function LegacyDetailsPanel({ legacy }: { legacy: unknown }) {
  if (!legacy || typeof legacy !== "object") return null;
  const l = legacy as Legacy;
  const issues = Array.isArray(l.issues) ? (l.issues as string[]) : [];
  return (
    <details className="mb-4 rounded border border-zinc-200 p-3 text-sm dark:border-zinc-800">
      <summary className="cursor-pointer text-xs font-medium text-zinc-500">
        Previous system details ({String(l.file ?? "import")}, {l.sheet ? `sheet ${String(l.sheet)}, ` : ""}row {String(l.sheetRow ?? "")})
      </summary>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        {SECTIONS.map((section) => {
          const rows = section.rows
            .map(([label, get]) => [label, get(l)] as const)
            .filter(([, v]) => v !== null && v !== undefined && v !== "");
          if (!rows.length) return null;
          return (
            <div key={section.title}>
              <p className="mb-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400">{section.title}</p>
              <dl className="grid grid-cols-[9rem_1fr] gap-x-2 gap-y-0.5">
                {rows.map(([label, v]) => (
                  <div key={label} className="contents">
                    <dt className="text-xs text-zinc-500">{label}</dt>
                    <dd className="break-words text-xs">{String(v)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
      {issues.length > 0 && (
        <div className="mt-3">
          <p className="mb-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400">Import notes</p>
          <ul className="list-disc pl-5 text-xs text-zinc-600 dark:text-zinc-400">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}
