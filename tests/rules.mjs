// Rules test: the site's own reads and writes against the hostbot's real
// database rules (firetable-hostbot/firebase-rules.json), as real signed-in
// accounts in the auth emulator. smoke.mjs runs on open rules with a pretend
// sign-in, so it can't see a write the rules refuse; this can. Fails on any
// "permission_denied" from the database, and lists the paths.
//
// Run (needs Java 21 for the emulators, and the hostbot's rules):
//   cd tests && npm ci && HOSTBOT_RULES=../../firetable-hostbot/firebase-rules.json npm run rules
// HOSTBOT_RULES defaults to a firetable-hostbot checkout next to this repo.
// Never deployed. CI: .github/workflows/smoke.yml
import { readFileSync, existsSync } from "fs";
import { join, resolve } from "path";
import { SourceMap } from "module";
import { chromium } from "playwright";
import { ROOT, DB, AUTH, policy, config, putAs, serveSite, launchOptions, sleep, authAccount, useAuthEmulator, logInAs, openPage, stubAvatars } from "./harness.mjs";

const NS = "demo-rules";
const put = putAs(NS);
const RULES = resolve(process.env.HOSTBOT_RULES || join(ROOT, "../firetable-hostbot/firebase-rules.json"));
if (!existsSync(RULES)) {
  console.error("No hostbot rules at " + RULES + ". Check out indiediscotheque/firetable-hostbot next to this repo, or set HOSTBOT_RULES.");
  process.exit(1);
}

// The hostbot's rules, exactly as published
const set = await fetch(DB + "/.settings/rules.json?ns=" + NS, { method: "PUT", headers: { Authorization: "Bearer owner" }, body: readFileSync(RULES) });
if (!set.ok) { console.error("The emulator refused the rules: " + await set.text()); process.exit(1); }

/** A real account in the auth emulator (made, or reused from an earlier run); resolves its uid. */
const account = (email) => authAccount(email, "rules-pass-1");
await fetch(AUTH + "/emulator/v1/projects/" + NS + "/accounts", { method: "DELETE" }).catch(() => {});
const FAN = await account("fan@rules.test");
const MOD = await account("modsy@rules.test");

// The room as the bot leaves it, with a member (fan) and a mod (modsy)
const now = Date.now();
await put("/", {
  users: {
    [FAN]: { username: "fan" }, [MOD]: { username: "modsy", mod: true },
    dj1: { username: "dj1", status: true }, bot: { username: "bot", hostbot: true }
  },
  nameClaim: { fan: FAN, modsy: MOD, dj1: "dj1", bot: "bot" },
  table: [{ name: "dj1", id: "dj1", plays: 1 }], playdex: 0, playlimit: 2,
  songToPlay: { type: 1, cid: "dQw4w9WgXcQ", title: "Rules Song", artist: "Rules Artist", started: now, duration: 300, djid: "dj1", djname: "dj1" },
  cards: { card1: { owner: FAN, cardnum: 1, djid: "dj1", djname: "dj1", artist: "Old Artist", title: "Old Title" },
    card2: { owner: MOD, cardnum: 2, djid: "dj1", djname: "dj1", artist: "Mod Artist", title: "Mod Title" }, card3: { owner: MOD, cardnum: 3, djid: "dj1", djname: "dj1" } },
  // what the bot writes for the card case's extras (js/card-more.js): read by anyone
  cardOfWeek: { card: "card2", owner: MOD, ownerName: "modsy", wants: 1, at: now, week: "2026-W50" }, cardSets: { dj1: { name: "dj1", printed: 3 } },
  chatData: { other1: { id: "dj1", name: "dj1", txt: "hello room", time: now, feedID: "fother1" } },
  chatFeed: { fother1: { chatID: "other1" } },
  songHistory: { h1: { type: 1, cid: "dQw4w9WgXcQ", artist: "Old Artist", title: "Old Title", dj: "dj1", djid: "dj1", when: now - 60000 } },
  globalTracks: { "1dQw4w9WgXcQ": { artist: "Old Artist", title: "Old Title" } },
  mentions: { [FAN]: { m1: { from: "dj1", fromId: "dj1", txt: "@fan hi", time: now, read: false } } },
  pushKey: "B" + "A".repeat(86)
});

const CSP = policy({ auth: true });
const { server, SITE } = await serveSite({ csp: CSP, configJs: config(NS) });
const browser = await chromium.launch(launchOptions());

let failures = 0;
const check = (ok, msg) => { console.log((ok ? "  PASS " : "  FAIL ") + msg); if (!ok) failures++; };

/** A page signed in as `email`, recording every read or write the database refuses. */
async function signedIn(email, uid) {
  const ctx = await browser.newContext();
  await stubAvatars(ctx);
  const page = await ctx.newPage();
  const denied = [], errors = [];
  page.on("console", (m) => { if (/permission[_ ]denied/i.test(m.text())) denied.push(m.text().replace(/^.*FIREBASE WARNING:\s*/, "")); });
  page.on("pageerror", (e) => errors.push(e.message));
  await useAuthEmulator(page);
  await openPage(page, SITE);
  await logInAs(page, email, "rules-pass-1", uid);
  await sleep(1500); // presence, idle, join date, playlist and inbox listeners settle
  return { page, denied, errors };
}

/** Run a step in the page and give its writes time to be answered. */
async function step(s, name, fn, arg) {
  const before = s.denied.length;
  let threw = null;
  try { await s.page.evaluate(fn, arg); } catch (e) { threw = e.message.split("\n")[0]; }
  await sleep(700);
  const now = s.denied.slice(before);
  check(!threw && !now.length, name + (threw ? " (threw: " + threw + ")" : "") + (now.length ? " — refused: " + [...new Set(now)].join("; ") : ""));
}

