import { NextResponse } from "next/server";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { activityCsv, listActivity, parseActivityFilters } from "@/lib/activityQuery";
import { logActivity } from "@/lib/activity";

export async function GET(request: Request) {
  try {
    await requirePermission("activity.view");
  } catch (err) {
    return accessErrorResponse(err);
  }
  const params = new URL(request.url).searchParams;
  const filters = parseActivityFilters(params);
  if (params.get("format") === "csv") {
    const csv = await activityCsv(filters);
    await logActivity({ module: "export", action: "exported", recordType: "activity-export", summary: "Exported the activity log to CSV" });
    return new Response(`﻿${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="activity-log-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.json(await listActivity(filters), { headers: { "Cache-Control": "no-store" } });
}
