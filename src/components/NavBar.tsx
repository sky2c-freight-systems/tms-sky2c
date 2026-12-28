import Link from "next/link";
import { getSession } from "@/lib/session";
import LogoutButton from "@/components/LogoutButton";
import NavLinks from "@/components/NavLinks";
import SettingsMenu from "@/components/SettingsMenu";
import type { ClientAccess } from "@/components/AccessProvider";

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const initials = parts.map((p) => p[0]!.toUpperCase()).join("");
  return initials || "?";
}

export default async function NavBar({ access }: { access: ClientAccess | null }) {
  const session = await getSession();
  if (!session.userId) return null;

  const displayName = access?.name ?? session.displayName ?? session.email ?? "";

  return (
    <header className="sticky top-0 z-30 border-b border-navy-dark bg-navy shadow-sm">
      <div className="flex w-full items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3 xl:gap-5">
          <Link href="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-semibold tracking-tight text-white">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
            Sky2C <span className="font-normal text-white/60">TMS</span>
          </Link>
          <NavLinks access={access} />
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <SettingsMenu access={access} />
          <Link
            href="/profile"
            title={access?.roleName ? `My profile (${access.roleName})` : "My profile"}
            className="flex items-center gap-2 rounded-lg px-1 py-0.5 transition hover:bg-white/10"
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white"
              aria-hidden="true"
            >
              {initialsFor(displayName)}
            </span>
            <span className="hidden max-w-[10rem] truncate text-[13px] text-white/70 2xl:inline">{displayName}</span>
          </Link>
          <LogoutButton className="whitespace-nowrap rounded-lg px-2 py-1.5 text-[12px] font-medium text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-60" />
        </div>
      </div>
    </header>
  );
}
