// Discover's library pages from the web host (tools/lib-copies.mjs writes them,
// js/discover-lib.js reads them): while they're the database's current
// library, the page reads them and not the database.
// No emulator needed (the database is stubbed in the page).
//   cd tests && npm ci && npm run unit
// Never deployed. CI: .github/workflows/smoke.yml
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { chromium } from "playwright";
import { policy, config, serveSite, launchOptions, openPage } from "./harness.mjs";
import { writeLibCopies } from "../tools/lib-copies.mjs";

const AT = 1796081970324;
const PAGES = {
  "discover/lib/meta": { at: AT, songsHash: "x" },
  "discover/lib/genres": { "nu-disco": { name: "Nu-disco", plays: 9 } },
  "discover/lib/genre/nu-disco": { top: [{ cid: "a1", a: "A", t: "T" }] },
  "discover/lib/genreYear/nu-disco_2014": { top: [{ cid: "a2" }] },
  "discover/lib/artist/cut-copy": { name: "Cut Copy" },
  "discover/lib/onThisDay/12-02": [{ cid: "d1" }],
  "discover/lib/songs/0": [["A", "T"]], // the song search's, not a page
  "discover/lib/dj/gone": null, // none: no file, the database answers
  "discover/lib/artist/bad..slug": { name: "x" } // not a path a browser asks for
};

// the deploy's build (the first test checks it), there before the page opens
const dir = mkdtempSync(join(tmpdir(), "ft-lib-"));
const out = join(dir, "music");
writeLibCopies(out, [AT, AT, AT], PAGES);
let server, browser, page;
const served = [];
let hostDown = false;

before(async () => {
  const site = await serveSite({ csp: policy(), configJs: config("demo-lib") });
  server = site.server;
  browser = await chromium.launch(launchOptions());
  page = await (await browser.newContext()).newPage();
  // the web host's music/lib/, as the deploy builds it (the first test)
  await page.route(/\/music\/lib\//, (route) => {
    const url = new URL(route.request().url());
    served.push(url.pathname.replace(/^.*\/music\/lib\//, "") + url.search);
    if (hostDown) return route.fulfill({ status: 503, body: "" });
    const file = join(out, "lib", url.pathname.replace(/^.*\/music\/lib\//, ""));
    return existsSync(file) ? route.fulfill({ contentType: "application/json", body: readFileSync(file, "utf8") }) : route.fulfill({ status: 404, body: "" });
  });
  await openPage(page, site.SITE);
  await page.waitForFunction(() => window.firetable && firetable.started, null, { timeout: 30000 });
  // the page's own read of the DJs' list, 2.5 s after it starts (js/discover.js), asks the host first: done before the tests count
  for (let i = 0; i < 80 && !served.includes("meta.json"); i++) await page.waitForTimeout(100);
});

after(async () => {
  await browser?.close();
  server?.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Read paths with a fresh reader, the database stubbed to hold `db` (its meta's "at" is `dbAt`). */
const readAll = (paths, dbAt) => page.evaluate(async ({ paths, dbAt }) => {
  const was = ftapi.db;
  const reads = [];
  const db = { "discover/lib/meta/at": dbAt, "discover/lib/dj/gone": null, "discover/lib/genre/nu-disco": { top: [{ cid: "from-db" }] }, "discover/lib/djs": { k: { name: "from-db" } } };
  ftapi.db = () => ({ ref: (p) => ({ once: () => { reads.push(p); return Promise.resolve({ val: () => (p in db ? db[p] : null) }); } }) });
  try {
    delete firetable.discoverLib;
    document.querySelectorAll('script[src*="discover-lib.js"]').forEach((s) => s.remove());
    await new Promise((ok) => { const s = document.createElement("script"); s.src = "js/discover-lib.js?fresh=" + Math.random(); s.onload = ok; document.head.appendChild(s); });
    const got = [];
    for (const p of paths) got.push(await firetable.discoverLib.read(p));
    return { got, reads, stats: firetable.discoverLib.stats, v: firetable.discoverLib.versionOf(dbAt) };
  } finally { ftapi.db = was; }
}, { paths, dbAt });

test("the page: the host's copies while they're the database's library, versioned so they're kept", async () => {
  served.length = 0;
  const r = await readAll(["genre/nu-disco", "onThisDay/12-02", "dj/gone"], AT);
  assert.equal(r.v, "000001a22ed3ec94");
  assert.deepEqual(r.got[0], PAGES["discover/lib/genre/nu-disco"], "from the host, not the database");
  assert.deepEqual(r.got[1], [{ cid: "d1" }]);
  assert.equal(r.got[2], null, "a page with no file: the database says there's none");
  assert.deepEqual(r.reads, ["discover/lib/meta/at", "discover/lib/dj/gone"], "the database: one number, and only the page the host lacks");
  assert.deepEqual(served, ["meta.json", "genre/nu-disco.json?v=000001a22ed3ec94", "onThisDay/12-02.json?v=000001a22ed3ec94", "dj/gone.json?v=000001a22ed3ec94"]);
  assert.deepEqual(r.stats, { host: 2, db: 1 });
});
