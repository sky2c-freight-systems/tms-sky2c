import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accessErrorResponse, requirePermission } from "@/lib/access";
import { contactName, contactPatchSchema, shipmentsUsingContact, updateContact } from "@/lib/clientContacts";
import { diffChanges, logActivity } from "@/lib/activity";

const ID_RE = /^[0-9a-f]{24}$/i;

async function load(id: string, contactId: string) {
  if (!ID_RE.test(id) || !ID_RE.test(contactId)) return null;
  const contact = await prisma.clientContact.findUnique({ where: { id: contactId } });
  if (!contact || contact.clientId !== id) return null;
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true, name: true, clientId: true } });
  return client ? { contact, client } : null;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; contactId: string }> }) {
  try {
    await requirePermission("clients.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }
  const { id, contactId } = await params;
  const found = await load(id, contactId);
  if (!found) return NextResponse.json({ error: "Contact not found" }, { status: 404 });

  const parsed = contactPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid contact", issues: parsed.error.issues }, { status: 400 });
  }
  const contact = await updateContact(found.contact, parsed.data);
  const changes = diffChanges(found.contact as unknown as Record<string, unknown>, contact as unknown as Record<string, unknown>, ["clientId", "createdBy"]);
  if (changes.length > 0) {
    await logActivity({
      module: "client",
      action: "contact_updated",
      recordId: found.client.id,
      recordLabel: `${found.client.clientId} · ${found.client.name}`,
      summary: `Updated contact ${contactName(contact)} of ${found.client.name}`,
      changes,
    });
  }
  return NextResponse.json(contact);
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; contactId: string }> }) {
  try {
    await requirePermission("clients.edit");
  } catch (err) {
    return accessErrorResponse(err);
  }
  const { id, contactId } = await params;
  const found = await load(id, contactId);
  if (!found) return NextResponse.json({ error: "Contact not found" }, { status: 404 });

  const used = await shipmentsUsingContact(contactId);
  if (used > 0) {
    return NextResponse.json(
      { error: `This contact is on ${used} shipment${used === 1 ? "" : "s"}, so it can't be deleted. Mark it inactive instead.` },
      { status: 409 },
    );
  }
  await prisma.clientContact.delete({ where: { id: contactId } });
  await logActivity({
    module: "client",
    action: "contact_deleted",
    recordId: found.client.id,
    recordLabel: `${found.client.clientId} · ${found.client.name}`,
    summary: `Deleted contact ${contactName(found.contact)} from ${found.client.name}`,
  });
  return NextResponse.json({ ok: true });
}
