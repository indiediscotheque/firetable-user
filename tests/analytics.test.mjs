// Google Analytics (js/analytics.js), where it touches people's privacy: a
// one-time ?token= in the address never leaves the page, and a browser that
// asks not to be tracked (Global Privacy Control) loads nothing, and in Europe
// nothing loads before the visitor says yes. As on the live site, under the real Content-Security-Policy from .htaccess. Google's
// hosts are stand-ins here, so no visit is ever counted. No emulator needed.
//   cd tests && npm ci && npm run unit
// Never deployed. CI: .github/workflows/smoke.yml
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import { join } from "path";
import { chromium } from "playwright";
import { ROOT, policy, config, serveSite, launchOptions } from "./harness.mjs";

const TAG = /<script async src="(?:\.\.\/)?js\/analytics\.js\?v=[^"]*" data-id="([^"]+)"(?: data-ask="[^"]*")?><\/script>/g;
// a name that isn't this computer's own, as the live site's isn't (harness.mjs maps it here)
const LIVE = "live.test";
// where Google's tag reports: its two collectors, their regional copies, and Google signals'
const COLLECTORS = ["https://www.google-analytics.com", "https://region1.google-analytics.com", "https://analytics.google.com",
  "https://region1.analytics.google.com", "https://stats.g.doubleclick.net"];
// Google's script, stood in for: it says it ran, and reports to each collector
const STUB = `window.__tag = { loads: (window.__tag ? window.__tag.loads : 0) + 1, sent: [] };
${JSON.stringify(COLLECTORS)}.forEach(function (to) {
  fetch(to + "/g/collect?v=2", { method: "POST", mode: "no-cors" }).then(function () { window.__tag.sent.push(to); }, function () {});
});`;
const GOOGLE = (url) => /(^|\.)(googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net)$/.test(url.hostname);

let browser, server, port;
const ids = () => [...readFileSync(join(ROOT, "index.html"), "utf8").matchAll(TAG)][0][1].split(" ");

before(async () => {
  const site = await serveSite({ csp: policy(), configJs: config("demo-analytics") });
  server = site.server;
  port = new URL(site.SITE).port;
  browser = await chromium.launch(launchOptions({ hosts: [LIVE] }));
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** Open `path` on `host`; resolves the page, what it asked Google for, and what the policy blocked. */
async function visit(host, path, { gpc = false, zone = "America/New_York" } = {}) {
  const context = await browser.newContext({ timezoneId: zone });
  const asked = [], blocked = [];
  await context.route(GOOGLE, (route) => {
    const url = new URL(route.request().url());
    asked.push(url.origin + url.pathname + url.search);
    if (url.hostname === "www.googletagmanager.com") return route.fulfill({ status: 200, contentType: "text/javascript", body: STUB });
    return route.fulfill({ status: 204, body: "" });
  });
  await context.exposeFunction("__blocked", (v) => blocked.push(v));
  await context.addInitScript((off) => {
    document.addEventListener("securitypolicyviolation", (e) => window.__blocked(e.violatedDirective + " blocked " + e.blockedURI));
    if (off) Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { configurable: true, get: () => true });
  }, gpc);
  const page = await context.newPage();
  await page.goto("http://" + host + ":" + port + "/" + path, { waitUntil: "load" });
  return { page, asked, blocked, close: () => context.close() };
}
/** What js/analytics.js queued for Google's script: [["js", …], ["config", id, options], …] */
const queued = (page) => page.evaluate(() => (window.dataLayer || []).map((entry) => JSON.parse(JSON.stringify(Array.from(entry)))));

test("a one-time ?token= never leaves: the page is reported with only its campaign parameters", async () => {
  const v = await visit(LIVE, "about/?token=secret&utm_source=newsletter&ref=x&gclid=abc");
  await v.page.waitForFunction(() => window.__tag, null, { timeout: 10000 });
  const clean = "http://" + LIVE + ":" + port + "/about/?utm_source=newsletter&gclid=abc";
  assert.deepEqual((await queued(v.page)).slice(1), ids().map((id) => ["config", id, { page_location: clean }]));
  assert.ok(!v.asked.some((u) => u.includes("secret")));
  await v.close();
});

test("a browser sending Global Privacy Control loads nothing", async () => {
  const v = await visit(LIVE, "about/", { gpc: true });
  await v.page.waitForTimeout(300);
  assert.deepEqual(v.asked, []);
  assert.equal(await v.page.evaluate(() => typeof window.gtag), "undefined");
  await v.close();
});

test("in Europe nothing of Google's loads before a yes, and a no is kept", async () => {
  for (const zone of ["Europe/Paris", "Atlantic/Canary", "UTC"]) {
    const v = await visit(LIVE, "about/", { zone });
    await v.page.locator("#ft-consent").waitFor();
    await v.page.waitForTimeout(200);
    await v.page.evaluate(() => window.ftAnalytics.event("sign_up", { method: "password" })); // an account made before the answer
    assert.deepEqual([v.asked, await queued(v.page)], [[], []], zone + ": nothing before an answer");
    await v.page.locator('#ft-consent [data-count="no"]').click();
    await v.page.reload({ waitUntil: "load" });
    await v.page.waitForTimeout(300);
    assert.deepEqual([v.asked, await v.page.locator("#ft-consent").count()], [[], 0], zone + ": no means no, and it isn't asked again");
    await v.close();
  }
  const yes = await visit(LIVE, "privacy/", { zone: "Europe/Berlin" });
  await yes.page.locator('#ft-consent [data-count="yes"]').click();
  await yes.page.waitForFunction(() => window.__tag, null, { timeout: 10000 });
  await yes.page.reload({ waitUntil: "load" });
  await yes.page.waitForFunction(() => window.__tag, null, { timeout: 10000 });
  // turned off again (Settings › Privacy): Google's own switch, and nothing loads next time
  yes.asked.length = 0;
  assert.ok(await yes.page.evaluate((all) => { window.ftAnalytics.set(false); return all.every((id) => window["ga-disable-" + id] === true); }, ids()));
  await yes.page.reload({ waitUntil: "load" });
  await yes.page.waitForTimeout(300);
  assert.deepEqual(yes.asked, []);
  assert.deepEqual(yes.blocked, [], "and the security policy has nothing against the question");
  await yes.close();
});
