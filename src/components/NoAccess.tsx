import Link from "next/link";
import { ShieldAlert } from "lucide-react";

export default function NoAccess({ message }: { message?: string }) {
  return (
    <div className="mx-auto mt-16 max-w-md text-center">
      <div className="ui-card px-6 py-8">
        <ShieldAlert className="mx-auto h-10 w-10 text-brand" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-semibold text-ink">No access</h1>
        <p className="mt-1 text-sm text-zinc-600">{message ?? "You don't have access to this page. Ask your administrator if you need it."}</p>
        <Link href="/" className="mt-5 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark">
          Go to start page
        </Link>
      </div>
    </div>
  );
}
