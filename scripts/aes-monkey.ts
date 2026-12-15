import { spawn } from "child_process";
import { createHash, X509Certificate } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join, resolve } from "path";
import { createInterface } from "readline/promises";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import {
  AIR_OPS_LAYOUTS,
  aesDirectErrors,
  buildReportHtml,
  cbpPageKind,
  filingEligibility,
  parseFileNumbers,
  isCbpProductionUrl,
  isCbpTestUrl,
  parseCounts,
  pickCandidates,
  REMEMBERED_RESULTS,
  returnFromUrl,
  toCsv,
  type FilingCheck,
  type ListedShipment,
  type MonkeyStatus,
  type RememberedFiling,
} from "@/lib/aesMonkey/logic";

interface Args {
  url: string;
  count: number;
  batch: number;
  status: string | null;
  files: string[] | null;
  submit: boolean;
  waitSeconds: number;
  browser: string;
  executablePath: string | null;
  profile: string;
  out: string;
  headless: boolean;
  layouts: string[] | null;
  onlyComplete: boolean;
  aceReady: boolean;
  demo: boolean;
  testFill: boolean;
  ask: boolean;
  resetDemo: boolean;
  forgetErrors: boolean;
}

interface Result {
  n: number;
  fileNumber: string;
  refNumber: string;
  shipper: string;
  route: string;
  dataComplete: string;
  counts: string;
  missingRequired: string;
  sentToAesDirect: string;
  submitClicked: string;
  status: MonkeyStatus;
  itn: string;
  sta: string;
  notes: string;
  screenshots: string;
}

class StopRun extends Error {}

const AESDIRECT_TEST_HOME = "https://trade-test.cbp.dhs.gov/ace/aes/aesdirect-ui/secured/home";

const DEMO_FILES = [
  "101062979",
  "101062980",
  "101062921",
  "101063517",
  "101063488",
  "101063544",
  "101063537",
  "101063470",
  "101063454",
  "101063372",
];

const USAGE = `Usage:
  npm run aes:monkey -- [--url <TMS address>] [options]
Without --files or --demo it files every shipment that has no AES filing status and no ITN in TMS yet
(top-level Air Ops shipments, any TMS status, newest first, never ones from the previous-system import),
one by one, 10 at a time, with a TMS sign-in between each 10, until none are left.
A filing that comes back with errors (stopped in AESDirect, rejected, no answer) is skipped in later runs
until its AES details in TMS change; this is remembered in the browser profile folder (--forget-errors to clear).
Options:
  --url <address>      TMS address (default https://localhost:3000, or AES_MONKEY_URL)
  --count <n>          stop after n shipments in total (default: all)
  --batch <n>          shipments per TMS sign-in (default 10)
  --status <STATUS>    only shipments in this TMS status (e.g. PRE_ALERT_SENT, OPEN, CARGO_ON_HAND)
  --files <a,b,...>    file these file numbers (no status or AES checks)
  --demo               file the next of the 10 demo shipments (${DEMO_FILES.join(", ")}), one per run
  --reset-demo         forget which demo shipments were already filed (demo mode)
  --forget-errors      forget earlier errors, so those shipments are tried again
  --ask                ask which shipments to file, then open the results page at the end
  --no-test-fill       send only what TMS has (by default, empty required items get test values; CBP test environment only)
  --no-submit          stop in AESDirect without clicking Submit Filing
  --wait <seconds>     how long to wait for CBP's answer per shipment (default 120)
  --browser <name>     msedge (default), chrome or chromium
  --profile <folder>   browser profile that keeps the TMS and ACE sign-ins (default ~/.tms-aes-monkey)
  --out <folder>       results folder (default ~/Desktop/aes-monkey/<time>)
  --any-layout         also pick shipments that are not Air Ops (Via Warehouse / Direct to Port)
  --only-complete      skip shipments with required AES items missing in TMS
  --headless           no visible window (only after both sign-ins are saved)`;

