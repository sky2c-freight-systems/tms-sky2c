import { pageAccessDenied } from "@/lib/pageAccess";
import { listRoles } from "@/lib/userAdmin";
import AdminTabs from "../AdminTabs";
import RolesAdminClient, { type RoleRow } from "./RolesAdminClient";

export default async function AdminRolesPage() {
  const denied = await pageAccessDenied("users.manage");
  if (denied) return denied;
  const roles: RoleRow[] = JSON.parse(JSON.stringify(await listRoles()));
  return (
    <>
      <AdminTabs active="roles" />
      <RolesAdminClient initialRoles={roles} />
    </>
  );
}
