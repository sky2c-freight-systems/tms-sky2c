"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import { hasPermission, pagePermission, type Permission } from "@/lib/permissions";

export interface ClientAccess {
  name: string;
  email: string;
  roleName: string | null;
  fullAccess: boolean;
  permissions: string[];
  mustChangePassword: boolean;
}

const AccessContext = createContext<ClientAccess | null>(null);

export function useAccess(): ClientAccess | null {
  return useContext(AccessContext);
}

export function useCan(permission: Permission): boolean {
  const access = useContext(AccessContext);
  return access ? hasPermission(access, permission) : true;
}

const OPEN_PREFIXES = ["/login", "/profile", "/tracking", "/customer"];

function isOpenPath(pathname: string): boolean {
  return OPEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function Gate({ access, children }: { access: ClientAccess | null; children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const mustChange = !!access?.mustChangePassword && !isOpenPath(pathname);

  useEffect(() => {
    if (mustChange) router.replace("/profile?first=1");
  }, [mustChange, router]);

  if (!access || isOpenPath(pathname)) return <>{children}</>;
  if (mustChange) return null;
  const needed = pagePermission(pathname);
  if (needed && !hasPermission(access, needed)) return <NoAccess />;
  return <>{children}</>;
}

export default function AccessProvider({ access, children }: { access: ClientAccess | null; children: ReactNode }) {
  return (
    <AccessContext.Provider value={access}>
      <Gate access={access}>{children}</Gate>
    </AccessContext.Provider>
  );
}