function parseArgs(argv: string[]): Args {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const args: Args = {
    url: process.env.AES_MONKEY_URL || "https://localhost:3000",
    count: Number.POSITIVE_INFINITY,
    batch: 10,
    status: null,
    files: null,
    submit: true,
    waitSeconds: 120,
    browser: "msedge",
    executablePath: process.env.AES_MONKEY_BROWSER_PATH ?? null,
    profile: join(homedir(), ".tms-aes-monkey"),
    out: join(process.env.AES_MONKEY_OUT_ROOT || join(homedir(), "Desktop", "aes-monkey"), stamp),
    headless: false,
    layouts: AIR_OPS_LAYOUTS,
    onlyComplete: false,
    aceReady: false,
    demo: false,
    testFill: true,
    ask: false,
    resetDemo: false,
    forgetErrors: false,
  };
  let countGiven = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (!v) throw new Error(`${a} needs a value\n${USAGE}`);
      return v;
    };
    if (a === "--url") args.url = next();
    else if (a === "--count") {
      args.count = Math.max(1, Math.round(Number(next())) || 10);
      countGiven = true;
    } else if (a === "--batch") args.batch = Math.max(1, Math.round(Number(next())) || 10);
    else if (a === "--status") {
      const v = next().toUpperCase();
      args.status = v === "ANY" || v === "ALL" ? null : v;
    }
    else if (a === "--files") args.files = next().split(",").map((f) => f.trim()).filter(Boolean);
    else if (a === "--no-submit") args.submit = false;
    else if (a === "--wait") args.waitSeconds = Math.max(30, Number(next()) || 120);
    else if (a === "--browser") args.browser = next();
    else if (a === "--profile") args.profile = resolve(next());
    else if (a === "--out") args.out = resolve(next());
    else if (a === "--any-layout") args.layouts = null;
    else if (a === "--only-complete") args.onlyComplete = true;
    else if (a === "--headless") args.headless = true;
    else if (a === "--ace-ready") args.aceReady = true;
    else if (a === "--demo") args.demo = true;
    else if (a === "--reset-demo") {
      args.resetDemo = true;
      args.demo = true;
    } else if (a === "--forget-errors") args.forgetErrors = true;
    else if (a === "--no-test-fill") args.testFill = false;
    else if (a === "--ask") args.ask = true;
    else throw new Error(`Unknown option ${a}\n${USAGE}`);
  }
  args.url = args.url.replace(/\/+$/, "");
  if (args.files) {
    args.demo = false;
    args.count = args.files.length;
  } else if (args.demo && !countGiven) args.count = 1;
  if (!/^https?:\/\//.test(args.url)) throw new Error(`--url is required (the TMS address, e.g. https://qa-tms...)\n${USAGE}`);
  return args;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ask(question: string): Promise<string | null> {
  if (!process.stdin.isTTY) return null;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim();
}

async function ensureTmsSignIn(page: Page, base: string, minutes = 10) {
  await page.goto(`${base}/shipments`, { waitUntil: "domcontentloaded" });
  if (!page.url().includes("/login")) return;
  console.log(`\nSign in to TMS in the monkey's browser window. The monkey waits (up to ${minutes} minutes) and never types your password.`);
  const deadline = Date.now() + minutes * 60 * 1000;
  while (Date.now() < deadline) {
    await sleep(2000);
    if (!page.url().includes("/login")) {
      console.log("TMS sign-in found.");
      return;
    }
  }
  throw new StopRun(`No TMS sign-in after ${minutes} minutes.`);
}

async function reLoginTms(page: Page, args: Args, done: number) {
  console.log(`\n${done} shipment(s) filed. Signing out of TMS: sign in again in the monkey's window to file the next ${args.batch}.`);
  await page.goto(`${args.url}/shipments`, { waitUntil: "domcontentloaded" }).catch(() => undefined);
  await page
    .evaluate(async () => {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    })
    .catch(() => undefined);
  await ensureTmsSignIn(page, args.url, 30);
}

async function tmsJson<T>(page: Page, path: string): Promise<{ status: number; body: T | null }> {
  return (await page.evaluate(async (p) => {
    const r = await fetch(p, { credentials: "same-origin", headers: { Accept: "application/json" } });
    let body: unknown = null;
    if (r.ok) body = await r.json().catch(() => null);
    return { status: r.status, body };
  }, path)) as { status: number; body: T | null };
}

async function checkFilings(page: Page, files: string[]): Promise<FilingCheck[]> {
  const out: FilingCheck[] = [];
  for (let i = 0; i < files.length; i += 25) {
    const part = files.slice(i, i + 25);
    const res = await tmsJson<{ items?: FilingCheck[] }>(page, `/api/aes/test-run?files=${encodeURIComponent(part.join(","))}`);
    if (res.status === 401) throw new StopRun("The TMS sign-in has expired. Run the monkey again and sign in.");
    if (res.status === 403) throw new StopRun("TMS AES is not set to the CBP test environment, so the monkey stopped.");
    if (res.status === 404) throw new StopRun("This TMS can't report AES statuses yet (the AES Tests update isn't published). Publish it, or file by number with --files.");
    if (!res.body) throw new StopRun(`TMS couldn't read the AES statuses (HTTP ${res.status}).`);
    for (const item of res.body.items ?? []) {
      out.push({ fileNumber: item.fileNumber, found: !!item.found, fieldsHash: item.fieldsHash ?? "", label: item.label ?? null, itn: item.itn ?? null });
    }
  }
  return out;
}

async function currentHash(page: Page, fileNumber: string): Promise<string | null> {
  try {
    const [item] = await checkFilings(page, [fileNumber]);
    return item?.found ? item.fieldsHash : null;
  } catch {
    return null;
  }
}

type Candidate = ListedShipment & { why?: string };

function fileSource(files: string[], status: string | null): () => Promise<Candidate | null> {
  const queue = files.map((fileNumber) => ({ fileNumber, status: status ?? "" }));
  return async () => queue.shift() ?? null;
}

function candidateSource(page: Page, args: Args, memory: Record<string, RememberedFiling>, skipped: Map<string, number>): () => Promise<Candidate | null> {
  const checked = new Set<string>();
  const buffer: Candidate[] = [];
  let pageNo = 1;
  let exhausted = false;
  return async () => {
    while (buffer.length === 0 && !exhausted) {
      const path = `/api/shipments?${args.status ? `status=${encodeURIComponent(args.status)}&` : ""}page=${pageNo}&pageSize=200`;
      const res = await tmsJson<{ items?: unknown[] }>(page, path);
      if (!res.body) throw new StopRun(`TMS shipment list failed (HTTP ${res.status}). Is the TMS sign-in still valid?`);
      const items = (res.body.items ?? []) as ListedShipment[];
      const fresh = pickCandidates(items, { status: args.status, layouts: args.layouts, exclude: checked });
      for (let i = 0; i < fresh.length; i += 25) {
        const part = fresh.slice(i, i + 25);
        const checks = await checkFilings(page, part.map((s) => s.fileNumber));
        for (const s of part) {
          checked.add(s.fileNumber);
          const c = checks.find((x) => x.fileNumber === s.fileNumber);
          const verdict = c ? filingEligibility(c, memory[s.fileNumber]) : { ok: false, reason: "Not found in TMS" };
          if (verdict.ok) buffer.push({ ...s, why: verdict.reason });
          else {
            const key = verdict.reason.replace(/\s*\(X\d+\)/, "");
            skipped.set(key, (skipped.get(key) ?? 0) + 1);
          }
        }
      }
      if (items.length < 200) exhausted = true;
      else pageNo++;
    }
    return buffer.shift() ?? null;
  };
}

function memoryFile(args: Args): string {
  return join(args.profile, "aes-filing-errors.json");
}

function readMemory(args: Args): Record<string, RememberedFiling> {
  try {
    const data = JSON.parse(readFileSync(memoryFile(args), "utf8")) as unknown;
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, RememberedFiling>) : {};
  } catch {
    return {};
  }
}

