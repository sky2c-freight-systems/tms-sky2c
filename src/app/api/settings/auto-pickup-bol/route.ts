import { NextResponse } from "next/server";
import { z } from "zod";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { getAutoPickupBolEnabled, setAutoPickupBolEnabled } from "@/lib/pickupBol";
import { logActivity } from "@/lib/activity";

/** GET/PUT /api/settings/auto-pickup-bol — the app-wide "Auto-generate BOL" toggle. */
export async function GET() {
  try {
    await requirePermission(null);
  } catch (err) {
    return accessErrorResponse(err);
  }
  return NextResponse.json({ data: { enabled: await getAutoPickupBolEnabled() } });
}

const bodySchema = z.object({ enabled: z.boolean() });

export async function PUT(request: Request) {
  let userId: string | undefined;
  try {
    userId = (await requirePermission("settings.edit")).userId;
  } catch (err) {
    return accessErrorResponse(err);
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Expected { enabled: boolean }" }, { status: 400 });
  const before = await getAutoPickupBolEnabled();
  await setAutoPickupBolEnabled(parsed.data.enabled, userId);
  if (before !== parsed.data.enabled) await logActivity({
    module: "settings",
    action: "updated",
    recordType: "setting",
    recordLabel: "autoPickupBol",
    summary: `Turned automatic pickup BOL ${parsed.data.enabled ? "on" : "off"}`,
    changes: [{ field: "autoPickupBol", from: before, to: parsed.data.enabled }],
  });
  return NextResponse.json({ data: { enabled: parsed.data.enabled } });
}
