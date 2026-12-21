import type { FilingRequirement } from "@/lib/aes/filingRequirement";

interface Props {
  requirement: FilingRequirement;
  lineCount: number;
}

export default function ScheduleBSummary({ requirement, lineCount }: Props) {
  if (lineCount === 0) return null;
  const result = !requirement.decided
    ? requirement.undecidedReason ?? "Not decided yet"
    : requirement.required
      ? "A filing is needed"
      : `No filing needed (${requirement.exemption})`;
  return (
    <div className="space-y-2 rounded border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm">
      <p>
        <span className="font-medium">$2,500 check (saved values):</span> {result}. Total ${requirement.totalValueUsd.toLocaleString("en-US")}.
      </p>
      <div className="overflow-x-auto">
        <table className="min-w-full text-xs">
          <thead className="text-left text-zinc-500">
            <tr>
              <th className="py-1 pr-4 font-medium">Schedule B</th>
              <th className="py-1 pr-4 font-medium">Origin</th>
              <th className="py-1 pr-4 font-medium">Lines</th>
              <th className="py-1 pr-4 text-right font-medium">Value (USD)</th>
              <th className="py-1 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {requirement.groups.map((g) => (
              <tr key={`${g.scheduleB}-${g.origin}`} className="border-t border-zinc-200">
                <td className="py-1 pr-4 font-mono">{g.scheduleB || "Not entered"}</td>
                <td className="py-1 pr-4">{g.origin === "F" ? "Foreign" : "Domestic"}</td>
                <td className="py-1 pr-4">{g.lines.join(", ")}</td>
                <td className="py-1 pr-4 text-right">{g.valueUsd.toLocaleString("en-US")}</td>
                <td className={`py-1 ${g.overLimit ? "text-zinc-800" : "text-green-800"}`}>{g.overLimit ? "Over $2,500" : "$2,500 or less"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {requirement.decided && requirement.required && requirement.reasons.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-zinc-600">
          {requirement.reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
    </div>
  );
}