function writeMemory(args: Args, memory: Record<string, RememberedFiling>) {
  writeFileSync(memoryFile(args), JSON.stringify(memory, null, 2));
}

type Found = { page: Page; ret: NonNullable<ReturnType<typeof returnFromUrl>> };

function findReturn(ctx: BrowserContext, base: string, fileNumber: string, outcome?: "success" | "failure" | "status"): Found | null {
  for (const p of ctx.pages()) {
    const ret = returnFromUrl(p.url(), base, fileNumber);
    if (ret && (!outcome || ret.outcome === outcome)) return { page: p, ret };
  }
  return null;
}

async function checkStatusWithCbp(ctx: BrowserContext, page: Page, args: Args, fn: string, tries = 2): Promise<Found | null> {
  for (let attempt = 1; attempt <= tries; attempt++) {
    console.log(`  checking the status with CBP (${attempt}/${tries}) ...`);
    await sleep(attempt === 1 ? 10000 : 20000);
    try {
      await page.goto(`${args.url}/shipments/${encodeURIComponent(fn)}/aes`, { waitUntil: "domcontentloaded" });
      const button = page.getByRole("button", { name: /^Check status with CBP/ });
      await button.waitFor({ timeout: 30000 });
      if (await button.isDisabled()) return null;
      const popupPromise = ctx.waitForEvent("page", { timeout: 20000 }).catch(() => null);
      await button.click();
      const popup = await popupPromise;
      const deadline = Date.now() + 45000;
      let hit: Found | null = null;
      while (Date.now() < deadline) {
        hit = findReturn(ctx, args.url, fn, "status");
        if (hit) break;
        await sleep(1000);
      }
      if (hit?.ret.sta) return hit;
      if (popup && popup !== hit?.page) await popup.close().catch(() => undefined);
    } catch {
      continue;
    }
  }
  return null;
}

