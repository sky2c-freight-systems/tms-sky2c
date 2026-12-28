export type TextField =
  | "name"
  | "street"
  | "addressLine2"
  | "city"
  | "state"
  | "zipCode"
  | "country"
  | "telephone"
  | "fax"
  | "emailAddress"
  | "contact"
  | "contactLastName"
  | "accountingEmailAddress"
  | "exporterIdNumber"
  | "scacCode";

export type FlagField =
  | "isNonUS"
  | "isShipper"
  | "isConsignee"
  | "isCarrier"
  | "isNotify"
  | "isCustomer"
  | "isVendor"
  | "isSoldTo"
  | "isShipTo"
  | "isActive";

export type ColumnKey = "clientId" | "descartesId" | TextField | FlagField;

export interface ColumnDef {
  key: ColumnKey;
  header: string;
  kind: "id" | "text" | "flag";
  width: number;
}

export const CLIENT_COLUMNS: ColumnDef[] = [
  { key: "clientId", header: "TMS Client ID", kind: "id", width: 14 },
  { key: "descartesId", header: "Descartes ID", kind: "id", width: 14 },
  { key: "name", header: "Name", kind: "text", width: 36 },
  { key: "street", header: "Street / Address Line 1", kind: "text", width: 32 },
  { key: "addressLine2", header: "Address Line 2", kind: "text", width: 24 },
  { key: "city", header: "City", kind: "text", width: 18 },
  { key: "state", header: "State", kind: "text", width: 10 },
  { key: "zipCode", header: "Zip Code", kind: "text", width: 11 },
  { key: "country", header: "Country", kind: "text", width: 16 },
  { key: "isNonUS", header: "Non-US (Y/N)", kind: "flag", width: 12 },
  { key: "telephone", header: "Telephone", kind: "text", width: 16 },
  { key: "fax", header: "Fax", kind: "text", width: 14 },
  { key: "emailAddress", header: "Email Address", kind: "text", width: 28 },
  { key: "contact", header: "Contact", kind: "text", width: 20 },
  { key: "isShipper", header: "Shipper (Y/N)", kind: "flag", width: 12 },
  { key: "isConsignee", header: "Consignee (Y/N)", kind: "flag", width: 14 },
  { key: "isCarrier", header: "Carrier (Y/N)", kind: "flag", width: 12 },
  { key: "isNotify", header: "Notify Party (Y/N)", kind: "flag", width: 16 },
  { key: "isCustomer", header: "Account (Customer) (Y/N)", kind: "flag", width: 22 },
  { key: "isVendor", header: "Vendor (Y/N)", kind: "flag", width: 12 },
  { key: "isActive", header: "Active (Y/N)", kind: "flag", width: 11 },
  { key: "contactLastName", header: "Contact Last Name", kind: "text", width: 18 },
  { key: "accountingEmailAddress", header: "Accounting Email Address", kind: "text", width: 28 },
  { key: "exporterIdNumber", header: "EIN / Exporter ID", kind: "text", width: 16 },
  { key: "scacCode", header: "SCAC Code", kind: "text", width: 10 },
  { key: "isSoldTo", header: "Sold To (Y/N)", kind: "flag", width: 12 },
  { key: "isShipTo", header: "Ship To (Y/N)", kind: "flag", width: 12 },
];

export const COLUMN_KEYS = new Set<string>(CLIENT_COLUMNS.map((c) => c.key));

export function isColumnKey(value: string): value is ColumnKey {
  return COLUMN_KEYS.has(value);
}

export const TEXT_FIELDS = CLIENT_COLUMNS.filter((c) => c.kind === "text").map((c) => c.key as TextField);
export const FLAG_FIELDS = CLIENT_COLUMNS.filter((c) => c.kind === "flag").map((c) => c.key as FlagField);

export const DESCARTES_PREFIX = "descartes:";

export function headerKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const HEADER_ALIASES: Record<string, ColumnKey> = {
  clientid: "clientId",
  tmsid: "clientId",
  descartes: "descartesId",
  street: "street",
  address: "street",
  addressline1: "street",
  streetaddress: "street",
  address2: "addressLine2",
  zip: "zipCode",
  zipcode: "zipCode",
  postalcode: "zipCode",
  phone: "telephone",
  email: "emailAddress",
  nonus: "isNonUS",
  shipper: "isShipper",
  consignee: "isConsignee",
  carrier: "isCarrier",
  notify: "isNotify",
  notifyparty: "isNotify",
  account: "isCustomer",
  customer: "isCustomer",
  accountcustomer: "isCustomer",
  vendor: "isVendor",
  active: "isActive",
  companyname: "name",
  clientname: "name",
  customername: "name",
  telephoneno: "telephone",
  phoneno: "telephone",
  mobile: "telephone",
  emailid: "emailAddress",
  contactperson: "contact",
  contactname: "contact",
  lastname: "contactLastName",
  contactlastname: "contactLastName",
  accountingemail: "accountingEmailAddress",
  billingemail: "accountingEmailAddress",
  ein: "exporterIdNumber",
  taxid: "exporterIdNumber",
  exporterid: "exporterIdNumber",
  scac: "scacCode",
  soldto: "isSoldTo",
  shipto: "isShipTo",
  postcode: "zipCode",
  pincode: "zipCode",
  province: "state",
};

export function columnForHeader(raw: string): ColumnKey | null {
  const key = headerKey(raw);
  if (!key) return null;
  for (const c of CLIENT_COLUMNS) {
    if (headerKey(c.header) === key) return c.key;
  }
  const noYn = key.replace(/yn$/, "");
  return HEADER_ALIASES[key] ?? HEADER_ALIASES[noYn] ?? null;
}

export type FlagValue = boolean | null | "invalid";

export function parseFlag(raw: unknown): FlagValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw === 1 ? true : raw === 0 ? false : "invalid";
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (["y", "yes", "true", "1", "x"].includes(s)) return true;
  if (["n", "no", "false", "0"].includes(s)) return false;
  return "invalid";
}

export function cellText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  if (typeof raw === "number") return Number.isInteger(raw) ? String(raw) : String(raw);
  return String(raw).replace(/\s+/g, " ").trim();
}

export function flagText(value: boolean): string {
  return value ? "Y" : "N";
}
