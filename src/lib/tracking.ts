import type { ShipmentStatus, TrackingEventSource } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { SHIPMENT_STATUS_LABELS } from "@/lib/enumLabels";

/**
 * The one place tracking events are written and read. Every status transition in the app
 * funnels through recordTrackingEvent so the public timeline can't silently drift from
 * the shipment's real history — see prisma/schema.prisma's ShipmentTrackingEvent.
 */

/**
 * Milestones a shipment is expected to pass through, in order, for the progress bar on
 * the tracking page. Deliberately excludes the exception statuses (ON_HOLD, ESCALATED,
 * CANCELLED) and the pre-shipment ones (QUOTE_SENT) — those are real events and still
 * appear in the timeline, they just aren't steps on the happy path.
 */
export const TRACKING_MILESTONES: ShipmentStatus[] = [
  "SCHEDULED",
  "PICKED_UP",
  "INTRANSIT",
  "ON_HAND",
  "DELIVERED",
];

/** Statuses that end the journey — the progress bar stops advancing and renders as terminal. */
const TERMINAL_STATUSES: ShipmentStatus[] = ["DELIVERED", "CLOSED", "CANCELLED", "CANCELLED_RESET", "DUPLICATE"];

const PROCESSING = "Your shipment is being processed by our team.";
const BOOKING = "We're arranging space for your shipment with the airline.";

/**
 * Customer-facing labels for Zoho's internal workflow statuses (the tracking page and
 * customer portal). Statuses not listed show their normal label.
 */
const CUSTOMER_LABELS: Partial<Record<ShipmentStatus, string>> = {
  GENERATE_SHIPPER_REQUEST: "Processing",
  COORDINATING_WITH_SHIPPER: "Processing",
  GENERATE_PICKUP_REQUEST: "Processing",
  GENERATE_BOOKING_REQUEST: "Processing",
  IN_PROGRESS: "Processing",
  OTHER_COMMUNICATION: "Processing",
  COMMUNICATION_INITIATED: "Processing",
  REQUEST_SENT_TO_AIRLINE: "Booking in Progress",
  REBOOKING_REQUEST: "Booking in Progress",
  AIRLINE_ESCALATION: "Booking in Progress",
  BOOKING_COMPLETED: "Booked",
  BOOKING_DETAILS_SENT: "Booked",
  PICKUP_SCHEDULE_DETAIL_SENT: "Pickup Arranged",
  GENERATE_DROP_REQUEST: "At Warehouse",
  ON_HAND_DETAILS_SENT: "At Warehouse",
  CARGO_ON_HAND: "At Warehouse",
  DROP_DETAILS_SENT: "In Transit to Port",
  TRANSIT_TO_PORT: "In Transit to Port",
  AWB_DRAFT: "Delivered to Port",
  CARGO_DROP_COMPLETED: "Delivered to Port",
  POD_DETAILS_SENT: "Delivered to Port",
  PRE_ALERT_DRAFT: "Delivered to Port",
  PRE_ALERT_SENT: "Departed",
  CANCELLED_RESET: "Cancelled",
  DUPLICATE: "Cancelled",
};

