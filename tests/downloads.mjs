// Downloads: what a visit downloads from the database, held to a budget.
//
// Firebase's free plan gives the room's database 10 GB of downloads a month,
// and counts every byte it sends to every browser. This opens the site in a
// busy room (40 people in, 60 chat lines, 120 plays, a 300-track list) as a
// visitor and as a member, and measures what the database sends
// (db-meter.mjs): on a first visit, on coming back, while the page just sits
// there as things happen in the room (someone arrives, a chat line, a song
// change…), and left open for an hour (what the site asks for by itself, on
// its timers, with the room quiet; and an hour of fifteen songs). Each is
// held to what's recorded in downloads.json:
//   - its bytes (a few percent of slack for timestamps)
//   - exactly which parts of the database it listens to and reads
// So a change that makes every visit download more, or makes every browser
// follow one more thing, fails here before it's live, and the record shows
// in review what each thing costs. Never deployed.
//
// Run (Java 21 for the emulators):
//   cd tests && npm ci && npm run downloads
//   npm run downloads -- --write      record today's (after a change made on purpose)
// It runs under the hostbot's database rules, as the rules suite does
// (HOSTBOT_RULES, or a firetable-hostbot checkout next to this repo).
// In a Claude cloud session, start the emulators without the proxy first, then:
//   NO_PROXY="localhost,127.0.0.1,::1" node downloads.mjs
// (CLAUDE.md, "Running the checks in a Claude cloud session").
// The room is far smaller than the real one in what the bot publishes
// (Discover's pages), so the bytes are for comparing, not a bill; the real
// figures are the hostbot's Database usage workflow.
import { readFileSync, writeFileSync, appendFileSync, existsSync } from "fs";
import { join, resolve } from "path";
import { chromium } from "playwright";
import { ROOT, policy, config, putAs, serveSite, launchOptions, sleep, authAccount, useAuthEmulator, logInAs, cachePictures, openPage, DB, AUTH } from "./harness.mjs";
import { livedIn, VIDS, art } from "./seed.mjs";
import { meter, settled } from "./db-meter.mjs";

const NS = "demo-downloads";
const put = putAs(NS);
const patch = (path, value) => fetch(DB + path + ".json?ns=" + NS, { method: "PATCH", headers: { Authorization: "Bearer owner" }, body: JSON.stringify(value) });
const PASSWORD = "downloads-pass-1";
const RECORD = new URL("./downloads.json", import.meta.url);
const WRITE = process.argv.includes("--write");
const SLACK = 0.03;   // over the record by more than this (and 64 bytes) fails
const SHRUNK = 0.10;  // under it by more than this: lower the record, so it holds
const BUSY = { online: 40, chat: 60, plays: 120, queue: 300 };

// The hostbot's rules, exactly as published: what a query downloads depends
// on their indexes (without one, the database sends the whole list and the
// browser picks from it), and a read they'd refuse costs nothing but shows
// nothing either.
const RULES = resolve(process.env.HOSTBOT_RULES || join(ROOT, "../firetable-hostbot/firebase-rules.json"));
if (!existsSync(RULES)) {
  console.error("No hostbot rules at " + RULES + ". Check out indiediscotheque/firetable-hostbot next to this repo, or set HOSTBOT_RULES.");
  process.exit(1);
}
const set = await fetch(DB + "/.settings/rules.json?ns=" + NS, { method: "PUT", headers: { Authorization: "Bearer owner" }, body: readFileSync(RULES) });
if (!set.ok) { console.error("The emulator refused the rules: " + await set.text()); process.exit(1); }

