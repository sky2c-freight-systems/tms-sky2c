import { formatAesDate } from "@/lib/aes/codes";
import type { AesMappingResult } from "@/lib/aes/weblinkFields";

export interface TestValue {
  code: string;
  label: string;
  value: string;
}

export const TEST_SCHEDULE_B = "8413919520";

const PORTS: Record<"air" | "vessel" | "land", { poe: string; state: string }> = {
  air: { poe: "2720", state: "CA" },
  vessel: { poe: "2704", state: "CA" },
  land: { poe: "0901", state: "NY" },
};

const USPPI: Array<[string, string, string]> = [
  ["AD0_1", "Exporter name", "AES TEST EXPORTER INC"],
  ["AD0_2", "Exporter ID (EIN)", "123456789"],
  ["AD0_3", "Exporter ID type", "E"],
  ["AD0_4", "Exporter address line 1", "100 TEST STREET"],
  ["AD0_6", "Exporter city", "SAN LEANDRO"],
  ["AD0_7", "Exporter state", "CA"],
  ["AD0_8", "Exporter postal code", "94577"],
  ["AD0_9", "Exporter contact first name", "TEST"],
  ["AD0_11", "Exporter contact last name", "CONTACT"],
  ["AD0_12", "Exporter contact phone", "5105550100"],
];

export function testFillFields(mapping: AesMappingResult, today: Date = new Date()): { fields: Record<string, string>; filled: TestValue[] } {
  const fields: Record<string, string> = { ...mapping.fields };
  const filled: TestValue[] = [];
  const set = (code: string, label: string, value: string, force = false) => {
    if (!force && (fields[code] ?? "").trim()) return;
    fields[code] = value;
    filled.push({ code, label, value });
  };

  const mot = fields.MOT ?? "";
  const kind = mot.startsWith("4") ? "air" : mot.startsWith("1") ? "vessel" : "land";
  const port = PORTS[kind];

  set("POE", "Port of export", port.poe);
  set("ST", "U.S. state of origin", port.state);
  const startOfToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const eda = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(fields.EDA ?? "");
  const edaPast = !!eda && Date.UTC(2000 + Number(eda[3]), Number(eda[1]) - 1, Number(eda[2])) < startOfToday;
  set("EDA", edaPast ? "Export date (was in the past)" : "Export date", formatAesDate(new Date(startOfToday + 3 * 86400000)), edaPast);
  set("SCAC", kind === "air" ? "Carrier IATA code" : "Carrier SCAC code", kind === "air" ? "AA" : "TSTC");
  set("VN", "Conveyance / carrier name", kind === "air" ? "AMERICAN AIRLINES" : kind === "vessel" ? "TEST VESSEL" : "TEST CARRIER");
  set("COD", "Country of destination", (fields.AD1_12 ?? "").trim() || "CN");

  for (const [code, label, value] of USPPI) set(code, label, value);

  set("AD1_3", "Consignee name", "AES TEST CONSIGNEE CO LTD");
  set("AD1_8", "Consignee address line 1", "1 TEST ROAD");
  set("AD1_10", "Consignee city", "TEST CITY");
  set("AD1_12", "Consignee country", fields.COD);
  set("AD1_14", "Consignee type", "O");

  const lines = Math.max(1, mapping.lineCount);
  for (let x = 1; x <= lines; x++) {
    set(`isLine${x}`, `Line ${x}`, "Y");
    set(`IT${x}_12`, `Line ${x} description`, "PARTS OF PUMPS");
    set(`IT${x}_2`, `Line ${x} value (USD)`, "3000");
    set(`IT${x}_7`, `Line ${x} weight (kg)`, "100");
    set(`IT${x}_1`, `Line ${x} export information code`, "OS");
    set(`IT${x}_21`, `Line ${x} origin`, "D");
    set(`IT${x}_8`, `Line ${x} license type`, "C33");
    set(`EP${x}_1`, `Line ${x} EPA data`, "N");
    set(`AMS${x}_1`, `Line ${x} USDA AMS data`, "N");
    if (!(fields[`IT${x}_13`] ?? "").trim()) {
      set(`IT${x}_13`, `Line ${x} Schedule B`, TEST_SCHEDULE_B);
      set(`IT${x}_3`, `Line ${x} unit of measure`, "KG", true);
      set(`IT${x}_4`, `Line ${x} quantity (kg)`, fields[`IT${x}_7`], true);
    }
  }

  return { fields, filled };
}