/** Customer-facing one-liners. The enum label alone ("On Hand") doesn't tell a customer what happened. */
const STATUS_BLURBS: Record<ShipmentStatus, string> = {
  GENERATE_SHIPPER_REQUEST: PROCESSING,
  COORDINATING_WITH_SHIPPER: PROCESSING,
  GENERATE_PICKUP_REQUEST: PROCESSING,
  GENERATE_BOOKING_REQUEST: PROCESSING,
  IN_PROGRESS: PROCESSING,
  OTHER_COMMUNICATION: PROCESSING,
  COMMUNICATION_INITIATED: PROCESSING,
  REQUEST_SENT_TO_AIRLINE: BOOKING,
  REBOOKING_REQUEST: BOOKING,
  AIRLINE_ESCALATION: BOOKING,
  BOOKING_COMPLETED: "Your shipment is booked with the airline.",
  BOOKING_DETAILS_SENT: "Your shipment is booked with the airline.",
  PICKUP_ARRANGED: "A pickup has been arranged for your shipment.",
  PICKUP_SCHEDULE_DETAIL_SENT: "A pickup has been arranged for your shipment.",
  TRANSIT_TO_WAREHOUSE: "Your shipment is on its way to our warehouse.",
  CARGO_ON_HAND: "Your shipment has arrived at our warehouse.",
  ON_HAND_DETAILS_SENT: "Your shipment has arrived at our warehouse.",
  GENERATE_DROP_REQUEST: "Your shipment is at our warehouse and being prepared for the airport.",
  TRANSIT_TO_PORT: "Your shipment is on its way to the airport.",
  IN_TRANSIT_TO_PORT: "Your shipment is on its way to the airport.",
  DROP_DETAILS_SENT: "Your shipment is on its way to the airport.",
  AWB_DRAFT: "Your shipment has been delivered to the airport.",
  CARGO_DROP_COMPLETED: "Your shipment has been delivered to the airport.",
  POD_DETAILS_SENT: "Your shipment has been delivered to the airport.",
  PRE_ALERT_DRAFT: "Your shipment has been delivered to the airport.",
  PRE_ALERT_SENT: "Your shipment has departed and the destination has been notified.",
  CANCELLED_RESET: "This shipment was cancelled.",
  DUPLICATE: "This shipment was cancelled.",
  OPEN: "We've received your shipment request and are getting it set up.",
  QUOTE_SENT: "A quote has been sent and is awaiting approval.",
  SCHEDULED: "Your shipment is booked and scheduled for pickup.",
  PICKED_UP: "Your shipment has been picked up and is on its way into our network.",
  INTRANSIT: "Your shipment is moving between facilities.",
  ON_HAND: "Your shipment has arrived at the destination facility.",
  DELIVERED: "Your shipment was delivered.",
  ON_HOLD: "Your shipment is temporarily on hold. We'll update this page when it moves again.",
  ESCALATED: "This shipment needs attention and has been escalated to our team.",
  CANCELLED: "This shipment was cancelled.",
  CLOSED: "This shipment is complete and the file has been closed.",
};

export function statusLabel(status: ShipmentStatus): string {
  return CUSTOMER_LABELS[status] ?? SHIPMENT_STATUS_LABELS[status] ?? status;
}

export function statusBlurb(status: ShipmentStatus): string {
  return STATUS_BLURBS[status] ?? "";
}

export function isTerminalStatus(status: ShipmentStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/** True when the shipment ended in a way that shouldn't render as a green success state. */
export function isFailedStatus(status: ShipmentStatus): boolean {
  return status === "CANCELLED" || status === "CANCELLED_RESET" || status === "DUPLICATE";
}

interface RecordTrackingEventInput {
  shipmentId: string;
  fileNumber: string;
  status: ShipmentStatus;
  source?: TrackingEventSource;
  note?: string | null;
  location?: string | null;
  occurredAt?: Date;
}

/**
 * Appends a tracking event. Best-effort by design: the timeline is a presentation
 * concern, and failing to write a history row must never roll back or fail the shipment
 * write that actually matters — same philosophy as the Zoho push-back.
 */
export async function recordTrackingEvent(input: RecordTrackingEventInput): Promise<void> {
  try {
    await prisma.shipmentTrackingEvent.create({
      data: {
        shipmentId: input.shipmentId,
        fileNumber: input.fileNumber,
        status: input.status,
        source: input.source ?? "SYSTEM",
        note: input.note ?? null,
        location: input.location ?? null,
        occurredAt: input.occurredAt ?? new Date(),
      },
    });
  } catch (err) {
    console.error(`[tracking] failed to record ${input.status} event for ${input.fileNumber}:`, err);
  }
}

/**
 * Records a transition only when the status actually changed. Callers routinely PATCH a
 * shipment with its existing status (the list page's dropdown re-submits the current
 * value on any edit), and logging those would fill the timeline with duplicate rows.
 */
export async function recordStatusChange(
  shipmentId: string,
  fileNumber: string,
  previousStatus: ShipmentStatus | null,
  nextStatus: ShipmentStatus,
  source: TrackingEventSource,
  location?: string | null
): Promise<void> {
  if (previousStatus === nextStatus) return;
  await recordTrackingEvent({ shipmentId, fileNumber, status: nextStatus, source, location });
}
