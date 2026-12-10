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

  console.log("-- December's last 14 days: the note on the stage, a calendar page and the show's name");
  await put("/countdown/info", info({ start: now + 5 * DAY, midnight: now + 5 * DAY + 7 * HOUR }));
  await page.evaluate(() => { location.hash = "#live"; });
  await page.waitForSelector("#cd-pillWrap:not([hidden])", { timeout: 20000 }).catch(() => {});
  const day = await page.evaluate((ms) => new Intl.DateTimeFormat([], { day: "numeric", timeZone: "America/Chicago" }).format(new Date(ms)), now + 5 * DAY);
  check(await text("#cd-pillDay") === day && /^[A-Z]/.test(await text("#cd-pillMonth")), "its calendar page shows the date: " + await text("#cd-pillMonth") + " " + await text("#cd-pillDay"));
  check(await text("#cd-pillText") === "The Indie Discotheque 100", "and the show's name: " + await text("#cd-pillText"));
  check(/^New Year's Eve, .+: The Indie Discotheque 100, number one at midnight$/.test(await page.$eval("#cd-pill", (e) => e.getAttribute("aria-label")).catch(() => "")), "the whole sentence for screen readers");
  const room = await page.evaluate(() => {
    const p = document.getElementById("cd-pillWrap").getBoundingClientRect(), s = document.getElementById("djStage").getBoundingClientRect(), np = document.getElementById("npText").getBoundingClientRect();
    return { right: s.right - p.right, top: p.top - s.top, clear: np.right <= p.left };
  });
  check(room.right < 30 && room.top < 80, "top right of the stage, where the show's card will be: " + JSON.stringify(room));
  check(room.clear, "the song's words stop short of it");
  await shot("1-stage-week", "#djStage");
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
  check(/number one at midnight/.test(tt.sub) && tt.back === "cd-stage", "with a second line there; and back on the stage after");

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
  const songId = await page.evaluate((cid) => ftapi.db().ref("globalTracks/1" + cid + "/song").once("value").then((s) => s.val() || "u1" + cid), youtubeSong(now).cid);
  await put("/releaseInfo/" + songId, { y: 2007, alb: "In Ghost Colours", l: "Modular Recordings", cat: "MODCD050", cc: "AU", fix: { cat: "MODCD050X" } });
  await page.evaluate(() => firetable.discover.openFull());
  await page.waitForSelector("#pv-frelease:not([hidden])", { timeout: 15000 }).catch(() => {});
  check(/In Ghost Colours/.test(await text("#pv-frelease")) && /MODCD050X/.test(await page.$eval("#pv-frelease", (e) => e.getAttribute("aria-label")).catch(() => "")), "the full-screen player has it too, with a mod's fix: " + await text("#pv-frelease"));
  await shot("2b-full-release", "#pv-full");
  await page.evaluate(() => firetable.discover.closeFull());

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
  await put("/countdown/info", info({ status: "done", start: now - 9 * DAY, midnight: now - 8 * DAY, revealed: 100 }));
  await page.waitForFunction(() => { const w = document.getElementById("cd-pillWrap"); return !w || w.hidden; }, null, { timeout: 40000 }).catch(() => {});
  check(!(await visible("#cd-pillWrap")) && !(await page.$("#cd-promo")), "a week after, it has taken itself down");

  console.log("-- the list's page");
  const rows = {};
  for (let r = 1; r <= 100; r++) rows[r] = { rank: r, s: "s" + r, a: "Artist " + r, t: "Song " + r, type: 1, cid: "dQw4w9WgXcQ", why: "Played by " + (120 - r) + " DJs over 9 years", move: r % 4 ? 3 : "new", last: r + 3 };
  await put("/countdown/years/2026", rows);
  await openPage(page, SITE + "countdown/");
  await page.waitForSelector("#cdp-list .cdp-row", { timeout: 20000 }).catch(() => {});
  check(await page.$$eval("#cdp-list .cdp-row", (r) => r.length) === 100, "all 100, number one first");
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
  await put("/countdown/years/2019", { ...Object.fromEntries(Object.entries(rows).slice(0, 100)), about: { backfilled: true, at: now } });
  await openPage(page, SITE + "countdown/?year=2019");
  await page.waitForSelector("#cdp-list .cdp-row", { timeout: 20000 }).catch(() => {});
  check(/worked out afterwards from the room's history/.test(await text("#cdp-status")), "an earlier year says it was worked out afterwards");
  check(await page.$$eval("#cdp-years a", (a) => a.map((x) => x.textContent).join(",")) === "2026,2019", "every year has its link, newest first");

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
