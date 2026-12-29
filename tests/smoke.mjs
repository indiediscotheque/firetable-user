// Browser smoke test: the site as people get it. Serves it locally under the
// real Content-Security-Policy from .htaccess, points it at a local database
// emulator, and loads it in Chromium. Fails on any page error or anything the
// policy blocks, in the pages a deploy must never break:
//   - Live as a visitor: the song from the database, YouTube's and
//     SoundCloud's players, the sign-in form
//   - the service worker: registered, and the site still loads through it
//   - Discover as a visitor: Home, and a song played from it
//   - the library's plain pages, built as the deploy builds them, and a
//     build that can't finish says so (the deploy then uploads nothing)
//   - an older iPad (no popover in the browser), and the stage other sites embed
//   - a phone: a tap on Listen live reaches it (there that tap is the only
//     way to hear the room)
// What a member does (signing in, chat, playlists, the decks, cards) is
// rules.mjs: real accounts, under the hostbot's real database rules.
// Only what the room can't do without is here (CLAUDE.md, "Tests"): a
// feature's details don't get a check.
// CI runs it on the site as the deploy serves it (stylesheets flattened,
// everything minified). Run (needs Java 21 for the emulator):
//   cd tests && npm ci && npm run smoke
// Never deployed. CI: .github/workflows/smoke.yml
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from "fs";
import { execFile } from "child_process";
import { tmpdir } from "os";
import { join } from "path";
import { chromium } from "playwright";
import { ROOT, DB, policy, config, putAs, serveSite, launchOptions, openPage, stubAvatars } from "./harness.mjs";
import { youtubeSong as seedSong, room, discover, library } from "./seed.mjs";

const NS = "demo-smoke";
const put = putAs(NS);
const CSP = policy();
const CONFIG = config(NS);
const { server, SITE } = await serveSite({ csp: CSP, configJs: CONFIG });

// the room as the bot leaves it (seed.mjs): a YouTube song playing, two DJs, a theme
const now = Date.now();
const youtubeSong = seedSong(now);
await put("/", { ...room(now, youtubeSong), discover: { ...discover(now), lib: library(now) } });

let failures = 0;
const check = (ok, msg) => { console.log((ok ? "  PASS " : "  FAIL ") + msg); if (!ok) failures++; };

const browser = await chromium.launch(launchOptions());
const pageErrors = [], violations = [], listenerErrors = [], requested = [];
// the YouTube and SoundCloud players' own scripts sometimes throw when a song
// is cut short (an aborted fetch): not errors of the site's
const theirs = (e) => /^\s*at /m.test(e.stack || "") && (e.stack || "").split("\n").filter((l) => /^\s*at /.test(l)).every((l) => /sndcdn\.com|soundcloud\.com|youtube\.com|ytimg\.com/.test(l));

/**
 * A page that reports its errors, what the policy blocks and any event listener that threw
 * (firetable.js's EventEmitter catches and logs those), each named for the page (`what`).
 */
async function watched(context, what) {
  const page = await context.newPage();
  page.on("pageerror", (e) => { if (!theirs(e)) pageErrors.push(what + ": " + e.message); });
  page.on("console", (m) => { if (m.type() === "error" && /listener failed/.test(m.text())) listenerErrors.push(what + ": " + m.text().slice(0, 300)); });
  await page.exposeFunction("__cspViolation", (v) => violations.push(what + ": " + v));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => window.__cspViolation(e.violatedDirective + " blocked " + e.blockedURI));
  });
  return page;
}
/** A fresh visitor's browser (avatars answered here, harness.mjs stubAvatars). */
async function visitor(options) {
  const context = await browser.newContext(options);
  await stubAvatars(context);
  return context;
}

const context = await visitor();
const page = await watched(context, "Live");
page.on("request", (r) => requested.push(r.url()));
const loaded = (part) => requested.some((u) => u.includes(part));
const songShows = (p, title) => p.waitForFunction((t) => document.getElementById("track").textContent.includes(t), title, { timeout: 30000 }).then(() => true, () => false);