function localCertArgs(url: string): string[] {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !["localhost", "127.0.0.1"].includes(u.hostname)) return [];
    const pem = join(process.cwd(), "certificates", "localhost.pem");
    if (!existsSync(pem)) return [];
    const spki = new X509Certificate(readFileSync(pem)).publicKey.export({ type: "spki", format: "der" });
    return [`--ignore-certificate-errors-spki-list=${createHash("sha256").update(spki).digest("base64")}`];
  } catch {
    return [];
  }
}

function aceTab(ctx: BrowserContext): Page | undefined {
  return ctx.pages().find((p) => /ace-test\.cbp\.gov|ace\.cbp\.gov|\/secured\/home/.test(p.url()));
}

async function shot(page: Page, path: string, list: string[]) {
  try {
    await page.screenshot({ path, fullPage: false });
    list.push(path.split(/[\\/]/).pop() ?? path);
  } catch {
    return;
  }
}

async function visible(page: Page, name: RegExp): Promise<boolean> {
  try {
    const b = page.getByRole("button", { name }).first();
    return (await b.isVisible()) && (await b.isEnabled());
  } catch {
    return false;
  }
}

async function fileOne(ctx: BrowserContext, main: Page, args: Args, s: ListedShipment, n: number, attempt = 1): Promise<Result> {
  const fn = s.fileNumber;
  const shots: string[] = [];
  const result: Result = {
    n,
    fileNumber: fn,
    refNumber: s.refNumber ?? "",
    shipper: s.shipperName ?? s.accountName ?? "",
    route: [s.origin, s.destination].filter(Boolean).join(" → "),
    dataComplete: "",
    counts: "",
    missingRequired: "",
    sentToAesDirect: "no",
    submitClicked: "no",
    status: "Not sent",
    itn: "",
    sta: "",
    notes: "",
    screenshots: "",
  };
  const done = (status: MonkeyStatus, note = "") => {
    result.status = status;
    if (note) result.notes = result.notes ? `${result.notes}; ${note}` : note;
    result.screenshots = shots.join(" ");
    return result;
  };

  await main.goto(`${args.url}/shipments/${encodeURIComponent(fn)}`, { waitUntil: "domcontentloaded" });
  if (main.url().includes("/login")) {
    await ensureTmsSignIn(main, args.url);
    await main.goto(`${args.url}/shipments/${encodeURIComponent(fn)}`, { waitUntil: "domcontentloaded" });
  }
  const aesLink = main.getByRole("link", { name: "AES", exact: true });
  try {
    await aesLink.waitFor({ timeout: 60000 });
  } catch {
    return done("Not sent", "AES button not found on the shipment page");
  }
  await aesLink.click();
  await main.waitForURL((u) => u.pathname === `/shipments/${fn}/aes`, { timeout: 60000 });
  if (args.testFill) await main.goto(`${args.url}/shipments/${encodeURIComponent(fn)}/aes?testFill=1`, { waitUntil: "domcontentloaded" });
  const openButton = main.getByRole("button", { name: /^Open in AESDirect/ });
  await openButton.waitFor({ timeout: 90000 });
  if (args.testFill) {
    const testMode = (await main.getByTestId("aes-test-fill").count().catch(() => 0)) > 0;
    result.notes = testMode ? "Test values for empty required items" : "Test values not available (TMS not updated, or not the CBP test environment)";
  }

  const label = (await openButton.textContent()) ?? "";
  if (!label.includes("(test)") || (await main.getByText("LIVE: filings go to CBP").count()) > 0) {
    throw new StopRun("TMS AES is set to LIVE (production). The monkey only files to the CBP test environment, so it stopped.");
  }
  if (await openButton.isDisabled()) return done("Not sent", "AES filing is turned off or not set up in TMS");

  const current = ((await main.getByTestId("aes-status-label").textContent()) ?? "").trim();
  if (current === "Accepted") return done("Skipped", "Already accepted by CBP; not filed again");

  const chips = await main.locator("span").filter({ hasText: /^(Filled from TMS|Please confirm|Please check|Missing in TMS|Fill in AESDirect|Goods lines): \d+$/ }).allTextContents();
  const counts = parseCounts(chips);
  result.counts = Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ");
  await shot(main, join(args.out, `${fn}-1-tms-aes.png`), shots);


  const addRadio = main.getByLabel("Add (new)");
  if (!(await addRadio.isChecked({ timeout: 5000 }).catch(() => false))) {
    await addRadio.check({ timeout: 10000 }).catch(() => addRadio.click({ force: true, timeout: 5000 }).catch(() => undefined));
  }
  await openButton.click();
  const dialog = main.getByRole("dialog");
  await dialog.waitFor({ timeout: 15000 });
  const ready = (await dialog.getByText("None, ready to submit").count()) > 0;
  const missingBox = dialog.locator("div").filter({ has: main.getByText("Still missing (fill in AESDirect):", { exact: true }) }).last();
  const missingRequired = (await missingBox.count()) > 0 ? await missingBox.locator("li").allTextContents() : [];
  result.missingRequired = missingRequired.join("; ");
  result.dataComplete = ready ? "yes" : "no";
  if (args.onlyComplete && !ready) {
    await dialog.getByRole("button", { name: "Cancel" }).click();
    return done("Skipped", "Required AES items missing in TMS (--only-complete)");
  }

  const popupPromise = ctx.waitForEvent("page", { timeout: 30000 });
  await dialog.getByRole("button", { name: /Confirm & open AESDirect/ }).click();
  let popup: Page;
  try {
    popup = await popupPromise;
  } catch {
    const alert = (await dialog.getByRole("alert").textContent().catch(() => null)) ?? "no new tab opened";
    return done("Not sent", alert.trim());
  }
  popup.on("dialog", (d) => void d.accept().catch(() => undefined));
  await popup.waitForURL((u) => u.href !== "about:blank", { timeout: 60000 }).catch(() => undefined);
  const alert = await dialog.getByRole("alert").textContent({ timeout: 1000 }).catch(() => null);
  if (alert && popup.url() === "about:blank") {
    await popup.close().catch(() => undefined);
    return done("Not sent", alert.trim());
  }
  result.sentToAesDirect = "yes";
  await popup.waitForLoadState("domcontentloaded").catch(() => undefined);

  let deadline = Date.now() + args.waitSeconds * 1000;
  let submitted = false;
  let confirmed = false;
  let signInShown = false;
  let homeSince = 0;
  let portalSince = 0;
  let portalHops = 0;
  let lastHop = 0;
  let submittedAt = 0;
  let returnClicked = false;
  const openedAt = Date.now();
  let found: ReturnType<typeof findReturn> = null;
  while (Date.now() < deadline) {
    found = findReturn(ctx, args.url, fn);
    if (found) break;
    const where = popup.isClosed() ? "" : popup.url();
    if (where && isCbpProductionUrl(where)) {
      await popup.close().catch(() => undefined);
      throw new StopRun(`AESDirect opened on CBP production (${new URL(where).host}). The monkey stopped without submitting.`);
    }
    const onAesDirect = !!where && isCbpTestUrl(where);
    if (!submitted && args.submit && onAesDirect && (await visible(popup, /submit filing/i))) {
      await shot(popup, join(args.out, `${fn}-2-aesdirect.png`), shots);
      await popup.getByRole("button", { name: /submit filing/i }).first().click();
      submitted = true;
      submittedAt = Date.now();
      result.submitClicked = "yes";
      deadline = Date.now() + args.waitSeconds * 1000;
      console.log("  Submit Filing clicked; waiting for CBP's answer ...");
      continue;
    }
    if (submitted && submittedAt && onAesDirect && !returnClicked && Date.now() - submittedAt > 5000 && !(await visible(popup, /submit filing/i))) {
      const back = popup.getByRole("button", { name: /return|back to/i }).or(popup.getByRole("link", { name: /return|back to/i })).first();
      if (await back.isVisible().catch(() => false)) {
        await shot(popup, join(args.out, `${fn}-3-aesdirect-result.png`), shots);
        console.log("  AESDirect shows its result; going back to TMS ...");
        returnClicked = true;
        await back.click().catch(() => undefined);
        continue;
      }
    }
    if (submitted && submittedAt && Date.now() - submittedAt > 45000) break;
    if (submitted && onAesDirect && (await popup.getByText(/Field is required|is invalid|please correct/i).count().catch(() => 0)) > 0) {
      const steps = await popup.locator("a, li, button").filter({ hasText: /^\s*Step \d:/ }).allInnerTexts().catch(() => [] as string[]);
      const counts = [...new Set(steps.map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => /\d$/.test(t)))];
      const errors = aesDirectErrors(await popup.locator("body").innerText().catch(() => ""));
      await shot(popup, join(args.out, `${fn}-3-aesdirect-errors.png`), shots);
      const what = errors.length ? errors.join("; ") : counts.length ? counts.join(", ") : "errors on the filing";
      console.log(`  AESDirect did not send it to CBP: ${what}.`);
      console.log("  Left as a Draft in AESDirect; moving on to the next shipment.");
      await popup.close().catch(() => undefined);
      return done("Errors in AESDirect", `Not sent to CBP, left as a Draft in AESDirect: ${what}`);
    }
    if (submitted && !confirmed && (await visible(popup, /^(yes|ok|confirm|submit)$/i))) {
      await popup.getByRole("button", { name: /^(yes|ok|confirm|submit)$/i }).first().click();
      confirmed = true;
      continue;
    }
    if (!submitted && where && !onAesDirect && !popup.isClosed()) {
      if (!signInShown) {
        console.log("  ACE sign-in: sign in in the AESDirect tab that opened. The monkey carries on by itself after you sign in (no key to press).");
        console.log("  If nothing happens about 20 seconds after you sign in, click Accounts > Exporter > Submit AES Filing in that tab.");
        signInShown = true;
      }
      deadline = Math.max(deadline, Date.now() + 60000);
      homeSince = 0;
      const kind = cbpPageKind(where);
      const elsewhere = ctx.pages().some((p) => p !== popup && p !== main && !p.isClosed() && ["portal", "aesdirect"].includes(cbpPageKind(p.url())));
      const signedIn = kind === "portal" || (kind === "signin" && elsewhere);
      portalSince = signedIn ? portalSince || Date.now() : 0;
      if (signedIn && Date.now() - portalSince > 5000 && portalHops < 3 && Date.now() - lastHop > 20000) {
        console.log("  Signed in to ACE; opening AESDirect ...");
        portalHops++;
        lastHop = Date.now();
        await popup.goto(AESDIRECT_TEST_HOME, { waitUntil: "domcontentloaded" }).catch(() => undefined);
        continue;
      }
    }
    if (!submitted && args.submit && onAesDirect) {
      const home = (await popup.getByText("Shipment Manager").count().catch(() => 0)) > 0;
      homeSince = home ? homeSince || Date.now() : 0;
      const stuck = (homeSince && Date.now() - homeSince > 4000) || Date.now() - openedAt > 60000;
      if (stuck && attempt < 3) {
        console.log("  AESDirect is open (signed in) but not on this filing; sending the shipment again ...");
        await shot(popup, join(args.out, `${fn}-2-aesdirect-home-${attempt}.png`), shots);
        await popup.close().catch(() => undefined);
        return fileOne(ctx, main, args, s, n, attempt + 1);
      }
      if (stuck && process.stdin.isTTY) {
        await shot(popup, join(args.out, `${fn}-2-aesdirect-needs-you.png`), shots);
        const answer = await ask(`\n${fn}: AESDirect did not show the filing after ${attempt} tries.\n  Click Submit Filing yourself if the filing is open, then type d and Enter; or type s and Enter to skip.\n> `);
        if ((answer ?? "").toLowerCase() === "d") {
          submitted = true;
          result.submitClicked = "by you";
          deadline = Date.now() + args.waitSeconds * 1000;
          continue;
        }
        await popup.close().catch(() => undefined);
        return done("Skipped", "AESDirect did not show the filing");
      }
    }
    await sleep(1000);
  }

  if (!found && submitted) {
    if (!popup.isClosed()) await shot(popup, join(args.out, `${fn}-3-aesdirect-after-submit.png`), shots);
    console.log("  No answer back from AESDirect yet; asking CBP for the status ...");
    const checked = await checkStatusWithCbp(ctx, main, args, fn, 3);
    if (checked) {
      found = checked;
      result.notes = [result.notes, "Answer from Check status with CBP"].filter(Boolean).join("; ");
    }
  }

  if (!found) {
    if (!popup.isClosed()) await shot(popup, join(args.out, `${fn}-3-no-answer.png`), shots);
    await popup.close().catch(() => undefined);
    return done(submitted ? "No answer" : "Not submitted", submitted ? `No answer from CBP within ${args.waitSeconds} s; use Check status with CBP later` : "Submit Filing was not clicked in AESDirect");
  }

  await found.page.waitForLoadState("domcontentloaded").catch(() => undefined);
  await found.page.getByTestId("aes-status-label").waitFor({ timeout: 30000 }).catch(() => undefined);
  await shot(found.page, join(args.out, `${fn}-3-result.png`), shots);
  let verified = (await found.page.getByText("Saved in TMS").count().catch(() => 0)) > 0;
  if (found.ret.outcome === "success" && !found.ret.sta) {
    const checked = await checkStatusWithCbp(ctx, found.page, args, fn);
    if (checked) {
      found = checked;
      await found.page.waitForLoadState("domcontentloaded").catch(() => undefined);
      await found.page.getByTestId("aes-status-label").waitFor({ timeout: 30000 }).catch(() => undefined);
      await shot(found.page, join(args.out, `${fn}-4-cbp-status.png`), shots);
      verified = (await found.page.getByText("Saved in TMS").count().catch(() => 0)) > 0 || verified;
      result.notes = [result.notes, "Answer from Check status with CBP"].filter(Boolean).join("; ");
    }
  }
  result.itn = found.ret.itn ?? "";
  result.sta = found.ret.sta ?? "";
  for (const p of ctx.pages()) if (p !== main && p !== aceTab(ctx)) await p.close().catch(() => undefined);
  return done(found.ret.status, verified ? "Saved in TMS" : "CBP answer not matched to the TMS filing");
}

