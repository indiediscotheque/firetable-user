// The year-end countdown on the site (js/countdown-watch.js, js/countdown-stage.js,
// css/countdown.css, countdown/): the promo in December, the stage during the
// show (each song's card, number two's last ten seconds, number one's Happy New
// Year), the promo taking itself down a week after, and the list's own page.
// Everything is what the hostbot publishes (countdown/info, songToPlay.cd),
// put in the database emulator here, against the real Content-Security-Policy.
//
// Run (Java 21 for the emulators):
//   cd tests && npm ci && npm run countdown
// With the emulators already running (a Claude cloud session, CLAUDE.md):
//   NO_PROXY="localhost,127.0.0.1,::1" node countdown.mjs
// SHOTS=<folder> saves a picture of each step there.
// Never deployed. CI: .github/workflows/smoke.yml
import { mkdirSync } from "fs";
import { join } from "path";
import { chromium } from "playwright";
import { policy, config, putAs, serveSite, launchOptions, sleep, openPage, stubAvatars } from "./harness.mjs";
import { youtubeSong, room, discover, library } from "./seed.mjs";

const NS = "demo-countdown";
const put = putAs(NS);
const { server, SITE } = await serveSite({ csp: policy(), configJs: config(NS) });
const SHOTS = process.env.SHOTS || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const now = Date.now();
const HOUR = 3600000, DAY = 86400000;
await put("/", { ...room(now, youtubeSong(now)), ...discover(now), ...library(now) });

let failures = 0;
const check = (ok, msg) => { console.log((ok ? "  PASS " : "  FAIL ") + msg); if (!ok) failures++; };

const info = (o) => ({ key: "2026", year: 2026, name: "The Indie Discotheque 100", size: 100, since: 2012, tz: "America/Chicago",
  status: "planned", rehearsal: false, first: false, revealed: 0, at: now, ...o });
const cdSong = (rank, o = {}) => ({
  ...youtubeSong(now), title: "Song " + rank, artist: "Artist " + rank, djid: "jarvis", djname: "jarvis",
  cd: { key: "2026", rank, size: 100, name: "The Indie Discotheque 100", year: 2026, s: "s" + rank, a: "Artist " + rank, t: "Song " + rank,
    djs: 40 - rank % 30, years: 9, y0: 2013, why: "Played by 31 DJs over 9 years", move: 4, last: rank + 4, midnight: now + 3 * HOUR, ...o }
});

const browser = await chromium.launch(launchOptions());
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await stubAvatars(context);
const page = await context.newPage();
const errors = [], violations = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.exposeFunction("__cspViolation", (v) => violations.push(v));
await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => window.__cspViolation(e.violatedDirective + " " + e.blockedURI)));
const shot = async (name, el) => { if (SHOTS) await (el ? page.locator(el) : page).screenshot({ path: join(SHOTS, name + ".png") }).catch(() => {}); };
const visible = (sel) => page.$eval(sel, (e) => !e.hidden && !e.closest("[hidden]") && e.getBoundingClientRect().height > 0).catch(() => false);
const text = (sel) => page.$eval(sel, (e) => e.textContent.trim()).catch(() => "");

