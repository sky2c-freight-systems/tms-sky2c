import { getAesConfig } from "@/lib/aes/config";
import AesTestRunClient from "./AesTestRunClient";
import { pageAccessDenied } from "@/lib/pageAccess";

export const dynamic = "force-dynamic";

export default async function AesTestPage() {
  const denied = await pageAccessDenied("aes.file");
  if (denied) return denied;
  const config = getAesConfig();
  const testEnvironment = config.environment === "cert";
  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-xl font-semibold">AES tests</h1>
      <p className="text-sm text-zinc-500">File shipments to the CBP test environment with test values for empty items, then see CBP&apos;s answer.</p>
      {testEnvironment ? (
        <AesTestRunClient portalUrl={config.portalUrl} enabled={config.enabled && !config.configError} />
      ) : (
        <p className="mt-6 rounded border border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-700">
          AES tests are only available when TMS files to the CBP test environment. This TMS files live to CBP.
        </p>
      )}
    </div>
  );
}
