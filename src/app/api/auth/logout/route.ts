import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { logActivity } from "@/lib/activity";

export async function POST() {
  const session = await getSession();
  if (session.userId) {
    await logActivity({
      module: "auth",
      action: "signed_out",
      recordType: "user",
      recordId: session.userId,
      recordLabel: session.email ?? null,
      summary: `${session.displayName ?? session.email ?? "A user"} signed out`,
      actor: { type: "user", id: session.userId, name: session.displayName ?? null, email: session.email ?? null },
    });
  }
  session.destroy();

  return NextResponse.json({ ok: true });
}