try {
  console.log("-- December: the promo atop Discover's Home; the stage waits for the last week");
  await put("/countdown/info", info({ start: now + 20 * DAY, midnight: now + 20 * DAY + 7 * HOUR }));
  await openPage(page, SITE + "#live");
  await page.waitForFunction(() => /Smoke Song/.test(document.getElementById("track").textContent), null, { timeout: 30000 });
  await page.waitForSelector("#cd-stage", { timeout: 20000 }).catch(() => {});
  await sleep(500);
  check(!!(await page.$("#cd-stage")) && !(await visible("#cd-pillWrap")), "three weeks out, nothing on the stage yet");
  await page.evaluate(() => { location.hash = "#discover"; });
  await page.waitForSelector("#dBrowse #cd-promo", { timeout: 20000 }).catch(() => {});
  check(await visible("#cd-promo"), "a card atop Discover's Home");
  check(/^New Year's Eve · \w+day$/.test(await text("#cd-promoKicker")) && /counted down live/.test(await text("#cd-promoText")), "it says what, and on which day: " + await text("#cd-promoKicker"));
  const facts = await page.$$eval("#cd-promoFacts li", (l) => l.map((e) => e.textContent));
  check(facts.length === 3 && /^100songs$/.test(facts[0]) && /^\d+:\d\d\s?[AP]Mstarts/.test(facts[1]) && facts[2] === "Midnightnumber one", "its facts: how many, when it starts, number one at midnight: " + JSON.stringify(facts));
  check(await text("#cd-promoDay") !== "" && await page.$eval("#cd-promo", (c) => { const box = c.getBoundingClientRect(); return [...c.querySelectorAll(".cd-promoBody *, .cd-promoCal")].every((e) => { const r = e.getBoundingClientRect(); return r.left >= box.left - 1 && r.right <= box.right + 1; }); }), "its calendar page, and nothing spills out");
  await shot("2-discover-december", "#dBrowse");
  await page.click("#cd-promoHide");
  check(!(await page.$("#cd-promo")), "Hide takes the card away");

  console.log("-- December's last 14 days: the note in Live, with the room's theme (off the stage since December 29, 2026)");
  await put("/countdown/info", info({ start: now + 5 * DAY, midnight: now + 5 * DAY + 7 * HOUR }));
  await page.evaluate(() => { location.hash = "#live"; });
  await page.waitForSelector("#cd-pillWrap:not([hidden])", { timeout: 20000 }).catch(() => {});
  const day = await page.evaluate((ms) => new Intl.DateTimeFormat([], { day: "numeric", timeZone: "America/Chicago" }).format(new Date(ms)), now + 5 * DAY);
  check(await text("#cd-pillDay") === day && /^[A-Z]/.test(await text("#cd-pillMonth")), "its calendar page shows the date: " + await text("#cd-pillMonth") + " " + await text("#cd-pillDay"));
  check(await text("#cd-pillText") === "The Indie Discotheque 100", "and the show's name: " + await text("#cd-pillText"));
  check(/^New Year's Eve, .+: The Indie Discotheque 100, number one at midnight$/.test(await page.$eval("#cd-pill", (e) => e.getAttribute("aria-label")).catch(() => "")), "the whole sentence for screen readers");
  const room = await page.evaluate(() => {
    const at = (id) => document.getElementById(id).getBoundingClientRect(), p = at("cd-pillWrap"), s = at("djStage"), t = at("themePill"), text = at("cd-pillText");
    return { home: document.getElementById("cd-pillWrap").parentNode.id, off: p.right <= s.left || p.left >= s.right || p.top >= s.bottom || p.bottom <= s.top, under: p.top >= t.bottom - 1, shown: text.width > 0 && p.left >= 0 };
  });
  check(room.home === "themeSlot" && room.under && room.shown, "a section of the left column, under the theme: " + JSON.stringify(room));
  check(room.off, "and nothing of it over the stage");
  await shot("1-live-week");
  const tt = await page.evaluate(async () => {
    firetable.tt.enter();
    for (let i = 0; i < 80 && !document.body.classList.contains("cd-tt-note"); i++) await new Promise((r) => setTimeout(r, 100));
    const k = document.getElementById("tt-picker"); if (k && k.open) k.close();
    const note = document.getElementById("cd-pillWrap"), pane = document.getElementById("tt-pane");
    const out = { parent: note.parentNode.id, below: pane.getBoundingClientRect().top >= note.getBoundingClientRect().bottom - 1, sub: document.getElementById("cd-pillSub").textContent };
    firetable.tt.leave();
    await new Promise((r) => setTimeout(r, 300));
    out.back = note.parentNode.id;
    return out;
  });
  check(tt.parent === "mainGrid" && tt.below, "the Turntable theme: the right column's header, its panel under it: " + JSON.stringify(tt));
  check(/number one at midnight/.test(tt.sub) && tt.back === "themeSlot", "with a second line there; and back with the theme after");

  console.log("-- the day: when it starts, then the decks held");
  await put("/countdown/info", info({ start: now + 20 * 60000, midnight: now + 7 * HOUR }));
  await page.evaluate(() => { location.hash = "#live"; });
  await page.waitForFunction(() => / in \d+:\d\d/.test((document.getElementById("cd-pill") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
  check(/^Starts in \d+:\d\d$/.test(await text("#cd-pillText")), "the day brings it back, counting down: " + await text("#cd-pillText"));
  check(/The Indie Discotheque 100 starts in/.test(await page.$eval("#cd-pill", (e) => e.getAttribute("aria-label")).catch(() => "")), "with the show's name for screen readers");

  console.log("-- every song's original release, under its artist");
  await put("/tagUpdate", { cid: youtubeSong(now).cid, adamData: { artist: "Smoke Artist", track_name: "Smoke Song", playcount: 12, release: { y: 2007, alb: "In Ghost Colours", l: "Modular Recordings", cat: "MODCD050", cc: "AU" } } });
  await page.waitForSelector("#npRelease:not([hidden])", { timeout: 15000 }).catch(() => {});
  check(/2007/.test(await text("#npRelease")) && /Modular Recordings/.test(await text("#npRelease")), "the release line: " + await text("#npRelease"));
  check(await page.$eval("#npRelease", (e) => e.getAttribute("aria-label")) === "From Australia. In Ghost Colours · Modular Recordings MODCD050 · 2007", "the whole of it for screen readers");
  check(await page.$eval("#npRelease", (e) => e.scrollWidth <= e.clientWidth + 1), "it fits its line");
  const hist = await page.evaluate(() => {
    document.getElementById("firstPlay").textContent = "First Mar 2, 2012";
    document.getElementById("lastPlay").textContent = "last Nov 30";
    const y = (id) => Math.round(document.getElementById(id).getBoundingClientRect().top);
    return { count: y("playStats"), first: y("firstPlay"), last: y("lastPlay") };
  });
  check(hist.count < hist.first && hist.first === hist.last, "the play count on its own line, first and last played sharing the next: " + JSON.stringify(hist));
  const ol = await page.evaluate(async () => {
    const uid = ftapi.uid;
    ftapi.uid = uid || "olTester";
    firetable.ol.toggle();
    for (let i = 0; i < 60 && !document.body.classList.contains("ol-skin"); i++) await new Promise((r) => setTimeout(r, 100));
    const rel = getComputedStyle(document.getElementById("npRelease")), artist = document.getElementById("artist").getBoundingClientRect();
    const out = { on: document.body.classList.contains("ol-skin"), color: rel.color, shadow: rel.textShadow, below: document.getElementById("npRelease").getBoundingClientRect().top >= artist.bottom - 1 };
    firetable.ol.toggle();
    for (let i = 0; i < 60 && document.body.classList.contains("ol-skin"); i++) await new Promise((r) => setTimeout(r, 100));
    ftapi.uid = uid;
    return out;
  });
  check(ol.on && ol.color !== "rgb(255, 255, 255)" && ol.shadow === "none" && ol.below, "Email View: the release line is the message's own text, under the artist: " + JSON.stringify(ol));
  const songId = await page.evaluate((cid) => ftapi.db().ref("globalTracks/1" + cid + "/song").once("value").then((s) => s.val() || "u1" + cid), youtubeSong(now).cid);
  // the flag is the artist's (artistInfo), never the song's: a song's own country from before artists had one gives way to it
  await put("/releaseInfo/" + songId, { y: 2007, alb: "In Ghost Colours", l: "Modular Recordings", cat: "MODCD050", cc: "US", fix: { cat: "MODCD050X" } });
  await put("/artistInfo/smoke-artist", { a: "Smoke Artist", cc: "AU", at: 1 });
  await page.evaluate(() => firetable.discover.openFull());
  await page.waitForSelector("#pv-frelease:not([hidden])", { timeout: 15000 }).catch(() => {});
  check(/In Ghost Colours/.test(await text("#pv-frelease")) && /MODCD050X/.test(await page.$eval("#pv-frelease", (e) => e.getAttribute("aria-label")).catch(() => "")), "the full-screen player has it too, with a mod's fix: " + await text("#pv-frelease"));
  check(/^From Australia\./.test(await page.$eval("#pv-frelease", (e) => e.getAttribute("aria-label")).catch(() => "")), "with its artist's flag, not the song's own: " + await page.$eval("#pv-frelease", (e) => e.getAttribute("aria-label")).catch(() => ""));
  await shot("2b-full-release", "#pv-full");
  await page.evaluate(() => firetable.discover.closeFull());

  console.log("-- a song's sheet: its release for everyone, and a mod's editor");
  const was = await page.evaluate(() => { const w = { uid: ftapi.uid, mod: ftapi.isMod }; ftapi.isMod = true; ftapi.uid = ftapi.uid || "smokeMod"; return w; });
  await page.click("#pv-title .d-sheetlink");
  await page.waitForSelector("#dSheetRelLine:not([hidden])", { timeout: 15000 }).catch(() => {});
  check(/In Ghost Colours/.test(await text("#dSheetRelLine")), "the sheet shows the release: " + await text("#dSheetRelLine"));
  await page.waitForSelector("#dSheetRelEdit:not([hidden])", { timeout: 5000 }).catch(() => {});
  await page.click("#dSheetRelEdit");
  check(await page.$eval("#dRel-cat", (e) => e.value) === "MODCD050X" && /Found: MODCD050/.test(await text(".d-rel-cat .d-relFound")), "its editor: the correction in the field, what was found under it");
  check(await page.$eval("#dRel-cc", (e) => e.value) === "AU" && /For every song by Smoke Artist/.test(await text(".d-rel-cc .d-relWhose")), "the country is the artist's, for every song of theirs: " + await text(".d-rel-cc"));
  await shot("2c-sheet-editor", "#dSheetBox");
  await page.fill("#dRel-y", "08");
  await page.click(".d-relActions button[type=submit]");
  check(/four figures/.test(await text("#dSheetRelErr")), "a year that isn't one is caught: " + await text("#dSheetRelErr"));
  await page.fill("#dRel-y", "2008");
  await page.fill("#dRel-cc", "gb");
  await page.click(".d-rel-cat .d-relUse");
  await page.click(".d-relActions button[type=submit]");
  await page.waitForSelector("#dSheetRelForm[hidden]", { timeout: 10000 }).catch(() => {});
  const fix = await page.evaluate((id) => ftapi.db().ref("releaseInfo/" + id + "/fix").once("value").then((s) => s.val()), songId);
  check(fix && fix.y === 2008 && !("cc" in fix) && !("cat" in fix) && fix.by && fix.at, "saved as corrections: only what differs from what was found, with who and when: " + JSON.stringify(fix));
  const artistFix = await page.evaluate(() => ftapi.db().ref("artistInfo/smoke-artist/fix").once("value").then((s) => s.val()));
  check(artistFix && artistFix.cc === "GB" && artistFix.by && artistFix.at, "the country saved with the artist, for every song of theirs: " + JSON.stringify(artistFix));
  await page.waitForFunction(() => /2008/.test((document.getElementById("dSheetRelLine") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
  check(/2008/.test(await text("#dSheetRelLine")) && /MODCD050(?!X)/.test(await page.$eval("#dSheetRelLine", (e) => e.getAttribute("aria-label"))) && /^From United Kingdom\./.test(await page.$eval("#dSheetRelLine", (e) => e.getAttribute("aria-label"))), "the line shows it at once: " + await page.$eval("#dSheetRelLine", (e) => e.getAttribute("aria-label")));
  await shot("2c-sheet-release", "#dSheetBox");
  // a new upload's release, looked up before the history linked it, is still under the upload until the bot moves it
  await page.evaluate(() => document.getElementById("dSheetBox").close());
  const cid = youtubeSong(now).cid, linkWas = await page.evaluate((c) => ftapi.db().ref("globalTracks/1" + c + "/song").once("value").then((s) => s.val()), cid);
  await put("/globalTracks/1" + cid + "/song", "tJustLinked");
  await put("/releaseInfo/tJustLinked", null);
  await put("/releaseInfo/u1" + cid, { a: "Smoke Artist", y: 2011, alb: "Linked Late", l: "Late Label", at: 1 });
  await page.click("#pv-title .d-sheetlink").catch(() => page.evaluate((c) => firetable.discover.songSheet({ cid: c, type: 1, a: "Smoke Artist", t: "Smoke Song" }), cid));
  await page.waitForSelector("#dSheetRelEdit:not([hidden])", { timeout: 15000 }).catch(() => {});
  await page.click("#dSheetRelEdit");
  const late = await page.evaluate(() => ["y", "alb", "l", "cc"].map((k) => document.getElementById("dRel-" + k).value).join("|"));
  check(late === "2011|Linked Late|Late Label|GB", "linked since it was looked up: the editor still has all of it, the artist's country with it: " + late);
  await page.fill("#dRel-cat", "LL001");
  await page.click(".d-relActions button[type=submit]");
  await page.waitForSelector("#dSheetRelForm[hidden]", { timeout: 10000 }).catch(() => {});
  const lateFix = await page.evaluate((c) => ftapi.db().ref("releaseInfo/u1" + c + "/fix/cat").once("value").then((s) => s.val()), cid);
  check(lateFix === "LL001", "and a correction goes with the record, for the bot to move with it: " + lateFix);
  await put("/globalTracks/1" + cid + "/song", linkWas);
  await page.evaluate((w) => { ftapi.isMod = w.mod; ftapi.uid = w.uid; document.getElementById("dSheetBox").close(); }, was);

  console.log("-- an artist's page: their flag beside their name");
  await put("/discover/lib/artist/alpha", library(now).artist.alpha);
  await put("/artistInfo/alpha", { a: "Alpha", cc: "SE", at: 1 });
  await page.evaluate(() => { location.hash = "#discover/artist/alpha"; });
  await page.waitForSelector("#dBrowse .d-pagetext h2 .np-artist-flag", { timeout: 15000 }).catch(() => {});
  check(await page.$eval("#dBrowse .d-pagetext h2 .np-artist-flag", (e) => e.getAttribute("aria-label")).catch(() => "") === "From Sweden", "the artist's country, beside their name");
  await shot("2d-artist-flag", "#dBrowse .d-pagehead");
  await page.evaluate(() => { location.hash = "#live"; });

  console.log("-- the show: each song's card");
  await put("/countdown/info", info({ status: "live", start: now - HOUR, midnight: now + 3 * HOUR, revealed: 37 }));
  await put("/songToPlay", cdSong(37));
  await page.waitForFunction(() => (document.getElementById("cd-num") || {}).textContent === "37", null, { timeout: 15000 }).catch(() => {});
  check(await visible("#cd-card"), "the card is on the stage");
  check(await text("#cd-of") === "of 100" && /▲ 4 from #41/.test(await text("#cd-move")), "its place, of how many, how it moved");
  check(/Played by 31 DJs over 9 years/.test(await text("#cd-why")) && /#1 in 2:5\d:\d\d/.test(await text("#cd-clock")), "why it's there, and the time to number one");
  check(/Number 37 in The Indie Discotheque 100: Artist 37, Song 37\. ▲ 4 from #41\./.test(await text("#cd-say")), "screen readers hear it");
  check(!(await visible("#cd-pillWrap")), "no pill while the card is up");
  await shot("3-stage-37", "#djStage");
  await put("/songToPlay", cdSong(7, { move: "new" }));
  await page.waitForFunction(() => (document.getElementById("cd-num") || {}).textContent === "7", null, { timeout: 15000 }).catch(() => {});
  check(await page.$eval("#cd-card", (e) => e.classList.contains("is-top")), "the top ten wear gold");
  check(await text("#cd-move") === "New entry", "a new entry says so");
  await shot("4-stage-top10", "#djStage");

  console.log("-- midnight: number two's last ten seconds, then number one");
  await put("/songToPlay", { ...cdSong(2), started: Date.now() - 200 * 1000, duration: 206 });
  await page.waitForSelector("#cd-finale:not([hidden])", { timeout: 10000 }).catch(() => {});
  check(await visible("#cd-finale") && /^(10|[1-9])$/.test(await text("#cd-finale-n")), "the last ten seconds count down across the stage: " + await text("#cd-finale-n"));
  await shot("5-stage-finale", "#djStage");
  await put("/songToPlay", { ...cdSong(1), started: Date.now() });
  await page.waitForSelector("#cd-party:not([hidden])", { timeout: 10000 }).catch(() => {});
  check(await visible("#cd-party") && await text("#cd-party-text") === "Happy New Year", "Happy New Year as number one starts");
  await sleep(1200);
  await shot("6-stage-one", "#djStage");
  check(await page.$eval("#cd-card", (e) => e.classList.contains("is-one")), "number one's card wears its crown");

  console.log("-- after: the list, for a week, then nothing");
  await put("/countdown/info", info({ status: "done", start: now - 8 * HOUR, midnight: now - HOUR, revealed: 100 }));
  await put("/songToPlay", youtubeSong(Date.now()));
  await page.waitForFunction(() => /The 2026 list/.test((document.getElementById("cd-pill") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
  check(await text("#cd-pillText") === "The 2026 list" && await text("#cd-pillMonth") === "2026" && await text("#cd-pillDay") === "100", "after number one: the whole list");
  check(!(await visible("#cd-card")), "the card goes with the countdown's last song");
  check(await page.$eval("#cd-pill", (a) => a.getAttribute("href") === "#discover/countdown/2026" && !a.target).catch(() => false), "and it opens the year's list in Discover, in the same tab");
  await put("/countdown/info", info({ status: "done", start: now - 9 * DAY, midnight: now - 8 * DAY, revealed: 100 }));
  await page.waitForFunction(() => { const w = document.getElementById("cd-pillWrap"); return !w || w.hidden; }, null, { timeout: 40000 }).catch(() => {});
  check(!(await visible("#cd-pillWrap")) && !(await page.$("#cd-promo")), "a week after, it has taken itself down");

  console.log("-- the list's page");
  const rows = {};
  for (let r = 1; r <= 100; r++) rows[r] = { rank: r, s: "s" + r, a: "Artist " + r, t: "Song " + r, type: 1, cid: "dQw4w9WgXcQ", why: "Played by " + (120 - r) + " DJs over 9 years", move: r % 4 ? 3 : "new", last: r + 3 };
  rows[2] = Object.assign({}, rows[2], { type: 2, cid: "13158665" }); // a SoundCloud song links to SoundCloud, as a YouTube one to YouTube
  await put("/countdown/years/2026", rows);
  await openPage(page, SITE + "countdown/");
  await page.waitForSelector("#cdp-list .cdp-row", { timeout: 20000 }).catch(() => {});
  check(await page.$$eval("#cdp-list .cdp-row", (r) => r.length) === 100, "all 100, number one first");
  const links = await page.$$eval("#cdp-list .cdp-row", (r) => r.slice(0, 2).map((li) => (li.querySelector(".cdp-song a") || {}).href || ""));
  check(/youtube\.com\/watch\?v=dQw4w9WgXcQ$/.test(links[0]) && /^https:\/\/w\.soundcloud\.com\/player\/.*tracks%2F13158665$/.test(links[1]),
    "a YouTube song opens on YouTube and a SoundCloud one on SoundCloud (" + links.join(" | ") + ")");
  check(/^1Artist 1|Song 1/.test(await text("#cdp-list .cdp-row")), "number one leads");
  check(await text("#cdp-status") === "The 2026 list.", "it says which year");
  await shot("7-page", null);
  await put("/countdown/info", info({ status: "live", start: now - HOUR, midnight: now + 3 * HOUR, revealed: 30 }));
  const live = {};
  for (let r = 71; r <= 100; r++) live[r] = rows[r];
  await put("/countdown/years/2026", live);
  await openPage(page, SITE + "countdown/?year=2026");
  await page.waitForSelector("#cdp-list .cdp-wait", { timeout: 20000 }).catch(() => {});
  check(/Numbers 1 to 70 play on the night/.test(await text("#cdp-list .cdp-wait")), "while it's on: what's still to come, then what has played");
  check(/On now, live in the room and on the radio: 30 of 100 played/.test(await text("#cdp-status")), "and how far along");
  await shot("8-page-live", null);
  // the page looks at countdown/info only (every 15 s while it's on), and reads the list again once it changed
  const asked = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/countdown/")) asked.push(u.pathname); });
  await put("/countdown/years/2026/70", rows[70]);
  await put("/countdown/info", info({ status: "live", start: now - HOUR, midnight: now + 3 * HOUR, revealed: 31 }));
  await page.waitForFunction(() => /31 of 100 played/.test((document.getElementById("cdp-status") || {}).textContent || ""), null, { timeout: 25000 }).catch(() => {});
  check(/31 of 100 played/.test(await text("#cdp-status")), "a song revealed shows within the next look (" + await text("#cdp-status") + ")");
  check(asked[0] === "/countdown/info.json" && asked.includes("/countdown/years/2026.json"), "it looked at the small info first, then read the list as it changed (" + asked.join(", ") + ")");
  await put("/countdown/years/2019", { ...Object.fromEntries(Object.entries(rows).slice(0, 100)), about: { backfilled: true, at: now } });
  await openPage(page, SITE + "countdown/?year=2019");
  await page.waitForSelector("#cdp-list .cdp-row", { timeout: 20000 }).catch(() => {});
  check(/worked out afterwards from the room's history/.test(await text("#cdp-status")), "an earlier year says it was worked out afterwards");
  check(await page.$$eval("#cdp-years a", (a) => a.map((x) => x.textContent).join(",")) === "2026,2019", "every year has its link, newest first");
  check(await page.$eval("#cdp-playLink", (a) => !a.closest("[hidden]") && a.getAttribute("href") === "../#discover/countdown/2019").catch(() => false), "and a link to play it in Discover");

  console.log("-- the countdown in Discover: every year, all year, every song plays and saves");
  // each song its own upload; number one's is broken, so Discover plays the copy the hostbot found (discover/play)
  const songs = {};
  for (let r = 1; r <= 100; r++) songs[r] = { ...rows[r], cid: "cdsong" + String(r).padStart(5, "0"), fd: r === 1 ? "jarvis" : undefined };
  songs[1] = JSON.parse(JSON.stringify(songs[1]));
  await put("/countdown/years/2026", { ...songs, bonus: { 0: { rank: 101, s: "b0", a: "Bonus Artist", t: "Bonus Song", type: 1, cid: "cdbonus0001", why: "Just missed the list" } } });
  await put("/discover/play/1cdsong00001", { t: 1, c: "cdaudio0001", k: "a", at: now });
  await put("/countdown/info", info({ status: "done", start: now - 9 * DAY, midnight: now - 8 * DAY, revealed: 100 }));
  await page.addInitScript(() => localStorage.setItem("ft-mode", JSON.stringify("discover")));
  await openPage(page, SITE + "#discover/countdown");
  await page.waitForSelector("#dBrowse .d-cdlist .pvbar", { timeout: 30000 }).catch(() => {});
  const dc = await page.evaluate(() => {
    const lists = [...document.querySelectorAll("#dBrowse .d-cdlist")];
    const first = lists[0] && lists[0].querySelector(".hist-entry");
    return {
      title: (document.querySelector("#dBrowse .d-pagetext h2") || {}).textContent,
      rows: lists[0] ? lists[0].querySelectorAll(".pvbar").length : 0, bonus: lists[1] ? lists[1].querySelectorAll(".pvbar").length : 0,
      stamp: first && first.querySelector(".hist-timestamp").textContent, song: first && first.querySelector(".hist-track-title").textContent,
      why: first && first.querySelector(".d-cdwhy").textContent, move: first && first.querySelector(".d-mv").getAttribute("title"),
      years: [...document.querySelectorAll("#dBrowse .d-cdyears a")].map((a) => a.textContent + (a.getAttribute("aria-current") ? "*" : "")).join(","),
      acts: [...document.querySelectorAll("#dBrowse .d-pagetext .d-actions > *")].map((b) => b.querySelector("span").textContent).join("|"),
      tab: document.title, nav: !document.querySelector('#dNav [data-view="countdown"]') && !!document.querySelector('#dNav [data-view="charts"][aria-current="page"]'),
      period: [...document.querySelectorAll('#dBrowse .d-segbtn[data-period]')].map((b) => b.textContent + (b.getAttribute("aria-pressed") === "true" ? "*" : "")).join(",")
    };
  });
  check(dc.title === "The Indie Discotheque 100" && dc.rows === 100 && dc.bonus === 1, "Discover's page: the latest year, all 100 and its bonus song: " + JSON.stringify([dc.title, dc.rows, dc.bonus]));
  check(dc.stamp === "#1" && dc.song === "Song 1" && /^Played by 119 DJs/.test(dc.why) && /^Up 3 from number 4/.test(dc.move), "number one first, with why it's there and how it moved: " + JSON.stringify([dc.stamp, dc.why, dc.move]));
  check(dc.years === "2026*,2019", "every year, the one shown lit: " + dc.years);
  check(/^Count it down\|Save all\|From number one\|How the list is made$/.test(dc.acts), "play it counted down or from number one, save it all, and how it's made: " + dc.acts);
  check(/^The Indie Discotheque 100 · 2026/.test(dc.tab) && dc.nav, "its name in the tab; it's Charts' own, Charts lit in the rail: " + dc.tab);
  check(dc.period === "Week,Month,Year,All time,You,Countdown*", "Charts' last period: " + dc.period);
  await shot("9-discover-countdown", "#dBrowse");
  await page.click("#dBrowse .d-cdlist .hist-entry .d-play");
  await page.waitForFunction(() => firetable.discover.state().playing, null, { timeout: 10000 }).catch(() => {});
  const playing = await page.evaluate(() => ({ s: firetable.discover.state(), as: firetable.discoverPlay.as({ type: 1, cid: "cdsong00001" }).cid,
    art: document.querySelector('#dBrowse .d-cdlist .pvbar[data-cid="cdsong00001"] .pv-art').style.backgroundImage }));
  check(playing.s.list === "countdown" && playing.s.i === 0 && playing.s.playing === "cdsong00001", "number one plays in Discover: " + JSON.stringify([playing.s.list, playing.s.i, playing.s.playing]));
  check(playing.as === "cdaudio0001" && /cdaudio0001/.test(playing.art), "as the working audio track found for its broken upload, with that copy's cover: " + playing.as);
  const saved = await page.evaluate(async () => {
    localStorage.setItem("ft-crate", "[]");
    const saves = document.querySelectorAll("#dBrowse .d-cdlist .hist-entry .histeal");
    for (const btn of [saves[0], saves[1]]) {
      btn.click();
      for (let i = 0; i < 20 && !btn.classList.contains("is-saved"); i++) await new Promise((r) => setTimeout(r, 100));
    }
    return JSON.parse(localStorage.getItem("ft-crate") || "[]").map((t) => t.cid + ":" + t.t).join();
  });
  check(saved === "cdaudio0001:Song 1,cdsong00002:Song 2", "songs save to the crate like any other, number one as the copy that plays: " + saved);
  await page.click('#dBrowse .d-segbtn[data-period="week"]');
  await page.waitForFunction(() => firetable.discover.state().view === "charts", null, { timeout: 10000 }).catch(() => {});
  check(/#discover\/charts|\/music\/charts\//.test(page.url()) && await page.$eval('#dBrowse .d-segbtn[data-period="week"]', (b) => b.getAttribute("aria-pressed")).catch(() => "") === "true", "Week goes back to the week's chart: " + page.url());
  await page.click('#dBrowse .d-segbtn[data-period="countdown"]');
  await page.waitForSelector("#dBrowse .d-cdyears", { timeout: 15000 }).catch(() => {});
  check(/#discover\/countdown$/.test(page.url()), "and Countdown comes back to the list: " + page.url());
  await page.click('#dBrowse .d-cdyears a[href$="2019"]');
  await page.waitForFunction(() => /Worked out afterwards/.test(document.querySelector("#dBrowse .d-pagetext") ? document.querySelector("#dBrowse .d-pagetext").textContent : ""), null, { timeout: 15000 }).catch(() => {});
  check(/#discover\/countdown\/2019$/.test(page.url()) && /Worked out afterwards/.test(await text("#dBrowse .d-pagetext .d-fact")), "another year, a tap away, says it was worked out afterwards");
  await page.evaluate(() => { location.hash = "#discover"; });
  await page.waitForSelector('#dBrowse .d-head a[href$="#discover/countdown/2026"]', { timeout: 15000 }).catch(() => {});
  const shelf = await page.evaluate(() => {
    const a = document.querySelector('#dBrowse .d-head a[href$="#discover/countdown/2026"]'), sec = a && a.closest("section");
    return sec ? { head: sec.querySelector("h2").textContent, rows: sec.querySelectorAll(".pvbar").length, link: a.textContent } : null;
  });
  check(shelf && shelf.head === "The Indie Discotheque 100 · 2026" && shelf.rows === 5 && shelf.link === "The whole list", "Home: the latest list's top five, and the whole list a tap away: " + JSON.stringify(shelf));
  await shot("10-discover-home-shelf", "#dBrowse");

  console.log("-- a mod's tag fix shows on the list at once, in Discover and on its own page");
  await page.evaluate(() => { location.hash = "#discover/countdown/2026"; });
  await page.waitForSelector("#dBrowse .d-cdlist .pvbar", { timeout: 15000 }).catch(() => {});
  await put("/discover/fixes", { "1cdsong00003": { a: "Artist 3", t: "Song 3 (fixed)", at: now }, ss4: { a: "Artist Four", t: "Song 4", at: now } });
  await page.waitForFunction(() => /Song 3 \(fixed\)/.test(document.querySelector("#dBrowse .d-cdlist").textContent), null, { timeout: 15000 }).catch(() => {});
  const fixedRows = await page.$$eval("#dBrowse .d-cdlist .hist-entry", (rows) => rows.slice(2, 4).map((r) => r.querySelector(".hist-track-title").textContent + " / " + r.querySelector(".hist-track-artist").textContent));
  check(fixedRows[0] === "Song 3 (fixed) / Artist 3" && fixedRows[1] === "Song 4 / Artist Four", "Discover: by its upload, and by its track: " + JSON.stringify(fixedRows));
  await openPage(page, SITE + "countdown/?year=2026");
  await page.waitForSelector("#cdp-list .cdp-row", { timeout: 20000 }).catch(() => {});
  check(/Song 3 \(fixed\)/.test(await text("#cdp-list")) && /Artist Four/.test(await text("#cdp-list")), "the list's own page too");
  await put("/discover/fixes", null);
  await openPage(page, SITE + "#discover/countdown/2026");

  console.log("-- on the night, Discover's page fills in song by song");
  await put("/countdown/info", info({ status: "live", start: now - HOUR, midnight: now + 3 * HOUR, revealed: 30 }));
  const night = {};
  for (let r = 71; r <= 100; r++) night[r] = songs[r];
  await put("/countdown/years/2026", night);
  await page.evaluate(() => { location.hash = "#discover/countdown/2026"; });
  await page.waitForFunction(() => /still to come/.test((document.querySelector("#dBrowse .d-cdwait") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
  check(/Numbers 1 to 70 are still to come/.test(await text("#dBrowse .d-cdwait")) && await page.$$eval("#dBrowse .d-cdlist .pvbar", (r) => r.length) === 30, "what's still to come, then the 30 played");
  await put("/countdown/years/2026/70", { ...songs[70] });
  await page.waitForFunction(() => document.querySelectorAll("#dBrowse .d-cdlist .pvbar").length === 31, null, { timeout: 15000 }).catch(() => {});
  check(await page.$$eval("#dBrowse .d-cdlist .pvbar", (r) => r.length) === 31 && /Numbers 1 to 69/.test(await text("#dBrowse .d-cdwait")), "the next song shows as it plays");
  check(/Listen live/.test(await text("#dBrowse .d-pagetext .d-actions")), "with Listen live while it's on");

  check(!errors.length, "no script errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  check(!violations.length, "nothing the Content-Security-Policy blocks" + (violations.length ? ": " + violations.join(" | ") : ""));
} catch (e) {
  console.log("  FAIL " + (e.stack || e.message));
  failures++;
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? "\n" + failures + " COUNTDOWN CHECK(S) FAILED" : "\ncountdown: all passed");
process.exit(failures ? 1 : 0);
