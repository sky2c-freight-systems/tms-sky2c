const AIRLINES: Record<string, { iata: string; name: string }> = {
  "001": { iata: "AA", name: "American Airlines" },
  "006": { iata: "DL", name: "Delta Air Lines" },
  "014": { iata: "AC", name: "Air Canada" },
  "016": { iata: "UA", name: "United Airlines" },
  "020": { iata: "LH", name: "Lufthansa Cargo" },
  "023": { iata: "FX", name: "FedEx" },
  "027": { iata: "AS", name: "Alaska Airlines" },
  "045": { iata: "LA", name: "LATAM Cargo" },
  "047": { iata: "TP", name: "TAP Air Portugal" },
  "053": { iata: "EI", name: "Aer Lingus" },
  "057": { iata: "AF", name: "Air France" },
  "065": { iata: "SV", name: "Saudia" },
  "071": { iata: "ET", name: "Ethiopian Airlines" },
  "074": { iata: "KL", name: "KLM" },
  "075": { iata: "IB", name: "Iberia" },
  "077": { iata: "MS", name: "EgyptAir" },
  "079": { iata: "PR", name: "Philippine Airlines" },
  "080": { iata: "LO", name: "LOT Polish Airlines" },
  "081": { iata: "QF", name: "Qantas" },
  "086": { iata: "NZ", name: "Air New Zealand" },
  "098": { iata: "AI", name: "Air India" },
  "105": { iata: "AY", name: "Finnair" },
  "112": { iata: "CK", name: "China Cargo Airlines" },
  "114": { iata: "LY", name: "El Al" },
  "117": { iata: "SK", name: "SAS Scandinavian Airlines" },
  "125": { iata: "BA", name: "British Airways" },
  "126": { iata: "GA", name: "Garuda Indonesia" },
  "131": { iata: "JL", name: "Japan Airlines" },
  "139": { iata: "AM", name: "Aeromexico" },
  "147": { iata: "AT", name: "Royal Air Maroc" },
  "157": { iata: "QR", name: "Qatar Airways" },
  "160": { iata: "CX", name: "Cathay Pacific" },
  "172": { iata: "CV", name: "Cargolux" },
  "176": { iata: "EK", name: "Emirates" },
  "180": { iata: "KE", name: "Korean Air" },
  "205": { iata: "NH", name: "All Nippon Airways" },
  "214": { iata: "PK", name: "Pakistan International Airlines" },
  "217": { iata: "TG", name: "Thai Airways" },
  "232": { iata: "MH", name: "Malaysia Airlines" },
  "235": { iata: "TK", name: "Turkish Airlines" },
  "297": { iata: "CI", name: "China Airlines" },
  "369": { iata: "5Y", name: "Atlas Air" },
  "403": { iata: "PO", name: "Polar Air Cargo" },
  "406": { iata: "5X", name: "UPS Airlines" },
  "501": { iata: "7L", name: "Silk Way West Airlines" },
  "512": { iata: "RJ", name: "Royal Jordanian" },
  "603": { iata: "UL", name: "SriLankan Airlines" },
  "607": { iata: "EY", name: "Etihad Airways" },
  "618": { iata: "SQ", name: "Singapore Airlines" },
  "695": { iata: "BR", name: "EVA Air" },
  "724": { iata: "LX", name: "Swiss WorldCargo" },
  "738": { iata: "VN", name: "Vietnam Airlines" },
  "781": { iata: "MU", name: "China Eastern Airlines" },
  "784": { iata: "CZ", name: "China Southern Airlines" },
  "810": { iata: "M6", name: "Amerijet International" },
  "880": { iata: "HU", name: "Hainan Airlines" },
  "932": { iata: "VS", name: "Virgin Atlantic" },
  "933": { iata: "KZ", name: "Nippon Cargo Airlines" },
  "988": { iata: "OZ", name: "Asiana Airlines" },
  "994": { iata: "KJ", name: "AirZeta" },
  "999": { iata: "CA", name: "Air China" },
};

const NAME_ALIASES: Record<string, string> = {
  ANACARGOALLNIPPON: "205",
  CATHAYCARGO: "160",
  CHINACARGO: "112",
  EGYPT: "077",
  FEDEX: "023",
  KOREAN: "180",
  LATAM: "045",
  LUFTHANSA: "020",
  NIPPONCARGONCA: "933",
  SAUDIARABIAN: "065",
  SCANDINAVIANSAS: "117",
  SWISS: "724",
  UPS: "406",
  VIRGINATLANTIC: "932",
};

export interface AwbAirline {
  prefix: string;
  iata: string;
  name: string;
}

export type AirlineSource = "awb" | "tracking" | "carrier";

export interface ShipmentAirline extends AwbAirline {
  source: AirlineSource;
}

export function formatAwb(awb: string | null | undefined): string | null {
  const text = (awb ?? "").trim();
  if (!/^[\s\d.\-\u2013\u2014]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, "");
  return digits.length === 11 ? `${digits.slice(0, 3)}-${digits.slice(3)}` : null;
}

export function airlineFromAwb(awb: string | null | undefined): AwbAirline | null {
  const formatted = formatAwb(awb);
  if (!formatted) return null;
  const prefix = formatted.slice(0, 3);
  const airline = AIRLINES[prefix];
  return airline ? { prefix, ...airline } : null;
}

function nameKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/\b(AIRLINES?|AIRWAYS|AIR LINES|WORLDCARGO|LTD|INC|INTERNATIONAL|GROUP)\b/g, " ")
    .replace(/[^A-Z0-9]/g, "");
}

export function airlineFromCarrierName(name: string | null | undefined): AwbAirline | null {
  const key = nameKey(name ?? "");
  if (!key) return null;
  const prefix = NAME_ALIASES[key] ?? Object.keys(AIRLINES).find((p) => nameKey(AIRLINES[p].name) === key);
  return prefix ? { prefix, ...AIRLINES[prefix] } : null;
}

export function integratorFromTracking(tracking: string | null | undefined, carrierName: string | null | undefined): AwbAirline | null {
  const text = (tracking ?? "").replace(/[\s-]/g, "").toUpperCase();
  if (/^1Z[0-9A-Z]{16}$/.test(text)) return { prefix: "406", ...AIRLINES["406"] };
  if (/FEDEX/i.test(carrierName ?? "") && /^(\d{12}|\d{15})$/.test(text)) return { prefix: "023", ...AIRLINES["023"] };
  return null;
}

export function airlineForShipment(awb: string | null | undefined, carrierName: string | null | undefined): ShipmentAirline | null {
  const fromAwb = airlineFromAwb(awb);
  if (fromAwb) return { ...fromAwb, source: "awb" };
  const fromTracking = integratorFromTracking(awb, carrierName);
  if (fromTracking) return { ...fromTracking, source: "tracking" };
  const fromName = airlineFromCarrierName(carrierName);
  return fromName ? { ...fromName, source: "carrier" } : null;
}
