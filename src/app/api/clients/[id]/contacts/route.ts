import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { contactInputSchema, contactName, createContact, listContacts } from "@/lib/clientContacts";
import { logActivity, snapshotChanges } from "@/lib/activity";

const ID_RE = /^[0-9a-f]{24}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(null);
  } catch (err) {
    return accessErrorResponse(err);
  }
  const { id } = await params;
  if (!ID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const activeOnly = new URL(request.url).searchParams.get("active") === "1";
  return NextResponse.json({ items: await listContacts(id, activeOnly) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let session;
  try {
    session = await requirePermission("clients.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }
  const { id } = await params;
  if (!ID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true, name: true, clientId: true, isCustomer: true } });
  if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  if (!client.isCustomer) return NextResponse.json({ error: "Contacts can only be added to an Account. Tick Account (Customer) on this client first." }, { status: 400 });

  const parsed = contactInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid contact", issues: parsed.error.issues }, { status: 400 });
  }
  const contact = await createContact(client.id, parsed.data, session.displayName ?? session.email ?? null);
  await logActivity({
    module: "client",
    action: "contact_added",
    recordId: client.id,
    recordLabel: `${client.clientId} · ${client.name}`,
    summary: `Added contact ${contactName(contact)} to ${client.name}`,
    changes: snapshotChanges(contact as unknown as Record<string, unknown>, ["clientId", "createdBy"]),
  });
  return NextResponse.json(contact, { status: 201 });
}