/**
 * A write or read the rules must refuse. `fn` returns a promise from the site's own code: "refused" when
 * it fails with permission_denied. Its refusal is expected, so it isn't counted against the other steps.
 */
async function refused(s, name, fn, arg) {
  const before = s.denied.length;
  let result;
  try { result = await s.page.evaluate(fn, arg); } catch (e) { result = "threw: " + e.message.split("\n")[0]; }
  await sleep(500);
  s.denied.length = before;
  check(result === "refused", "refused, as it should be: " + name + (result === "refused" ? "" : " (" + result + ")"));
}
/**
 * In the page: the card case's extras and the larger view's wants and trades (js/card-more.js,
 * js/card-offer.js, js/card-trades.js), and ftOutcome: a promise's outcome, as `refused` reads it.
 */
const loadCards = async () => {
  window.ftOutcome = (p) => Promise.resolve(p).then(() => "allowed", (e) => (/permission/i.test((e && (e.code || e.message)) || "") ? "refused" : "failed: " + (e && e.message)));
  await ftLazy.own("cardmore-js", "js/card-more.js");
  await Promise.all([ftLazy.own("cardoffer-js", "js/card-offer.js"), ftLazy.own("cardtrades-js", "js/card-trades.js")]);
};
/** In the page: your open offer's id (the first). */
const openOffer = (side) => ftapi.db().ref("cardTrades").orderByChild(side).equalTo(ftapi.uid).once("value").then((s) => { const t = s.val() || {}; return Object.keys(t).find((k) => t[k].state === "open"); });

