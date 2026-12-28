import { z } from "zod";
import type { ClientContact } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const contactInputSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(100),
  lastName: text(100),
  title: text(100),
  email: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => (v ? v.toLowerCase() : null))
    .refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Email address isn't valid"),
  phone: text(40),
  mobile: text(40),
  notes: text(1000),
  isPrimary: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const contactPatchSchema = contactInputSchema.partial();

export type ContactInput = z.infer<typeof contactInputSchema>;
export type ContactPatch = z.infer<typeof contactPatchSchema>;

export function contactName(c: Pick<ClientContact, "firstName" | "lastName">): string {
  return [c.firstName, c.lastName].filter(Boolean).join(" ");
}

export function listContacts(clientId: string, activeOnly = false) {
  return prisma.clientContact.findMany({
    where: { clientId, ...(activeOnly ? { isActive: true } : {}) },
    orderBy: [{ isPrimary: "desc" }, { isActive: "desc" }, { firstName: "asc" }, { lastName: "asc" }],
  });
}

async function clearOtherPrimaries(clientId: string, keepId: string) {
  await prisma.clientContact.updateMany({ where: { clientId, isPrimary: true, id: { not: keepId } }, data: { isPrimary: false } });
}

export async function createContact(clientId: string, input: ContactInput, createdBy: string | null) {
  const existing = await prisma.clientContact.count({ where: { clientId, isActive: true } });
  const isPrimary = input.isPrimary ?? existing === 0;
  const contact = await prisma.clientContact.create({
    data: {
      clientId,
      firstName: input.firstName,
      lastName: input.lastName,
      title: input.title,
      email: input.email,
      phone: input.phone,
      mobile: input.mobile,
      notes: input.notes,
      isPrimary,
      isActive: input.isActive ?? true,
      createdBy,
    },
  });
  if (contact.isPrimary) await clearOtherPrimaries(clientId, contact.id);
  return contact;
}

export async function updateContact(before: ClientContact, patch: ContactPatch) {
  const data: Partial<ClientContact> = {};
  for (const key of ["firstName", "lastName", "title", "email", "phone", "mobile", "notes", "isPrimary", "isActive"] as const) {
    if (patch[key] !== undefined) (data as Record<string, unknown>)[key] = patch[key];
  }
  if (data.isActive === false) data.isPrimary = false;
  const contact = await prisma.clientContact.update({ where: { id: before.id }, data });
  if (contact.isPrimary) await clearOtherPrimaries(contact.clientId, contact.id);
  return contact;
}

export function shipmentsUsingContact(contactId: string) {
  return prisma.domesticWarehouseShipment.count({ where: { contactId } });
}

export async function contactBelongsTo(contactId: string, accountId: string | null | undefined): Promise<boolean> {
  if (!accountId || !/^[0-9a-f]{24}$/i.test(contactId)) return false;
  const c = await prisma.clientContact.findUnique({ where: { id: contactId }, select: { clientId: true } });
  return c?.clientId === accountId;
}