// ── the room on a busy night ────────────────────────────────────────────────
const now = Date.now();
const me = { email: "mira@downloads.test", name: "mira" };
me.uid = await authAccount(me.email, PASSWORD);
const { data } = livedIn(now, { member: me });
const pad = (n) => String(n).padStart(3, "0");
for (let i = 0; i < BUSY.online; i++) {
  data.users["guest" + pad(i)] = { username: "guest_" + pad(i), status: true, joined: now - i * 86400000, selectedList: "0",
    idle: { isIdle: i % 3 === 0, audio: 1, since: now - i * 60000 }, avatarStyle: "robohash:set1", offlineAt: now - 7200000 };
}
// someone who isn't in yet (arrives below)
data.users.late = { username: "late_one", status: false, joined: now - 86400000, selectedList: "0", idle: { isIdle: false, audio: 1, since: now - 3600000 }, avatarStyle: "robohash:set1", offlineAt: now - 3600000 };
for (let i = 0; i < BUSY.chat; i++) {
  const id = "guest" + pad(i % BUSY.online);
  data.chatData["line" + pad(i)] = { id, name: "guest_" + pad(i % BUSY.online), txt: "line " + i + " of the night, about as long as a chat line usually is", time: now - (BUSY.chat - i) * 30000 - 400000, feedID: "feed" + pad(i) };
  data.chatFeed["feed" + pad(i)] = { chatID: "line" + pad(i) };
}
for (let i = 0; i < BUSY.plays; i++) {
  const cid = VIDS[i % VIDS.length];
  data.songHistory["a" + pad(i)] = { type: 1, cid, artist: "Artist " + i, title: "A Song Called " + i, dj: "dj1", djid: "dj1", when: now - (BUSY.plays - i) * 240000 - 86400000, img: art(cid), url: "https://www.youtube.com/watch?v=" + cid };
}
data.queues[me.uid] = Object.fromEntries(Array.from({ length: BUSY.queue }, (_, i) => ["t" + pad(i), { type: 1, cid: VIDS[i % VIDS.length], name: "Artist " + i + " - A Song Called " + i }]));
await put("/", data);

// ── what happens in the room while a page sits there ────────────────────────
/** What the bot writes as one song ends and the next starts (firetable-hostbot app.js): song `i` of the night, started at `at`. */
function songChange(i, at) {
  const cid = VIDS[(i + 4) % VIDS.length], dj = i % 2 ? "dj1" : "dj2";
  const song = { type: 1, cid, title: "Next One " + i, artist: "Another Artist", started: at, duration: 240, djid: dj, djname: dj,
    url: "https://www.youtube.com/watch?v=" + cid, image: art(cid), postedDate: at };
  return patch("/", { songToPlay: song, playdex: i % 2, table: [{ name: "dj1", id: "dj1", plays: 2 + i }, { name: "dj2", id: "dj2", plays: 1 + i }],
    songBpm: { started: at, bpm: 121, src: "deezer" }, songFires: null,
    tagUpdate: { cid, adamData: { track_name: song.title, artist: song.artist, playcount: 12 } },
    ["songHistory/zNew" + pad(i)]: { type: 1, cid: "dQw4w9WgXcQ", artist: "Smoke Artist", title: "Smoke Song", dj: "dj1", djid: "dj1", when: at, img: art("dQw4w9WgXcQ") },
    "stage/online": BUSY.online + 6, colors: { color: "#1c5fcc", txt: "#fff" } });
}
const EVENTS = [
  ["someone arrives", () => put("/users/late/status", true)],
  ["they look at another tab", () => put("/users/late/idle", { isIdle: true, audio: 1, since: Date.now() })],
  ["they leave", () => patch("/users/late", { status: false, offlineAt: Date.now() })],
  ["someone types", async () => { await put("/typing/guest001", { name: "guest_001", at: Date.now() }); await sleep(400); await put("/typing/guest001", null); }],
  ["a chat line", () => patch("/", { "chatData/lineNew": { id: "guest002", name: "guest_002", txt: "one more line, about as long as a chat line usually is", time: Date.now(), feedID: "feedNew" }, "chatFeed/feedNew": { chatID: "lineNew" } })],
  ["a reaction to it", () => put("/chatData/lineNew/reactions/1f525/guest003", true)],
  ["a song change", () => songChange(1, Date.now())],
  ["the bot's heartbeat", () => put("/botSeen", Date.now())]
];

const happens = Object.fromEntries(EVENTS);
/** The tab goes behind another (or comes back), as the page sees it. */
const hide = (page) => page.evaluate(() => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
});
const show = (page) => page.evaluate(() => {
  delete document.hidden;
  delete document.visibilityState;
  document.dispatchEvent(new Event("visibilitychange"));
});