try {
  console.log("-- Live, as a visitor (" + SITE + ")");
  await openPage(page, SITE + "#live");
  check(await songShows(page, "Smoke Song"), "the playing song shows (from the database)");
  check(await page.$eval("#themePillText", (el) => /smoke tests/.test(el.textContent)).catch(() => false), "the theme shows");
  await page.waitForFunction(() => typeof YT !== "undefined" && YT.Player, null, { timeout: 30000 }).catch(() => {});
  check(loaded("/s/player/") || loaded("www-widgetapi"), "YouTube's player API loaded under the policy");

  console.log("-- the sign-in form");
  const entry = await page.evaluate(async () => {
    const btn = document.getElementById("nav-signin");
    const out = { shown: !!btn && btn.offsetParent !== null };
    btn.click();
    await new Promise((r) => setTimeout(r, 200));
    const dlg = document.getElementById("joinBox");
    out.dialog = dlg.open && !!dlg.querySelector("#authBox");
    out.fields = ["newemail", "newusername", "newpass", "loginemail"].filter((id) => !document.getElementById(id)).join();
    dlg.close();
    return out;
  });
  check(entry.shown && entry.dialog && !entry.fields, "the header's Join opens the sign-in form, with its fields (" + JSON.stringify(entry) + ")");

  console.log("-- the service worker");
  const swReady = await page.evaluate(() => Promise.race([
    navigator.serviceWorker.ready.then((r) => !!r.active && r.scope),
    new Promise((r) => setTimeout(() => r(false), 15000))
  ]));
  check(swReady === SITE, "sw.js registers for the whole site, under the policy");
  // it answers every page of the site from now on: a mistake in it would keep people out until it's replaced
  await page.reload({ waitUntil: "domcontentloaded" });
  const through = await page.evaluate(() => !!navigator.serviceWorker.controller);
  check(through && await songShows(page, "Smoke Song"), "with the service worker answering, the site loads and the song shows");

  console.log("-- a SoundCloud song");
  await put("/songToPlay", Object.assign({}, youtubeSong, { type: 2, cid: "13158665", title: "Smoke SC", started: Date.now(),
    url: "https://soundcloud.com/forss/flickermood", image: SITE + "icons/icon-512.png" }));
  check(await songShows(page, "Smoke SC"), "the next song arrives without a reload");
  await page.waitForFunction(() => firetable.scwidget, null, { timeout: 30000 }).catch(() => {});
  const sc = await page.$eval("#sc-widget", (f) => ({ src: f.getAttribute("src") || "", widget: !!firetable.scwidget }));
  check(sc.widget && /^https:\/\/w\.soundcloud\.com\/player\/\?url=https%3A%2F%2Fapi\.soundcloud\.com%2Ftracks%2F13158665&/.test(sc.src),
    "SoundCloud's player is made, pointed at that track (" + sc.src.slice(0, 120) + ")");
  await put("/songToPlay", youtubeSong);
  check(await songShows(page, "Smoke Song"), "and back to a YouTube song");
} catch (e) {
  check(false, "Live threw: " + e.message);
}

const dPage = await watched(context, "Discover");
try {
  console.log("-- Discover, as a visitor");
  await dPage.addInitScript(() => { try { localStorage.clear(); } catch (e) { /* fine */ } });
  await openPage(dPage, SITE);
  await dPage.waitForFunction(() => document.querySelectorAll("#dBrowse .ft-cards .pvbar").length > 0, null, { timeout: 20000 }).catch(() => {});
  const home = await dPage.evaluate(() => ({
    on: document.body.classList.contains("ft-discover"),
    cards: document.querySelectorAll("#dBrowse .ft-cards .pvbar:not(.d-over)").length,
    chart: document.querySelectorAll("#dBrowse .ft-rows .pvbar").length
  }));
  check(home.on && home.cards > 0 && home.chart > 0, "a visitor lands on Discover: new releases and the week's chart, from the database (" + JSON.stringify(home) + ")");
  const playing = await dPage.evaluate(async () => {
    // the test's videos aren't real: keep the player from skipping past them
    firetable.discover.onFailed = () => {};
    document.querySelector("#dBrowse .ft-cards .pvbar .d-play").click();
    await new Promise((r) => setTimeout(r, 300));
    return { preview: firetable.preview, playing: firetable.discover.state().playing, title: document.getElementById("pv-title").textContent };
  });
  check(playing.preview === "discover" && playing.playing === "newrel0001" && playing.title === "First Single",
    "a song plays in Discover's player (" + JSON.stringify(playing) + ")");
  await dPage.evaluate(() => { document.querySelector('#modeTabs [data-mode="live"]').click(); });
  const inLive = await dPage.waitForFunction(() => !document.body.classList.contains("ft-discover") && /Smoke Song/.test(document.getElementById("track").textContent), null, { timeout: 10000 }).then(() => true, () => false);
  check(inLive, "and the room is one tap away: Live, with its song");
} catch (e) {
  check(false, "Discover threw: " + e.message);
}