const HEADERS: (keyof Result)[] = [
  "n",
  "fileNumber",
  "refNumber",
  "shipper",
  "route",
  "dataComplete",
  "counts",
  "missingRequired",
  "sentToAesDirect",
  "submitClicked",
  "status",
  "itn",
  "sta",
  "notes",
  "screenshots",
];

function demoFile(args: Args): string {
  return join(args.profile, "demo-done.json");
}

function readDemoDone(args: Args): string[] {
  try {
    const list = JSON.parse(readFileSync(demoFile(args), "utf8")) as unknown;
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

function writeDemoDone(args: Args, list: string[]) {
  writeFileSync(demoFile(args), JSON.stringify([...new Set(list)], null, 2));
}

function writeResults(args: Args, results: Result[], stopped: string | null) {
  const finishedAt = new Date().toISOString();
  writeFileSync(join(args.out, "results.csv"), toCsv(HEADERS, results as unknown as Record<string, unknown>[]));
  writeFileSync(
    join(args.out, "results.json"),
    JSON.stringify({ tms: args.url, status: args.status ?? "any", count: Number.isFinite(args.count) ? args.count : "all", batch: args.batch, submit: args.submit, stopped, finishedAt, results }, null, 2)
  );
  writeFileSync(join(args.out, "results.html"), buildReportHtml({ tms: args.url, finishedAt, stopped, rows: results }));
}

async function askWhichShipments(args: Args) {
  if (!args.ask || !process.stdin.isTTY) return;
  console.log(`\nTMS: ${args.url}`);
  console.log("Which shipments should be filed in the CBP test environment?");
  console.log("  - Type the file numbers, separated by commas (for example 101062980, 101063517)");
  console.log(`  - Or just press Enter to file every shipment with no AES filing yet, ${args.batch} at a time (sign in to TMS again after each ${args.batch})`);
  const files = parseFileNumbers(await ask("> "));
  if (files.length) {
    args.files = files;
    args.count = files.length;
    args.demo = false;
    return;
  }
  const many = Number((await ask("How many shipments in total? (press Enter for all) > ")) || "0");
  args.files = null;
  args.demo = false;
  args.count = Number.isFinite(many) && many > 0 ? Math.round(many) : Number.POSITIVE_INFINITY;
}

async function askForMore(args: Args): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const files = parseFileNumbers(await ask("\nMore shipments? Type file numbers to file them now in the same window (no new sign-in), or press Enter to finish: "));
  if (files.length === 0) return false;
  args.files = files;
  args.count = files.length;
  args.demo = false;
  return true;
}

function keepSignIns(profile: string) {
  try {
    const dir = join(profile, "Default");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "Preferences");
    let prefs: Record<string, unknown> = {};
    try {
      prefs = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    } catch {
      prefs = {};
    }
    const session = (prefs.session && typeof prefs.session === "object" ? prefs.session : {}) as Record<string, unknown>;
    prefs.session = { ...session, restore_on_startup: 1 };
    writeFileSync(file, JSON.stringify(prefs));
  } catch {
    return;
  }
}

