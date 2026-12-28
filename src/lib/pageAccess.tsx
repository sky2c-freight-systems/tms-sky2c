import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import { getCurrentUser } from "@/lib/access";
import { hasPermission, type Permission } from "@/lib/permissions";

export async function pageAccessDenied(permission: Permission): Promise<ReactNode | null> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/profile?first=1");
  return hasPermission(user, permission) ? null : <NoAccess />;
}