// The library's plain pages (tools/plain-pages.mjs), built here as the deploy
// builds them: from the database, with the live site's own files fetched ahead
// (--site-files), since the web host refuses the deploy's machine over HTTPS
// now and then. They name the site's scripts, so a deploy must never upload
// new scripts under pages it couldn't rebuild (December 2026, 30 hours).
console.log("-- the library's plain pages, as the deploy builds them");
const work = mkdtempSync(join(tmpdir(), "smoke-plain-"));
try {
  const build = (args) => new Promise((resolve) => execFile(process.execPath,
    [join(ROOT, "tools/plain-pages.mjs"), "--template", join(ROOT, "index.html"), "--sounds", "indie dance, nu-disco", "--cache", join(work, "cache"), ...args],
    { env: { ...process.env, FIREBASE_DATABASE_URL: DB + "?ns=" + NS }, timeout: 60000 },
    (err, stdout, stderr) => resolve({ ok: !err, out: err ? err.message + stderr : stdout })));
  // not execFileSync: the builder reads config.js from this process's server
  const built = await build(["--site", SITE, "--out", join(ROOT, "music"), "--home", join(ROOT, "music/home.html")]);
  check(built.ok && /plain pages: \d+ pages/.test(built.out) && existsSync(join(ROOT, "music/sitemap.xml")), "the pages and their sitemap are built (" + built.out.trim().split("\n").pop() + ")");
  // the deploy's way: nothing listens at this site's address, and its files are already here
  const siteFiles = join(work, "site-files"), awayOut = join(work, "away");
  mkdirSync(join(siteFiles, "music"), { recursive: true });
  writeFileSync(join(siteFiles, "config.js"), CONFIG);
  copyFileSync(join(ROOT, "music/pages.json"), join(siteFiles, "music/pages.json"));
  const away = await build(["--site", "http://127.0.0.1:9/", "--site-files", siteFiles, "--out", awayOut]);
  check(away.ok && existsSync(join(awayOut, ".built")) && existsSync(join(awayOut, "genres/nu-disco/index.html")),
    "with the site's own files fetched ahead, the pages are built though the site itself doesn't answer (" + away.out.trim().split("\n").pop() + ")");
  const none = await build(["--site", "http://127.0.0.1:9/", "--out", awayOut + "-none"]);
  check(!none.ok && !existsSync(join(awayOut + "-none", ".built")), "without them the build fails, and says so by its exit (the deploy then uploads nothing)");
  // a built page, as a visitor gets it: the site itself, on that page of Discover
  const raw = await (await fetch(SITE + "music/genres/nu-disco/")).text();
  check(/<h1>Nu-Disco<\/h1>/.test(raw) && (raw.match(/class="hist-entry"/g) || []).length > 0 && /id="mainGrid"/.test(raw) && /<base href="\/"/.test(raw),
    "a genre's page as sent: the site itself, with the genre's songs already in it");
  const plain = await watched(await visitor(), "A library page");
  await openPage(plain, SITE + "music/genres/nu-disco/");
  // someone new, who hasn't touched anything: it could be a crawler, so the page as sent and no connection (js/ft-connection.js)
  await plain.waitForFunction(() => window.firetable && firetable.discover && document.querySelector("#dBrowse .hist-entry"), null, { timeout: 20000 }).catch(() => {});
  const waits = await plain.evaluate(() => ({ why: ftapi.connection.why, filled: !!document.querySelector("#dBrowse .hist-entry") }));
  check(waits.why === "landed" && waits.filled, "a library page someone new lands on shows its songs without connecting (" + JSON.stringify(waits) + ")");
  await plain.mouse.move(200, 200);
  await plain.mouse.move(240, 260);
  await plain.waitForFunction(() => document.querySelector("#dBrowse .d-radio"), null, { timeout: 20000 }).catch(() => {});
  const live = await plain.evaluate(() => ({
    url: location.pathname + location.hash,
    discover: document.body.classList.contains("ft-discover"),
    // drawn by the site's scripts from the database, no longer the page as sent
    live: !!document.querySelector("#dBrowse .d-radio") && !document.querySelector("#dBrowse[data-prerendered]"),
    h: (document.querySelector("#dBrowse .d-pagetext h2") || {}).textContent
  }));
  check(live.url === "/music/genres/nu-disco/" && live.discover && live.live && live.h === "Nu-Disco",
    "the first move of the mouse connects: the running site, on that genre's page, at the page's own address (" + JSON.stringify(live) + ")");
  await plain.context().close();
} catch (e) {
  check(false, "the plain pages threw: " + e.message);
} finally {
  rmSync(join(ROOT, "music"), { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
}

// An older iPad (#164): Safari before 17 has no popover. The page loads with
// it taken away, and with :popover-open refused as a selector, as there;
// js/popover-polyfill.js must step in, and the site start as usual.
console.log("-- an older iPad: no popover in the browser");
const oldContext = await visitor();
try {
  const oldPage = await watched(oldContext, "An older iPad");
  await oldPage.addInitScript(() => {
    ["showPopover", "hidePopover", "togglePopover", "popover"].forEach((k) => { delete HTMLElement.prototype[k]; });
    window.__nativePopover = "showPopover" in HTMLElement.prototype;
    const unknown = /(^|[^\\]):popover-open/;
    const refuse = (proto, name) => {
      const real = proto[name];
      Object.defineProperty(proto, name, { configurable: true, writable: true, value: function (sel) {
        if (unknown.test(String(sel))) throw new DOMException("'" + sel + "' is not a valid selector.", "SyntaxError");
        return real.apply(this, arguments);
      } });
    };
    [[Element.prototype, "matches"], [Element.prototype, "closest"], [Element.prototype, "querySelector"], [Element.prototype, "querySelectorAll"],
      [Document.prototype, "querySelector"], [Document.prototype, "querySelectorAll"]].forEach(([o, n]) => refuse(o, n));
  });
  await openPage(oldPage, SITE + "#live");
  check(await songShows(oldPage, "Smoke Song"), "the site starts, and the song shows");
  const old = await oldPage.evaluate(async () => {
    const out = { removed: window.__nativePopover === false };
    out.polyfilled = typeof HTMLElement.prototype.showPopover === "function" && !/\[native code\]/.test(HTMLElement.prototype.showPopover.toString());
    // a menu the site opens itself
    const pop = document.getElementById("socialPopover");
    pop.showPopover();
    await new Promise((r) => setTimeout(r, 50));
    out.open = pop.matches(":popover-open");
    pop.hidePopover();
    out.closed = !pop.matches(":popover-open");
    return out;
  });
  check(old.removed && old.polyfilled && old.open && old.closed, "the polyfill provides popover, and a menu opens and closes (" + JSON.stringify(old) + ")");
} catch (e) {
  check(false, "the older iPad threw: " + e.message);
} finally {
  await oldContext.close();
}

// A phone holds sound back until the page is tapped, on every first visit, and
// Listen live is that tap: the only way to hear the room there. In December
// 2026 the song's card lay over the button at a phone's width; it was drawn,
// and a tap on it did nothing. Playwright's tap fails when something else
// would take it.
console.log("-- a phone: Listen live");
const phoneContext = await visitor({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
try {
  const phone = await watched(phoneContext, "A phone");
  await openPage(phone, SITE + "#live");
  check(await songShows(phone, "Smoke Song"), "the site starts, and the song shows");
  await phone.evaluate(() => {
    const m = firetable.media;
    m.refresh = () => {}; // sound held back, as the page marks it, whatever YouTube does here meanwhile
    m.tapToPlay = () => { window.__listened = true; };
    document.body.classList.add("yt-stalled", "media-blocked");
  });
  await phone.tap("#tapToPlay", { timeout: 5000 }).catch(() => {});
  check(await phone.evaluate(() => window.__listened === true), "a tap on Listen live reaches it: nothing lies over it");
} catch (e) {
  check(false, "the phone threw: " + e.message);
} finally {
  await phoneContext.close();
}

// The live stage other sites embed (embed/stage/), under its own policy from
// .htaccess and in a room of its own (a namespace apart).
console.log("-- the stage for other sites (embed/stage/)");
{
  const NS2 = NS + "-stage", put2 = putAs(NS2);
  // its namespace gets the tests' rules, with the database's indexes: the stage asks for who's online by status
  await fetch(DB + "/.settings/rules.json?ns=" + NS2, { method: "PUT", headers: { Authorization: "Bearer owner" }, body: readFileSync(new URL("./database.rules.json", import.meta.url)) });
  const htaccess = readFileSync(join(ROOT, ".htaccess"), "utf8");
  const stageBlock = (htaccess.match(/<If "%\{REQUEST_URI\} =~ m#\^\/embed\/stage\/#">([\s\S]*?)<\/If>/) || ["", ""])[1];
  const stagePolicy = (stageBlock.match(/Content-Security-Policy "([^"]+)"/) || ["", ""])[1];
  const site2 = await serveSite({ csp: stagePolicy.replace("connect-src ", "connect-src " + DB + " ").replace(/;\s*upgrade-insecure-requests/, ""),
    configJs: config(NS2).replace(/roomName:/, 'stageStreamURL: "/sound.mp3", roomName:') });
  await put2("/", {
    users: { dj1: { username: "dj1", status: true }, dj2: { username: "dj2", status: true }, bot: { username: "bot", status: true, hostbot: true } },
    table: [{ name: "dj1", id: "dj1", plays: 1 }, { name: "dj2", id: "dj2", plays: 0 }],
    songToPlay: Object.assign({}, youtubeSong, { title: "Stage Song", started: Date.now() - 30000 }), theme: "stage night", colors: { color: "#1c6ccc", txt: "#fff" }
  });
  const stageCtx = await visitor({ viewport: { width: 1120, height: 630 } });
  try {
    const sp = await watched(stageCtx, "The embedded stage");
    await openPage(sp, site2.SITE + "embed/stage/");
    const drawn = await sp.waitForFunction(() => document.getElementById("st-title").textContent === "Stage Song" &&
      document.querySelectorAll("#st-deck .st-spot").length === 1, null, { timeout: 15000 }).then(() => true, () => false);
    check(!!stagePolicy && drawn, "under its own policy, the stage shows the room's song and the DJ playing it");
  } catch (e) {
    check(false, "the embedded stage threw: " + e.message);
  } finally {
    await stageCtx.close();
    site2.server.close();
  }
}

console.log("-- errors");
check(violations.length === 0, "nothing blocked by the Content-Security-Policy" + (violations.length ? ": " + [...new Set(violations)].join("; ") : ""));
check(pageErrors.length === 0, "no page errors" + (pageErrors.length ? ": " + pageErrors.join("; ") : ""));
check(listenerErrors.length === 0, "no event listener failed" + (listenerErrors.length ? ": " + listenerErrors.join("; ") : ""));

await browser.close();
server.close();
console.log(failures ? "\n" + failures + " SMOKE CHECK(S) FAILED" : "\nsmoke: all passed");
process.exit(failures ? 1 : 0);
