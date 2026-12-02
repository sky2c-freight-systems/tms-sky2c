import { describe, expect, it } from "vitest";
import { ShipmentStatus } from "@prisma/client";
import { mapShipmentStatusToZohoStatus, mapZohoStatusToShipmentStatus } from "./zohoStatusMap";
import { STATUSES_BY_LAYOUT } from "./zohoLayoutStatuses";

/** Status lists exactly as Zoho's layout API returned them on 2026-12-01. */
const ZOHO_LAYOUT_STATUSES: Record<string, string[]> = {
  "Via Warehouse": ["Open", "Generate Shipper Request", "Co-ordinating with Shipper", "Generate Pickup Request", "Generate Booking Request", "Pickup Arranged", "Transit to Warehouse", "Cargo On-Hand", "On Hold", "Generate Drop Request", "Transit to Port", "AWB Draft", "Cargo Drop Completed", "Pre-Alert Draft", "Pre-Alert Sent", "Escalated", "Closed", "Cancelled", "Duplicate"],
  "Direct to Port": ["Open", "Co-ordinating with Shipper", "Generate Shipper Request", "Generate Pickup Request", "Generate Booking Request", "Pickup Arranged", "In Transit to Port", "On Hold", "AWB Draft", "Cargo Drop Completed", "Pre-Alert Draft", "Pre-Alert Sent", "Escalated", "Closed", "Cancelled", "Duplicate"],
  "Dispatch to Warehouse": ["Open", "In Progress", "Pickup Schedule Detail Sent", "Cargo On-Hand", "On-hand Details Sent", "Closed", "Cancelled", "Duplicate", "Other Communication"],
  "Dispatch to Port": ["Open", "In Progress", "Pickup Schedule Detail Sent", "Cargo Drop Completed", "POD Details Sent", "Closed", "Cancelled/Reset", "Duplicate", "Other Communication"],
  "Warehouse to Port": ["Open", "Drop Details Sent", "Cargo Drop Completed", "POD Details Sent", "Closed", "Cancelled", "Duplicate", "Other Communication"],
  "Shipper Communication": ["Open", "Communication Initiated", "On Hold", "Closed", "Cancelled", "Duplicate", "Other Communication"],
  "US Air Booking": ["Open", "In Progress", "On Hold", "Request Sent to Airline", "Booking Completed", "Booking Details Sent", "Rebooking Request", "Closed", "Cancelled", "Duplicate", "Airline Escalation", "Other Communication"],
};

describe("Zoho status mapping", () => {
  it("knows every status of every Dispatch, Booking and Air Export layout", () => {
    for (const labels of Object.values(ZOHO_LAYOUT_STATUSES)) {
      for (const label of labels) expect(mapZohoStatusToShipmentStatus(label), label).not.toBeNull();
    }
  });

  it("each layout's dropdown list is Zoho's list, in Zoho's order", () => {
    for (const [layout, labels] of Object.entries(ZOHO_LAYOUT_STATUSES)) {
      expect(STATUSES_BY_LAYOUT[layout].map(mapShipmentStatusToZohoStatus), layout).toEqual(labels);
    }
  });

  it("round-trips every ShipmentStatus to a unique Zoho label", () => {
    const labels = Object.values(ShipmentStatus).map(mapShipmentStatusToZohoStatus);
    expect(new Set(labels.map((l) => l.toLowerCase())).size).toBe(labels.length);
    for (const s of Object.values(ShipmentStatus)) expect(mapZohoStatusToShipmentStatus(mapShipmentStatusToZohoStatus(s))).toBe(s);
  });

  it("keeps Cargo On-Hand separate from On Hand (which auto-invoices), and ignores unknown statuses", () => {
    expect(mapZohoStatusToShipmentStatus("Cargo On-Hand")).toBe("CARGO_ON_HAND");
    expect(mapZohoStatusToShipmentStatus("On Hand")).toBe("ON_HAND");
    expect(mapZohoStatusToShipmentStatus("  pre-alert SENT ")).toBe("PRE_ALERT_SENT");
    expect(mapZohoStatusToShipmentStatus("Something New")).toBeNull();
  });
});
