import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { processNonceReturn } from "@/lib/aes/returnRoute";

const NONCE = "U-XnsTfqyRD9HWyADIvx7g";
const cbpUrl = `https://0.0.0.0:3000/api/aes/return/status/101062983/${NONCE}?FID=943355318&SRN=101062983&STA=A&ITN=X20261124279549`;
const route = { outcome: "status", fileNumber: "101062983", nonce: NONCE };
const recordReturn = async () => ({ matched: true }) as never;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("processNonceReturn redirect", () => {
  it("goes back to the TMS address, not the server's bind address", async () => {
    vi.stubEnv("APP_BASE_URL", "");
    const request = new Request(cbpUrl, { headers: { host: "qa-tms.example.com", "x-forwarded-proto": "https" } });
    const { location } = await processNonceReturn(request, route, { recordReturn });
    expect(location.origin).toBe("https://qa-tms.example.com");
    expect(location.pathname).toBe("/shipments/101062983/aes");
    expect(location.searchParams.get("aes_return")).toBe("status");
    expect(location.searchParams.get("aes_n")).toBe(NONCE);
    expect(location.searchParams.get("cbp_STA")).toBe("A");
    expect(location.searchParams.get("cbp_ITN")).toBe("X20261124279549");
  });

  it("uses APP_BASE_URL when it is set", async () => {
    vi.stubEnv("APP_BASE_URL", "https://tms-qa.sky2c.example/");
    const request = new Request(cbpUrl, { headers: { host: "0.0.0.0:3000" } });
    const { location } = await processNonceReturn(request, route, { recordReturn });
    expect(location.href.startsWith("https://tms-qa.sky2c.example/shipments/101062983/aes?")).toBe(true);
  });

  it("prefers the forwarded host from a proxy", async () => {
    vi.stubEnv("APP_BASE_URL", "");
    const request = new Request(cbpUrl, {
      headers: { host: "0.0.0.0:3000", "x-forwarded-host": "qa-tms.example.com", "x-forwarded-proto": "https" },
    });
    const { location } = await processNonceReturn(request, route, { recordReturn });
    expect(location.origin).toBe("https://qa-tms.example.com");
  });

  it("sends a bad file number to the shipments list on the same address", async () => {
    vi.stubEnv("APP_BASE_URL", "https://tms-qa.sky2c.example");
    const request = new Request(cbpUrl);
    const { location } = await processNonceReturn(request, { ...route, fileNumber: "bad/../x" }, { recordReturn });
    expect(location.href).toBe("https://tms-qa.sky2c.example/shipments");
  });
});
