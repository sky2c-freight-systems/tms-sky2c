import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { accessErrorResponse, requireUser, AccessError } from "@/lib/access";
import { hasPermission } from "@/lib/permissions";
import { UserAdminError, type Actor } from "@/lib/userAdmin";

export async function adminActor(): Promise<{ actor: Actor | null; denied: NextResponse | null }> {
  try {
    const { user } = await requireUser();
    if (!hasPermission(user, "users.manage")) throw new AccessError(403, "Only administrators can manage users and roles.");
    return { actor: { id: user.id, name: user.displayName || user.email }, denied: null };
  } catch (err) {
    return { actor: null, denied: accessErrorResponse(err) };
  }
}

export function adminErrorResponse(err: unknown): NextResponse {
  if (err instanceof UserAdminError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof ZodError) return NextResponse.json({ error: "Some fields are missing or invalid." }, { status: 400 });
  console.error("[admin] request failed:", err);
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
}