// ── measuring ───────────────────────────────────────────────────────────────
/** The same thing under one name whoever's signed in and whatever today is. */
const plain = (s) => s
  .split(me.uid).join("$me")
  .replace(/\/discover\/play\/[\w-]+/g, "/discover/play/$song")
  .replace(/\/chatData\/[\w-]+/g, "/chatData/$line")
  .replace(/\/onThisDay\/\d\d-\d\d/g, "/onThisDay/$today")
  .replace(/\/users\/(?!\$me)[\w-]+\//g, "/users/$someone/")
  .replace(/\/(countdown\/years)\/\d{4}/g, "/$1/$year");
/** ["a", "b", "a"] → { a: 2, b: 1 }, keys in order */
const tally = (list) => {
  const out = {};
  list.map(plain).sort().forEach((k) => { out[k] = (out[k] || 0) + 1; });
  return out;
};
const scene = (t) => ({ bytes: t.bytes, connections: t.connections, parts: Object.fromEntries(Object.entries(t.parts).sort((a, b) => b[1] - a[1])), listens: tally(t.listens), reads: tally(t.reads) });

const { server, SITE } = await serveSite({ csp: policy({ auth: true }), configJs: config(NS) });
const browser = await chromium.launch(launchOptions());
const got = {};

/** page -> its requests to the auth emulator still on their way (pages on a clock the test runs ahead) */
const signingIn = new WeakMap();

/**
 * Where a page's clock starts: two hours back, so that run ahead it's never past the database's own
 * time (the rules refuse a time from the future), and never where its two hours would cross midnight,
 * where Discover rightly asks for the new day's "On this day" (in CI, on UTC, any run from about
 * midnight to two). Then a whole day's span earlier, still in the past.
 */
const PAGE_SPAN = 140 * 60000; // the hour left open, the hour of songs, and the moments between
function clockStart() {
  const start = new Date(Date.now() - 125 * 60000);
  const midnight = new Date(start.getTime() + PAGE_SPAN);
  midnight.setHours(0, 0, 0, 0);
  return midnight > start ? new Date(midnight.getTime() - PAGE_SPAN) : start;
}

/** A page of the site, measured from its first request. */
async function open(address, { userAgent, clock } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...(userAgent ? { userAgent } : {}) });
  await cachePictures(context);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("  page error (" + address + "): " + e.message));
  // the page's timers on a clock the test can run ahead (clockStart)
  if (clock) {
    await page.clock.install({ time: clockStart() });
    const busy = new Set(), done = (r) => busy.delete(r);
    signingIn.set(page, busy);
    page.on("request", (r) => { if (r.url().startsWith(AUTH)) busy.add(r); });
    page.on("requestfinished", done);
    page.on("requestfailed", done);
  }
  const m = meter(page);
  await useAuthEmulator(page);
  await openPage(page, SITE + address);
  return { context, page, m };
}

/** The room's front door, as a visitor or a member: a first visit, the room going on around it, and coming back. */
async function visit(who) {
  const { context, page, m } = await open("");
  const signedIn = () => page.waitForFunction((u) => window.ftapi && ftapi.uid === u && ftapi.queueRef, me.uid, { timeout: 30000 });
  if (who === "member") {
    await logInAs(page, me.email, PASSWORD, me.uid);
    await page.waitForFunction((n) => document.querySelectorAll("#chats .chat").length >= n, 5, { timeout: 30000 }).catch(() => {});
  }
  await settled(m, { quiet: 4000 });
  got[who + ": first visit"] = scene(m.take());

  for (const [name, happen] of EVENTS) {
    await happen();
    await settled(m, { quiet: 1500, most: 10000 });
    got[who + ": " + name] = scene(m.take());
  }

  if (who === "member") {
    // typing shows only on a tab that's showing
    await hide(page);
    await settled(m, { quiet: 1000 });
    m.take();
    await happens["someone types"]();
    await settled(m, { quiet: 1500, most: 10000 });
    got["member: someone types, their tab behind another"] = scene(m.take());
    await show(page);
    await settled(m, { quiet: 1000 });
    m.take();
  }

  await reload(page);
  if (who === "member") await signedIn();
  await settled(m, { quiet: 4000 });
  got[who + ": back again"] = scene(m.take());

  if (who === "member") {
    // another list than the one they DJ from left open: coming back follows that one only
    await page.evaluate(() => firetable.ui.pickList("p1"));
    await settled(m, { quiet: 1500 });
    m.take();
    await reload(page);
    await signedIn();
    await settled(m, { quiet: 4000 });
    got["member: back again, another list open"] = scene(m.take());
  }
  await context.close();
}

/**
 * The page again, as a reload, waited for as a first visit is (openPage): its load event too, up to 15s.
 * What starts on load (a mod's tag fixes, js/discover-play.js) otherwise fell outside the measure
 * whenever a picture from a CDN was slow.
 */
async function reload(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("load", { timeout: 15000 }).catch(() => {});
}

