import { ITN_PATTERN, MOT_LABELS, toAesText, toCountryCode, toUsStateCode } from "@/lib/aes/codes";

export type FilingTabKey = "shipment" | "parties" | "commodities" | "transportation";
export type FieldInput = "text" | "select" | "yn" | "date";

export interface FilingFieldDef {
  code: string;
  tab: FilingTabKey;
  section: string;
  group: string;
  label: string;
  input: FieldInput;
  options?: Array<[string, string]>;
  maxLength?: number;
  required?: boolean;
  editable: boolean;
  help?: string;
  line?: number;
  showWhen?: "itar" | "vehicle" | "inbond";
}

export const FILING_TABS: Array<{ key: FilingTabKey; label: string }> = [
  { key: "shipment", label: "1. Shipment" },
  { key: "parties", label: "2. Parties" },
  { key: "commodities", label: "3. Commodities" },
  { key: "transportation", label: "4. Transportation" },
];

export const MAX_FILING_LINES = 99;
export const MAX_FILING_EQUIPMENT = 99;

const YN: Array<[string, string]> = [["Y", "Yes"], ["N", "No"]];
const MOT_OPTIONS: Array<[string, string]> = Object.entries(MOT_LABELS).map(([c, l]) => [c, `${c} ${l}`]);

type Check = (v: string) => string | null;
type Normalize = (raw: string) => string;

interface Rule {
  normalize: Normalize;
  check?: Check;
}

const upper: Normalize = (raw) => toAesText(raw).toUpperCase();
const text: Normalize = (raw) => toAesText(raw);
const compact: Normalize = (raw) => toAesText(raw).replace(/[.\s-]/g, "").toUpperCase();
const digits: Normalize = (raw) => toAesText(raw).replace(/\D/g, "");

const pattern = (re: RegExp, message: string): Check => (v) => (re.test(v) ? null : message);
const maxLen = (n: number): Check => (v) => (v.length <= n ? null : `Keep it to ${n} characters.`);
const oneOf = (options: Array<[string, string]>): Check => (v) => (options.some(([c]) => c === v) ? null : "Pick one of the options.");

function toAesDateText(raw: string): string {
  const v = toAesText(raw);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (iso) return `${iso[2]}/${iso[3]}/${iso[1].slice(2)}`;
  const full = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (full) return `${full[1].padStart(2, "0")}/${full[2].padStart(2, "0")}/${full[3].slice(2)}`;
  const short = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(v);
  if (short) return `${short[1].padStart(2, "0")}/${short[2].padStart(2, "0")}/${short[3]}`;
  return v;
}

const aesDate: Check = (v) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(v);
  if (!m) return "Use a date like 12/21/26.";
  const d = new Date(Date.UTC(2000 + Number(m[3]), Number(m[1]) - 1, Number(m[2])));
  return d.getUTCMonth() === Number(m[1]) - 1 && d.getUTCDate() === Number(m[2]) ? null : "That date doesn't exist.";
};

const emails: Check = (v) => {
  const list = v.split(",").map((e) => e.trim()).filter(Boolean);
  if (list.length === 0) return "Add at least one email address.";
  return list.every((e) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e)) ? null : "Use email addresses separated by commas.";
};

const usState: Check = (v) => (toUsStateCode(v) === v ? null : "Use a 2-letter US state code, such as CA.");
const country: Check = (v) => (/^[A-Z]{2}$/.test(v) && toCountryCode(v) === v ? null : "Use a 2-letter country code, such as CN.");

