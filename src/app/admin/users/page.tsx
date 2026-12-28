import { pageAccessDenied } from "@/lib/pageAccess";
import { getCurrentUser } from "@/lib/access";
import { listRoles, listUsers, planDefaultRoles } from "@/lib/userAdmin";
import AdminTabs from "../AdminTabs";
import UsersAdminClient, { type RoleOption, type SetupPlan, type UserRow } from "./UsersAdminClient";

export default async function AdminUsersPage() {
  const denied = await pageAccessDenied("users.manage");
  if (denied) return denied;
  const [me, users, roles, plan] = await Promise.all([getCurrentUser(), listUsers(), listRoles(), planDefaultRoles()]);
  const plain = <T,>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;
  return (
    <>
      <AdminTabs active="users" />
      <UsersAdminClient
        myId={me?.id ?? ""}
        initialUsers={plain<UserRow[]>(users)}
        initialRoles={plain<RoleOption[]>(roles)}
        initialPlan={plain<SetupPlan>(plan)}
      />
    </>
  );
}
