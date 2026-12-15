import { describe, expect, it } from "vitest";
import { airlineForShipment, airlineFromAwb, airlineFromCarrierName, integratorFromTracking } from "@/lib/aes/airlines";

describe("airlineFromAwb", () => {
  it("reads the airline from the AWB prefix", () => {
    expect(airlineFromAwb("176-12345675")).toEqual({ prefix: "176", iata: "EK", name: "Emirates" });
    expect(airlineFromAwb("098 1234 5675")?.iata).toBe("AI");
    expect(airlineFromAwb("16012345675")?.iata).toBe("CX");
  });

  it("returns null for unknown prefixes or other text", () => {
    expect(airlineFromAwb("555-12345675")).toBeNull();
    expect(airlineFromAwb("176-1234")).toBeNull();
    expect(airlineFromAwb("MAEU123456789")).toBeNull();
    expect(airlineFromAwb(null)).toBeNull();
  });

  it("knows the airlines seen on Sky2C air exports", () => {
    expect(airlineFromAwb("501-12345675")?.iata).toBe("7L");
    expect(airlineFromAwb("994-12345675")?.iata).toBe("KJ");
    expect(airlineFromAwb("214-12345675")?.iata).toBe("PK");
    expect(airlineFromAwb("724-12345675")?.iata).toBe("LX");
  });

  it("accepts the AWB styles used in Zoho", () => {
    expect(airlineFromAwb("932 \u2013 79283772")?.iata).toBe("VS");
    expect(airlineFromAwb("235-7940-3925")?.iata).toBe("TK");
    expect(airlineFromAwb(".098-31382271")?.iata).toBe("AI");
    expect(airlineFromAwb("235-79403925, 235-79403936")).toBeNull();
    expect(airlineFromAwb("X20261123135526")).toBeNull();
  });
});

describe("airline from the Zoho Carrier-Name", () => {
  it("matches the picklist names", () => {
    expect(airlineFromCarrierName("Silk Way West Airlines")?.iata).toBe("7L");
    expect(airlineFromCarrierName("Korean Air Lines")?.iata).toBe("KE");
    expect(airlineFromCarrierName("Virgin Atlantic Airways")?.iata).toBe("VS");
    expect(airlineFromCarrierName("China Cargo Airlines Ltd")?.iata).toBe("CK");
    expect(airlineFromCarrierName("China Airlines")?.iata).toBe("CI");
    expect(airlineFromCarrierName("Sky2c")).toBeNull();
    expect(airlineFromCarrierName("")).toBeNull();
  });
});

describe("FedEx and UPS tracking numbers", () => {
  it("reads the integrator from the tracking number", () => {
    expect(integratorFromTracking("880177249915", "Fedex")?.iata).toBe("FX");
    expect(integratorFromTracking("880177249915", "Turkish Airlines")).toBeNull();
    expect(integratorFromTracking("1ZG195720412860196", "UPS Airlines")?.iata).toBe("5X");
  });

  it("prefers the AWB, then the tracking number, then the Carrier-Name", () => {
    expect(airlineForShipment("235-79403925", "Fedex")).toMatchObject({ iata: "TK", source: "awb" });
    expect(airlineForShipment("880177249915", "Fedex")).toMatchObject({ iata: "FX", source: "tracking" });
    expect(airlineForShipment("100-1234", "Silk Way West Airlines")).toMatchObject({ iata: "7L", source: "carrier" });
    expect(airlineForShipment("xxxxxxxxxx", "Other")).toBeNull();
  });
});