/**
 * The hour runs on the page's own clock, in seconds: five minutes at a time, with a moment for what was asked to come back.
 * Each five minutes is run in steps shorter than the sign-in's own 30-second request timeout, and a request
 * to the auth emulator started in one step is answered before the next: run in one go, the page's clock
 * passed that timeout while the real request was still on its way, so a member's hourly token refresh
 * (and the database's re-auth, about 590 B) failed, retried, and fell in or out of the hour by chance.
 */
const STEP = 25000;
async function runAhead(page, minutes) {
  for (let done = 0; done < minutes; done += Math.min(5, minutes - done)) {
    const span = Math.min(5, minutes - done) * 60000;
    for (let t = 0; t < span; t += STEP) {
      await page.clock.runFor(Math.min(STEP, span - t));
      const busy = signingIn.get(page);
      for (let i = 0; busy && busy.size && i < 100; i++) await sleep(50);
    }
    await sleep(400);
  }
}

/**
 * A page left open for an hour: what the site asks for by itself, on its
 * timers, and what an hour of the room costs each open page. A read on a
 * timer, or a little more a song, is paid by every open page all day.
 * - the room quiet (nobody on the decks), so nothing happens at all
 * - fifteen songs, as the bot writes them. A member's listening log
 *   (js/listen-log.js) writes only while a player really sounds, which
 *   differs from one machine to the next, so here the room counts as
 *   sounding whenever it has a song.
 */
async function leftOpen(who) {
  await put("/songToPlay", null);
  const { context, page, m } = await open("", { clock: true });
  if (who === "member") {
    await logInAs(page, me.email, PASSWORD, me.uid);
    await page.waitForFunction((n) => document.querySelectorAll("#chats .chat").length >= n, 5, { timeout: 30000 }).catch(() => {});
  }
  await settled(m, { quiet: 4000 });
  m.take();
  await runAhead(page, 60);
  await settled(m, { quiet: 2000 });
  got[who + ": an hour left open, the room quiet"] = scene(m.take());

  await page.evaluate(() => { firetable.lastfm._hearing = () => firetable.lastfm._livePlay(); });
  for (let i = 0; i < 15; i++) {
    await songChange(i, await page.evaluate(() => ftapi.now())); // the room's time, as this page has it
    await settled(m, { quiet: 600, most: 5000 });
    await runAhead(page, 4);
  }
  await settled(m, { quiet: 2000 });
  got[who + ": an hour in the room, 15 songs"] = scene(m.take());
  await context.close();
}

/** Straight to a page of the library (where a search engine's link lands), as a person and as a search engine's robot. */
async function landing() {
  const person = await open("music/artists/alpha/");
  await settled(person.m, { quiet: 4000 });
  got["visitor: lands on an artist's page"] = scene(person.m.take());
  await person.context.close();

  const robot = await open("music/artists/alpha/", { userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" });
  await settled(robot.m, { quiet: 4000 });
  got["a search engine's robot: lands on an artist's page"] = scene(robot.m.take());
  // …and a person whose browser was taken for one: the first move of the mouse connects
  await robot.page.mouse.move(200, 200);
  await robot.page.mouse.move(240, 260);
  await settled(robot.m, { quiet: 4000 });
  got["taken for a robot: the mouse moves"] = scene(robot.m.take());
  await robot.context.close();
}

/** Pages nobody is looking at (js/ft-connection.js): one opened behind another tab, and a guest's left hidden. */
async function unseen() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await cachePictures(context);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("  page error (unseen): " + e.message));
  await page.addInitScript(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  });
  const m = meter(page);
  await useAuthEmulator(page);
  await openPage(page, SITE);
  await settled(m, { quiet: 4000 });
  got["a tab nobody has looked at yet"] = scene(m.take());
  await show(page);
  await settled(m, { quiet: 4000 });
  got["…looked at for the first time"] = scene(m.take());

  // a guest's page behind another tab: while the room can sound on it, it stays connected…
  await page.evaluate(() => { ftapi.connection.idleAfter = 300; document.body.classList.remove("media-blocked"); });
  await hide(page);
  await sleep(1500);
  const stays = await page.evaluate(() => !ftapi.connection.held());
  // …and once it can't (the browser holds the sound back until a tap), after half an hour (here, a moment) it lets go
  await page.evaluate(() => document.body.classList.add("media-blocked"));
  await page.waitForFunction(() => ftapi.connection.held(), null, { timeout: 10000 });
  if (!stays) { console.error("A guest's hidden tab the room sounds on let go of its connection."); process.exit(1); }
  m.take();
  await happens["a song change"]();
  await happens["someone arrives"]();
  await settled(m, { quiet: 1500, most: 10000 });
  got["a guest's tab left behind: a song change, someone arrives"] = scene(m.take());
  await show(page);
  await settled(m, { quiet: 4000 });
  got["…looked at again"] = scene(m.take());
  await context.close();
}

