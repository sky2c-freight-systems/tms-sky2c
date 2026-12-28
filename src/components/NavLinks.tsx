"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import type { ClientAccess } from "@/components/AccessProvider";
import { hasPermission, type Permission } from "@/lib/permissions";

const LINKS: { href: string; label: string; permission: Permission }[] = [
  { href: "/shipments", label: "Shipments", permission: "shipments.view" },
  { href: "/quotes", label: "Quotes", permission: "quotes.view" },
  { href: "/invoices", label: "Invoices", permission: "invoices.view" },
  { href: "/clients", label: "Clients", permission: "clients.view" },
  { href: "/locations", label: "Locations", permission: "locations.view" },
  { href: "/lookups", label: "Lookups", permission: "lookups.view" },
  { href: "/quickbooks", label: "QuickBooks", permission: "quickbooks.view" },
  { href: "/aes-test", label: "AES Tests", permission: "aes.file" },
  { href: "/freight-desk", label: "Freight Desk", permission: "freightDesk.view" },
];

export default function NavLinks({ access }: { access: ClientAccess | null }) {
  const pathname = usePathname();
  const links = LINKS.filter((link) => !access || hasPermission(access, link.permission));
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => {
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      <nav className="hidden items-center gap-0.5 xl:flex">
        {links.map((link) => {
          const active = isActive(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-[12px] font-medium transition ${
                active ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"
              }`}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white xl:hidden"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      {open && (
        <nav className="absolute inset-x-0 top-full grid grid-cols-2 gap-1 border-b border-navy-dark bg-navy p-3 shadow-lg sm:grid-cols-3 md:grid-cols-4 xl:hidden">
          {links.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  active ? "bg-white/15 text-white" : "text-white/75 hover:bg-white/10 hover:text-white"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
}
