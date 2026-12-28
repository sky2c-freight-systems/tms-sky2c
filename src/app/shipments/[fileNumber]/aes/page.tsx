import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { buildAesHandoff, resolveAppBaseUrl } from "@/lib/aes/aesHandoff";
import { buildEffectiveHandoff } from "@/lib/aes/aesFiling";
import { buildFilingCard } from "@/lib/aes/filingCard";
import { findSubmissionByNonce, getShipmentAudit, type EventView, type SubmissionView } from "@/lib/aes/audit";
import { summarizeAesStatus } from "@/lib/aes/aesStatus";
import AesHandoffClient from "./AesHandoffClient";
import AesAuditPanel from "./AesAuditPanel";
import { pageAccessDenied } from "@/lib/pageAccess";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ fileNumber: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ShipmentAesPage({ params, searchParams }: PageProps) {
  const denied = await pageAccessDenied("aes.view");
  if (denied) return denied;
  const { fileNumber } = await params;
  const query = await searchParams;
  const session = await getSession();

  const baseUrl = resolveAppBaseUrl(await headers());
  const handoff = await buildEffectiveHandoff(() => buildAesHandoff(fileNumber, { userEmail: session.email, baseUrl }));
  if (!handoff) notFound();
  const filingCard = buildFilingCard(handoff);

  const rawOutcome = typeof query.aes_return === "string" ? query.aes_return : null;
  const outcome = rawOutcome === "success" || rawOutcome === "failure" || rawOutcome === "status" ? rawOutcome : null;
  const cbpParams: Array<[string, string]> = Object.entries(query)
    .filter(([k, v]) => k.startsWith("cbp_") && typeof v === "string")
    .map(([k, v]) => [k.slice(4), v as string]);

  let audit: { submissions: SubmissionView[]; events: EventView[] } | null = null;
  let verified: SubmissionView | null = null;
  try {
    const nonce = typeof query.aes_n === "string" ? query.aes_n : "";
    [audit, verified] = await Promise.all([
      getShipmentAudit(fileNumber),
      outcome && nonce ? findSubmissionByNonce(fileNumber, nonce) : Promise.resolve(null),
    ]);
  } catch (err) {
    console.error("[aes-audit] could not load the audit trail", fileNumber, err);
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">AES Filing — File {fileNumber}</h1>
          <p className="text-sm text-zinc-500">
            Export filing with CBP (AESDirect) · CBP reference {handoff.mapping.srn}
          </p>
        </div>
        <Link href={`/shipments/${fileNumber}`} className="text-sm text-blue-600 hover:underline">
          ← Back to Shipment
        </Link>
      </div>

      <AesHandoffClient
        fileNumber={fileNumber}
        fieldsHash={handoff.fieldsHash}
        srn={handoff.mapping.srn}
        environment={handoff.config.environment}
        enabled={handoff.config.enabled}
        configError={handoff.config.configError}
        configWarnings={handoff.config.configWarnings}
        filingUrl={handoff.config.filingUrl}
        inquiryUrl={handoff.config.inquiryUrl}
        portalUrl={handoff.config.portalUrl}
        inquiry={handoff.inquiry}
        fields={handoff.mapping.fields}
        rows={handoff.mapping.rows}
        advisories={handoff.mapping.advisories}
        counts={handoff.mapping.counts}
        lineCount={handoff.mapping.lineCount}
        returnOutcome={outcome}
        returnParams={cbpParams}
        verifiedReturn={verified}
        statusSummary={audit ? summarizeAesStatus(audit.submissions) : null}
        filerId={handoff.config.filerId}
        testFill={query.testFill === "1" && handoff.config.environment === "cert"}
        filingCard={filingCard}
        editedCount={handoff.editedCount}
        requirement={handoff.requirement}
        filing={handoff.filing}
      />

      <div className="mt-8">
        <AesAuditPanel audit={audit} />
      </div>
    </div>
  );
}
