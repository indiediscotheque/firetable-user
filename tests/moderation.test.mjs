// Unit tests for the room's moderation on the site: what holds a message back
// (js/chat-gate.js, matching the hostbot's database rules), the mods' chat
// commands and card menu (js/mod-kit.js), the mod log's sentences
// (js/mod-safety.js), and Hop on while the decks are locked
// (js/stage-deck.js). They run the site's own code in the page, as
// unit.test.mjs does. No emulator needed.
//   cd tests && npm ci && node --test moderation.test.mjs
// Never deployed. CI: .github/workflows/smoke.yml (npm run unit)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { policy, config, serveSite, launchOptions, openPage } from "./harness.mjs";

let browser, page, server;
const errors = [];

before(async () => {
  const site = await serveSite({ csp: policy(), configJs: config("demo-unit") });
  server = site.server;
  browser = await chromium.launch(launchOptions());
  page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await openPage(page, site.SITE);
  await page.waitForFunction(() => window.firetable && firetable.started && firetable.chatGate, null, { timeout: 30000 });
  // the mods' scripts, as js/lazy.js loads them (their init isn't run: no database here)
  await page.evaluate(() => Promise.all([ftLazy.own("modactions-js", "js/mod-actions.js"), ftLazy.own("modkit-js", "js/mod-kit.js"), ftLazy.own("modsafety-js", "js/mod-safety.js")]));
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** Run fn(...args) in the page; returns its (serializable) result. */
const run = (fn, ...args) => page.evaluate(([src, a]) => (0, eval)("(" + src + ")")(...a), [fn.toString(), args]);

const NOW = 1_800_000_000_000;
const base = { staff: false, resident: false, now: NOW, muteUntil: null, joined: NOW - 86400000, settings: {}, lastSent: 0 };

test("chat-gate: why a message is held back, in order (muted, new account, slow mode, links)", async () => {
  const r = await run((b) => {
    const G = firetable.chatGate, s = (o) => Object.assign({}, b, o);
    return {
      free: G.reason(b, "hello"),
      muted: G.reason(s({ muteUntil: b.now + 600000 }), "hello"),
      mutedOver: G.reason(s({ muteUntil: b.now - 1 }), "hello"),
      staffMuted: G.reason(s({ staff: true, muteUntil: b.now + 600000, settings: { slowSeconds: 30, linksModsOnly: true } }), "x.com"),
      newbie: G.reason(s({ joined: b.now - 3 * 60000, settings: { newAccountMinutes: 10 } }), "hello"),
      noJoined: G.reason(s({ joined: null, settings: { newAccountMinutes: 60 } }), "hello"),
      oldEnough: G.reason(s({ joined: b.now - 11 * 60000, settings: { newAccountMinutes: 10 } }), "hello"),
      slow: G.reason(s({ lastSent: b.now - 12000, settings: { slowSeconds: 30 } }), "hello"),
      slowDone: G.reason(s({ lastSent: b.now - 30000, settings: { slowSeconds: 30 } }), "hello"),
      link: G.reason(s({ settings: { linksModsOnly: true } }), "look at example.com now"),
      gif: G.reason(s({ settings: { linksModsOnly: true } }), "https://static.klipy.com/ii/abc/de/f.gif"),
      // bot commands: only hopping on is held back, and a mute doesn't stop it
      botMuted: G.reason(s({ muteUntil: b.now + 600000 }), "!addme", "bot"),
      botLocked: G.reason(s({ settings: { decksLocked: true } }), "!addme", "bot"),
      botResident: G.reason(s({ resident: true, settings: { decksLocked: true } }), "!addme", "bot"),
      botNew: G.reason(s({ joined: b.now - 60000, settings: { newAccountMinutes: 10 } }), "!addme", "bot"),
      botStepDown: G.reason(s({ joined: b.now - 60000, settings: { newAccountMinutes: 10, decksLocked: true } }), "!removeme", "bot"),
      react: G.reason(s({ lastSent: b.now, settings: { slowSeconds: 30 } }), "", "react"),
      reactMuted: G.reason(s({ muteUntil: b.now + 600000 }), "", "react")
    };
  }, base);
  assert.equal(r.free, "");
  assert.match(r.muted, /^You're muted until .+\.$/);
  assert.equal(r.mutedOver, "");
  assert.equal(r.staffMuted, "", "mods are never held back");
  assert.equal(r.newbie, "New accounts can chat in 7 minutes.");
  assert.equal(r.noJoined, "New accounts can chat in 1 hour.", "no join date counts as new, as in the rules");
  assert.equal(r.oldEnough, "");
  assert.equal(r.slow, "Slow mode: you can send another message in 18 seconds.");
  assert.equal(r.slowDone, "");
  assert.equal(r.link, "Only mods can post links here right now.");
  assert.equal(r.gif, "", "a GIF from the picker on its own is fine");
  assert.equal(r.botMuted, "", "someone muted can still hop on");
  assert.match(r.botLocked, /decks are locked/);
  assert.equal(r.botResident, "");
  assert.equal(r.botNew, "New accounts can hop on the decks in 9 minutes.");
  assert.equal(r.botStepDown, "");
  assert.equal(r.react, "", "slow mode doesn't stop a reaction");
  assert.match(r.reactMuted, /muted/);
});

test("chat-gate: links as the database rules see them", async () => {
  const cases = {
    "http://x": true, "see https://a.b/c": true, "www.thing": true, "go to example.com": true, "example.com.": true, "bit.ly/abc": true,
    "radio.fm": true, "EXAMPLE.COM": true, "hello there": false, "a.b": false, "version 1.2.3": false, "i.e. no": false, "comedy.compiler": false,
    "https://media2.giphy.com/media/abc/giphy.gif": false, "https://i.giphy.com/abc.gif": false, "https://static.klipy.com/a.gif and more": true
  };
  const got = await run((list) => Object.fromEntries(list.map((t) => [t, firetable.chatGate.hasLink(t)])), Object.keys(cases));
  assert.deepEqual(got, cases);
});

test("chat-gate: waits and times in words", async () => {
  const r = await run(() => {
    const G = firetable.chatGate;
    const today = new Date(); today.setHours(21, 45, 0, 0);
    return { w: [1, 999, 1000, 45000, 60000, 61000, 3600000, 5400000].map(G.wait), today: G.when(today.getTime()), later: G.when(today.getTime() + 3 * 86400000) };
  });
  assert.deepEqual(r.w, ["1 second", "1 second", "1 second", "45 seconds", "1 minute", "2 minutes", "1 hour", "2 hours"]);
  assert.match(r.today, /^9:45\s?PM$/);
  assert.match(r.later, /, 9:45\s?PM$/);
});

test("mod-kit: /mute's name and how long, durations", async () => {
  const r = await run(() => {
    const K = firetable.modKit;
    return {
      plain: K.parseMute("eve"), at: K.parseMute("@Some Name 1h"), day: K.parseMute("eve 1d"), five: K.parseMute("eve 5m"),
      notTime: K.parseMute("dj 2"), words: K.parseDuration("15 minutes"), secs: K.parseDuration("90s"),
      tooLong: K.parseDuration("8d"), zero: K.parseDuration("0m"), junk: K.parseDuration("soon")
    };
  });
  assert.deepEqual(r.plain, { name: "eve", ms: 900000, label: "15 minutes" });
  assert.deepEqual(r.at, { name: "Some Name", ms: 3600000, label: "1 hour" });
  assert.deepEqual(r.day, { name: "eve", ms: 86400000, label: "1 day" });
  assert.equal(r.five.label, "5 minutes");
  assert.equal(r.notTime.name, "dj 2", "a name ending in a number isn't a duration");
  assert.deepEqual(r.words, { ms: 900000, label: "15 minutes" });
  assert.equal(r.secs.label, "90 seconds");
  assert.equal(r.tooLong, null);
  assert.equal(r.zero, null);
  assert.equal(r.junk, null);
});

test("mod-kit: the card's menu: no mute or Resident DJ for mods, waitlist moves by place", async () => {
  const r = await run(() => {
    const K = firetable.modKit, saved = { users: ftapi.users, wl: firetable.waitlistData, mutes: K.mutes };
    ftapi.users = { eve: { username: "eve" }, res: { username: "res", resident: true }, mo: { username: "mo", mod: true }, bot: { username: "bot", hostbot: true } };
    firetable.waitlistData = { a: { id: "res" }, b: { id: "eve" }, c: { id: "mo" } };
    K.mutes = { eve: { until: ftapi.now() + 60000 } };
    const ids = (uid) => K.cardItems(uid).map((i) => i[0]);
    const out = { eve: ids("eve"), res: ids("res"), mo: ids("mo"), bot: ids("bot"), byName: K.uidByName("@EVE"), staff: [K.isStaff("mo"), K.isStaff("bot"), K.isStaff("eve")] };
    ftapi.users = saved.users; firetable.waitlistData = saved.wl; K.mutes = saved.mutes;
    return out;
  });
  assert.deepEqual(r.eve, ["unmute", "mute:15m", "mute:1h", "mute:1d", "resident", "move:top", "move:1", "move:3"]);
  assert.deepEqual(r.res, ["mute:15m", "mute:1h", "mute:1d", "unresident", "move:2"]);
  assert.deepEqual(r.mo, ["move:top", "move:2"]);
  assert.deepEqual(r.bot, []);
  assert.equal(r.byName, "eve");
  assert.deepEqual(r.staff, [true, true, false]);
});

test("mod-safety: the mod log in sentences", async () => {
  const r = await run(() => {
    const who = (uid) => ({ m1: "modsy", u1: "fan" })[uid] || "someone";
    const say = (e) => firetable.modSafety.sentence(e, who);
    return [
      say({ act: "mute", by: "m1", who: "u1", detail: "15 minutes" }),
      say({ act: "unmute", by: "m1", who: "u1", name: "fan" }),
      say({ act: "slow", by: "m1", detail: "30 seconds" }),
      say({ act: "slow", by: "m1", detail: "off" }),
      say({ act: "newaccount", by: "m1", detail: "1 hour" }),
      say({ act: "links", by: "m1", detail: "on" }),
      say({ act: "delete", by: "m1", who: "u1", detail: "rude words" }),
      say({ act: "move", by: "m1", who: "u1", name: "fan", detail: "place 3 to 1" }),
      say({ act: "lock", by: "m1" }),
      say({ act: "maxlength", by: "m1", detail: "10 minutes" }),
      say({ act: "filter", by: "bot", who: "u1", name: "fan", detail: "badword" }),
      say({ act: "skip", by: "m1" })
    ];
  });
  assert.deepEqual(r, [
    "modsy muted fan for 15 minutes", "modsy unmuted fan", "modsy set slow mode to 30 seconds", "modsy turned slow mode off",
    "modsy made new accounts wait 1 hour", "modsy allowed links from mods only", "modsy hid a message from fan: “rude words”",
    "modsy moved fan in the waitlist (place 3 to 1)", "modsy locked the decks", "modsy set the longest track to 10 minutes",
    "The word filter hid a message from fan (badword)", "modsy: skip"
  ]);
});

test("stage-deck: Hop on while the decks are locked: off, and why, for members; on for mods and Resident DJs", async () => {
  const r = await run(() => {
    const saved = { uid: ftapi.uid, users: ftapi.users, set: ftapi.roomSettings, isMod: ftapi.isMod };
    const html = (users, settings) => {
      ftapi.uid = "me"; ftapi.users = users; ftapi.roomSettings = settings; ftapi.isMod = false;
      const box = document.createElement("div");
      box.innerHTML = firetable.deck.hopOn("addmeButt");
      const b = box.firstChild;
      return { text: b.textContent.trim(), disabled: b.disabled, title: b.title };
    };
    const out = {
      open: html({ me: { username: "me" } }, {}),
      locked: html({ me: { username: "me" } }, { decksLocked: true }),
      resident: html({ me: { username: "me", resident: true } }, { decksLocked: true }),
      mod: html({ me: { username: "me", mod: true } }, { decksLocked: true })
    };
    ftapi.uid = saved.uid; ftapi.users = saved.users; ftapi.roomSettings = saved.set; ftapi.isMod = saved.isMod;
    return out;
  });
  assert.deepEqual(r.open, { text: "Hop on queue_music", disabled: false, title: "" });
  assert.equal(r.locked.disabled, true);
  assert.match(r.locked.text, /^Decks locked/);
  assert.match(r.locked.title, /mods and resident DJs/);
  assert.equal(r.resident.disabled, false);
  assert.equal(r.mod.disabled, false);
});

test("no page errors", () => {
  assert.deepEqual(errors, []);
});