const RULES: Record<string, Rule> = {
  email: { normalize: (raw) => toAesText(raw).replace(/\s*,\s*/g, ","), check: (v) => maxLen(200)(v) ?? emails(v) },
  name: { normalize: text, check: maxLen(30) },
  person: { normalize: text, check: (v) => maxLen(30)(v) ?? pattern(/^[A-Za-z '.-]*$/, "Letters, spaces, apostrophes and dashes only.")(v) },
  address: { normalize: text, check: maxLen(32) },
  city: { normalize: text, check: maxLen(25) },
  province: { normalize: upper, check: maxLen(3) },
  postal: { normalize: upper, check: maxLen(10) },
  phone: { normalize: digits, check: (v) => (/^\d{1,15}$/.test(v) ? null : "Phone: digits only, up to 15.") },
  usState: { normalize: (raw) => toUsStateCode(raw) || upper(raw), check: usState },
  country: { normalize: (raw) => toCountryCode(raw) || upper(raw), check: country },
  yn: { normalize: upper, check: oneOf(YN) },
  date: { normalize: toAesDateText, check: aesDate },
};

interface Spec {
  code: string;
  section: string;
  group: string;
  label: string;
  rule: Rule;
  input?: FieldInput;
  options?: Array<[string, string]>;
  maxLength?: number;
  required?: boolean;
  editable?: boolean;
  help?: string;
  showWhen?: FilingFieldDef["showWhen"];
}

function choice(options: Array<[string, string]>): Rule {
  return { normalize: upper, check: oneOf(options) };
}

function rx(re: RegExp, message: string, normalize: Normalize = upper): Rule {
  return { normalize, check: pattern(re, message) };
}

const SHIPMENT: Spec[] = [
  { code: "EMAIL", section: "Filing", group: "System", label: "Email response address(es)", rule: RULES.email, maxLength: 200, help: "CBP sends its answer here. Separate several with commas." },
  { code: "SRN", section: "Filing", group: "Shipment", label: "Shipment Reference Number", rule: RULES.name, required: true, editable: false, help: "The file number. A Replace must reuse it." },
  { code: "FO", section: "Filing", group: "Shipment", label: "Filing option", rule: choice([["2", ""], ["4", ""]]), input: "select", options: [["2", "2 Predeparture"], ["4", "4 Postdeparture (needs CBP approval)"]], required: true },
  { code: "MOT", section: "Route", group: "Shipment", label: "Mode of transportation", rule: choice(MOT_OPTIONS), input: "select", options: MOT_OPTIONS, required: true, help: "How the goods leave the US." },
  { code: "POE", section: "Route", group: "Shipment", label: "U.S. port of export (Schedule D)", rule: rx(/^\d{4}$/, "Port of export is 4 digits, such as 2811.", digits), maxLength: 4, required: true },
  { code: "POU", section: "Route", group: "Shipment", label: "Port of unlading (Schedule K)", rule: rx(/^\d{4,5}$/, "Port of unlading is 4 or 5 digits.", digits), maxLength: 5, help: "Needed for vessel exports." },
  { code: "EDA", section: "Route", group: "Shipment", label: "Estimated date of export", rule: RULES.date, input: "date", required: true },
  { code: "ST", section: "Route", group: "Shipment", label: "U.S. state of origin", rule: RULES.usState, maxLength: 2, required: true },
  { code: "COD", section: "Route", group: "Shipment", label: "Country of ultimate destination", rule: RULES.country, maxLength: 2, required: true },
  { code: "IBT", section: "In-bond and zones", group: "Shipment", label: "In-bond type", rule: rx(/^\d{2}$/, "In-bond type is 2 digits (70 = not in bond).", digits), maxLength: 2, help: "70 = not in bond." },
  { code: "IBN", section: "In-bond and zones", group: "Shipment", label: "Import entry number", rule: rx(/^[A-Z0-9]{1,15}$/, "Letters and digits only, up to 15.", compact), maxLength: 15, help: "Only when the in-bond type isn't 70.", showWhen: "inbond" },
  { code: "FTZ", section: "In-bond and zones", group: "Shipment", label: "Foreign trade zone", rule: rx(/^[A-Z0-9]{1,7}$/, "Letters and digits only, up to 7.", compact), maxLength: 7 },
  { code: "ORIG_ITN", section: "In-bond and zones", group: "Shipment", label: "Original ITN", rule: rx(ITN_PATTERN, "An ITN is X followed by 14 digits.", compact), maxLength: 15, help: "Only when CBP asks for the original filing's ITN." },
  { code: "RT", section: "Questions", group: "Shipment", label: "Routed export transaction", rule: RULES.yn, input: "yn", required: true },
  { code: "RCC", section: "Questions", group: "Shipment", label: "Related companies", rule: RULES.yn, input: "yn", required: true, help: "Y when either party owns 10% or more of the other." },
  { code: "HAZ", section: "Questions", group: "Shipment", label: "Hazardous materials", rule: RULES.yn, input: "yn", required: true },
];

const TRANSPORT: Spec[] = [
  { code: "SCAC", section: "Carrier", group: "Shipment", label: "Carrier SCAC / IATA code", rule: rx(/^[A-Z0-9]{2,4}$/, "2 to 4 letters or digits."), maxLength: 4, required: true },
  { code: "VN", section: "Carrier", group: "Shipment", label: "Conveyance / carrier name", rule: { normalize: upper, check: maxLen(23) }, maxLength: 23, required: true, help: "Airline, trucker or vessel name." },
  { code: "BN", section: "Carrier", group: "Shipment", label: "Transportation reference number", rule: rx(/^[A-Z0-9-]{1,30}$/, "Letters, digits and dashes, up to 30.", (raw) => upper(raw).replace(/\s+/g, "")), maxLength: 30, help: "AWB, booking, BOL or PRO number." },
];

const PARTY_PREFIX = { usppi: "AD0", consignee: "AD1", agent: "AD3", intermediate: "AD4" } as const;

function partySpecs(prefix: string, section: string, group: string, editable: boolean, countryRule: Rule | null): Spec[] {
  const p = (n: number) => `${prefix}_${n}`;
  const list: Spec[] = [
    { code: p(3), section, group, label: "Company name", rule: RULES.name, maxLength: 30 },
    { code: p(5), section, group, label: "Contact name", rule: RULES.person, maxLength: 30 },
    { code: p(7), section, group, label: "Phone", rule: RULES.phone, maxLength: 15 },
    { code: p(8), section, group, label: "Address line 1", rule: RULES.address, maxLength: 32 },
    { code: p(9), section, group, label: "Address line 2", rule: RULES.address, maxLength: 32 },
    { code: p(10), section, group, label: "City", rule: RULES.city, maxLength: 25 },
    { code: p(11), section, group, label: "State / province", rule: RULES.province, maxLength: 3 },
  ];
  if (countryRule) list.push({ code: p(12), section, group, label: "Country", rule: countryRule, maxLength: 2 });
  list.push({ code: p(13), section, group, label: "Postal code", rule: RULES.postal, maxLength: 10 });
  return list.map((s) => ({ ...s, editable }));
}

const USPPI: Spec[] = [
  { code: "AD0_3", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "ID type", rule: choice([["E", ""], ["D", ""], ["T", ""]]), input: "select", options: [["E", "E EIN"], ["D", "D DUNS"], ["T", "T Foreign entity"]], required: true },
  { code: "AD0_2", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "ID number", rule: rx(/^[A-Z0-9]{9,11}$/, "9 to 11 letters or digits (EIN or DUNS).", compact), maxLength: 11, required: true },
  { code: "AD0_1", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "Company name", rule: RULES.name, maxLength: 30, required: true },
  { code: "AD0_9", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "Contact first name", rule: RULES.person, maxLength: 30, required: true },
  { code: "AD0_11", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "Contact last name", rule: RULES.person, maxLength: 30, required: true },
  { code: "AD0_12", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "Phone", rule: RULES.phone, maxLength: 15, required: true },
  { code: "AD0_4", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "Address line 1", rule: RULES.address, maxLength: 32, required: true },
  { code: "AD0_5", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "Address line 2", rule: RULES.address, maxLength: 32 },
  { code: "AD0_6", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "City", rule: RULES.city, maxLength: 25, required: true },
  { code: "AD0_7", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "State", rule: RULES.usState, maxLength: 2, required: true },
  { code: "AD0_8", section: "USPPI (exporter)", group: "USPPI (exporter)", label: "Postal code", rule: rx(/^(\d{5}|\d{9})$/, "US ZIP: 5 or 9 digits.", digits), maxLength: 9, required: true },
];

const CONSIGNEE: Spec[] = [
  { code: "AD1_14", section: "Ultimate consignee", group: "Ultimate consignee", label: "Consignee type", rule: choice([["D", ""], ["G", ""], ["R", ""], ["O", ""]]), input: "select", options: [["D", "D Direct consumer"], ["G", "G Government entity"], ["R", "R Reseller"], ["O", "O Other / unknown"]], required: true },
  { code: "AD1_6", section: "Ultimate consignee", group: "Ultimate consignee", label: "Sold en route", rule: RULES.yn, input: "yn" },
  ...partySpecs(PARTY_PREFIX.consignee, "Ultimate consignee", "Ultimate consignee", true, RULES.country).map((s) =>
    s.code === "AD1_3" || s.code === "AD1_8" || s.code === "AD1_10" || s.code === "AD1_12" ? { ...s, required: true } : s
  ),
];

const INTERMEDIATE: Spec[] = partySpecs(PARTY_PREFIX.intermediate, "Intermediate consignee (optional)", "Intermediate consignee", true, RULES.country);

const AGENT: Spec[] = [
  { code: "AD3_2", section: "Freight forwarder (Sky2C)", group: "Forwarding agent (Sky2C)", label: "ID type", rule: RULES.name, editable: false },
  { code: "AD3_4", section: "Freight forwarder (Sky2C)", group: "Forwarding agent (Sky2C)", label: "Filer ID (EIN)", rule: RULES.name, editable: false },
  ...partySpecs(PARTY_PREFIX.agent, "Freight forwarder (Sky2C)", "Forwarding agent (Sky2C)", false, RULES.country),
];

function lineSpecs(x: number): Spec[] {
  const g = `Line ${x}`;
  const s = `Goods line ${x}`;
  const n = (k: number) => `IT${x}_${k}`;
  return [
    { code: n(1), section: s, group: g, label: "Export information code", rule: rx(/^[A-Z0-9]{2}$/, "2 letters or digits, usually OS."), maxLength: 2, required: true, help: "OS = all other exports; HH = household goods." },
    { code: n(13), section: s, group: g, label: "Schedule B / HTS number", rule: rx(/^\d{10}$/, "Schedule B is 10 digits.", compact), maxLength: 13, required: true },
    { code: n(12), section: s, group: g, label: "Commodity description", rule: { normalize: upper, check: maxLen(45) }, maxLength: 45, required: true },
    { code: n(21), section: s, group: g, label: "Origin of goods", rule: choice([["D", ""], ["F", ""]]), input: "select", options: [["D", "D Domestic"], ["F", "F Foreign"]], required: true },
    { code: n(4), section: s, group: g, label: "First quantity", rule: rx(/^\d{1,10}$/, "Whole number.", digits), maxLength: 10 },
    { code: n(3), section: s, group: g, label: "First unit", rule: rx(/^[A-Z0-9]{1,3}$/, "Unit code, such as KG, NO or X."), maxLength: 3 },
    { code: n(6), section: s, group: g, label: "Second quantity", rule: rx(/^\d{1,10}$/, "Whole number.", digits), maxLength: 10 },
    { code: n(5), section: s, group: g, label: "Second unit", rule: rx(/^[A-Z0-9]{1,3}$/, "Unit code, such as KG or NO."), maxLength: 3 },
    { code: n(2), section: s, group: g, label: "Value of goods (USD)", rule: rx(/^\d{1,10}$/, "Whole US dollars.", digits), maxLength: 10, required: true },
    { code: n(7), section: s, group: g, label: "Shipping weight (kg)", rule: rx(/^\d{1,10}$/, "Whole kilograms.", digits), maxLength: 10, required: true },
    { code: n(8), section: s, group: g, label: "Licence type", rule: rx(/^[A-Z0-9]{3}$/, "3 letters or digits (C33 = no licence required)."), maxLength: 3, required: true, help: "C33 = no licence required." },
    { code: n(9), section: s, group: g, label: "Licence number / exemption", rule: rx(/^[A-Z0-9 ./-]{1,24}$/, "Letters, digits, spaces, dots, slashes and dashes, up to 24."), maxLength: 24 },
    { code: n(10), section: s, group: g, label: "Licence value (USD)", rule: rx(/^\d{1,10}$/, "Whole US dollars.", digits), maxLength: 10 },
    { code: n(20), section: s, group: g, label: "ECCN", rule: rx(/^([0-9][A-Z][0-9]{3}[A-Z0-9.]*|EAR99)$/, "Like 5A992 or EAR99.", compact), maxLength: 12 },
    { code: n(15), section: s, group: g, label: "Used vehicle", rule: RULES.yn, input: "yn" },
    { code: n(16), section: s, group: g, label: "Vehicle ID type", rule: choice([["V", ""], ["P", ""]]), input: "select", options: [["V", "V VIN"], ["P", "P Product ID"]], showWhen: "vehicle" },
    { code: n(17), section: s, group: g, label: "VIN / product ID", rule: rx(/^[A-Z0-9]{1,25}$/, "Letters and digits, up to 25.", compact), maxLength: 25, showWhen: "vehicle" },
    { code: n(18), section: s, group: g, label: "Vehicle title number", rule: rx(/^[A-Z0-9-]{1,20}$/, "Letters, digits and dashes, up to 20.", compact), maxLength: 20, showWhen: "vehicle" },
    { code: n(19), section: s, group: g, label: "Vehicle title state", rule: RULES.usState, maxLength: 2, showWhen: "vehicle" },
    { code: `EP${x}_1`, section: s, group: g, label: "EPA data required", rule: RULES.yn, input: "yn" },
    { code: `AMS${x}_1`, section: s, group: g, label: "USDA AMS data required", rule: RULES.yn, input: "yn" },
    { code: `ODTC${x}_1`, section: s, group: g, label: "ITAR exemption number", rule: { normalize: upper, check: maxLen(20) }, maxLength: 20, showWhen: "itar" },
    { code: `ODTC${x}_2`, section: s, group: g, label: "DDTC registration number", rule: { normalize: upper, check: maxLen(20) }, maxLength: 20, showWhen: "itar" },
    { code: `ODTC${x}_3`, section: s, group: g, label: "Significant military equipment", rule: RULES.yn, input: "yn", showWhen: "itar" },
    { code: `ODTC${x}_4`, section: s, group: g, label: "Eligible party certification", rule: RULES.yn, input: "yn", showWhen: "itar" },
    { code: `ODTC${x}_5`, section: s, group: g, label: "USML category", rule: { normalize: upper, check: maxLen(10) }, maxLength: 10, showWhen: "itar" },
    { code: `ODTC${x}_6`, section: s, group: g, label: "DDTC unit of measure", rule: { normalize: upper, check: maxLen(5) }, maxLength: 5, showWhen: "itar" },
    { code: `ODTC${x}_7`, section: s, group: g, label: "DDTC quantity", rule: rx(/^\d{1,10}$/, "Whole number.", digits), maxLength: 10, showWhen: "itar" },
  ];
}

function equipmentSpecs(x: number): Spec[] {
  return [
    { code: `EQ${x}`, section: "Containers", group: "Equipment", label: `Container ${x}`, rule: rx(/^[A-Z0-9]{1,20}$/, "Letters and digits, up to 20.", compact), maxLength: 20 },
    { code: `SN${x}`, section: "Containers", group: "Equipment", label: `Seal ${x}`, rule: rx(/^[A-Z0-9-]{1,20}$/, "Letters, digits and dashes, up to 20.", compact), maxLength: 20 },
  ];
}

function toDef(spec: Spec, tab: FilingTabKey, line?: number): FilingFieldDef & { rule: Rule } {
  return {
    code: spec.code,
    tab,
    section: spec.section,
    group: spec.group,
    label: spec.label,
    input: spec.input ?? "text",
    options: spec.options,
    maxLength: spec.maxLength,
    required: spec.required,
    editable: spec.editable ?? true,
    help: spec.help,
    line,
    showWhen: spec.showWhen,
    rule: spec.rule,
  };
}

type InternalDef = FilingFieldDef & { rule: Rule };

const HEADER: InternalDef[] = [
  ...SHIPMENT.map((s) => toDef(s, "shipment")),
  ...USPPI.map((s) => toDef(s, "parties")),
  ...CONSIGNEE.map((s) => toDef(s, "parties")),
  ...INTERMEDIATE.map((s) => toDef(s, "parties")),
  ...AGENT.map((s) => toDef(s, "parties")),
  ...TRANSPORT.map((s) => toDef(s, "transportation")),
];
const HEADER_BY_CODE = new Map(HEADER.map((d) => [d.code, d]));

function lineDef(code: string): InternalDef | null {
  const m = /^(?:IT|EP|AMS|ODTC)(\d{1,2})_\d{1,2}$/.exec(code);
  if (!m) return null;
  const x = Number(m[1]);
  if (x < 1 || x > MAX_FILING_LINES) return null;
  const spec = lineSpecs(x).find((s) => s.code === code);
  return spec ? toDef(spec, "commodities", x) : null;
}

function equipmentDef(code: string): InternalDef | null {
  const m = /^(?:EQ|SN)(\d{1,2})$/.exec(code);
  if (!m) return null;
  const x = Number(m[1]);
  if (x < 1 || x > MAX_FILING_EQUIPMENT) return null;
  const spec = equipmentSpecs(x).find((s) => s.code === code);
  return spec ? toDef(spec, "transportation") : null;
}

function internal(code: string): InternalDef | null {
  return HEADER_BY_CODE.get(code) ?? lineDef(code) ?? equipmentDef(code);
}

function publicDef(d: InternalDef): FilingFieldDef {
  const { rule, ...rest } = d;
  void rule;
  return rest;
}

export function fieldDef(code: string): FilingFieldDef | null {
  const d = internal(code);
  return d ? publicDef(d) : null;
}

export function equipmentIndex(code: string): number | null {
  const m = /^(?:EQ|SN)(\d{1,2})$/.exec(code);
  return m ? Number(m[1]) : null;
}

export function filingFields(lineCount: number, equipmentCount: number): FilingFieldDef[] {
  const out: FilingFieldDef[] = HEADER.map(publicDef);
  for (let x = 1; x <= Math.min(lineCount, MAX_FILING_LINES); x++) out.push(...lineSpecs(x).map((s) => publicDef(toDef(s, "commodities", x))));
  for (let x = 1; x <= Math.min(equipmentCount, MAX_FILING_EQUIPMENT); x++) out.push(...equipmentSpecs(x).map((s) => publicDef(toDef(s, "transportation"))));
  return out;
}

export function fieldAllowed(code: string, lineCount: number, equipmentCount: number): boolean {
  const d = internal(code);
  if (!d || !d.editable) return false;
  if (d.line !== undefined) return d.line <= lineCount;
  const eq = equipmentIndex(code);
  if (eq !== null) return eq <= equipmentCount;
  return true;
}

export function normalizeFieldValue(code: string, raw: unknown): { value: string; error: string | null } {
  const d = internal(code);
  if (!d) return { value: "", error: "Unknown field." };
  if (typeof raw !== "string") return { value: "", error: "Expected text." };
  if (raw.length > 500) return { value: "", error: "Too long." };
  const value = d.rule.normalize(raw);
  if (!value) return { value: "", error: null };
  const error = d.rule.check ? d.rule.check(value) : null;
  return { value, error };
}
