import { countryFromAirport } from "@/lib/aes/portCodes";

const AIRPORT_CITY: Record<string, string> = {
  ATL: "ATLANTA", AUS: "AUSTIN", BNA: "NASHVILLE", BOS: "BOSTON", BWI: "BALTIMORE", CLE: "CLEVELAND", CLT: "CHARLOTTE",
  CMH: "COLUMBUS", CVG: "CINCINNATI", DCA: "WASHINGTON", DEN: "DENVER", DFW: "DALLAS", DTW: "DETROIT", EWR: "NEWARK",
  HNL: "HONOLULU", IAD: "WASHINGTON", IAH: "HOUSTON", IND: "INDIANAPOLIS", JFK: "NEW YORK", LAS: "LAS VEGAS",
  LAX: "LOS ANGELES", LGA: "NEW YORK", MCI: "KANSAS CITY", MCO: "ORLANDO", MDW: "CHICAGO", MEM: "MEMPHIS", MIA: "MIAMI",
  MSP: "MINNEAPOLIS", MSY: "NEW ORLEANS", OAK: "OAKLAND", OKC: "OKLAHOMA CITY", ONT: "ONTARIO", ORD: "CHICAGO",
  PDX: "PORTLAND", PHL: "PHILADELPHIA", PHX: "PHOENIX", PIT: "PITTSBURGH", RDU: "RALEIGH", SAN: "SAN DIEGO",
  SAT: "SAN ANTONIO", SDF: "LOUISVILLE", SEA: "SEATTLE", SFO: "SAN FRANCISCO", SJC: "SAN JOSE", SLC: "SALT LAKE CITY",
  SMF: "SACRAMENTO", STL: "ST LOUIS", TPA: "TAMPA", ANC: "ANCHORAGE",
  ADD: "ADDIS ABABA", AMD: "AHMEDABAD", AMM: "AMMAN", AMS: "AMSTERDAM", ARN: "STOCKHOLM", ATH: "ATHENS", AUH: "ABU DHABI",
  BAH: "BAHRAIN", BCN: "BARCELONA", BKK: "BANGKOK", BLR: "BANGALORE", BOG: "BOGOTA", BOM: "MUMBAI", BRU: "BRUSSELS",
  BUD: "BUDAPEST", CAI: "CAIRO", CAN: "GUANGZHOU", CCU: "KOLKATA", CDG: "PARIS", CGK: "JAKARTA", CMB: "COLOMBO",
  COK: "COCHIN", CPH: "COPENHAGEN", DAC: "DHAKA", DEL: "DELHI", DMM: "DAMMAM", DOH: "DOHA", DUB: "DUBLIN", DWC: "DUBAI",
  DXB: "DUBAI", EBL: "ERBIL", FCO: "ROME", FRA: "FRANKFURT", GDL: "GUADALAJARA", GRU: "SAO PAULO", GUM: "GUAM",
  HAN: "HANOI", HEL: "HELSINKI", HKG: "HONG KONG", HND: "TOKYO", HYD: "HYDERABAD", ICN: "SEOUL", IST: "ISTANBUL",
  ISB: "ISLAMABAD", JED: "JEDDAH", JNB: "JOHANNESBURG", KHI: "KARACHI", KIX: "OSAKA", KTM: "KATHMANDU",
  KUL: "KUALA LUMPUR", KWI: "KUWAIT", LGW: "LONDON", LHE: "LAHORE", LHR: "LONDON", LIM: "LIMA", LIS: "LISBON",
  LOS: "LAGOS", MAA: "CHENNAI", MAD: "MADRID", MAN: "MANCHESTER", MBA: "MOMBASA", MCT: "MUSCAT", MEL: "MELBOURNE",
  MEX: "MEXICO CITY", MNL: "MANILA", MTY: "MONTERREY", MUC: "MUNICH", MXP: "MILAN", NAP: "NAPLES", NBO: "NAIROBI",
  NRT: "TOKYO", OSL: "OSLO", OTP: "BUCHAREST", PEK: "BEIJING", PRG: "PRAGUE", PVG: "SHANGHAI", RUH: "RIYADH",
  SCL: "SANTIAGO", SGN: "HO CHI MINH CITY", SHJ: "SHARJAH", SIN: "SINGAPORE", SKT: "SIALKOT", SYD: "SYDNEY",
  SZX: "SHENZHEN", TLV: "TEL AVIV", TPE: "TAIPEI", VIE: "VIENNA", WAW: "WARSAW", YEG: "EDMONTON", YHZ: "HALIFAX",
  YOW: "OTTAWA", YUL: "MONTREAL", YVR: "VANCOUVER", YWG: "WINNIPEG", YYC: "CALGARY", YYZ: "TORONTO", ZNZ: "ZANZIBAR",
  ZRH: "ZURICH",
};

const COUNTRY_NAME: Record<string, string> = {
  AE: "UNITED ARAB EMIRATES", GB: "UNITED KINGDOM", HK: "HONG KONG", KR: "SOUTH KOREA", TW: "TAIWAN", US: "UNITED STATES",
  VN: "VIETNAM", CZ: "CZECH REPUBLIC",
};

const EXTRA_AIRPORT_COUNTRY: Record<string, string> = { ADD: "ET", ANC: "US", HNL: "US", ONT: "US", SMF: "US", OAK: "US", SJC: "US" };

export function airportCode(text: string | null | undefined): string {
  const t = (text ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(t) ? t : "";
}

export function airportCityName(text: string | null | undefined): string {
  const code = airportCode(text);
  return (code && AIRPORT_CITY[code]) || (text ?? "").trim();
}

export function countryName(iso: string): string {
  const code = iso.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "";
  if (COUNTRY_NAME[code]) return COUNTRY_NAME[code];
  try {
    return (new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? "").toUpperCase();
  } catch {
    return "";
  }
}

export function airportCountryName(text: string | null | undefined): string {
  const code = airportCode(text);
  if (!code) return "";
  const iso = EXTRA_AIRPORT_COUNTRY[code] ?? countryFromAirport(code)?.country ?? "";
  return iso ? countryName(iso) : "";
}
