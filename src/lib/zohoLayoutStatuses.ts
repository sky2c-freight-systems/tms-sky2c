import type { ShipmentStatus } from "@prisma/client";

/**
 * The ticket statuses each Zoho layout offers, in Zoho's order — read from Zoho's layout
 * API (GET /api/v1/layouts/{id}, the Status field's allowed values) on 2026-12-01. The
 * shipment form's Status dropdown shows only these for a shipment on that layout.
 * Labels: src/lib/zohoStatusMap.ts. Re-read from Zoho after a status change there.
 */
export const STATUSES_BY_LAYOUT: Readonly<Record<string, readonly ShipmentStatus[]>> = {
  // US Air Export (Air Ops)
  "Via Warehouse": [
    "OPEN",
    "GENERATE_SHIPPER_REQUEST",
    "COORDINATING_WITH_SHIPPER",
    "GENERATE_PICKUP_REQUEST",
    "GENERATE_BOOKING_REQUEST",
    "PICKUP_ARRANGED",
    "TRANSIT_TO_WAREHOUSE",
    "CARGO_ON_HAND",
    "ON_HOLD",
    "GENERATE_DROP_REQUEST",
    "TRANSIT_TO_PORT",
    "AWB_DRAFT",
    "CARGO_DROP_COMPLETED",
    "PRE_ALERT_DRAFT",
    "PRE_ALERT_SENT",
    "ESCALATED",
    "CLOSED",
    "CANCELLED",
    "DUPLICATE",
  ],
  "Direct to Port": [
    "OPEN",
    "COORDINATING_WITH_SHIPPER",
    "GENERATE_SHIPPER_REQUEST",
    "GENERATE_PICKUP_REQUEST",
    "GENERATE_BOOKING_REQUEST",
    "PICKUP_ARRANGED",
    "IN_TRANSIT_TO_PORT",
    "ON_HOLD",
    "AWB_DRAFT",
    "CARGO_DROP_COMPLETED",
    "PRE_ALERT_DRAFT",
    "PRE_ALERT_SENT",
    "ESCALATED",
    "CLOSED",
    "CANCELLED",
    "DUPLICATE",
  ],
  // US Dispatch Team
  "Dispatch to Warehouse": [
    "OPEN",
    "IN_PROGRESS",
    "PICKUP_SCHEDULE_DETAIL_SENT",
    "CARGO_ON_HAND",
    "ON_HAND_DETAILS_SENT",
    "CLOSED",
    "CANCELLED",
    "DUPLICATE",
    "OTHER_COMMUNICATION",
  ],
  "Dispatch to Port": [
    "OPEN",
    "IN_PROGRESS",
    "PICKUP_SCHEDULE_DETAIL_SENT",
    "CARGO_DROP_COMPLETED",
    "POD_DETAILS_SENT",
    "CLOSED",
    "CANCELLED_RESET",
    "DUPLICATE",
    "OTHER_COMMUNICATION",
  ],
  "Warehouse to Port": [
    "OPEN",
    "DROP_DETAILS_SENT",
    "CARGO_DROP_COMPLETED",
    "POD_DETAILS_SENT",
    "CLOSED",
    "CANCELLED",
    "DUPLICATE",
    "OTHER_COMMUNICATION",
  ],
  "Shipper Communication": [
    "OPEN",
    "COMMUNICATION_INITIATED",
    "ON_HOLD",
    "CLOSED",
    "CANCELLED",
    "DUPLICATE",
    "OTHER_COMMUNICATION",
  ],
  // US Air Booking
  "US Air Booking": [
    "OPEN",
    "IN_PROGRESS",
    "ON_HOLD",
    "REQUEST_SENT_TO_AIRLINE",
    "BOOKING_COMPLETED",
    "BOOKING_DETAILS_SENT",
    "REBOOKING_REQUEST",
    "CLOSED",
    "CANCELLED",
    "DUPLICATE",
    "AIRLINE_ESCALATION",
    "OTHER_COMMUNICATION",
  ],
};

/** The layout's statuses in Zoho's order, or null for no/unknown layout (then every status applies). */
export function statusesForLayout(layoutName: string | null | undefined): readonly ShipmentStatus[] | null {
  return (layoutName && STATUSES_BY_LAYOUT[layoutName]) || null;
}