// the room as it was, for the next visitor
const reset = async () => {
  await put("/", data);
  await sleep(300);
};
await visit("visitor");
await reset();
await visit("member");
await reset();
await landing();
await reset();
await unseen();
await reset();
await leftOpen("visitor");
await leftOpen("member");
await browser.close();
server.close();

// ── the record ──────────────────────────────────────────────────────────────
const kb = (n) => (n < 1024 ? n + " B" : (n / 1024).toFixed(1) + " KB");
const rows = Object.entries(got).map(([name, s]) => "| " + name + " | " + kb(s.bytes) + " | " + s.connections + " | " + Object.values(s.listens).reduce((a, b) => a + b, 0) + " | " +
  Object.entries(s.parts).filter(([k]) => k !== "(protocol)").slice(0, 4).map(([k, v]) => k + " " + kb(v)).join(", ") + " |");
const table = ["## What a visit downloads from the database (a busy room: " + BUSY.online + " in, " + BUSY.chat + " chat lines)", "",
  "| | downloaded | connections opened | listeners opened | mostly |", "|---|---:|---:|---:|---|", ...rows, ""].join("\n");
console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table + "\n");

if (WRITE) {
  writeFileSync(RECORD, JSON.stringify({ "//": "What each visit and each thing that happens in the room downloads from the database, in a busy test room: bytes, and what's listened to and read (cd tests && npm run downloads; -- --write after a change made on purpose). CLAUDE.md, \"Database downloads\"", ...got }, null, 2) + "\n");
  console.log("Recorded in tests/downloads.json.");
  process.exit(0);
}

const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, "utf8")) : {};
const problems = [];
const differ = (kind, name, was, is) => {
  for (const k of new Set([...Object.keys(was || {}), ...Object.keys(is || {})])) {
    const a = (was || {})[k] || 0, b = (is || {})[k] || 0;
    if (b > a) problems.push(name + ": " + (a ? "now " + b + " times, was " + a + ": " : "new: ") + kind + " " + k);
    if (b < a) problems.push(name + ": " + (b ? "now " + b + " times, was " + a : "gone") + ": " + kind + " " + k + " (good: record it with --write)");
  }
};
for (const [name, s] of Object.entries(got)) {
  const r = record[name];
  if (!r) { problems.push(name + ": not in the record yet (--write)"); continue; }
  if (s.bytes > r.bytes * (1 + SLACK) + 64) {
    const grew = Object.entries(s.parts).map(([k, v]) => [k, v - ((r.parts || {})[k] || 0)]).filter(([, d]) => d > 32).sort((a, b) => b[1] - a[1]);
    problems.push(name + ": downloads " + kb(s.bytes) + ", the record is " + kb(r.bytes) + " (more under: " + (grew.map(([k, d]) => k + " +" + kb(d)).join(", ") || "all of it a little") + ")");
  } else if (s.bytes < r.bytes * (1 - SHRUNK) - 64) {
    problems.push(name + ": downloads " + kb(s.bytes) + ", well under the record's " + kb(r.bytes) + " (good: record it with --write, so it holds)");
  }
  if (s.connections > (r.connections || 0)) problems.push(name + ": opens " + s.connections + " connections, the record is " + (r.connections || 0) + " (the free plan has 100 at once)");
  if (s.connections < (r.connections || 0)) problems.push(name + ": opens " + s.connections + " connections, fewer than the record's " + r.connections + " (good: record it with --write)");
  differ("listens to", name, r.listens, s.listens);
  differ("reads", name, r.reads, s.reads);
}
for (const name of Object.keys(record)) if (name !== "//" && !got[name]) problems.push(name + ": in the record, no longer measured");

if (problems.length) {
  console.error("\nDownloads differ from tests/downloads.json:\n  " + problems.join("\n  ") +
    "\n\nEvery byte here is sent to every visitor, out of 10 GB a month. If the change is meant, record it (npm run downloads -- --write) and say why in the pull request; if not, load it on first use, follow less of it, or keep a copy (CLAUDE.md, \"Database downloads\").");
  process.exit(1);
}
console.log("Downloads match tests/downloads.json.");
