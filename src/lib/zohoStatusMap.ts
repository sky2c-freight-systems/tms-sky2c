import type { ShipmentStatus } from "@prisma/client";

/**
 * Two-way mapping between Zoho Desk's ticket status labels (exactly as configured in this
 * org's Desk — read from Zoho's layout API on 2026-12-01, see src/lib/zohoLayoutStatuses.ts
 * for which layout uses which) and the ShipmentStatus enum. Every Zoho status has exactly
 * one ShipmentStatus counterpart and vice versa, so status changes sync in either direction
 * without a lossy fallback. Adding a value to the Prisma enum fails type-checking here
 * until it gets its Zoho label.
 *
 * "Cargo On-Hand" is deliberately its own status, not ON_HAND ("On Hand"): ON_HAND triggers
 * auto-invoicing (src/lib/billing.ts) and Air Ops tickets never did.
 */
export const SHIPMENT_STATUS_TO_ZOHO_STATUS: Record<ShipmentStatus, string> = {
  OPEN: "Open",
  SCHEDULED: "Scheduled",
  INTRANSIT: "Intransit",
  PICKED_UP: "Picked up",
  ON_HOLD: "On Hold",
  DELIVERED: "Delivered",
  ON_HAND: "On Hand",
  ESCALATED: "Escalated",
  QUOTE_SENT: "Quote Sent",
  CANCELLED: "Cancelled",
  CLOSED: "Closed",
  GENERATE_SHIPPER_REQUEST: "Generate Shipper Request",
  COORDINATING_WITH_SHIPPER: "Co-ordinating with Shipper",
  GENERATE_PICKUP_REQUEST: "Generate Pickup Request",
  GENERATE_BOOKING_REQUEST: "Generate Booking Request",
  PICKUP_ARRANGED: "Pickup Arranged",
  TRANSIT_TO_WAREHOUSE: "Transit to Warehouse",
  CARGO_ON_HAND: "Cargo On-Hand",
  GENERATE_DROP_REQUEST: "Generate Drop Request",
  TRANSIT_TO_PORT: "Transit to Port",
  IN_TRANSIT_TO_PORT: "In Transit to Port",
  AWB_DRAFT: "AWB Draft",
  CARGO_DROP_COMPLETED: "Cargo Drop Completed",
  PRE_ALERT_DRAFT: "Pre-Alert Draft",
  PRE_ALERT_SENT: "Pre-Alert Sent",
  DUPLICATE: "Duplicate",
  IN_PROGRESS: "In Progress",
  PICKUP_SCHEDULE_DETAIL_SENT: "Pickup Schedule Detail Sent",
  ON_HAND_DETAILS_SENT: "On-hand Details Sent",
  POD_DETAILS_SENT: "POD Details Sent",
  CANCELLED_RESET: "Cancelled/Reset",
  OTHER_COMMUNICATION: "Other Communication",
  DROP_DETAILS_SENT: "Drop Details Sent",
  COMMUNICATION_INITIATED: "Communication Initiated",
  REQUEST_SENT_TO_AIRLINE: "Request Sent to Airline",
  BOOKING_COMPLETED: "Booking Completed",
  BOOKING_DETAILS_SENT: "Booking Details Sent",
  REBOOKING_REQUEST: "Rebooking Request",
  AIRLINE_ESCALATION: "Airline Escalation",
};

const ZOHO_STATUS_TO_SHIPMENT_STATUS: Record<string, ShipmentStatus> = Object.fromEntries(
  Object.entries(SHIPMENT_STATUS_TO_ZOHO_STATUS).map(([status, label]) => [label.toLowerCase(), status as ShipmentStatus])
);

/** Maps a raw Zoho ticket status string to a ShipmentStatus, or null if it doesn't match any known Zoho status (case-insensitive). */
export function mapZohoStatusToShipmentStatus(raw: string | null | undefined): ShipmentStatus | null {
  if (!raw) return null;
  return ZOHO_STATUS_TO_SHIPMENT_STATUS[raw.trim().toLowerCase()] ?? null;
}

/** Maps a ShipmentStatus back to the exact Zoho Desk status label to push onto a ticket. */
export function mapShipmentStatusToZohoStatus(status: ShipmentStatus): string {
  return SHIPMENT_STATUS_TO_ZOHO_STATUS[status];
}
