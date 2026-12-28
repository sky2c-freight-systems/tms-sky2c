import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/access";
import ProfileClient from "./ProfileClient";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ first?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?from=/profile");
  const { first } = await searchParams;
  return (
    <ProfileClient
      first={first === "1" || user.mustChangePassword}
      mustChangePassword={user.mustChangePassword}
      profile={{
        displayName: user.displayName,
        email: user.email,
        phone: user.phone,
        department: user.department,
        roleName: user.roleName,
      }}
    />
  );
}