try {
  console.log("-- a member (rules: " + RULES + ")");
  const fan = await signedIn("fan@rules.test", FAN);
  check(!fan.denied.length, "signing in: presence, idle, join date, playlist, inbox" + (fan.denied.length ? " — refused: " + [...new Set(fan.denied)].join("; ") : ""));
  fan.denied.length = 0;

  // the test itself: a refused write, even one whose error is caught, is seen
  await fan.page.evaluate(() => ftapi.db().ref("table").set({ hijack: true }).catch(() => {}));
  await sleep(700);
  check(fan.denied.some((d) => /\/table/.test(d)), "a write the rules refuse is caught by this test (" + fan.denied.join("; ") + ")");
  fan.denied.length = 0;

  await step(fan, "chat: send a message (message and feed entry in one write)", () => ftapi.actions.sendChat("hello from the rules test"));
  await step(fan, "chat: reply to a message (replyTo, js/chat-reply.js)", async () => {
    const R = firetable.chatReply;
    R.start("other1");
    for (let i = 0; i < 50 && !(R.compose && R.compose.pending); i++) await new Promise((r) => setTimeout(r, 100));
    if (!R.compose || R.compose.pending !== "other1") throw new Error("the reply didn't start");
    for (let i = 0; i < 50 && document.activeElement.id !== "newchat"; i++) await new Promise((r) => setTimeout(r, 100));
    if (document.activeElement.id !== "newchat") throw new Error("the chat box didn't take the focus");
    await R.send("a reply from the rules test");
  });
  await step(fan, "chat: edit your message (text, edited and the feed's mark in one write; everyone's chat redraws it, js/chat-edit.js)", async () => {
    const E = firetable.chatEdit, box = document.getElementById("newchat");
    const wait = async (fn) => { for (let i = 0; i < 50 && !fn(); i++) await new Promise((r) => setTimeout(r, 100)); return fn(); };
    await ftapi.actions.sendChat("to be edited by the rules test");
    const id = await wait(() => { const l = E.latest() && document.getElementById("chattxt" + E.latest()); return l && l.textContent.startsWith("to be edited") && E.latest(); });
    if (!id) throw new Error("no ✎ on your own message");
    E.start(id);
    if (!(await wait(() => E.pending()))) throw new Error("the edit didn't start");
    if (box.value !== "to be edited by the rules test") throw new Error("the box has " + JSON.stringify(box.value));
    box.value = "edited by the rules test";
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const line = await wait(() => { const l = document.getElementById("chattxt" + id); return l && l.querySelector(".chatEdited") && l; });
    if (!line || !line.textContent.startsWith("edited by the rules test")) throw new Error("the edit wasn't drawn: " + (line && line.textContent));
  });
  await step(fan, "chat: a bot command", () => ftapi.actions.sendBotCommand("!rulescheck"));
  await step(fan, "chat: typing, then stop", async () => { firetable.actions.setTyping(true); await new Promise((r) => setTimeout(r, 300)); firetable.actions.setTyping(false); });
  await step(fan, "chat: still typing (just the time refreshed), then stop", async () => {
    firetable.actions.setTyping(true);
    await new Promise((r) => setTimeout(r, 300));
    firetable.typing.last -= 6000; // as if 6 s had passed
    firetable.actions.setTyping(true);
    await new Promise((r) => setTimeout(r, 300));
    firetable.actions.setTyping(false);
  });
  await step(fan, "chat: react, then take it back", async () => {
    firetable.actions.toggleReaction("other1", "fire");
    await new Promise((r) => setTimeout(r, 500));
    firetable.ui.renderReactions("other1", { fire: { [ftapi.uid]: true } });
    firetable.actions.toggleReaction("other1", "fire");
  });
  await step(fan, "mentions: mark read, delete one", async () => {
    await ftapi.db().ref("mentions/" + ftapi.uid + "/m1/read").set(true);
    if (firetable.actions.markInboxRead) firetable.actions.markInboxRead();
    await ftapi.db().ref("mentions/" + ftapi.uid + "/m1").remove();
  });

  await step(fan, "playlists: make a list, add tracks, reorder, shuffle, delete a track", async () => {
    const id = ftapi.actions.createList("Rules list");
    window.__list = id;
    ftapi.actions.switchList(id);
    await new Promise((r) => setTimeout(r, 300));
    await new Promise((r) => ftapi.actions.addToList(1, "Artist A - Song A", "aaaaaaaaaaa", id, r, "https://i.ytimg.com/vi/aaaaaaaaaaa/mqdefault.jpg", "https://www.youtube.com/watch?v=aaaaaaaaaaa"));
    await new Promise((r) => ftapi.actions.addToList(1, "Artist B - Song B", "bbbbbbbbbbb", id, r));
    await new Promise((r) => ftapi.actions.addTrackToTop(ftapi.lookup.listRef(id), { type: 2, name: "Artist C - Song C", cid: 123456, url: "https://soundcloud.com/a/c" }, null, null, r));
    const keys = await ftapi.lookup.listRef(id).once("value").then((s) => Object.keys(s.val() || {}));
    ftapi.actions.moveTrackToBottom(keys[0], () => {});
    await new Promise((r) => setTimeout(r, 300));
    ftapi.actions.shuffleList();
    await new Promise((r) => setTimeout(r, 300));
    const now = await ftapi.lookup.listRef(id).once("value").then((s) => Object.keys(s.val() || {}));
    ftapi.actions.reorderList(now.slice().reverse());
    await new Promise((r) => setTimeout(r, 300));
    await new Promise((r) => ftapi.actions.deleteTrack(now[0], r));
  });
  await step(fan, "playlists: rename, order, format and default in your preferences", async () => {
    await firetable.actions.renameList(window.__list, "Rules list renamed");
    await firetable.actions.renameList("0", "My default");
    await firetable.actions.savePlaylistPrefs({ ["order/" + window.__list]: 1, ["format/" + window.__list]: "ytm", defaultList: window.__list });
  });
  await step(fan, "playlists: the DJ list, merge, de-duplicate, swap a flagged track and undo", async () => {
    ftapi.actions.switchDjList(window.__list);
    await new Promise((r) => ftapi.actions.addToList(1, "Artist A - Song A", "aaaaaaaaaaa", "0", r));
    await new Promise((r) => ftapi.actions.addToList(1, "Artist D - Song D", "ddddddddddd", "0", r));
    await new Promise((r) => ftapi.actions.mergeLists("0", window.__list, r));
    await new Promise((r) => ftapi.actions.removeDuplicatesFromList(window.__list, r));
    // merged in, and each track there once (both saved as single writes)
    const merged = Object.values((await ftapi.lookup.listRef(window.__list).once("value")).val() || {}).map((t) => t.type + ":" + t.cid);
    if (merged.indexOf("1:ddddddddddd") === -1 || new Set(merged).size !== merged.length) throw new Error("after merge + de-duplicate: " + merged.join());
    const ref = ftapi.lookup.listRef("0");
    const key = Object.keys((await ref.once("value")).val())[0];
    // the bot's flag and suggestion (the owner may write their own list)
    await ref.child(key).update({ flagged: { date: Date.now(), code: 2 }, swap: { cid: "ccccccccccc", artist: "A", title: "S", kind: "audio", date: Date.now() } });
    const before = await ftapi.actions.swapTrack(ref, key, "aaaaaaaaaaa");
    if (before) await ftapi.actions.unswapTrack(ref, key, before, "ccccccccccc");
    await ftapi.actions.dismissSwap(ref, key, "aaaaaaaaaaa");
    ftapi.actions.unflagTrack(key);
  });
  await step(fan, "playlists: end your set on a track, move the mark, take it off (js/set-end.js)", async () => {
    for (const id of [window.__list, "0"]) { // a playlist and the default list (queues/)
      ftapi.queueRef = ftapi.lookup.listRef(id);
      const read = async () => (await ftapi.queueRef.once("value")).val() || {};
      firetable.queue = await read();
      const keys = Object.keys(firetable.queue);
      await firetable.setEnd.mark(keys[0], true);
      firetable.queue = await read();
      await firetable.setEnd.mark(keys[1], true); // moves it: one mark a list
      firetable.queue = await read();
      const marked = Object.keys(firetable.queue).filter((k) => firetable.queue[k].busStop);
      if (marked.join() !== keys[1]) throw new Error(id + ": marked " + marked.join());
      await firetable.setEnd.mark(keys[1], false);
    }
    ftapi.queueRef = ftapi.lookup.listRef(window.__list);
  });
  await step(fan, "import a list of songs: ask the room's bot, then take the job back (1.20)", async () => {
    const I = firetable.importer;
    I.open();
    document.getElementById("listimportchoice").click();
    const text = document.getElementById("im-listText");
    text.value = "Khruangbin - Maria Tambien (4:05)\nMen I Trust - Show Me How";
    text.dispatchEvent(new Event("input"));
    document.getElementById("im-listFind").click();
    let job = null;
    for (let i = 0; i < 50 && !job; i++) {
      await new Promise((r) => setTimeout(r, 100));
      job = (await ftapi.db().ref("importJobs/" + ftapi.uid).once("value")).val();
    }
    if (!job) throw new Error("the import job wasn't written");
    document.getElementById("importPromptBox").close();
    for (let i = 0; i < 50 && job; i++) {
      await new Promise((r) => setTimeout(r, 100));
      job = (await ftapi.db().ref("importJobs/" + ftapi.uid).once("value")).val();
    }
    if (job) throw new Error("the import job wasn't taken back");
    document.getElementById("ytimportchoice").click();
  });
  await step(fan, "import a Spotify playlist: ask the room's bot, then take the job back (1.21)", async () => {
    const I = firetable.importer;
    I.open();
    I.showSpotify("6rqhFgbbKwnb9MLmUQDhG6");
    let job = null;
    for (let i = 0; i < 50 && !job; i++) {
      await new Promise((r) => setTimeout(r, 100));
      job = (await ftapi.db().ref("importJobs/" + ftapi.uid).once("value")).val();
    }
    if (!job) throw new Error("the Spotify job wasn't written");
    document.getElementById("importPromptBox").close();
    for (let i = 0; i < 50 && job; i++) {
      await new Promise((r) => setTimeout(r, 100));
      job = (await ftapi.db().ref("importJobs/" + ftapi.uid).once("value")).val();
    }
    if (job) throw new Error("the Spotify job wasn't taken back");
  });
  await step(fan, "share a playlist and the Default list, stop sharing one and share it again (js/playlist-share.js)", async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return true; await wait(100); } return false; };
    const shared = async (id) => (await ftapi.db().ref("sharedLists/" + ftapi.uid + "/" + id).once("value")).exists();
    const press = async (act, id) => {
      await firetable.actions.shareList(id, "Rules list");
      const btn = () => document.querySelector('#shareBox [data-share="' + act + '"]:not(:disabled)');
      if (!await until(btn)) throw new Error(id + ": no " + act + " button (" + document.getElementById("shareBody").textContent + ")");
      btn().click();
      if (!await until(async () => (await shared(id)) === (act === "on"))) throw new Error(id + ": " + act + " didn't save");
    };
    for (const id of [window.__list, "0"]) {
      await press("on", id);
      if (!await until(() => document.getElementById("shareLink"))) throw new Error(id + ": no link shown");
      const link = document.getElementById("shareLink").value;
      if (!link.endsWith("/?list=" + ftapi.uid + "." + id)) throw new Error("the link: " + link);
      document.getElementById("shareBox").close();
    }
    await press("off", window.__list);
    document.getElementById("shareBox").close();
    await press("on", window.__list);
    document.getElementById("shareBox").close();
    window.__sharedList = window.__list;
  });
  const sharedList = await fan.page.evaluate(() => window.__sharedList);
  await step(fan, "playlists: delete the list", () => firetable.actions.deleteLists([window.__list]));

  await step(fan, "profile: avatar style, your Bouletmaton (saved in the builder), public name, featured card", async () => {
    await ftapi.db().ref("users/" + ftapi.uid + "/avatarStyle").set("dicebear:pixel-art");
    firetable.ui.openBouletBuilder(false);
    document.querySelector('#bm-parts .bm-step[data-part="hat"][data-step="1"]').click();
    document.getElementById("bm-save").click();
    for (let i = 0; i < 100 && document.getElementById("bm-builderBox").open; i++) await new Promise((r) => setTimeout(r, 100));
    if (!Bouletmaton.isCode(firetable.myBoulet) || !firetable.myBouletOn) throw new Error("the Bouletmaton wasn't saved: " + document.getElementById("bm-message").textContent);
    // switched off and on again from Profile
    await ftapi.db().ref("users/" + ftapi.uid + "/bouletOn").set(false);
    await ftapi.db().ref("users/" + ftapi.uid + "/bouletOn").set(true);
    await ftapi.db().ref("users/" + ftapi.uid + "/publicName").set(false);
    await ftapi.db().ref("users/" + ftapi.uid + "/featured").set(["card1"]);
    await ftapi.db().ref("users/" + ftapi.uid + "/featured").set(null);
  });
  await step(fan, "the Turntable theme: your avatar and your laptop's stickers", async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    firetable.tt.enter();
    for (let i = 0; i < 100 && !document.querySelector("#tt-pickGrid .tt-pickCell"); i++) await wait(100);
    document.querySelectorAll("#tt-pickGrid .tt-pickCell")[2].click();
    document.getElementById("tt-pickWear").click(); // a press tries one on; this puts it on
    firetable.tt.openLaptop();
    document.querySelector('#tt-laptopEdit [data-add="e1faa9"]').click();
    document.querySelector('#tt-laptopEdit [data-lap="save"]').click();
    const saved = async (k) => { for (let i = 0; i < 50; i++) { if ((await ftapi.db().ref("users/" + ftapi.uid + "/" + k).once("value")).val()) return true; await wait(100); } return false; };
    const ok = (await saved("ttAvatar")) && (await saved("ttLaptop"));
    firetable.tt.leave();
    if (!ok) throw new Error("the Turntable avatar or laptop didn't save");
  });
  await step(fan, "profile: change your name and back", async () => {
    await new Promise((r, j) => ftapi.actions.changeName("fan_two", (e) => (e ? j(new Error(e)) : r())));
    await new Promise((r, j) => ftapi.actions.changeName("fan", (e) => (e ? j(new Error(e)) : r())));
  });
  await step(fan, "the room: grab the DJ's song, idle and back, block and unblock", async () => {
    firetable.actions.recordGrab("dj1", 1, "dQw4w9WgXcQ");
    ftapi.actions.changeIdleStatus(true, 1);
    ftapi.actions.changeIdleStatus(false, 1);
    await new Promise((r) => ftapi.actions.blockUser("dj1", r));
    await new Promise((r) => setTimeout(r, 400));
    await new Promise((r) => ftapi.actions.unblockUser("dj1", r));
  });
  // a save the rules refuse is told, not just logged
  {
    const before = fan.denied.length;
    const told = await fan.page.evaluate(async () => {
      await ftapi.actions.modUser("dj1"); // only supermods may
      await new Promise((r) => setTimeout(r, 300));
      return document.getElementById("ft-toast").textContent;
    });
    const refused = fan.denied.slice(before);
    fan.denied.length = before;
    // (one write with its mod log line: js/mod-actions.js)
    check(/users\/dj1\/mod|update at \/ failed/.test(refused.join()) && /Couldn't save the new mod/.test(told),
      "a refused save shows a message (" + told + ")");
  }
  // cards (December 8, 2026): wanting someone's card, offering a trade, the case's extras, sharing your rookie card
  await fan.page.evaluate(loadCards);
  await fan.page.evaluate("window.ftOpenOffer = " + openOffer.toString());
  await step(fan, "cards: want someone else's card, then not, then again (cardWants and the wish list in one update, js/card-offer.js)", async () => {
    await firetable.cardOffer.want("card2", true);
    await firetable.cardOffer.want("card2", false);
    await firetable.cardOffer.want("card2", true);
  });
  await step(fan, "cards: offer a trade three times, cancel one (cardTrades, js/card-offer.js and js/card-trades.js)", async (mod) => {
    for (const want of ["card2", "card3", "card2"]) await firetable.cardOffer.offer("card1", want, mod);
    const mine = (await ftapi.db().ref("cardTrades").orderByChild("from").equalTo(ftapi.uid).once("value")).val() || {};
    const second = Object.keys(mine).find((k) => mine[k].want === "card3");
    if (Object.keys(mine).length !== 3 || !second) throw new Error("your offers: " + JSON.stringify(mine));
    await firetable.cardTrades.answer(second, "cancelled");
  }, MOD);
  await step(fan, "cards: the case's extras (the Card of the Week, trades both ways, the wish list, sets) and a card's larger view, all read", async () => {
    const wait = async (fn) => { for (let i = 0; i < 80 && !fn(); i++) await new Promise((r) => setTimeout(r, 100)); return fn(); };
    firetable.cardMore.caseTop({ card1: { owner: ftapi.uid, djid: "dj1", djname: "dj1" } });
    const done = await wait(() => document.querySelector("#cardTradesBody .cardTrade") && document.querySelector("#cardWishBody .cardWish") && document.querySelector("#cardSetsBody .cardSetRow") &&
      document.getElementById("cardMakerWeek"));
    const failed = [...document.querySelectorAll("#cardsMain .cardMoreFail")].map((el) => el.textContent);
    if (!done || failed.length) throw new Error("the extras: " + (failed.join("; ") || "didn't load"));
    firetable.cardMore.larger("card2");
    if (!(await wait(() => document.getElementById("cardWantBtn")))) throw new Error("no Want: " + document.getElementById("cardMarket").textContent);
  });
  await step(fan, "settings: share your rookie card on social media (users/<uid>/shareRookie)", () => {
    const box = document.getElementById("shareRookieToggle");
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
  // your listening stats (js/listen-log.js, loaded once signed in): a song heard for 30 seconds, kept for you alone
  await step(fan, "listening: a song heard is kept (listens/<uid>/<day>) with its week's sums (listenWeeks), and its time brought up to date", async () => {
    const wait = async (fn) => { for (let i = 0; i < 60 && !fn(); i++) await new Promise((r) => setTimeout(r, 100)); return fn(); };
    if (!(await wait(() => firetable.listenLog && document.getElementById("listenToggle")))) throw new Error("the listening log didn't start");
    const L = firetable.listenLog, S = L._state(), hearing = firetable.lastfm._hearing;
    await wait(() => S.known);
    firetable.lastfm._hearing = () => ({ key: "live:1:rulesSong01", source: "live", cid: "rulesSong01", type: 1, artist: "Rules", title: "Heard", duration: 200 });
    for (let i = 0; i < 6; i++) { S.last = Date.now() - 8000; L._tick(); }
    for (let i = 0; i < 9; i++) { S.last = Date.now() - 8000; L._tick(); } // a minute more: the time heard is brought up to date
    firetable.lastfm._hearing = hearing;
    await new Promise((r) => setTimeout(r, 500));
    const days = (await ftapi.db().ref("listens/" + ftapi.uid).once("value")).val() || {};
    const weeks = (await ftapi.db().ref("listenWeeks/" + ftapi.uid).once("value")).val() || {};
    const kept = Object.keys(days).filter((k) => k !== "off").flatMap((d) => Object.values(days[d]));
    if (kept.length !== 1 || kept[0].h < 90 || !Object.keys(weeks).length) throw new Error("kept " + JSON.stringify({ days, weeks }));
  });
  await step(fan, "listening: Settings › Privacy switches it off and on (listens/<uid>/off), and clears it", async () => {
    const box = document.getElementById("listenToggle");
    box.checked = false;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    if ((await ftapi.db().ref("listens/" + ftapi.uid + "/off").once("value")).val() !== true) throw new Error("not off");
    box.checked = true;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    document.getElementById("listenClear").click();
    document.getElementById("listenClear").click();
    await new Promise((r) => setTimeout(r, 600));
    const left = [(await ftapi.db().ref("listens/" + ftapi.uid).once("value")).val(), (await ftapi.db().ref("listenWeeks/" + ftapi.uid).once("value")).val()];
    if (left[0] || left[1]) throw new Error("left " + JSON.stringify(left));
  });
  await step(fan, "listening: Charts › You reads your own week", async () => {
    location.hash = "#discover/charts/you";
    for (let i = 0; i < 60 && !document.querySelector('#dBrowse [data-step="-1"]'); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.querySelector('#dBrowse [data-step="-1"]')) throw new Error("no week: " + document.getElementById("dBrowse").textContent.slice(0, 200));
    location.hash = "#live";
  });
  await refused(fan, "read someone else's listening", (mod) => ftOutcome(ftapi.db().ref("listens/" + mod).once("value")), MOD);
  await refused(fan, "write someone else's week", (mod) => ftOutcome(ftapi.db().ref("listenWeeks/" + mod + "/2026-W50").set({ n: 1, s: 1 })), MOD);
  await refused(fan, "want your own card", () => ftOutcome(firetable.cardOffer.want("card1", true)));
  await refused(fan, "offer a card that isn't yours", (mod) => ftOutcome(firetable.cardOffer.offer("card3", "card2", mod)), MOD);
  await refused(fan, "accept your own offer", async () => ftOutcome(firetable.cardTrades.answer(await ftOpenOffer("from"), "accepted")));
  await refused(fan, "change what your open offer asks for", async () => ftOutcome(ftapi.db().ref("cardTrades/" + (await ftOpenOffer("from")) + "/want").set("card3")));
  await refused(fan, "read someone else's trades", (mod) => ftOutcome(ftapi.db().ref("cardTrades").orderByChild("to").equalTo(mod).once("value")), MOD);
  await refused(fan, "pick the Card of the Week", () => ftOutcome(ftapi.db().ref("cardOfWeek").set({ card: "card1" })));
  await step(fan, "log out (closed, offline, status)", () => ftapi.actions.logOut());
  check(!fan.errors.length, "no page errors for the member" + (fan.errors.length ? ": " + fan.errors.join("; ") : ""));

  console.log("-- a mod");
  const mod = await signedIn("modsy@rules.test", MOD);
  check(!mod.denied.length, "signing in" + (mod.denied.length ? " — refused: " + [...new Set(mod.denied)].join("; ") : ""));
  mod.denied.length = 0;
  await step(mod, "remove a chat message (with its mod log line)", () => ftapi.actions.deleteChat("fother1", { id: "dj1", name: "dj1", txt: "hello room" }));
  await step(mod, "Room safety: slow mode, the new-account wait, links, the word filter (each logged)", async () => {
    const A = ftapi.actions;
    const ok = [await A.setRoomSetting("newAccountMinutes", 10, "10 minutes"), await A.setRoomSetting("newAccountMinutes", 0, "off"),
      await A.setRoomSetting("linksModsOnly", true), await A.setRoomSetting("linksModsOnly", false),
      await A.setFilterWords("badword\nworse*"), await A.setRoomSetting("slowSeconds", 30, "30 seconds")];
    if (ok.indexOf(false) !== -1) throw new Error("not saved: " + ok.join());
  });
  await step(mod, "the card's menu: Resident DJ on and off, mute a member (js/mod-kit.js)", async (fan) => {
    await firetable.ui.loadModTools();
    if (!(await ftapi.actions.setResident(fan, true)) || !(await ftapi.actions.setResident(fan, false))) throw new Error("Resident DJ not saved");
    if (!(await ftapi.actions.mute(fan, 15 * 60000, "15 minutes"))) throw new Error("the mute wasn't saved");
  }, FAN);
  await step(mod, "/lock and /move go to the bot as commands", async () => {
    firetable.chatCommands.send("/lock");
    firetable.chatCommands.send("/move dj1 1");
    await new Promise((r) => setTimeout(r, 500));
  });
  await step(mod, "the Mod tab: Room safety, who's muted and the mod log", async () => {
    firetable.ui.openAccount("mod-tab");
    for (let i = 0; i < 50 && (document.querySelectorAll("#mo-log li time").length < 8 || !/fan, until/.test(document.getElementById("mo-mutes").textContent)); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    const log = document.getElementById("mo-log").textContent, mutes = document.getElementById("mo-mutes").textContent;
    if (!/modsy set slow mode to 30 seconds/.test(log) || !/modsy hid a message from dj1/.test(log)) throw new Error("the mod log: " + log);
    if (!/fan, until/.test(mutes)) throw new Error("who's muted: " + mutes);
    if (document.getElementById("mo-slow").value !== "30") throw new Error("slow mode shows " + document.getElementById("mo-slow").value);
    document.getElementById("accountSettingsBox").close();
  });
  await step(mod, "fix a play's artist and title (history, global tags and the tag log)", () =>
    new Promise((r, j) => ftapi.actions.editTag(1, "dQw4w9WgXcQ", "New Artist - New Title", "h1", "songHistory", (e) => (e ? j(e) : r()))));
  await mod.page.evaluate(loadCards);
  await mod.page.evaluate("window.ftOpenOffer = " + openOffer.toString());
  await refused(mod, "cancel an offer someone else made for your card (only they may)", async () => ftOutcome(firetable.cardTrades.answer(await ftOpenOffer("to"), "cancelled")));
  await step(mod, "cards: an offer for your card: accept one, decline the other (js/card-trades.js), and how many want yours", async () => {
    const offers = (await ftapi.db().ref("cardTrades").orderByChild("to").equalTo(ftapi.uid).once("value")).val() || {};
    const open = Object.keys(offers).filter((k) => offers[k].state === "open").sort((a, b) => offers[a].at - offers[b].at || (a < b ? -1 : 1));
    if (open.length !== 2) throw new Error("the open offers: " + JSON.stringify(offers));
    await firetable.cardTrades.answer(open[0], "accepted");
    await firetable.cardTrades.answer(open[1], "declined");
    firetable.cardMore.larger("card2");
    for (let i = 0; i < 50 && !/member wants/.test((document.getElementById("cardWantCount") || {}).textContent || ""); i++) await new Promise((r) => setTimeout(r, 100));
    const said = (document.getElementById("cardWantCount") || {}).textContent;
    if (said !== "1 member wants this card.") throw new Error("your card's wanters: " + said);
  });
  await refused(mod, "change a finished trade's state back to open", async () => {
    const t = (await ftapi.db().ref("cardTrades").orderByChild("to").equalTo(ftapi.uid).once("value")).val() || {};
    return ftOutcome(ftapi.db().ref("cardTrades/" + Object.keys(t).find((k) => t[k].state === "accepted") + "/state").set("open"));
  });
  check(!mod.errors.length, "no page errors for the mod" + (mod.errors.length ? ": " + mod.errors.join("; ") : ""));

  console.log("-- a muted member, then slow mode (js/chat-gate.js)");
  const fan2 = await signedIn("fan@rules.test", FAN);
  fan2.denied.length = 0;
  await step(fan2, "muted: the box is off and says until when; a message isn't sent; Hop on still goes", async () => {
    for (let i = 0; i < 30 && !document.getElementById("newchat").disabled; i++) await new Promise((r) => setTimeout(r, 100));
    const note = document.getElementById("chatGateNote");
    if (!document.getElementById("newchat").disabled || !/You're muted until .+ You can still DJ\./.test(note.textContent)) throw new Error("the box: " + (note && note.textContent));
    if ((await ftapi.actions.sendChat("while muted")) !== false) throw new Error("a muted message was sent");
    await ftapi.actions.sendBotCommand("!addme");
  });
  await step(mod, "unmute (the mute ends now)", async (fan) => {
    if (!(await ftapi.actions.unmute(fan))) throw new Error("the unmute wasn't saved");
  }, FAN);
  await step(fan2, "slow mode: one message goes, the next waits (and says how long); the text stays", async () => {
    for (let i = 0; i < 30 && document.getElementById("newchat").disabled; i++) await new Promise((r) => setTimeout(r, 100));
    // this member's chat at the start can be under 30 seconds ago on a fast run: wait out slow mode's countdown
    for (let i = 0; i < 320 && /^Slow mode/.test(firetable.chatGate.blocked("x")); i++) await new Promise((r) => setTimeout(r, 100));
    if (firetable.chatGate.blocked("x")) throw new Error("still held back: " + firetable.chatGate.blocked("x"));
    const box = document.getElementById("newchat");
    box.value = "after the mute";
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    // until the first one is saved and slow mode's clock has started again. Not the note under the box: it can still
    // show the last second of the countdown this message waited out, and the next one would go before this one is in
    for (let i = 0; i < 50 && !/^Slow mode/.test(firetable.chatGate.blocked("x")); i++) await new Promise((r) => setTimeout(r, 100));
    box.value = "too soon";
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    if (box.value !== "too soon" || !/Slow mode: you can send another message in \d+ seconds/.test(document.getElementById("ft-toast").textContent)) {
      throw new Error("the second message: box " + box.value + ", toast " + document.getElementById("ft-toast").textContent);
    }
  });
  await step(fan2, "log out again", () => ftapi.actions.logOut());
  check(!fan2.errors.length, "no page errors for the muted member" + (fan2.errors.length ? ": " + fan2.errors.join("; ") : ""));

  console.log("-- a visitor opens shared playlists' links (js/discover-list.js)");
  {
    const ctx = await browser.newContext();
    await stubAvatars(ctx);
    const page = await ctx.newPage();
    const denied = [], errors = [];
    page.on("console", (m) => { if (/permission[_ ]denied/i.test(m.text())) denied.push(m.text().replace(/^.*FIREBASE WARNING:\s*/, "")); });
    page.on("pageerror", (e) => errors.push(e.message));
    await openPage(page, SITE + "?list=" + FAN + ".0");
    await page.waitForFunction(() => document.querySelectorAll("#dBrowse .hist-entry").length > 0, null, { timeout: 30000 }).catch(() => {});
    const seen = await page.evaluate(() => ({
      hash: location.hash, search: location.search, rows: document.querySelectorAll("#dBrowse .hist-entry").length,
      facts: document.querySelector("#dBrowse .d-facts") ? document.querySelector("#dBrowse .d-facts").textContent : "",
      save: !!document.querySelector('#dBrowse .d-saveall[data-list="shared"]')
    }));
    check(seen.hash === "#discover/list/" + FAN + ".0" && !seen.search && seen.rows >= 1 && /A playlist by fan/.test(seen.facts) && seen.save,
      "a visitor sees a shared Default list's songs, whose it is, Play all and Save a copy (" + JSON.stringify(seen) + ")");
    // the deleted list's share went with it (deleteLists): its link says it isn't shared
    await page.evaluate((sub) => { location.hash = "#discover/list/" + sub; }, FAN + "." + sharedList);
    await page.waitForFunction(() => !!document.querySelector("#dBrowse .d-listgone"), null, { timeout: 15000 }).catch(() => {});
    const goneText = await page.evaluate(() => (document.querySelector("#dBrowse .d-listgone") || {}).textContent || "");
    check(/isn't shared any more/.test(goneText) && /Go to Discover/.test(goneText), "a deleted list's link says it isn't shared any more, with a way back (" + goneText.slice(0, 80) + ")");
    check(!denied.length && !errors.length, "the visitor's reads all pass the rules" + (denied.length ? " — refused: " + [...new Set(denied)].join("; ") : "") + (errors.length ? "; errors: " + errors.join("; ") : ""));
    await ctx.close();
  }

  console.log("-- a visitor's browser reports an error and how fast the visit felt (js/telemetry.js)");
  const vctx = await browser.newContext();
  await stubAvatars(vctx);
  const vpage = await vctx.newPage(); // no error listener: this error is on purpose
  await openPage(vpage, SITE + "#live");
  await vpage.waitForFunction(() => window.firetable && firetable.utilities && firetable.utilities.oncePerFrame, null, { timeout: 30000 }).catch(() => {});
  await vpage.evaluate(() => { firetable.utilities.oncePerFrame(null)(); }); // throws in js/helpers.js on the next frame
  await sleep(800);
  await vpage.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await sleep(1500);
  await vctx.close();

  console.log("-- the writes landed");
  // the script a reported error is in: the site is served with its scripts joined (tools/bundle.mjs), so the
  // report names a bundle, and its map says which script and line (as the hostbot's Site health reads it)
  const scriptOf = (e) => {
    const file = String(e.f || "").split("?")[0], map = join(ROOT, file + ".map");
    if (!/^js\/app-\w+\.js$/.test(file) || !existsSync(map)) return file;
    return new SourceMap(JSON.parse(readFileSync(map, "utf8"))).findEntry(e.l - 1, e.c - 1).originalSource || "";
  };
  const db = await (await fetch(DB + "/.json?ns=" + NS, { headers: { Authorization: "Bearer owner" } })).json();
  const mine = Object.values(db.chatData || {}).filter((m) => m.id === FAN);
  const me = db.users[FAN] || {};
  const landed = {
    chat: mine.some((m) => m.txt === "hello from the rules test" && m.feedID && db.chatFeed[m.feedID].chatID),
    botCmd: mine.some((m) => m.botCmd === true),
    reply: mine.some((m) => m.txt === "a reply from the rules test" && m.replyTo === "other1"),
    edit: mine.some((m) => m.txt === "edited by the rules test" && typeof m.edited === "number" && db.chatFeed[m.feedID].edited === m.edited),
    mention: !(db.mentions && db.mentions[FAN] && db.mentions[FAN].m1),
    lists: !db.playlists || !db.playlists[FAN] || !Object.keys(db.playlists[FAN]).length,
    shared: !!((db.sharedLists || {})[FAN] || {})["0"] && !((db.sharedLists || {})[FAN] || {})[sharedList],
    queue: Object.keys((db.queues || {})[FAN] || {}).length >= 1,
    prefs: (db.playlistPrefs || {})[FAN] && db.playlistPrefs[FAN].defaultName === "My default",
    turntable: /^[0-9a-f]{1,24}$/.test(me.ttAvatar || "") && /^black;e1faa9,/.test(me.ttLaptop || ""),
    profile: me.username === "fan" && me.avatarStyle === "dicebear:pixel-art" && /^[1-4]\.\d+\.\d+(\.\d+){16}$/.test(me.boulet || "") && me.bouletOn === true && me.publicName === false && me.selectedList !== undefined,
    presence: me.status === false && typeof me.closed === "number" && typeof me.offlineAt === "number" && typeof me.joined === "number",
    grab: !!(db.grabs && db.grabs.dj1 && Object.values(db.grabs.dj1).some((t) => t[FAN])),
    hidden: db.chatFeed.fother1.hidden === true,
    modLog: ["delete", "newaccount", "links", "words", "slow", "resident", "unresident", "mute", "unmute"].every((act) => Object.values(db.modLog || {}).some((e) => e.act === act && e.by === MOD)),
    moderation: db.roomSettings.slowSeconds === 30 && db.modSettings.words === "badword\nworse*" && db.muted[FAN].until <= Date.now() && db.users[FAN].resident === false &&
      typeof (db.lastChat || {})[FAN] === "number" && mine.some((m) => m.txt === "after the mute") && !mine.some((m) => m.txt === "while muted" || m.txt === "too soon"),
    reports: Object.values(db.clientErrors || {}).some((e) => /apply/.test(e.m) && scriptOf(e) === "js/helpers.js" && e.u === false) &&
      Object.values(db.clientVitals || {}).some((v) => v.view === "live" && typeof v.ttfb === "number"),
    cards: (db.cardWants || {}).card2 && db.cardWants.card2[FAN] === true && ((db.wishlist || {})[FAN] || {}).card2 === true && me.shareRookie === true &&
      ["accepted", "cancelled", "declined"].every((st) => Object.values(db.cardTrades || {}).some((t) => t.from === FAN && t.to === MOD && t.give === "card1" && t.state === st && typeof t.at === "number")),
    tags: db.songHistory.h1.artist === "New Artist" && db.globalTracks["1dQw4w9WgXcQ"].title === "New Title" && Object.values(db.tagLog || {}).some((t) => t.by === MOD && t.fa === "Old Artist" && t.ft === "Old Title")
  };
  check(Object.values(landed).every(Boolean), "every step's write is in the database (" + JSON.stringify(landed) + ")");
} catch (e) {
  check(false, "rules test threw: " + e.message);
}

await browser.close();
server.close();
console.log(failures ? "\n" + failures + " RULES CHECK(S) FAILED" : "\nrules: the site's reads and writes all pass the hostbot's rules");
process.exit(failures ? 1 : 0);
