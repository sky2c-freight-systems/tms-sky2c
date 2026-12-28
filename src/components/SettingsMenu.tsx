"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Activity, RefreshCw, Settings, ShieldCheck, Users } from "lucide-react";
import type { ClientAccess } from "@/components/AccessProvider";
import { hasPermission, type Permission } from "@/lib/permissions";

const ITEMS: { href: string; label: string; permission: Permission; icon: typeof Settings; match: string }[] = [
  { href: "/zoho-sync", label: "Zoho Sync", permission: "zoho.view", icon: RefreshCw, match: "/zoho-sync" },
  { href: "/aes-audit", label: "AES Audit", permission: "aes.audit", icon: ShieldCheck, match: "/aes-audit" },
  { href: "/activity", label: "Activity Log", permission: "activity.view", icon: Activity, match: "/activity" },
  { href: "/admin/users", label: "Users & Roles", permission: "users.manage", icon: Users, match: "/admin" },
];

export default function SettingsMenu({ access }: { access: ClientAccess | null }) {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const items = ITEMS.filter((i) => !access || hasPermission(access, i.permission));
  const isActive = (match: string) => pathname === match || pathname.startsWith(`${match}/`);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (items.length === 0) return null;
  const anyActive = items.some((i) => isActive(i.match));

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Settings"
        aria-label="Settings"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-white/10 hover:text-white ${
          open || anyActive ? "bg-white/15 text-white" : "text-white/80"
        }`}
      >
        <Settings className="h-[18px] w-[18px]" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-lg border border-zinc-200 bg-white py-1 shadow-xl">
          <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Settings</p>
          {items.map((i) => {
            const Icon = i.icon;
            const active = isActive(i.match);
            return (
              <Link
                key={i.href}
                href={i.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2.5 px-3 py-2 text-sm transition ${active ? "bg-brand/10 font-medium text-brand" : "text-zinc-700 hover:bg-zinc-50"}`}
              >
                <Icon className="h-4 w-4 shrink-0 text-zinc-500" />
                {i.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
