import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { ROLE_FLAG_FIELD, type ClientRole } from "@/lib/clientService";
import { escapeRegex } from "@/lib/mongoText";
import { buildClientWorkbook } from "@/lib/clientExcel/xlsx";
import { logActivity } from "@/lib/activity";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function GET(request: Request) {
  try {
    await requirePermission("clients.export");
  } catch (err) {
    return accessErrorResponse(err);
  }

  const { searchParams } = new URL(request.url);
  const template = searchParams.get("template") === "1";
  const stamp = new Date().toISOString().slice(0, 10);

  let clients: Awaited<ReturnType<typeof prisma.client.findMany>> = [];
  if (!template) {
    const where: Prisma.ClientWhereInput = {};
    const role = searchParams.get("role");
    if (role && role in ROLE_FLAG_FIELD) (where as Record<string, unknown>)[ROLE_FLAG_FIELD[role as ClientRole]] = true;
    const isActive = searchParams.get("isActive");
    if (isActive === "true") where.isActive = true;
    else if (isActive === "false") where.isActive = false;
    const q = searchParams.get("q")?.trim();
    if (q) {
      where.OR = [
        { name: { contains: escapeRegex(q), mode: "insensitive" } },
        { clientId: { contains: escapeRegex(q), mode: "insensitive" } },
        { emailAddress: { contains: escapeRegex(q), mode: "insensitive" } },
      ];
    }
    clients = await prisma.client.findMany({ where, orderBy: { name: "asc" } });
  }

  if (!template) {
    await logActivity({
      module: "export",
      action: "exported",
      recordType: "client-export",
      summary: `Exported ${clients.length} clients to Excel`,
      detail: Object.fromEntries(searchParams.entries()),
    });
  }
  const buffer = await buildClientWorkbook(clients.map((c) => ({ ...c, legacyIds: c.legacyIds ?? [] })));
  const fileName = template ? "clients-import-template.xlsx" : `clients-${stamp}.xlsx`;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