function openFile(path: string) {
  if (process.platform !== "win32") return;
  try {
    spawn("cmd", ["/c", "start", "", path], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch {
    return;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await askWhichShipments(args);
  mkdirSync(args.out, { recursive: true });
  mkdirSync(args.profile, { recursive: true });
  const scope = args.demo
    ? `demo, ${args.count} shipment(s)`
    : args.files
      ? `files ${args.files.join(", ")}`
      : `${Number.isFinite(args.count) ? `up to ${args.count}` : "all"} shipment(s) with no AES filing yet${args.status ? ` in status ${args.status}` : ""}`;
  console.log(`AES test monkey: ${args.url} · ${scope} · ${args.batch} per TMS sign-in · ${args.submit ? "clicks Submit Filing" : "stops before Submit Filing"}`);
  console.log(`Results: ${args.out}`);

  keepSignIns(args.profile);
  let ctx: BrowserContext;
  try {
    ctx = await chromium.launchPersistentContext(args.profile, {
      headless: args.headless,
      viewport: null,
      args: ["--start-maximized", ...localCertArgs(args.url)],
      ...(args.executablePath ? { executablePath: args.executablePath } : args.browser === "chromium" ? {} : { channel: args.browser }),
    });
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    if (/not found|executable doesn't exist|distribution/i.test(text)) console.error(`\n${args.browser === "msedge" ? "Microsoft Edge" : args.browser} wasn't found on this PC. Install it, then run the monkey again.`);
    else if (/user data dir|ProcessSingleton|already in use|lock/i.test(text)) console.error("\nThe AES test monkey is already open in another window. Close that window (or its Edge window), then try again.");
    else console.error(`\nThe browser didn't start: ${text.split("\n")[0]}`);
    process.exitCode = 1;
    return;
  }
  const results: Result[] = [];
  let stopped: string | null = null;
  try {
    const main = ctx.pages()[0] ?? (await ctx.newPage());
    for (const p of ctx.pages()) if (p !== main) await p.close().catch(() => undefined);
    await ensureTmsSignIn(main, args.url);
    if (args.demo) {
      const done = new Set(args.resetDemo ? [] : readDemoDone(args));
      if (args.resetDemo) writeDemoDone(args, []);
      args.files = DEMO_FILES.filter((f) => !done.has(f));
      if (args.files.length === 0) console.log("All demo shipments are done. Run with --reset-demo to start over.");
      else console.log(`Demo: next shipment(s) ${args.files.slice(0, args.count).join(", ")} (${done.size} of ${DEMO_FILES.length} already done)`);
    }
    const memory = args.forgetErrors ? {} : readMemory(args);
    if (args.forgetErrors) writeMemory(args, memory);
    let inBatch = 0;
    for (;;) {
      const skipped = new Map<string, number>();
      const next = args.files ? fileSource(args.files, args.status) : candidateSource(main, args, memory, skipped);
      let processed = 0;
      while (processed < args.count) {
        const s = await next();
        if (!s) break;
        if (inBatch >= args.batch) {
          await reLoginTms(main, args, results.filter((x) => x.status !== "Skipped").length);
          inBatch = 0;
        }
        const n = results.length + 1;
        console.log(`\n${s.fileNumber} ...${s.why ? ` (${s.why})` : ""}`);
        let r: Result;
        try {
          r = await fileOne(ctx, main, args, s, n);
        } catch (err) {
          if (err instanceof StopRun) throw err;
          r = {
            n,
            fileNumber: s.fileNumber,
            refNumber: s.refNumber ?? "",
            shipper: s.shipperName ?? "",
            route: "",
            dataComplete: "",
            counts: "",
            missingRequired: "",
            sentToAesDirect: "unknown",
            submitClicked: "unknown",
            status: "Not sent",
            itn: "",
            sta: "",
            notes: `Error: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`,
            screenshots: "",
          };
        }
        results.push(r);
        if (REMEMBERED_RESULTS.has(r.status)) {
          const hash = await currentHash(main, r.fileNumber);
          if (hash) {
            memory[r.fileNumber] = { hash, status: r.status, at: new Date().toISOString() };
            writeMemory(args, memory);
            r.notes = [r.notes, "Skipped in later runs until its AES details change"].filter(Boolean).join("; ");
          }
        } else if (r.status === "Accepted" && memory[r.fileNumber]) {
          delete memory[r.fileNumber];
          writeMemory(args, memory);
        }
        if (args.demo && ["Accepted", "Rejected", "See CBP status", "No answer", "No filing", "Errors in AESDirect"].includes(r.status)) writeDemoDone(args, [...readDemoDone(args), r.fileNumber]);
        if (args.demo && r.status === "Skipped" && r.notes.startsWith("Already accepted")) writeDemoDone(args, [...readDemoDone(args), r.fileNumber]);
        if (r.status !== "Skipped") {
          processed++;
          inBatch++;
        }
        console.log(`  → ${r.status}${r.itn ? ` · ITN ${r.itn}` : ""}${r.notes ? ` · ${r.notes}` : ""} (${processed}${Number.isFinite(args.count) ? `/${args.count}` : ""} done)`);
        writeResults(args, results, null);
      }
      if (!args.files) {
        if (processed === 0) console.log(`\nNo shipments without an AES filing${args.status ? ` in status ${args.status}` : ""} left to file.`);
        if (skipped.size) console.log(`Not picked: ${[...skipped.entries()].map(([k, v]) => `${k} ${v}`).join(" · ")}`);
      }
      if (!(await askForMore(args))) break;
    }
  } catch (err) {
    stopped = err instanceof Error ? err.message : String(err);
    console.error(`\nStopped: ${stopped}`);
  } finally {
    writeResults(args, results, stopped);
    await ctx.close().catch(() => undefined);
  }
  const tally = new Map<string, number>();
  for (const r of results) tally.set(r.status, (tally.get(r.status) ?? 0) + 1);
  console.log(`\nDone: ${[...tally.entries()].map(([k, v]) => `${k} ${v}`).join(" · ") || "nothing filed"}. Results: ${join(args.out, "results.html")}`);
  if (args.ask) openFile(join(args.out, "results.html"));
  if (stopped) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
