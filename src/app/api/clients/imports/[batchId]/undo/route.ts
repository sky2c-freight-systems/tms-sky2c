import { NextResponse } from "next/server";
import { accessErrorResponse, getCurrentUser, requirePermission } from "@/lib/access";
import { UndoError, undoClientImport } from "@/lib/clientExcel/db";
import { logActivity } from "@/lib/activity";

export async function POST(_request: Request, { params }: { params: Promise<{ batchId: string }> }) {
  try {
    await requirePermission("clients.import");
  } catch (err) {
    return accessErrorResponse(err);
  }
  const { batchId } = await params;
  if (!/^[0-9a-f]{24}$/i.test(batchId)) return NextResponse.json({ error: "Import not found." }, { status: 404 });
  const user = await getCurrentUser();
  try {
    const result = await undoClientImport(batchId, user ? `${user.displayName} <${user.email}>` : null);
    await logActivity({
      module: "import",
      action: "undone",
      recordType: "client-import",
      recordId: batchId,
      summary: `Undid a client import: ${result.deleted} removed, ${result.restored} restored, ${result.keptUsed + result.keptEdited} kept`,
      detail: { ...result },
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof UndoError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error("[clients-import] undo failed:", err);
    return NextResponse.json({ error: "Undo stopped with an error. Refresh to see what was undone, then try again." }, { status: 500 });
  }
}
