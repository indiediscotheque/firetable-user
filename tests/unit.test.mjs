// Unit tests for the site's pure functions: escaping, the chat formatter,
// links and images, keys, names, tracks, avatars and dates. They run the
// site's own code, loaded as the site loads it (index.html, under the real
// Content-Security-Policy), so nothing is copied or built. No emulator needed.
//   cd tests && npm ci && npm run unit
// Never deployed. CI: .github/workflows/smoke.yml
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { policy, config, serveSite, launchOptions, openPage } from "./harness.mjs";

let browser, page, server, SITE;
const errors = [];

before(async () => {
  const site = await serveSite({ csp: policy(), configJs: config("demo-unit") });
  server = site.server;
  SITE = site.SITE;
  browser = await chromium.launch(launchOptions());
  page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await openPage(page, site.SITE);
  await page.waitForFunction(() => window.firetable && firetable.started && firetable.parser && typeof linkifyStr === "function", null, { timeout: 30000 });
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** Run fn(...args) in the page; returns its (serializable) result. */
const run = (fn, ...args) => page.evaluate(([src, a]) => (0, eval)("(" + src + ")")(...a), [fn.toString(), args]);
/** formatChatText in a scratch element: the HTML, plus what the browser made of it. */
const chat = (txt, showImages = false) => run((t, si) => {
  const was = firetable.showImages;
  firetable.showImages = si;
  const html = firetable.ui.formatChatText(t);
  firetable.showImages = was;
  const box = document.createElement("div");
  box.innerHTML = html; // parsed, never attached: nothing loads or runs
  const handlers = [...box.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => a.name)).filter((n) => /^on/i.test(n));
  return {
    html, text: box.textContent, handlers,
    tags: [...box.querySelectorAll("*")].map((el) => el.tagName.toLowerCase()),
    links: [...box.querySelectorAll("a")].map((a) => ({ href: a.getAttribute("href"), target: a.target, rel: a.rel })),
    imgs: [...box.querySelectorAll("img")].map((i) => i.getAttribute("src"))
  };
}, txt, showImages);

// ─── Escaping ────────────────────────────────────────────────────────────────

test("recentPlays.nameKey: the same song across uploads (as the hostbot's lib/repeats.js), and where Next really is", async () => {
  const r = await run(async () => {
    await ftLazy.own("recent-js", "js/recent-plays.js");
    const k = firetable.recentPlays.nameKey;
    return {
      keys: [k("Röyksopp - Running to the Sea (Official Video)"), k("ROYKSOPP – Running To The Sea [HD]"), k("Röyksopp - Running to the Sea feat. Susanne Sundfør"),
        k("Simon & Garfunkel - Cecilia (2011 Remaster)"), k("Art - Song (Someone Remix)"), k("Intro"), k(null)],
      next: firetable.recentPlays.nextKey({ a: { type: 1, cid: "x", flagged: { code: 2 } }, b: { type: 1, cid: "y", name: "B - B" } }),
      none: firetable.recentPlays.nextKey({})
    };
  });
  assert.deepEqual(r.keys, ["royksopp running to the sea", "royksopp running to the sea", "royksopp running to the sea",
    "simon and garfunkel cecilia", "art song someone remix", "", ""]);
  assert.equal(r.next, "b", "a flagged track is never next");
  assert.equal(r.none, null);
});

test("discoverFresh: Fresh, Discover's page of first plays here (js/discover-fresh.js): loading, nothing yet, then newest first, each play once", async () => {
  const r = await run(async () => {
    await ftLazy.own("fresh-js", "js/discover-fresh.js");
    // the feed, answered when the test says (the real one needs the database)
    let answer;
    const wasWatch = ftapi.watchFeed, asked = [];
    ftapi.watchFeed = (name) => { asked.push(name); return new Promise((res) => { answer = res; }); };
    const lists = {}, out = {};
    let renders = 0;
    const f = firetable.discoverFresh({
      card: (t, list, i, m) => "<i data-list=\"" + list + "\" data-i=\"" + i + "\">" + t.a + " - " + t.t + " · " + m.who + (m.dj ? " +robot" : "") + "</i>",
      loading: () => "<b>loading</b>", emptyNote: (t) => "<p>" + t + "</p>",
      head: (t, l, to) => "<h2>" + t + "</h2><a href=\"#" + to + "\">" + l + "</a>",
      djShown: (uid, name) => (uid === "hid" ? null : { uid, name }), setList: (n, l, ts) => { lists[n] = [l, ts.length]; },
      state: () => ({ mode: "discover", view: "fresh" }), render: () => { renders++; }
    });
    const tick = () => new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0)));
    out.loading = f.page();
    out.loadingShelf = f.shelf();
    out.asked = asked.slice();
    answer();
    await tick();
    out.rendersOnReady = renders;
    out.empty = f.page();
    out.emptyShelf = f.shelf();
    // the bot's newMusic rows as they arrive, oldest first; a repeat and a row with no song
    [["k1", "Ann", "dj1", "First Band", "Old Song"], ["k2", "Hid", "hid", "Second Band", "<b>Tagged</b> Song"], ["k3", "Cy", "dj3", "Third Band", "New Song"],
      ["k2", "Hid", "hid", "Second Band", "Tagged Song"], ["k4", "Nobody", "dj4", "", ""]].forEach(([histID, dj, djid, artist, title], i) =>
      ftapi.events.emit("newProduce", { histID, dj, djid, artist, title, cid: histID === "k4" ? "" : "cid" + histID, type: 1, when: 1764000000000 + i * 60000 }));
    await tick();
    out.rendersOnArrival = renders;
    out.tracks = f.tracks().map((t) => [t.cid, t.a, t.t, t.dj]);
    out.page = f.page();
    out.shelf = f.shelf();
    out.lists = lists;
    ftapi.watchFeed = wasWatch;
    return out;
  });
  assert.deepEqual(r.asked, ["fresh"], "the feed is asked for once, when Fresh is first drawn");
  assert.match(r.loading, /<h2>Fresh<\/h2>.*<b>loading<\/b>/);
  assert.match(r.loadingShelf, /<h2>Fresh in the room<\/h2><a href="#discover\/fresh">All of Fresh<\/a>.*<b>loading<\/b><\/section>$/);
  assert.equal(r.rendersOnReady, 1, "the page is drawn again once the feed is in");
  assert.match(r.empty, /<p>Nothing new yet\. Songs show here the first time the room plays them\.<\/p>$/);
  assert.equal(r.emptyShelf, "", "no shelf on Home when there's nothing fresh");
  assert.equal(r.rendersOnArrival, 2, "a run of new plays draws once");
  // (a play that arrives again counts once, where it arrived last; its tags come stripped of markup)
  assert.deepEqual(r.tracks, [["cidk2", "Second Band", "Tagged Song", "Hid"], ["cidk3", "Third Band", "New Song", "Cy"], ["cidk1", "First Band", "Old Song", "Ann"]]);
  assert.match(r.page, /<i data-list="fresh" data-i="0">Second Band - Tagged Song · <\/i><i data-list="fresh" data-i="1">Third Band - New Song · Cy \+robot<\/i>/, "a DJ who hides their name shows as nobody");
  assert.match(r.shelf, /^<section><h2>Fresh in the room<\/h2>.*<div class="ft-cards d-compact"><i data-list="home-fresh" data-i="0">/);
  assert.deepEqual(r.lists, { fresh: ["Fresh", 3], "home-fresh": ["Fresh", 3] });
});

test("discoverCountdown: the year-end countdown in Discover (js/discover-countdown.js): its years, a year's list, on the night, and Home's shelf", async () => {
  const r = await run(async () => {
    await ftLazy.own("countdown-page-js", "js/discover-countdown.js");
    const esc = firetable.utilities.htmlEscape;
    const tick = () => new Promise((res) => setTimeout(res, 0));
    // the database as the hostbot leaves it; the years asked over REST (shallow), answered when the test says
    const data = {
      info: { key: "2026", name: "The Indie Discotheque 100", size: 3, status: "done" },
      years: {
        2026: { 1: { rank: 1, a: "A1", t: "T1", type: 1, cid: "c1", why: "Played by 30 DJs", move: 2, last: 3, fd: "ann" },
          2: { rank: 2, a: "A2", t: "T2", type: 1, cid: "c2", why: "Played by 20 DJs", move: "new" },
          3: { rank: 3, a: "A3", t: "T3", type: 2, cid: "9", why: "", skipped: true, move: -1, last: 2 },
          bonus: { 0: { rank: 4, a: "B", t: "Bonus", type: 1, cid: "b1", why: "Just missed" } } },
        2025: { 1: { rank: 1, a: "Old", t: "One", type: 1, cid: "o1", first: true }, about: { backfilled: true } }
      }
    };
    const reads = [], live = {};
    const snap = (v) => ({ val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))) });
    const at = (path) => path.split("/").slice(1).reduce((o, k) => (o == null ? o : o[k]), { info: data.info, years: data.years });
    const ref = (path) => ({
      on: (ev, fn) => { reads.push("on " + path); (live[path] = live[path] || []).push(fn); fn(snap(at(path))); },
      once: () => { reads.push("once " + path); return Promise.resolve(snap(at(path))); },
      orderByKey: () => ({ limitToFirst: (n) => ({ once: () => {
        reads.push("top" + n + " " + path);
        const v = at(path) || {};
        return Promise.resolve(snap(Object.fromEntries(Object.keys(v).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).slice(0, n).map((k) => [k, v[k]]))));
      } }) })
    });
    let answerYears;
    const wasFetch = window.fetch, asked = [];
    window.fetch = (url) => { asked.push(String(url)); return new Promise((ok, no) => { answerYears = (v) => (v instanceof Error ? no(v) : ok({ ok: true, json: () => Promise.resolve(v) })); }); };
    const lists = {};
    let renders = 0;
    const D = { mode: "discover", view: "countdown" };
    const c = firetable.discoverCountdown({
      esc, chartBar: (on) => "<div class=\"d-headrow\"><h2>Room chart</h2><seg on=\"" + on + "\"></seg></div>", ms: (n) => "<i>" + n + "</i>", n: (x) => String(x), hrefTo: (w) => "#" + w, db: () => ({ ref }), quiet: () => {},
      loading: () => "<b>loading</b>", emptyNote: (t) => "<p>" + t + "</p>", failNote: (t) => "<p class=fail>" + t + "</p>",
      factChips: (f) => "<ul>" + f.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>", mosaic: () => "<mosaic>",
      playAllButton: (l, label) => "<button data-list=\"" + l + "\">" + label + "</button>", head: (t, l, to) => "<h2>" + t + "</h2>" + (l ? "<a href=\"#" + to + "\">" + l + "</a>" : ""),
      row: (t, list, i, m) => "<row data-list=\"" + list + "\" data-i=\"" + i + "\">" + m.stamp + " " + t.a + " - " + t.t + (m.dj ? " +" + m.dj.name : "") + " | " + m.right + "</row>",
      djShown: (uid, name) => ({ uid, name }), setList: (n, l, ts) => { lists[n] = [l, ts.map((t) => t.rank).join()]; },
      state: () => D, render: () => { renders++; }
    });
    const out = {};
    out.loading = c.page(null);
    out.asked = asked.slice();
    answerYears(new Error("offline"));
    await tick(); await tick();
    out.failed = c.page(null);
    answerYears({ 2025: true, 2026: true, rehearsal: true });
    await tick(); await tick();
    c.page(null); // asks for the year's list
    await tick();
    out.page = c.page(null);
    out.title = c.title(null);
    out.lists = JSON.parse(JSON.stringify(lists));
    await tick();
    c.page("2025");
    await tick();
    out.old = c.page("2025");
    out.shelf = c.shelf();
    // the night: 2027 on air, its last song out; the shelf keeps to the last list that's finished
    data.info = { key: "2027", name: "The Indie Discotheque 100", size: 3, status: "live" };
    data.years[2027] = { 3: { rank: 3, a: "N3", t: "Night", type: 1, cid: "n3", why: "w", move: "re" } };
    live["countdown/info"].forEach((fn) => fn(snap(data.info)));
    out.night = c.page(null);
    data.years[2027][2] = { rank: 2, a: "N2", t: "Second", type: 1, cid: "n2", why: "w" };
    live["countdown/years/2027"].forEach((fn) => fn(snap(data.years[2027])));
    out.night2 = c.page("2027");
    D.view = "home";
    out.homeShelf = c.shelf();
    out.reads = reads;
    out.renders = renders;
    window.fetch = wasFetch;
    // (the words as a reader sees them: an apostrophe comes escaped)
    Object.keys(out).forEach((k) => { if (typeof out[k] === "string") out[k] = out[k].replace(/&#39;/g, "'"); });
    return out;
  });
  assert.match(r.loading, /^<div class="d-headrow"><h2>Room chart<\/h2><seg on="countdown"><\/seg><\/div><b>loading<\/b>$/, "Charts' heading, Countdown its period");
  assert.equal(r.asked.length, 1);
  assert.match(r.asked[0], /\/countdown\/years\.json\?.*shallow=true/, "which years there are: one small read");
  assert.match(r.failed, /<p class=fail>Couldn't load the countdown's years\. Check your connection and try again\.<\/p>$/, "a failed read says so, never that there's nothing");
  assert.match(r.page, /The 2026 list.*Counted down live in the room and on the radio on New Year's Eve 2026/);
  assert.match(r.page, /<li>3 songs<\/li><li>Number one: A1, T1<\/li><li>1 bonus song<\/li>/);
  assert.match(r.page, /<button data-list="countdown-up">Count it down<\/button>.*data-list="countdown".*From number one.*href="countdown\/\?year=2026" target="_blank"/);
  assert.match(r.page, /<nav class="d-seg d-cdyears" aria-label="Year"><a class="d-segbtn on" href="#discover\/countdown\/2026" aria-current="page">2026<\/a><a class="d-segbtn" href="#discover\/countdown\/2025">2025<\/a>/, "every year (not a rehearsal), newest first");
  assert.match(r.page, /#1 A1 - T1 \+ann \| <span class="d-mv up" title="Up 2 from number 3 last year">.*Played by 30 DJs/);
  assert.match(r.page, /#2 A2 - T2 \| <span class="d-mv new" title="New entry">/);
  assert.match(r.page, /#3 A3 - T3 \| <span class="d-mv down".*Couldn't be played on the night/);
  assert.match(r.page, /<h2>Bonus songs<\/h2>.*<row data-list="countdown-bonus" data-i="0">#4 B - Bonus/);
  assert.equal(r.title, "The Indie Discotheque 100 · 2026");
  assert.deepEqual(r.lists, { countdown: ["The Indie Discotheque 100 · 2026", "1,2,3"], "countdown-up": ["The Indie Discotheque 100 · 2026 · counted down", "3,2,1"],
    "countdown-bonus": ["The Indie Discotheque 100 · 2026 · bonus songs", "4"] });
  assert.match(r.old, /Worked out afterwards from the room's history as it stood at the end of 2025/);
  assert.doesNotMatch(r.old, /d-mv/, "a list's first year has nothing to move against");
  assert.match(r.shelf, /^<section><h2>The Indie Discotheque 100 · 2026<\/h2><a href="#discover\/countdown\/2026">The whole list<\/a>.*#1 A1 - T1.*#3 A3 - T3.*<\/section>$/);
  assert.match(r.night, /New Year's Eve 2027.*On now, live in the room and on the radio: 1 of 3 played.*Listen live/);
  assert.match(r.night, /Numbers 1 to 2 are still to come.*#3 N3 - Night \| <span class="d-mv re"/);
  assert.match(r.night2, /Number one is still to come, at midnight\..*#2 N2 - Second.*#3 N3 - Night/, "the night's list fills in as it plays");
  assert.match(r.homeShelf, /The Indie Discotheque 100 · 2026<\/h2>/, "Home's shelf: the last list that's finished, never the one on air");
  assert.ok(r.reads.includes("on countdown/years/2027") && r.reads.includes("once countdown/years/2026") && r.reads.filter((x) => x === "once countdown/years/2026").length === 1,
    "a finished year is read once; the one on air is followed: " + r.reads.join(", "));
  assert.ok(r.renders > 0);
});

test("discoverFixes: a mod's tag fix on every song, by its upload, its track or its artist respelled; a fix arriving redraws the page (js/discover-fixes.js)", async () => {
  const r = await run(async () => {
    await ftLazy.own("fixes-js", "js/discover-fixes.js");
    const f = firetable.discoverFixes;
    const map = { "1aaa": { a: "Fleetwood Mac", t: "Dreams" }, sT9: { a: "Miami Horror", t: "I Look to You" }, [f.artistKey("Mr. Oizo")]: { a: "Mr. OIZO" } };
    const songs = [{ type: 1, cid: "aaa", a: "Fleetwood Mac", t: "Drems" }, { type: 1, cid: "zz", s: "T9", a: "x", t: "y" }, { type: 1, cid: "q", a: "Mr. Oizo", t: "Flat Beat" },
      { type: 2, cid: "aaa", a: "SoundCloud", t: "Same id, other site" }, { cid: "k", s: "u1k", a: "keep", t: "me" }];
    f.apply(songs, map);
    const deep = f.applyDeep({ years: { 2025: { 1: { cid: "zz", s: "T9", a: "x", t: "y" }, bonus: { 0: { type: 1, cid: "aaa", a: "A", t: "B" } } } } }, map);
    // followed: a fix arriving draws Discover's page again
    let redraws = 0, listener = null;
    const wasRedraw = firetable.discover.redraw;
    firetable.discover.redraw = () => { redraws++; };
    f.start({ ref: (p) => ({ on: (ev, fn) => { listener = { p, fn }; fn({ val: () => null }); } }) });
    const afterNone = redraws;
    listener.fn({ val: () => ({ "1bbb": { a: "Fixed", t: "Song", at: 1 } }) });
    const live = f.fixFor({ type: 1, cid: "bbb", a: "Old", t: "Song" });
    firetable.discover.redraw = wasRedraw;
    return { songs: songs.map((t) => t.a + " - " + t.t), deep: [deep.years[2025][1].a, deep.years[2025].bonus[0].t], key: f.artistKey("Mr. Oizo"), path: listener.p, afterNone, redraws, live };
  });
  assert.deepEqual(r.songs, ["Fleetwood Mac - Dreams", "Miami Horror - I Look to You", "Mr. OIZO - Flat Beat", "SoundCloud - Same id, other site", "keep - me"]);
  assert.deepEqual(r.deep, ["Miami Horror", "Dreams"], "rows anywhere in a value (a countdown year, its bonus songs)");
  assert.equal(r.key, "aMr%2E%20Oizo", "safe as a database key, as the bot writes it");
  assert.equal(r.path, "discover/fixes");
  assert.equal(r.afterNone, 0, "no fixes: nothing drawn again");
  assert.equal(r.redraws, 1, "a fix arriving: drawn again once");
  assert.deepEqual(r.live, { a: "Fixed", t: "Song" });
});

test("discoverRoom: the room in a visitor's empty crate column, from discover.js's helpers (Round 5)", async () => {
  const r = await run(async () => {
    await ftLazy.own("room-js", "js/discover-room.js");
    const esc = firetable.utilities.htmlEscape;
    // songFires as the database would hand it over (discover.js passes its db(), which gives ftapi.db())
    const fakeDb = (fires) => () => ({ ref: () => ({ on: (ev, fn) => fn({ val: () => fires }), off: () => {} }) });
    const make = (o) => firetable.discoverRoom(Object.assign({
      esc, ms: (name) => '<i class="material-symbols-outlined" aria-hidden="true">' + name + "</i>", db: fakeDb(null),
      // "hid" hid their name from visitors
      djShown: (uid, name) => (uid === "hid" ? null : { uid, name }),
      robotLink: (dj) => '<a class="d-djlink" href="#dj-' + esc(dj.uid) + '"><span class="ft-avatar" role="img" aria-label="' + esc(dj.name) + '"></span></a>',
      nameLink: (dj) => '<a class="d-namelink" href="#dj-' + esc(dj.uid) + '">' + esc(dj.name) + "</a>",
      peopleHere: () => 5,
      // the decks as discover.js's deckList gives them: the DJ playing first
      deckList: () => [{ id: "b", name: "Bea" }, { id: "a", name: "Al" }, { id: "c", name: "Cy" }],
      liveTrack: () => ({ started: 1000, djid: "b" }),
      crate: () => [], artOf: () => "", joinButtons: () => ""
    }, o));
    // what a visitor reads: an icon's word (aria-hidden, or a picture with its own name) isn't read
    const words = (n) => [...n.childNodes].map((c) => c.nodeType === 3 ? c.textContent
      : c.getAttribute("aria-hidden") === "true" || c.getAttribute("role") === "img" ? "" : words(c)).join("");
    const read = (o) => {
      const box = document.createElement("div");
      box.innerHTML = make(o).html();
      const el = box.firstElementChild;
      return {
        el: el.tagName + "#" + el.id + "|" + el.getAttribute("aria-labelledby") + "|" + el.querySelector("h2").id,
        head: words(el.querySelector("h2")).trim(),
        label: (el.querySelector("h3") || {}).textContent || "",
        rows: [...el.querySelectorAll(".pe-row")].map((row) => row.querySelector(".pe-name").textContent +
          (row.querySelector(".pe-now") ? ":" + row.querySelector(".pe-now").getAttribute("aria-label") : row.querySelector(".pe-next") ? ":" + row.querySelector(".pe-next").textContent : "")).join(),
        facts: [...el.querySelectorAll(".d-fact")].map((p) => words(p).replace(/\s+/g, " ").trim()).join("|"),
        chat: !!el.querySelector(".d-chatline, #actualChat, button")
      };
    };
    const take = (guests, radio) => firetable.audience.take({ guests, guestsLive: 0, guestCountries: [], guestsUnplaced: guests, stream: { listeners: radio, unplaced: radio, countries: [] } });
    const out = {};
    take(0, 0);
    out.decks = read();
    out.firesHere = read({ db: fakeDb({ started: 1000, count: 3 }) }).facts;
    out.firesOne = read({ db: fakeDb({ started: 1000, count: 1 }) }).facts;
    out.firesOther = read({ db: fakeDb({ started: 999, count: 5 }) }).facts;
    out.hidden = read({ deckList: () => [{ id: "b", name: "Bea" }, { id: "hid", name: "Hidden" }, { id: "a", name: "Al" }] });
    out.allHidden = read({ deckList: () => [{ id: "hid", name: "Hidden" }, { id: "hid", name: "Hidden" }] });
    out.open = read({ deckList: () => [], peopleHere: () => 0 });
    out.quiet = read({ liveTrack: () => null, db: fakeDb({ started: 1000, count: 3 }) });
    take(2, 0); out.guests = read().facts;
    take(0, 4); out.radio = read().facts;
    take(1, 1); out.both = read().facts;
    take(0, 0);
    return out;
  });
  const members = "Members chat with the room and take a turn on the decks.";
  assert.equal(r.decks.el, "SECTION#pv-onair|pv-onairHead|pv-onairHead");
  assert.equal(r.decks.head, "In the room now · 5 here");
  assert.equal(r.decks.label, "On the decks");
  assert.equal(r.decks.rows, "Bea:Playing now,Al:Next,Cy", "deckList's order, the DJ playing first, then Next");
  assert.equal(r.decks.facts, members, "no fires, guests or radio while there are none");
  assert.equal(r.decks.chat, false, "no chat, and no button: art and text only");
  assert.equal(r.firesHere, "3 fires on this song|" + members);
  assert.equal(r.firesOne, "1 fire on this song|" + members);
  assert.equal(r.firesOther, members, "a count kept for another song is left out");
  assert.equal(r.hidden.rows, "Bea:Playing now,Al", "a hidden name isn't named (and Next was theirs)");
  assert.equal(r.hidden.facts, "and 1 more|" + members);
  assert.equal(r.allHidden.rows, "");
  assert.equal(r.allHidden.facts, "2 DJs|" + members);
  assert.equal(r.open.head, "In the room now");
  assert.equal(r.open.label, "", "nobody on the decks: no list");
  assert.equal(r.open.facts, "The decks are open.|" + members);
  assert.equal(r.quiet.rows, "Bea,Al,Cy", "a quiet room: nobody is playing, nobody is next");
  assert.equal(r.quiet.facts, members, "and no fires without a song");
  assert.equal(r.guests, "Plus 2 guests.|" + members);
  assert.equal(r.radio, "Plus 4 on the radio.|" + members);
  assert.equal(r.both, "Plus 1 guest and 1 on the radio.|" + members);
});

test("htmlEscape escapes every markup character", async () => {
  assert.equal(await run(() => firetable.utilities.htmlEscape(`<a href="x" onclick='y'>&</a>`)),
    "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  assert.equal(await run(() => firetable.utilities.htmlEscape(5)), "5");
});

test("decodeEntities decodes text without making elements", async () => {
  const r = await run(() => {
    const out = firetable.utilities.decodeEntities("Rock &amp; Roll &lt;img src=x onerror=alert(1)&gt; &#39;hi&#39;");
    return { out, plain: firetable.utilities.decodeEntities("no entities"), nul: firetable.utilities.decodeEntities(null) };
  });
  assert.equal(r.out, "Rock & Roll <img src=x onerror=alert(1)> 'hi'");
  assert.equal(r.plain, "no entities");
  assert.equal(r.nul, "");
});

// ─── Lean tracks ─────────────────────────────────────────────────────────────

test("leanTrack: a YouTube track's own thumbnail and watch page aren't saved; anything else is (as the hostbot's lib/tracks.js)", async () => {
  const r = await run(() => {
    const lean = ftapi.utilities.leanTrack;
    const yt = { type: 1, cid: "abcDEF12345", name: "A - B", img: "https://i.ytimg.com/vi/abcDEF12345/mqdefault.jpg", url: "https://www.youtube.com/watch?v=abcDEF12345", from: "discover" };
    return {
      yt: lean(yt), untouched: !!yt.img,
      webp: lean({ type: 1, cid: "abcDEF12345", img: "https://i9.ytimg.com/vi_webp/abcDEF12345/maxresdefault.webp" }),
      short: lean({ type: 1, cid: "abcDEF12345", url: "https://youtu.be/abcDEF12345" }),
      other: lean({ type: 1, cid: "abcDEF12345", img: "https://i.ytimg.com/vi/zzzZZZ99999/mqdefault.jpg" }),
      start: lean({ type: 1, cid: "abcDEF12345", url: "https://www.youtube.com/watch?v=abcDEF12345&t=30" }),
      custom: lean({ type: 1, cid: "abcDEF12345", img: "https://example.com/cover.jpg" }),
      sc: lean({ type: 2, cid: 123, img: "https://i1.sndcdn.com/artworks-x-large.jpg", url: "https://soundcloud.com/a/b" }),
      none: lean(null)
    };
  });
  assert.deepEqual(r.yt, { type: 1, cid: "abcDEF12345", name: "A - B", from: "discover" });
  assert.equal(r.untouched, true, "the track passed in is left as it was");
  assert.deepEqual(r.webp, { type: 1, cid: "abcDEF12345" });
  assert.deepEqual(r.short, { type: 1, cid: "abcDEF12345" });
  assert.equal(r.other.img, "https://i.ytimg.com/vi/zzzZZZ99999/mqdefault.jpg", "another video's thumbnail is kept");
  assert.equal(r.start.url, "https://www.youtube.com/watch?v=abcDEF12345&t=30", "a link with a start time is kept");
  assert.equal(r.custom.img, "https://example.com/cover.jpg");
  assert.deepEqual(r.sc, { type: 2, cid: 123, img: "https://i1.sndcdn.com/artworks-x-large.jpg", url: "https://soundcloud.com/a/b" });
  assert.equal(r.none, null);
});

// ─── The chat formatter ──────────────────────────────────────────────────────

test("YouTube names: the artist from the title or the channel, and the real one for YouTube's stand-in \"Release - Topic\"", async () => {
  const full = "Provided to YouTube by DistroKid\n\nFresh Song · New Band · Guest\n\n℗ 2026 New Band\n\nReleased on: 2026-11-07\n\nAuto-generated by YouTube.";
  const got = await run((full) => {
    const u = firetable.utilities;
    return [
      u.youtubeTrackName("Fresh Song", "Release - Topic", full),
      u.youtubeTrackName("Fresh Song", "Release - Topic", "Provided to YouTube by DistroKid Fresh Song · New Band ℗ 2026 New Band"),
      u.youtubeTrackName("Fresh Song", "Release - Topic", ""),
      u.youtubeTrackName("Fresh Song", "Various Artists - Topic", full),
      u.youtubeTrackName("Karma Police", "Radiohead - Topic", ""),
      u.youtubeTrackName("Radiohead - Karma Police (Official Video)", "RadioheadVEVO", ""),
      u.youtubeTrackName("Rock &amp; Roll", "Band &amp; Friends - Topic", ""),
      u.youtubeTrackName("Fresh Song", "", ""),
      u.descriptionArtist("Provided to YouTube by DistroKid Fresh Song · New Ba", "Fresh Song"),
      u.isStandInArtist("Release"), u.isStandInArtist("Released")
    ];
  }, full);
  assert.deepEqual(got, [
    "New Band - Fresh Song", "New Band - Fresh Song", "Fresh Song", "New Band - Fresh Song",
    "Radiohead - Karma Police", "Radiohead - Karma Police", "Band & Friends - Rock & Roll", "Fresh Song",
    "", true, false
  ]);
});

test("apTitleCase puts tags in AP title case, keeping names' own capitals, acronyms and Rohn Standard Notation; shouting is cased fresh, one word or many", async () => {
  const cases = {
    "the cure - friday i'm in love": "The Cure - Friday I'm in Love",
    "THE CURE - FRIDAY I'M IN LOVE": "The Cure - Friday I'm in Love",
    "florence and the machine - dog days are over": "Florence and the Machine - Dog Days Are Over",
    "drake - one dance feat. wizkid & kyla (tame impala remix)": "Drake - One Dance feat. Wizkid & Kyla (Tame Impala Remix)",
    "artist - come in feat. the weeknd": "Artist - Come In feat. The Weeknd",
    "kendrick lamar vs. drake - the heart part 5": "Kendrick Lamar vs. Drake - The Heart Part 5",
    "a tribe called quest - can i kick it?": "A Tribe Called Quest - Can I Kick It?",
    "bruce springsteen - born to run": "Bruce Springsteen - Born to Run",
    "artist - title: a subtitle of things": "Artist - Title: A Subtitle of Things",
    "AC/DC - back in black": "AC/DC - Back in Black",
    "MGMT - kids": "MGMT - Kids",
    "MESH - EXILE": "Mesh - Exile",
    "exile (live) - MESH": "Exile (Live) - Mesh",
    "Radiohead - CREEP": "Radiohead - Creep",
    "ABBA - waterloo": "Abba - Waterloo",
    "MGMT - TIME TO PRETEND": "MGMT - Time to Pretend",
    "DJ SHADOW - MIDNIGHT IN A PERFECT WORLD": "DJ Shadow - Midnight in a Perfect World",
    "LCD SOUNDSYSTEM - ALL MY FRIENDS": "LCD Soundsystem - All My Friends",
    "AC/DC - THUNDERSTRUCK": "AC/DC - Thunderstruck",
    "R.E.M. - IMITATION OF LIFE": "R.E.M. - Imitation of Life",
    "UB40 - RED RED WINE": "UB40 - Red Red Wine",
    "U2 - ONE": "U2 - One",
    "2PAC - CHANGES": "2pac - Changes",
    "B-52S - ROAM": "B-52s - Roam",
    "Daft Punk - ONE MORE TIME (LIVE)": "Daft Punk - One More Time (Live)",
    "Song - TITLE FEAT. SOMEONE": "Song - Title feat. Someone",
    "Paul McCartney - an iPhone song (DJ Shadow remix)": "Paul McCartney - An iPhone Song (DJ Shadow Remix)",
    "will.i.am - scream & shout": "will.i.am - Scream & Shout",
    "elvis - rock 'n' roll": "Elvis - Rock 'n' Roll",
    "nas - hip-hop is dead": "Nas - Hip-Hop Is Dead",
    "artist - up-to-date": "Artist - Up-to-Date",
    "artist - shut up and dance": "Artist - Shut Up and Dance",
    "the who - who are you": "The Who - Who Are You",
    "2pac - california love": "2pac - California Love",
    "artist – song [live at the roxy]": "Artist – Song [Live at the Roxy]",
    "  spaced  out -  kept ": "  Spaced  Out -  Kept ",
    "": ""
  };
  const got = await run((ins) => ins.map((s) => firetable.utilities.apTitleCase(s)), Object.keys(cases));
  assert.deepEqual(got, Object.values(cases));
  assert.equal(await run(() => firetable.utilities.apTitleCase(null)), "");
});

test("chat: markup people type is shown as text, never as elements", async () => {
  for (const attack of [
    `<script>alert(1)</script>`,
    `<img src=x onerror=alert(1)>`,
    `<svg onload=alert(1)>`,
    `&lt;img src=x onerror=alert(1)&gt;`,
    `"><img src=x onerror=alert(1)>`,
    `<a href="javascript:alert(1)">click</a>`,
    `**<b onmouseover=alert(1)>bold</b>**`,
    "`<img src=x onerror=alert(1)>`",
    `<iframe src="https://evil.example"></iframe>`
  ]) {
    const r = await chat(attack);
    assert.deepEqual(r.handlers, [], attack + " → " + r.html);
    assert.ok(!r.tags.some((t) => ["script", "img", "svg", "iframe"].includes(t)), attack + " → " + r.html);
    assert.ok(!r.links.some((l) => /^javascript:/i.test(l.href || "")), attack + " → " + r.html);
  }
});

test("chat: markdown, code and line breaks", async () => {
  const r = await chat("**bold** *it* ~~gone~~ `a < b *c*`\nnext");
  assert.match(r.html, /<strong>bold<\/strong>/);
  assert.match(r.html, /<em>it<\/em>/);
  assert.match(r.html, /<s>gone<\/s>/);
  assert.match(r.html, /<code>a &lt; b \*c\*<\/code>/, "code is escaped and immune to markdown");
  assert.match(r.html, /<br>next$/);
});

test("chat: links open safely in a new tab, untouched by markdown", async () => {
  const r = await chat("see https://example.com/a_b_c*d*e and www.example.org");
  assert.deepEqual(r.links.map((l) => l.href), ["https://example.com/a_b_c*d*e", "http://www.example.org"]);
  for (const l of r.links) {
    assert.equal(l.target, "_blank");
    assert.match(l.rel, /noopener/);
  }
  assert.ok(!/<em>/.test(r.html), "no markdown inside the URL");
});

test("chat: image links become inline images only with Show images on", async () => {
  const off = await chat("https://i.imgur.com/cat.png");
  assert.deepEqual(off.imgs, []);
  const on = await chat("https://i.imgur.com/cat.png and https://example.com/page", true);
  assert.deepEqual(on.imgs, ["https://i.imgur.com/cat.png"]);
  assert.equal(on.links.length, 2);
  const sneaky = await chat(`https://i.imgur.com/a.png"onerror="alert(1)`, true);
  assert.deepEqual(sneaky.handlers, []);
  const elsewhere = await chat("https://example.com/cat.png", true);
  assert.deepEqual(elsewhere.imgs, ["https://wsrv.nl/?w=1200&h=800&fit=inside&we&n=-1&url=https%3A%2F%2Fexample.com%2Fcat.png"],
    "a picture on another host comes through wsrv.nl");
  assert.equal(elsewhere.links[0].href, "https://example.com/cat.png", "and still links to what was posted");
  assert.match(elsewhere.html, /alt="Image from example.com"/);
});

test("chatImages.src: http(s) images on trusted image hosts only", async () => {
  const r = await run(() => [
    "https://i.imgur.com/a.JPG", "http://i.redd.it/b.gif?x=1", "https://upload.wikimedia.org/c.png#f", "https://media.tenor.com/d.webp", "https://i1.sndcdn.com/e.avif",
    "https://imgur.com/AbC1234", "https://i.imgur.com/AbC1234.gifv", "https://imgur.com/a/AbC1234",
    "https://giphy.com/gifs/cat-dance-xT9IgG50Fb7Mi0prBC", "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
    "https://pbs.twimg.com/media/Fab123?format=jpg&name=small", "https://pbs.twimg.com/media/Fab123", "https://pbs.twimg.com/media/Fab123?format=exe",
    "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafk@jpeg", "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafk",
    "https://images.unsplash.com/photo-1", "https://f4.bcbits.com/img/a1_10.jpg", "https://is1-ssl.mzstatic.com/image/thumb/x/600x600bb.jpg",
    "https://wsrv.nl/?url=evil.test/a.jpg&output=webp", "https://wsrv.nl/a.png",
    "https://cdn.discordapp.com/attachments/1/2/c.png?ex=1", location.origin + "/img/idlogo.png",
    "javascript:alert(1)//.png", "data:image/png;base64,AAAA", "ftp://i.imgur.com/e.png", "https://i.imgur.com/page", "not a url", ""
  ].map((u) => firetable.chatImages.src(u)));
  assert.deepEqual(r, [
    "https://i.imgur.com/a.JPG", "http://i.redd.it/b.gif?x=1", "https://upload.wikimedia.org/c.png#f", "https://media.tenor.com/d.webp", "https://i1.sndcdn.com/e.avif",
    "https://i.imgur.com/AbC1234.jpg", "https://i.imgur.com/AbC1234.gif", null,
    "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif", "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
    "https://pbs.twimg.com/media/Fab123?format=jpg&name=small", null, null,
    "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafk@jpeg", null,
    "https://images.unsplash.com/photo-1", "https://f4.bcbits.com/img/a1_10.jpg", "https://is1-ssl.mzstatic.com/image/thumb/x/600x600bb.jpg",
    "https://wsrv.nl/?url=evil.test/a.jpg&output=webp", "https://wsrv.nl/a.png",
    "https://cdn.discordapp.com/attachments/1/2/c.png?ex=1", r[21],
    null, null, null, null, null, null
  ]);
  assert.match(r[21] || "", /\/img\/idlogo\.png$/, "this site's own pictures show");
});

test("chatImages.src: a picture on any other host comes through wsrv.nl, lookalikes included; a page there stays a link", async () => {
  const r = await run(() => [
    "https://example.com/cat.png", "http://evil.test/a.gif?x=1&y=\"2\"", "https://imgur.com.evil.test/a.png", "https://evilimgur.com/a.png",
    "https://i.imgur.com@evil.test/a.png", "https://user:pw@i.imgur.com/a.png", "https://x.fastly.net/a.SVG", "https://evil.test/page",
    "https://evil.test/gifs/cat-xT9IgG50Fb7Mi0prBC", "https://i.imgur.com./a.png", "https://I.IMGUR.COM/a.png"
  ].map((u) => firetable.chatImages.src(u)));
  const via = (u) => "https://wsrv.nl/?w=1200&h=800&fit=inside&we&n=-1&url=" + encodeURIComponent(u);
  assert.deepEqual(r, [
    via("https://example.com/cat.png"), via("http://evil.test/a.gif?x=1&y=%222%22"), via("https://imgur.com.evil.test/a.png"), via("https://evilimgur.com/a.png"),
    null, null, via("https://x.fastly.net/a.SVG"), null,
    null, "https://i.imgur.com./a.png", "https://i.imgur.com/a.png"
  ]);
  assert.ok(r.filter(Boolean).every((u) => !/["'<> ]/.test(u)), "safe in an attribute");
});

test("chat: a hosted image links to the page posted, shows the picture, and loads privately", async () => {
  const r = await chat("look https://imgur.com/AbC1234", true);
  assert.deepEqual(r.imgs, ["https://i.imgur.com/AbC1234.jpg"]);
  assert.equal(r.links[0].href, "https://imgur.com/AbC1234");
  assert.match(r.html, /referrerpolicy="no-referrer"/);
  assert.match(r.html, /loading="lazy"/);
  assert.match(r.html, /alt="Image from imgur.com"/);
});

test("chatImages.setEnabled: turns links already in chat into pictures and back", async () => {
  const r = await run(() => {
    const shell = firetable.appShell; // set aside while logged out
    const box = document.getElementById("actualChat") || shell.querySelector("#actualChat");
    const line = document.createElement("div");
    line.className = "chatText";
    line.innerHTML = firetable.ui.textToLinks("https://i.imgur.com/cat.png https://x.test/page");
    box.appendChild(line);
    const was = firetable.showImages;
    firetable.chatImages.setEnabled(true);
    const on = [line.querySelectorAll("img").length, line.querySelectorAll("a").length];
    firetable.chatImages.setEnabled(false);
    const off = [line.querySelectorAll("img").length, line.querySelector("a").textContent];
    firetable.chatImages.setEnabled(was);
    line.remove();
    return { on, off };
  });
  assert.deepEqual(r, { on: [1, 2], off: [0, "https://i.imgur.com/cat.png"] });
});

test("chat: \"Show images\" covers GIFs from the GIF picker (KLIPY) too, and \"Show GIFs\" can keep them as links", async () => {
  const gif = "https://static.klipy.com/ii/abc/12/34/sm.gif";
  const r = await run((g) => {
    const was = [firetable.showImages, firetable.showGifs];
    const html = (images, gifs, t) => {
      firetable.showImages = images;
      firetable.showGifs = gifs;
      return firetable.ui.formatChatText(t);
    };
    const out = {
      on: html(true, true, g), imagesOff: html(false, true, g), gifsOff: html(true, false, g), otherGifsOff: html(true, false, "https://i.imgur.com/cat.gif"),
      lookalike: html(false, true, "https://static.klipy.com.evil.test/a.gif"),
      isGif: [g, "https://static2.klipy.com/b.webp", "https://static.klipy.com/page", "https://media.giphy.com/media/x/giphy.gif", "http://static.klipy.com/a.gif"].map((u) => firetable.chatImages.isGif(u))
    };
    [firetable.showImages, firetable.showGifs] = was;
    return out;
  }, gif);
  assert.match(r.on, /<img [^>]*src="https:\/\/static\.klipy\.com\/ii\/abc\/12\/34\/sm\.gif"/);
  assert.match(r.on, /alt="GIF"/);
  assert.doesNotMatch(r.imagesOff, /<img/, "images off means GIFs too");
  assert.doesNotMatch(r.gifsOff, /<img/);
  assert.match(r.otherGifsOff, /<img/, "Show GIFs is about the GIF button's GIFs only");
  assert.doesNotMatch(r.lookalike, /<img/);
  assert.deepEqual(r.isGif, [true, true, false, false, false]);
});

test("chatImages: GIFs already in chat follow both toggles, the choice is kept, and Show GIFs is greyed out with images off", async () => {
  const r = await run(() => {
    const shell = firetable.appShell;
    const box = document.getElementById("actualChat") || shell.querySelector("#actualChat");
    const line = document.createElement("div");
    line.className = "chatText";
    line.innerHTML = firetable.ui.textToLinks("https://static.klipy.com/ii/a/sm.gif");
    box.appendChild(line);
    const was = [firetable.showImages, firetable.showGifs];
    const toggle = document.getElementById("showGifsToggle"), sub = document.getElementById("showGifsLine");
    firetable.chatImages.setEnabled(true);
    firetable.chatImages.setGifs(true);
    const on = [line.querySelectorAll("img").length, toggle.disabled, sub.classList.contains("is-disabled")];
    firetable.chatImages.setGifs(false);
    const gifsOff = [line.querySelectorAll("img").length, localStorage[STORAGE.showGifs]];
    firetable.chatImages.setGifs(true);
    firetable.chatImages.setEnabled(false);
    const imagesOff = [line.querySelectorAll("img").length, toggle.disabled, sub.classList.contains("is-disabled")];
    firetable.chatImages.setGifs(was[1]);
    firetable.chatImages.setEnabled(was[0]);
    line.remove();
    return { on, gifsOff, imagesOff };
  });
  assert.deepEqual(r, { on: [1, false, false], gifsOff: [0, "false"], imagesOff: [0, true, true] });
});

test("chatUpload: the size a picture is sent at, what can't be sent, and what api/imgbb.php may answer", async () => {
  const r = await run(async () => {
    await ftLazy.own("upload-js", "js/chat-upload.js");
    const U = firetable.chatUpload;
    const file = (type, size) => ({ type, size });
    return {
      fit: [U.fit(4000, 3000), U.fit(1000, 4096), U.fit(800, 600), U.fit(2048, 10), U.fit(0, 0)],
      bytes: [U.bytes(10), U.bytes(250 * 1024), U.bytes(1.5 * 1048576)],
      problem: [U.problem(file("image/png", 50e6)), U.problem(file("image/gif", 9 * 1048576)), U.problem(file("image/gif", 1e6)),
        U.problem(file("text/plain", 10)), U.problem(file("image/svg+xml", 10)), U.problem(null)],
      answer: [
        U.answer({ url: "https://i.ibb.co/abc123/image.webp", width: 2048, height: 1024 }),
        U.answer({ url: "https://i.ibb.co.com/abc123/image.jpg", width: 10, height: 20 }),
        U.answer({ url: "https://i.ibb.co.evil.test/abc/image.webp" }), U.answer({ url: "http://i.ibb.co/abc/image.webp" }),
        U.answer({ url: "https://evilibb.co/abc/image.webp" }),
        U.answer({ url: "https://i.ibb.co/abc/x.webp\"><script>" }), U.answer({ url: "https://i.ibb.co/abc/page" }), U.answer({ error: "no" }), U.answer(null)
      ],
      endpoint: U.endpoint(),
      shown: firetable.chatImages.src("https://i.ibb.co/abc123/image.webp")
    };
  });
  assert.deepEqual(r.fit, [{ w: 2048, h: 1536 }, { w: 500, h: 2048 }, { w: 800, h: 600 }, { w: 2048, h: 10 }, { w: 1, h: 1 }]);
  assert.deepEqual(r.bytes, ["1 KB", "250 KB", "1.5 MB"]);
  assert.equal(r.problem[0], "", "a big photo is made smaller, not refused");
  assert.match(r.problem[1], /^That GIF is too big to send \(9\.0 MB; the most is 8\.0 MB\)\.$/);
  assert.equal(r.problem[2], "");
  assert.equal(r.problem[3], "Only pictures can be sent in chat.");
  assert.match(r.problem[4], /SVG/);
  assert.equal(r.problem[5], "Only pictures can be sent in chat.");
  assert.deepEqual(r.answer, [{ url: "https://i.ibb.co/abc123/image.webp", width: 2048, height: 1024 },
    { url: "https://i.ibb.co.com/abc123/image.jpg", width: 10, height: 20 }, null, null, null, null, null, null, null]);
  assert.equal(r.endpoint, "api/imgbb.php");
  assert.equal(r.shown, "https://i.ibb.co/abc123/image.webp", "the chat shows ImgBB's link as a picture");
});

test("gifPicker: KLIPY's addresses, its answer in its own order, and the country from the browser's language", async () => {
  const r = await run(async () => {
    const stub = firetable.gifPicker;
    await ftLazy.own("gif-js", "js/gif-picker.js");
    const g = firetable.gifPicker;
    const file = (size, kind, host = "static") => ({ url: "https://" + host + ".klipy.com/ii/" + size + "." + kind, width: 200, height: 100 });
    const answer = { result: true, data: { has_next: true, current_page: 1, data: [
      { id: 2, slug: "b-slug", title: " Cat ", type: "gif", file: { md: { gif: file("md", "gif") }, sm: { webp: file("sm", "webp"), jpg: file("sm", "jpg") } } },
      { id: 1, slug: "a-slug", title: "", type: "gif", file: { md: { webp: file("md", "webp", "static2") }, xs: { jpg: file("xs", "jpg") } } },
      { id: 3, slug: "ad", type: "ad", file: { md: { gif: file("md", "gif") } } },
      { id: 4, slug: "elsewhere", type: "gif", file: { md: { gif: { url: "https://evil.test/x.gif" } } } },
      { id: 5, type: "gif", file: { md: { gif: file("md", "gif") } } }
    ] } };
    const out = {
      trending: g.url("k/ey", { page: 1, customerId: "dev-1", locale: "gb" }),
      search: g.url("key", { q: "  happy cat ", page: 3 }),
      share: g.shareUrl("key", "b-slug"),
      items: g.items(answer),
      empty: g.items(null),
      locales: ["en-GB", "en", "pt_br", "zh-Hant-TW", "", undefined].map(g.locale)
    };
    firetable.gifPicker = stub;
    return out;
  });
  assert.equal(r.trending, "https://api.klipy.com/api/v1/k%2Fey/gifs/trending?page=1&per_page=24&customer_id=dev-1&locale=gb&content_filter=medium");
  assert.equal(r.search, "https://api.klipy.com/api/v1/key/gifs/search?q=happy+cat&page=3&per_page=24&content_filter=medium");
  assert.equal(r.share, "https://api.klipy.com/api/v1/key/gifs/share/b-slug");
  assert.deepEqual(r.items, { hasNext: true, items: [
    { id: "2", slug: "b-slug", title: "Cat", send: "https://static.klipy.com/ii/md.gif", thumb: "https://static.klipy.com/ii/sm.webp", still: "https://static.klipy.com/ii/sm.jpg", w: 200, h: 100 },
    { id: "1", slug: "a-slug", title: "", send: "https://static2.klipy.com/ii/md.webp", thumb: "https://static2.klipy.com/ii/md.webp", still: "https://static.klipy.com/ii/xs.jpg", w: 1, h: 1 }
  ] });
  assert.deepEqual(r.empty, { items: [], hasNext: false });
  assert.deepEqual(r.locales, ["gb", "", "br", "tw", "", ""]);
});

test("strip: drops tags and decodes entities", async () => {
  assert.equal(await run(() => firetable.ui.strip("<b>Hi</b> &amp; <i>bye</i>")), "Hi & bye");
});

// ─── Keys and names ──────────────────────────────────────────────────────────

test("isSafeKey: push-style keys only", async () => {
  const r = await run(() => ["-Nabc_09XYZ", "a", "x,*", 'a"b', "a b", "a/b", "a<b", "", "k".repeat(65), 5, null]
    .map((k) => ftapi.utilities.isSafeKey(k)));
  assert.deepEqual(r, [true, true, false, false, false, false, false, false, false, false, false]);
});

test("validateUsername: letters, numbers and _ up to 22", async () => {
  const r = await run(() => ["dj_Ok9", "a".repeat(22), "a".repeat(23), "bad name", "naïve", "", "x.y"]
    .map((n) => ftapi.utilities.validateUsername(n).valid));
  assert.deepEqual(r, [true, true, false, false, false, false, false]);
  assert.match(await run(() => ftapi.utilities.validateUsername("a".repeat(25)).reason), /Remove at least 3/);
});

test("grabKey: a database-safe key for any track", async () => {
  const r = await run(() => [firetable.utilities.grabKey(1, "dQw4w9WgXcQ"), firetable.utilities.grabKey(2, 123), firetable.utilities.grabKey(1, "a.b/c#d$e[f]"), firetable.utilities.grabKey(1, "x".repeat(80)).length]);
  assert.deepEqual(r, ["1_dQw4w9WgXcQ", "2_123", "1_a_b_c_d_e_f_", 66]);
});

// ─── Playlists ───────────────────────────────────────────────────────────────

test("shareLink: a shared playlist's link (<site>/?list=<uid>.<listId>), read back, and where its parts are (js/share-link.js)", async () => {
  const r = await run(async () => {
    await ftLazy.own("share-link-js", "js/share-link.js");
    const L = firetable.shareLink;
    const uid = "Ab3dEfGhIjKlMnOpQrStUvWxYz12";
    return {
      built: [L.build(uid, "-NxYz_09", "https://example.com/"), L.build(uid, "0", "https://example.com/room?x=1#live"), L.build(uid, 0, "https://example.com"),
        L.build("bad.uid", "x", "https://example.com/"), L.build(uid, "a/b", "https://example.com/"), L.build("", "0", "https://example.com/"), L.build(uid, "x".repeat(41), "https://example.com/")],
      here: L.build(uid, "0") === new URL(".", document.baseURI).href + "?list=" + uid + ".0",
      parsed: [L.parse(uid + ".-NxYz_09"), L.parse(" " + uid + ".0 "), L.parse(uid), L.parse("." + uid), L.parse(uid + "."), L.parse(uid + ".a.b"),
        L.parse(uid + ".a/b"), L.parse(null), L.parse("x".repeat(129) + ".0")],
      round: L.parse(new URL(L.build(uid, "-Ab_c", "https://example.com/")).searchParams.get("list")),
      paths: [L.paths(uid, "0"), L.paths(uid, "-Nq")],
      tracks: L.tracks({ k2: { type: 2, cid: 123, name: "Artist B - Song - Live", url: "https://soundcloud.com/x" }, k1: { type: 1, cid: "aaaaaaaaaaa", name: "No Separator", img: "i.jpg" },
        k3: { name: "no cid" }, k0: null }, (a, b) => (a < b ? -1 : 1)),
      none: [L.tracks(null), L.tracks("x")]
    };
  });
  assert.deepEqual(r.built, ["https://example.com/?list=Ab3dEfGhIjKlMnOpQrStUvWxYz12.-NxYz_09", "https://example.com/room/?list=Ab3dEfGhIjKlMnOpQrStUvWxYz12.0",
    "https://example.com/?list=Ab3dEfGhIjKlMnOpQrStUvWxYz12.0", null, null, null, null]);
  assert.equal(r.here, true, "by default, this site's own address");
  assert.deepEqual(r.parsed, [{ uid: "Ab3dEfGhIjKlMnOpQrStUvWxYz12", listId: "-NxYz_09" }, { uid: "Ab3dEfGhIjKlMnOpQrStUvWxYz12", listId: "0" }, null, null, null, null, null, null, null]);
  assert.deepEqual(r.round, { uid: "Ab3dEfGhIjKlMnOpQrStUvWxYz12", listId: "-Ab_c" });
  assert.deepEqual(r.paths, [
    { tracks: "queues/Ab3dEfGhIjKlMnOpQrStUvWxYz12", name: null, shared: "sharedLists/Ab3dEfGhIjKlMnOpQrStUvWxYz12/0" },
    { tracks: "playlists/Ab3dEfGhIjKlMnOpQrStUvWxYz12/-Nq/list", name: "playlists/Ab3dEfGhIjKlMnOpQrStUvWxYz12/-Nq/name", shared: "sharedLists/Ab3dEfGhIjKlMnOpQrStUvWxYz12/-Nq" }]);
  assert.deepEqual(r.tracks, [
    { type: 1, cid: "aaaaaaaaaaa", a: "", t: "No Separator", img: "i.jpg", url: null },
    { type: 2, cid: 123, a: "Artist B", t: "Song - Live", img: null, url: "https://soundcloud.com/x" }]);
  assert.deepEqual(r.none, [[], []]);
});

test("findTrack: by key, or by track when the slot changed", async () => {
  const r = await run(() => {
    const items = [{ key: "k1", track: { cid: "a" } }, { key: "k2", track: { cid: "b" } }, { key: "k3", track: { cid: 7 } }];
    const f = ftapi.utilities.findTrack;
    return [f(items, "k2"), f(items, "k2", "b"), f(items, "k2", "a"), f(items, "gone", 7), f(items, "gone"), f(items, "gone", "zzz")];
  });
  assert.deepEqual(r, [1, 1, 0, 2, -1, -1]);
});

test("shuffle keeps every track", async () => {
  const r = await run(() => ftapi.utilities.shuffle(Array.from({ length: 50 }, (_, i) => i)).slice().sort((a, b) => a - b));
  assert.deepEqual(r, Array.from({ length: 50 }, (_, i) => i));
});

// ─── Avatars, seasons, dates ─────────────────────────────────────────────────

test("normalizeAvatarStyle and the seasonal default", async () => {
  const r = await run(() => [
    firetable.utilities.normalizeAvatarStyle("set2"), firetable.utilities.normalizeAvatarStyle("dicebear:bottts"),
    firetable.utilities.normalizeAvatarStyle(""), firetable.utilities.normalizeAvatarStyle(null),
    firetable.utilities.seasonalAvatarStyle(new Date(2026, 9, 15)), firetable.utilities.seasonalAvatarStyle(new Date(2026, 4, 15))
  ]);
  assert.deepEqual(r.slice(0, 4), ["robohash:set2", null, null, null]);
  assert.equal(r[4], "robohash:set2", "monsters in October");
  assert.equal(r[5], null);
});

test("the room's six avatar styles, Bouletmatons by default, robot busts for the rest", async () => {
  const r = await run(() => ({
    styles: AVATAR_STYLES.map((s) => s.value), def: DEFAULT_AVATAR_STYLE, robot: ROBOT_AVATAR_STYLE,
    kept: AVATAR_STYLES.map((s) => firetable.utilities.normalizeAvatarStyle(s.value)),
    gone: ["robohash:set3", "set3", "dicebear:bottts", "dicebear:adventurer", "https://x/y.png"].map(firetable.utilities.normalizeAvatarStyle),
    kinds: AVATAR_STYLES.map((s) => firetable.utilities.avatarKind(s.value)),
    menu: [...document.querySelectorAll("#mo-avatarStyle option")].map((o) => o.value),
    // a style the room no longer offers: the default, Bouletmaton, which is a robot without a code
    fallback: firetable.utilities.avatarURL("u1", "Name", "40x40", "dicebear:bottts", true)
  }));
  assert.deepEqual(r.styles, ["robohash:set1", "robohash:set2", "robohash:set4", "dicebear:notionists", "dicebear:pixel-art", "bouletmaton"]);
  assert.equal(r.def, "bouletmaton");
  assert.equal(r.robot, "robohash:set1");
  assert.deepEqual(r.kept, r.styles);
  assert.deepEqual(r.gone, [null, null, null, null, null]);
  assert.deepEqual(r.kinds, ["robohash", "robohash", "robohash", "notionists", "pixel-art", "bouletmaton"]);
  assert.deepEqual(r.menu, [""].concat(r.styles), "Mod tools offers the room's default and the six");
  assert.match(r.fallback, /set=set[12]$/, "a style the room no longer offers falls back to the room's");
});

test("Bouletmaton: the code, everything at 1 to start, no made-up ones, and every drawing there", async () => {
  const r = await run(async () => {
    const B = Bouletmaton;
    const files = [];
    // every choice of every part, in every skin tone and colour it comes in
    B.PARTS.forEach((p) => {
      for (let v = 1; v <= p.max; v++) {
        const dirs = p.dir === "skin" ? [1, 2, 3, 4] : p.dir ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
        dirs.forEach((d) => {
          const u = B.drawingOf(p, v, { skin: d, hair: d, beard: d });
          if (u) files.push(u);
        });
      }
    });
    // in batches: thousands of requests at once overwhelm the test server on a CI runner
    const head = (u) => fetch(u, { method: "HEAD" }).then((res) => res.ok);
    const there = [];
    for (let i = 0; i < files.length; i += 40) {
      there.push(...await Promise.all(files.slice(i, i + 40).map((u) => head(u).catch(() => head(u)).catch(() => false))));
    }
    return {
      parts: B.PARTS.map((p) => p.file + ":" + p.max + (p.blank ? "/" + p.blank : "") + (p.hide ? "/hide" : "")),
      first: B.FIRST, random: typeof B.random,
      bad: ["", "5.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1", "1.1.13.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1", "1.1.1.1.0.1.1.1.1.1.1.1.1.1.1.1.1.1.1",
        "1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1", "2.5.12.30.4.9.40.10.50.20.0.8.3.40.0.0.12.0", 42].map(B.isCode),
      hidden: B.isCode("1.1.1.1.1.1.1.1.1.1.1.1.1.0.1.0.1.1.1"), // nose and ears hidden
      clamped: B.encode({ skin: 9, hair: 0, beard: 4, parts: { body: 999, hat: 33, nose: 0, neck: 0 } }),
      files: files.length, missing: files.filter((u, i) => !there[i]).slice(0, 3),
      blankNone: [B.drawingOf(B.PARTS[1], 27, { skin: 1 }), B.drawingOf(B.PARTS[3], 1, { skin: 1 }), B.drawingOf(B.PARTS[15], 20, { skin: 1 })],
      extras: B.drawingOf(B.PARTS[15], 27, { skin: 2 })
    };
  });
  // the Bouletmaton's own stacking, back to front (zanorg.net/bouletmaton, js/interface.js)
  assert.deepEqual(r.parts, ["cor:62", "col:27/27", "tete:54", "menton:17/1", "bou:93", "ye:96", "bar:25/25", "so:42", "tache:18/18", "lunette:21/21",
    "nez:32/hide", "coi:72/72", "ore:18/hide", "boucle:25/25", "chapo:33/33", "divers:27/20"]);
  assert.equal(r.first, "1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1.1", "a new one starts with every choice at 1");
  assert.equal(r.random, "undefined", "no made-up Bouletmatons");
  assert.deepEqual(r.bad, [false, false, false, false, false, false, false]);
  assert.equal(r.hidden, true, "the nose and ears can be hidden, as on the Bouletmaton");
  assert.equal(r.clamped, "1.1.4.1.1.1.1.1.1.1.1.1.1.0.1.1.1.33.1", "out of range: 1; 0 only hides the nose and ears");
  assert.deepEqual(r.missing, [], "every drawing is in img/bouletmaton/ (" + r.files + ")");
  assert.ok(r.files > 2500, "the Bouletmaton's whole set (" + r.files + ")");
  assert.deepEqual(r.blankNone, [null, null, null], "the Bouletmaton's blank drawings are drawn as nothing");
  assert.match(r.extras, /\/img\/bouletmaton\/sec4\.png$/, "its hidden extras are in hand's last choices");
});

test("Bouletmaton: stacked exactly as the Bouletmaton does, hair lifted, on transparent", async () => {
  const r = await run(async () => {
    const B = Bouletmaton;
    const code = "2.3.5.10.8.20.5.30.40.6.12.3.4.7.10.5.2.33.20";
    const unlifted = "2.3.5.10.8.20.5.30.40.6.12.3.4.7.19.5.2.33.20";
    const names = (c) => B.layers(c).map((l) => l.url.replace(/^.*\/img\/bouletmaton\//, "") + (l.dy ? "@" + l.dy : ""));
    const canvas = await B.draw(code, 256);
    const g = canvas.getContext("2d").getImageData(0, 0, 256, 256).data;
    let opaque = 0, corners = 0;
    for (let i = 3; i < g.length; i += 4) if (g[i] > 0) opaque++;
    [[0, 0], [255, 0]].forEach(([x, y]) => { corners += g[(y * 256 + x) * 4 + 3]; });
    return { order: names(code), unlifted: names(unlifted).filter((n) => /coi/.test(n)), opaque: opaque / (256 * 256), corners };
  });
  assert.deepEqual(r.order, ["peau2/cor10.png", "col8.png", "peau2/tete20.png", "peau2/menton5.png", "peau2/bou30.png", "ye40.png", "coul5/bar6.png",
    "so12.png", "tache3.png", "lunette4.png", "peau2/nez7.png", "coul3/coi10.png@-15", "peau2/ore5.png", "boucle2.png"],
    "neckwear under the head, ears over the hair, nose over the glasses; the blank hat and hand left out");
  assert.deepEqual(r.unlifted, ["coul3/coi19.png"], "hair 19, 25 and 31 aren't lifted");
  assert.ok(r.opaque > 0.15 && r.opaque < 0.8, "it's drawn (" + r.opaque + ")");
  assert.equal(r.corners, 0, "on a transparent background");
});

test("Bouletmaton: drawn in a sandboxed frame too (QueUp shows the stage in one), whose origin is null", async () => {
  const p = await browser.newPage();
  try {
    await p.goto(SITE + "embed/stage/?autoplay=0");
    await p.evaluate(() => new Promise((ok) => {
      const f = document.createElement("iframe");
      f.sandbox = "allow-scripts";
      f.src = "./?autoplay=0";
      f.onload = ok;
      document.body.append(f);
    }));
    const frame = p.frames().find((f) => f !== p.mainFrame());
    await frame.waitForFunction(() => window.Bouletmaton);
    const r = await frame.evaluate(() => Bouletmaton.picture(Bouletmaton.FIRST, 256).then(
      (u) => ({ origin: window.origin, url: u }), (e) => ({ origin: window.origin, error: e.name + ": " + e.message })));
    assert.equal(r.origin, "null", "the frame is sandboxed");
    assert.equal(r.error, undefined, "the canvas isn't tainted (the drawings are read with CORS, .htaccess)");
    assert.match(r.url, /^(blob:|data:image\/)/, "a finished picture, not the stand-in");
  } finally {
    await p.close();
  }
});

test("who looks like what: members' switched-on Bouletmatons by default, the supermod's pick over them, October's monsters", async () => {
  const r = await run(async () => {
    const was = { room: firetable.roomAvatarStyle, forced: firetable.avatarForced, users: ftapi.users, uid: ftapi.uid };
    const bm = "2.3.5.10.8.20.5.30.40.6.12.3.4.7.10.5.2.33.20";
    ftapi.users = { on: { username: "on", status: true, boulet: bm, bouletOn: true }, off: { username: "off", status: true, boulet: bm, bouletOn: false },
      none: { username: "none", status: true } };
    const look = (uid) => {
      const u = firetable.utilities.avatarURL(uid, uid, "40x40");
      return /#bm=|^blob:/.test(u) ? "boulet" : (/set=(set\d)/.exec(u) || /9\.x\/([a-z-]+)/.exec(u) || [, u])[1];
    };
    const at = (room, forced) => { firetable.roomAvatarStyle = room; firetable.avatarForced = forced; return ["on", "off", "none"].map(look).join(","); };
    const out = {
      def: at(null, null), robots: at("robohash:set1", null), boulets: at("bouletmaton", null), cats: at("robohash:set4", null),
      pixel: at("dicebear:pixel-art", null), october: at("bouletmaton", "robohash:set2"), octoberPixel: at("dicebear:pixel-art", "robohash:set2"),
      base: (firetable.roomAvatarStyle = "bouletmaton", firetable.avatarForced = null, firetable.utilities.baseAvatarStyle()),
      kind: firetable.utilities.avatarKind()
    };
    Object.assign(firetable, { roomAvatarStyle: was.room, avatarForced: was.forced });
    ftapi.users = was.users;
    return out;
  });
  assert.equal(r.def, "boulet,set1,set1", "by default: members' own Bouletmatons, robot busts for the rest");
  assert.equal(r.boulets, "boulet,set1,set1", "the room on Bouletmaton: members' own, robot busts for the rest");
  assert.equal(r.robots, "set1,set1,set1", "a supermod's robot busts are everyone's, Bouletmatons too");
  assert.equal(r.cats, "set4,set4,set4", "another pick: everyone's, Bouletmatons too");
  assert.equal(r.pixel, "pixel-art,pixel-art,pixel-art");
  assert.equal(r.october, "set2,set2,set2", "October: everyone a monster, Bouletmatons too");
  assert.equal(r.octoberPixel, "set2,set2,set2", "October overrides the supermod's pick");
  assert.equal(r.base, "robohash:set1");
  assert.equal(r.kind, "robohash");
});

test("no uid, no avatar yet: the generic gray robot bust, framed as a robot bust whatever the room's style", async () => {
  const r = await run(async () => {
    const was = { room: firetable.roomAvatarStyle, forced: firetable.avatarForced, kind: document.documentElement.getAttribute("data-avatars") };
    const at = (room, forced) => { firetable.roomAvatarStyle = room; firetable.avatarForced = forced; return firetable.utilities.avatarURL(null, "Long Gone DJ", "40x40"); };
    const out = {
      generic: GENERIC_AVATAR_URL,
      urls: [at("robohash:set1", null), at("robohash:set4", null), at("dicebear:pixel-art", null), at("bouletmaton", null), at("bouletmaton", "robohash:set2"),
        firetable.utilities.avatarURL("", "Name"), firetable.utilities.avatarURL(undefined, undefined, "160x160", null, true)],
      known: firetable.utilities.avatarURL("u1", "Name", "40x40", "robohash:set1", true),
      card: firetable.utilities.avatarURL(null, "Name", "40x40", "robohash:set4", true)
    };
    Object.assign(firetable, { roomAvatarStyle: was.room, avatarForced: was.forced });
    // the picture: Robohash's size, gray all through, on a transparent background
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("img/robot-generic.png didn't load")); img.src = GENERIC_AVATAR_URL; });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let drawn = 0, coloured = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue;
      drawn++;
      if (d[i] !== d[i + 1] || d[i + 1] !== d[i + 2]) coloured++;
    }
    out.size = img.naturalWidth + "x" + img.naturalHeight;
    out.drawn = drawn / (c.width * c.height);
    out.coloured = coloured;
    out.corners = d[3] + d[(c.width - 1) * 4 + 3];
    // framed as a robot bust in a room of another style
    const framing = (kind) => {
      document.documentElement.setAttribute("data-avatars", kind);
      const el = document.createElement("span");
      el.className = "ft-avatar";
      el.style.backgroundImage = "url(" + JSON.stringify(GENERIC_AVATAR_URL) + ")";
      document.body.appendChild(el);
      const cs = getComputedStyle(el), f = [cs.getPropertyValue("--av-zoom"), cs.getPropertyValue("--av-x"), cs.getPropertyValue("--av-y")].map((v) => v.trim()).join(" ");
      el.remove();
      return f;
    };
    out.frames = ["robohash", "notionists", "pixel-art"].map(framing);
    if (was.kind === null) document.documentElement.removeAttribute("data-avatars"); else document.documentElement.setAttribute("data-avatars", was.kind);
    return out;
  });
  assert.match(r.generic, /\/img\/robot-generic\.png$/);
  assert.deepEqual(r.urls, r.urls.map(() => r.generic), "whatever the room's style or the season, and any size");
  assert.match(r.known, /robots\/u1Name\.png\?size=40x40&set=set1$/, "someone with a uid keeps their own robot");
  assert.match(r.card, /set=set4$/, "a printed card's stamp is drawn as stamped");
  assert.equal(r.size, "300x300", "Robohash's own size");
  assert.ok(r.drawn > 0.15 && r.drawn < 0.6, "it's drawn (" + r.drawn + ")");
  assert.equal(r.coloured, 0, "gray all through");
  assert.equal(r.corners, 0, "on a transparent background");
  assert.deepEqual(r.frames, ["125% 50% 66%", "125% 50% 66%", "125% 50% 66%"], "the robots' framing in every room");
});

test("Bouletmaton: a stand-in at once, swapped for the picture (marked .bm-face) wherever it was put", async () => {
  const r = await run(async () => {
    const was = { room: firetable.roomAvatarStyle, forced: firetable.avatarForced, users: ftapi.users };
    firetable.roomAvatarStyle = "bouletmaton";
    firetable.avatarForced = null;
    ftapi.users = Object.assign({}, was.users, { swapme: { username: "Name", status: true, boulet: "3.7.2.40.15.33.9.60.80.24.30.10.15.20.19.12.10.5.11", bouletOn: true } });
    const url = firetable.utilities.avatarURL("swapme", "Name", "40x40");
    const el = document.createElement("span");
    el.className = "ft-avatar";
    el.style.backgroundImage = "url(" + url + ")";
    document.body.appendChild(el);
    const img = document.createElement("img");
    img.src = firetable.utilities.avatarURL("swapme", "Name", "40x40");
    document.body.appendChild(img);
    const t0 = Date.now();
    while ((/#bm=/.test(el.style.backgroundImage + img.src) || !el.classList.contains("bm-face")) && Date.now() - t0 < 10000) await new Promise((ok) => setTimeout(ok, 50));
    const after = el.style.backgroundImage, face = el.classList.contains("bm-face");
    const again = firetable.utilities.avatarURL("swapme", "Name", "40x40");
    // switched off: a robot again, and no longer framed as a Bouletmaton
    ftapi.users.swapme.bouletOn = false;
    el.style.backgroundImage = "url(" + firetable.utilities.avatarURL("swapme", "Name", "40x40") + ")";
    await new Promise((ok) => setTimeout(ok, 300));
    const off = { bg: el.style.backgroundImage, face: el.classList.contains("bm-face") };
    Object.assign(firetable, { roomAvatarStyle: was.room, avatarForced: was.forced });
    ftapi.users = was.users;
    el.remove(); img.remove();
    return { url, after, face, img: img.src, again, off };
  });
  assert.match(r.url, /blank\.svg#bm=/);
  assert.match(r.after, /^url\("blob:/, "the circle got the picture");
  assert.ok(r.face, "and a Bouletmaton's framing");
  assert.match(r.img, /^blob:/, "the <img> got the picture");
  assert.match(r.again, /^blob:/, "once drawn, it's given straight away");
  assert.ok(/set=set1/.test(r.off.bg) && !r.off.face, "switched off: a robot bust, framed as one (" + JSON.stringify(r.off) + ")");
});

test("trading cards print the avatar the room had: robots, cats, DiceBear, the DJ's Bouletmaton", async () => {
  const r = await run(async () => {
    const draw = (card) => new Promise((ok) => {
      const c = document.createElement("canvas");
      c.id = "cardMakertest" + Math.random().toString(36).slice(2);
      c.width = 225; c.height = 300;
      document.body.appendChild(c);
      const seen = [];
      const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
      Object.defineProperty(HTMLImageElement.prototype, "src", { configurable: true, get: desc.get, set(v) { seen.push(String(v)); desc.set.call(this, v); } });
      firetable.actions.displayCard(Object.assign({ djid: "dj1", djname: "Deejay", title: "T", artist: "A", image: "img/idlogo.png", colors: { color: "#336699", txt: "#fff" }, cardnum: 1, num: "1", temp: 120, date: 0 }, card), c.id.slice(9));
      setTimeout(() => { Object.defineProperty(HTMLImageElement.prototype, "src", desc); c.remove(); ok(seen); }, 1500);
    });
    return {
      old: await draw({ set: "set3" }),
      cats: await draw({ set: "set4", avs: "robohash:set4" }),
      dice: await draw({ set: "set1", avs: "dicebear:notionists" }),
      boulet: await draw({ set: "set1", avs: "bouletmaton", bm: "2.3.5.10.8.20.5.30.40.6.12.3.4.7.10.5.2.33.20" }),
      unstamped: await draw({ set: "set1", avs: "bouletmaton" })
    };
  });
  const avatarOf = (seen) => seen.find((u) => /robots\/|dicebear|^blob:/.test(u)) || "";
  assert.match(avatarOf(r.old), /set=set3$/, "a card printed before styles keeps its robot as printed");
  assert.match(avatarOf(r.cats), /set=set4$/);
  assert.match(avatarOf(r.dice), /dicebear\.com\/9\.x\/notionists\//);
  assert.match(avatarOf(r.boulet), /^blob:/, "the DJ's Bouletmaton, drawn");
  assert.match(avatarOf(r.unstamped), /set=set1$/, "no Bouletmaton stamped: a robot, never a made-up one");
});
test("trading cards fill the art behind the DJ without stretching it: centred, cropped off the edges", async () => {
  const r = await run(async () => {
    // Wide art (6:1) in thirds: red, green, blue. Covering the 193×150 hero
    // shows only the green middle; stretched, red and blue would reach its edges.
    const art = document.createElement("canvas");
    art.width = 600; art.height = 100;
    const a = art.getContext("2d");
    ["#f00", "#0f0", "#00f"].forEach((c, i) => { a.fillStyle = c; a.fillRect(i * 200, 0, 200, 100); });
    const c = document.createElement("canvas");
    c.id = "cardMakercover"; c.width = 225; c.height = 300;
    document.body.appendChild(c);
    const avatarURL = firetable.utilities.avatarURL;
    firetable.utilities.avatarURL = () => "img/arnold.png"; // same-origin, so the pixels can be read
    firetable.actions.displayCard({ special: "v2", avs: "dicebear:notionists", djid: "dj1", djname: "Deejay", title: "T", artist: "A", image: art.toDataURL(), colors: { color: "#888888", txt: "#fff" }, cardnum: 1, num: "1", temp: 120, date: 0 }, "cover");
    await new Promise((ok) => setTimeout(ok, 1500));
    firetable.utilities.avatarURL = avatarURL;
    const px = (x, y) => Array.from(c.getContext("2d").getImageData(x, y, 1, 1).data.slice(0, 3));
    const out = { left: px(19, 120), right: px(206, 120) };
    c.remove();
    return out;
  });
  const [lr, lg] = r.left, [, rg, rb] = r.right;
  assert.ok(lg > lr, "the left edge shows the middle of the art, not its red end (" + r.left + ")");
  assert.ok(rg > rb, "and so does the right edge, not its blue end (" + r.right + ")");
});
test("a YouTube art track's cover fills the art behind the DJ, without the dark bars beside it, even when it loads after the avatar", async () => {
  // A 1280×720 thumbnail: the 720×720 cover in its middle
  const png = await run(() => { const c = document.createElement("canvas"); c.width = 1280; c.height = 720; return c.toDataURL().split(",")[1]; });
  // The art arrives late, after an avatar that's already to hand (as on the turntable theme)
  await page.route("https://i.ytimg.com/**", (route) => setTimeout(() => route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(png, "base64") }), 600));
  const r = await run(async () => {
    const avatarURL = firetable.utilities.avatarURL;
    firetable.utilities.avatarURL = () => "img/arnold.png";
    const drawn = [];
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...a) { if (a.length === 9 && a[7] === 193) drawn.push(a.slice(1)); return draw.apply(this, a); };
    const c = document.createElement("canvas");
    c.id = "cardMakeryt"; c.width = 225; c.height = 300;
    document.body.appendChild(c);
    firetable.actions.displayCard({ special: "v2", avs: "dicebear:notionists", djid: "dj1", djname: "Deejay", title: "T", artist: "A", image: "https://i.ytimg.com/vi/abc/maxresdefault.jpg", colors: { color: "#888888", txt: "#fff" }, cardnum: 1, num: "1", temp: 120, date: 0 }, "yt");
    await new Promise((ok) => setTimeout(ok, 1500));
    CanvasRenderingContext2D.prototype.drawImage = draw;
    firetable.utilities.avatarURL = avatarURL;
    c.remove();
    return drawn[0];
  });
  await page.unroute("https://i.ytimg.com/**");
  assert.ok(r, "the background was drawn");
  const [sx, sy, sw, sh, , , dw, dh] = r;
  assert.ok(sx >= 280 && sx + sw <= 1000, "taken from inside the cover (" + r + ")");
  assert.ok(sy >= 0 && sy + sh <= 720);
  assert.ok(Math.abs(sw / sh - dw / dh) < 0.01, "in the slot's shape, so nothing is stretched (" + r + ")");
});
test("special cards (js/card-specials.js, loaded the first time one's drawn): the rookie's gold frame, RC shield and banner, a banner in its own colours for each kind that prints by itself, and a foil sheen, on either style", async () => {
  const r = await run(async () => {
    const avatarURL = firetable.utilities.avatarURL;
    firetable.utilities.avatarURL = () => "img/arnold.png";
    const draw = (id, data) => {
      const c = document.createElement("canvas");
      c.id = "cardMaker" + id; c.width = 225; c.height = 300;
      document.body.appendChild(c);
      firetable.actions.displayCard(Object.assign({ avs: "dicebear:notionists", djid: "dj1", djname: "Deejay", title: "T", artist: "A", image: "img/idlogo.png",
        colors: { color: "#336699", txt: "#fff" }, cardnum: 1, num: "1", temp: 120, date: 0 }, data), id);
      return c;
    };
    const plainOnly = draw("plain0", {});
    await new Promise((ok) => setTimeout(ok, 1200));
    const loadedForPlain = typeof firetable.cardSpecials; // an ordinary card doesn't load it
    const kinds = { rc: { rookie: true }, fresh: { auto: "fresh" }, hot: { auto: "hot", fires: 5 }, milestone: { auto: "milestone", milestone: 250 },
      anniv: { auto: "anniversary", anniv: 2 }, surprise: { auto: "surprise" }, rcfresh: { rookie: true, auto: "fresh" }, foil: { foil: true }, plain: {} };
    const cards = {};
    for (const style of ["", "v2"]) for (const k of Object.keys(kinds)) cards[k + style] = draw(k + style, Object.assign(style ? { special: "v2" } : {}, kinds[k]));
    await new Promise((ok) => setTimeout(ok, 1500));
    firetable.utilities.avatarURL = avatarURL;
    const px = (c, x, y) => Array.from(c.getContext("2d").getImageData(x, y, 1, 1).data.slice(0, 3));
    const out = { loadedForPlain, loaded: typeof firetable.cardSpecials };
    Object.keys(cards).forEach((k) => {
      const v2 = /v2$/.test(k);
      // the banner's left end (clear of its words), the rookie's frame and shield, and a dark spot the foil tints
      out[k] = { banner: px(cards[k], 30, v2 ? 143 : 193), edge: px(cards[k], 2, 150), shield: px(cards[k], v2 ? 30 : 16, v2 ? 48 : 42), dark: px(cards[k], 112, v2 ? 288 : 260), art: px(cards[k], 112, 100) };
      cards[k].remove();
    });
    plainOnly.remove();
    const S = firetable.cardSpecials;
    out.words = [{ auto: "fresh" }, { auto: "hot", fires: 5 }, { auto: "hot" }, { auto: "milestone", milestone: 100 }, { auto: "milestone", milestone: 1000 }, { auto: "anniversary", anniv: 1 },
      { auto: "anniversary", anniv: 3 }, { auto: "surprise" }, {}, { rookie: true, auto: "hot", fires: 9 }].map((d) => { const b = S.bannerOf(d); return b ? b.kind + ": " + b.text : null; });
    out.ordinals = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 100, 101, 111, 250, 1000, 2000].map(S.ordinal).join(" ");
    return out;
  });
  const gold = ([red, green, blue]) => red > 120 && green > 90 && blue < red - 40;
  const differs = (a, b, by = 40) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > by;
  assert.equal(r.loadedForPlain, "undefined", "an ordinary card doesn't load js/card-specials.js");
  assert.equal(r.loaded, "function");
  for (const s of ["", "v2"]) {
    const at = (k) => r[k + s];
    assert.ok(gold(at("rc").edge) && gold(at("rc").shield) && gold(at("rc").banner), s + " a gold edge, RC shield and banner (" + at("rc").edge + " / " + at("rc").shield + " / " + at("rc").banner + ")");
    assert.ok(!gold(at("plain").edge) && !gold(at("plain").shield), s + " an ordinary card has neither (" + at("plain").edge + ")");
    const [fr, fg, fb] = at("fresh").banner, [hr, hg, hb] = at("hot").banner, [mr, mg, mb] = at("milestone").banner, [ar, ag, ab] = at("anniv").banner;
    assert.ok(fg > fr + 40 && fb > fr, s + " FIRST PLAY is mint (" + at("fresh").banner + ")");
    assert.ok(hr > 180 && hr > hg + 40 && hg > hb, s + " HOT STREAK is flame (" + at("hot").banner + ")");
    assert.ok(Math.min(mr, mg, mb) > 120 && Math.max(mr, mg, mb) - Math.min(mr, mg, mb) < 50, s + " a milestone is platinum (" + at("milestone").banner + ")");
    assert.ok(ar > 140 && ab > ag + 30 && ar > ab, s + " an anniversary is rose (" + at("anniv").banner + ")");
    assert.ok(!differs(at("surprise").banner, at("plain").banner, 6), s + " a surprise card has no banner");
    assert.ok(gold(at("rcfresh").banner) && gold(at("rcfresh").edge), s + " a rookie card's banner takes the place of any other (" + at("rcfresh").banner + ")");
    assert.ok(!gold(at("fresh").edge), s + " only the rookie has the gold frame");
    assert.ok(differs(at("foil").dark, at("plain").dark) || differs(at("foil").art, at("plain").art), s + " the foil changes the whole card (" + at("foil").dark + " vs " + at("plain").dark + ")");
    assert.ok(!differs(at("hot").art, at("plain").art, 6), s + " and nothing else does");
  }
  assert.deepEqual(r.words, ["fresh: ★  FIRST PLAY  ★", "hot: HOT STREAK · 5🔥", "hot: HOT STREAK 🔥", "milestone: ★  100th SONG  ★", "milestone: ★  1,000th SONG  ★",
    "anniversary: ★  1 YEAR  ★", "anniversary: ★  3 YEARS  ★", null, null, "rookie: ★  ROOKIE CARD  ★"]);
  assert.equal(r.ordinals, "1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 100th 101st 111th 250th 1,000th 2,000th");
});

/**
 * A stand-in database for the card case's extras: reads from `data` (a path,
 * or a query on a child), and records writes. `fail.read` (a RegExp of paths)
 * refuses those reads; `fail.write` refuses every write until it's cleared.
 * Its source is put in the page (it runs there).
 */
const FAKE_DB = `(function (data, fail) {
  const calls = [];
  const get = (p) => p.split("/").filter(Boolean).reduce((o, k) => (o == null ? null : o[k]), data);
  const snap = (v) => ({ val: () => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v))) });
  const write = (kind, p, v) => { calls.push([kind, p, v]); return fail.write ? Promise.reject(new Error("PERMISSION_DENIED")) : Promise.resolve(); };
  const ref = (p = "") => ({
    once: () => (fail.read && fail.read.test(p) ? Promise.reject(new Error("PERMISSION_DENIED")) : Promise.resolve(snap(get(p)))),
    orderByChild: (c) => ({ equalTo: (v) => ({ once: () => {
      if (fail.read && fail.read.test(p + "?" + c)) return Promise.reject(new Error("PERMISSION_DENIED"));
      const all = get(p) || {}, o = {};
      for (const k of Object.keys(all)) if (all[k] && all[k][c] === v) o[k] = all[k];
      return Promise.resolve(snap(Object.keys(o).length ? o : null));
    } }) }),
    update: (u) => write("update", p || "/", u), set: (v) => write("set", p, v), push: (v) => write("push", p, v)
  });
  return { db: () => ({ ref }), calls };
})`;

test("a card's larger view: Want (cardWants and your wish list in one update), Offer a trade (a cardTrades offer), how many want yours, and a save that fails says so with Try again", async () => {
  const r = await run(async (FAKE) => {
    const saved = { db: ftapi.db, uid: ftapi.uid, users: ftapi.users, avatarURL: firetable.utilities.avatarURL };
    const data = {
      cards: { theirs: { owner: "ben", djname: "Ana", artist: "Phoenix", title: "1901", cardnum: 9 }, mine1: { owner: "me", djname: "Ana", artist: "Air", title: "Kelly", cardnum: 3 },
        mine2: { owner: "me", djname: "Bo", artist: "Daft Punk", title: "Digital Love", cardnum: 7 }, loose: { owner: false } },
      cardWants: { theirs: { zed: true }, mine1: { ben: true, zed: true } },
      users: { ben: { username: "ben" } }
    };
    const fail = {};
    const fake = (0, eval)(FAKE)(data, fail);
    const wait = async (fn) => { for (let i = 0; i < 60 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 50)); return fn(); };
    const out = {};
    try {
      ftapi.db = fake.db; ftapi.uid = "me"; ftapi.users = {};
      firetable.utilities.avatarURL = () => "img/arnold.png";
      await ftLazy.own("cardmore-js", "js/card-more.js");
      const M = firetable.cardMore;
      const modal = document.getElementById("cardViewLargerModal");
      // someone else's card
      M.larger("theirs");
      const want = await wait(() => document.getElementById("cardWantBtn"));
      out.css = !!document.getElementById("cardmore-css");
      out.theirs = [document.getElementById("cardWantCount").textContent, want.getAttribute("aria-pressed"), !!document.getElementById("cardOfferBtn")];
      want.click();
      await wait(() => document.getElementById("cardWantBtn").getAttribute("aria-pressed") === "true");
      out.wanted = [document.getElementById("cardWantCount").textContent, document.getElementById("cardMarketStatus").textContent];
      document.getElementById("cardWantBtn").click();
      await wait(() => document.getElementById("cardWantBtn").getAttribute("aria-pressed") === "false");
      document.getElementById("cardOfferBtn").click();
      const sel = await wait(() => document.getElementById("cardOfferGive"));
      out.choices = [...sel.options].map((o) => o.value + ": " + o.textContent);
      sel.value = "mine1";
      document.getElementById("cardOfferSend").click();
      await wait(() => /Offer sent/.test(document.getElementById("cardMarketStatus").textContent));
      out.sent = document.getElementById("cardMarketStatus").textContent;
      out.pickHidden = document.getElementById("cardOfferPick").hidden;
      // a want that fails: said, with Try again, which saves it once it can
      fail.write = true;
      document.getElementById("cardWantBtn").click();
      await wait(() => document.querySelector("#cardMarketStatus .cardMoreRetry"));
      out.failed = document.getElementById("cardMarketStatus").textContent;
      fail.write = false;
      document.querySelector("#cardMarketStatus .cardMoreRetry").click();
      await wait(() => document.getElementById("cardWantBtn").getAttribute("aria-pressed") === "true");
      out.retried = document.getElementById("cardWantBtn").getAttribute("aria-pressed");
      // your own card: how many want it, nothing to want or offer
      M.larger("mine1");
      await wait(() => /members want/.test((document.getElementById("cardWantCount") || {}).textContent || ""));
      out.mine = [document.getElementById("cardWantCount").textContent, !!document.getElementById("cardWantBtn"), !!document.getElementById("cardOfferBtn")];
      // an unclaimed card, and a card nobody can read (offline): nothing, then what failed with Try again
      M.larger("loose");
      await wait(() => document.getElementById("cardMarket").hidden);
      out.loose = document.getElementById("cardMarket").hidden;
      fail.read = /^cardWants\/theirs/;
      M.larger("theirs");
      await wait(() => document.querySelector("#cardMarket .cardMoreRetry"));
      out.readFailed = document.getElementById("cardMarket").textContent;
      fail.read = null;
      document.querySelector("#cardMarket .cardMoreRetry").click();
      await wait(() => document.getElementById("cardWantBtn"));
      out.readRetried = !!document.getElementById("cardWantBtn");
      // a visitor: none of it
      ftapi.uid = null;
      M.larger("theirs");
      out.visitor = document.getElementById("cardMarket").hidden;
      out.calls = fake.calls.map((c) => [c[0], c[1], c[0] === "push" ? Object.assign({}, c[2], { at: typeof c[2].at }) : c[2]]);
      if (modal.open) modal.close();
    } finally {
      ftapi.db = saved.db; ftapi.uid = saved.uid; ftapi.users = saved.users; firetable.utilities.avatarURL = saved.avatarURL;
    }
    return out;
  }, FAKE_DB);
  assert.ok(r.css, "css/card-more.css comes with it");
  assert.deepEqual(r.theirs, ["1 member wants this card.", "false", true]);
  assert.deepEqual(r.wanted, ["2 members want this card.", "On your wish list. Its owner sees one more member wants it."]);
  assert.deepEqual(r.choices, ["mine2: Bo's card of Daft Punk – Digital Love (No. 7)", "mine1: Ana's card of Air – Kelly (No. 3)"], "your cards, newest number first");
  assert.equal(r.sent, "Offer sent. ben can accept it in their card case's Trades.");
  assert.ok(r.pickHidden);
  assert.match(r.failed, /^Couldn't save that you want this card\. Check your connection, then Try again$/);
  assert.equal(r.retried, "true");
  assert.deepEqual(r.mine, ["2 members want this card.", false, false]);
  assert.ok(r.loose, "an unclaimed card is grabbed in chat, not traded");
  assert.match(r.readFailed, /^Couldn't load who wants this card\. .*Try again$/);
  assert.ok(r.readRetried);
  assert.ok(r.visitor);
  assert.deepEqual(r.calls, [
    ["update", "/", { "cardWants/theirs/me": true, "wishlist/me/theirs": true }],
    ["update", "/", { "cardWants/theirs/me": null, "wishlist/me/theirs": null }],
    ["push", "cardTrades", { from: "me", to: "ben", give: "mine1", want: "theirs", at: "object", state: "open" }],
    ["update", "/", { "cardWants/theirs/me": true, "wishlist/me/theirs": true }],
    ["update", "/", { "cardWants/theirs/me": true, "wishlist/me/theirs": true }]
  ], "one multi-path update for each want; the offer as the rules want it, at the server's time");
});

test("the card case's extras: the Card of the Week, Trades (Accept, Decline, Cancel, the finished), your wish list with Remove, and your sets (\"Ana · 2 of 3\", Complete set); a read that fails says so with Try again", async () => {
  const r = await run(async (FAKE) => {
    const saved = { db: ftapi.db, uid: ftapi.uid, users: ftapi.users, avatarURL: firetable.utilities.avatarURL };
    const card = (owner, djid, djname, artist, title) => ({ owner, djid, djname, artist, title, cardnum: 1, num: "1", temp: 120, date: 0, colors: { color: "#336699", txt: "#fff" } });
    const mine = { m1: card("me", "ana", "Ana", "Air", "Kelly"), m2: card("me", "ana", "Ana", "Air", "Sexy Boy"), m3: card("me", "bo", "Bo", "Daft Punk", "Digital Love") };
    const data = {
      cards: Object.assign({ t1: card("ben", "ana", "Ana", "Phoenix", "1901"), t2: card("zed", "bo", "Bo", "Justice", "D.A.N.C.E."), w1: card("ben", "cy", "Cy", "Moby", "Porcelain") }, mine),
      cardOfWeek: { card: "t1", owner: "ben", ownerName: "ben", wants: 4, week: "2026-W50" },
      cardSets: { ana: { name: "Ana", printed: 3 }, bo: { name: "Bo", printed: 1 } },
      wishlist: { me: { w1: true } },
      cardTrades: {
        in1: { from: "ben", to: "me", give: "t1", want: "m1", at: 3, state: "open" },
        in2: { from: "zed", to: "me", give: "t2", want: "m2", at: 2, state: "open" },
        out1: { from: "me", to: "zed", give: "m3", want: "t2", at: 1, state: "open" },
        old1: { from: "ben", to: "me", give: "t1", want: "m2", at: 0, state: "done" },
        old2: { from: "me", to: "ben", give: "m3", want: "w1", at: -1, state: "failed", why: "ben doesn't have that card any more" },
        other: { from: "ben", to: "zed", give: "t1", want: "t2", at: 5, state: "open" }
      },
      users: { ben: { username: "ben" }, zed: { username: "zed" } }
    };
    const fail = { read: /^cardSets/ };
    const fake = (0, eval)(FAKE)(data, fail);
    const wait = async (fn) => { for (let i = 0; i < 80 && !fn(); i++) await new Promise((ok) => setTimeout(ok, 50)); return fn(); };
    const main = document.createElement("div");
    main.id = "cardsMain";
    document.body.appendChild(main);
    const text = (sel) => [...main.querySelectorAll(sel)].map((el) => el.textContent.replace(/\s+/g, " ").trim());
    const out = {};
    try {
      ftapi.db = fake.db; ftapi.uid = "me"; ftapi.users = {};
      firetable.utilities.avatarURL = () => "img/arnold.png";
      await ftLazy.own("cardmore-js", "js/card-more.js");
      firetable.cardMore.caseTop(mine);
      await wait(() => main.querySelector("#cardTradesBody .cardTradeAccept") && main.querySelector("#cardWishBody .cardWishRemove") && !main.querySelector("#cardWeek").hidden &&
        main.querySelector("#cardSetsBody .cardMoreRetry"));
      out.order = [...main.children].map((el) => el.id);
      out.week = [text(".cardWeekHead")[0], text(".cardWeekWhose")[0], text(".cardWeekWants")[0].split(".")[0], !!document.getElementById("cardMakerWeek")];
      out.trades = { open: document.getElementById("cardTradesBox").open, count: text("#cardTradesBox .cardMoreCount")[0], heads: text(".cardTradeHead"), rows: text(".cardTrade .cardTradeWords"),
        done: text(".cardTradeDone"), buttons: text(".cardTradeActions button") };
      out.wish = [text(".cardWishWords"), text("#cardWishBox .cardMoreCount")[0]];
      out.setsFailed = text("#cardSetsBody")[0];
      fail.read = null;
      main.querySelector("#cardSetsBody .cardMoreRetry").click();
      await wait(() => main.querySelector(".cardSetRow"));
      out.sets = [text(".cardSetRow"), text("#cardSetsBox .cardMoreCount")[0], main.querySelectorAll(".cardSetRow progress").length];
      // answers: Accept one, Decline one, Cancel yours; each is the trade's state and nothing else
      main.querySelector('.cardTradeAccept[data-trade="in1"]').click();
      await wait(() => fake.calls.length >= 1);
      await wait(() => main.querySelector('.cardTradeDecline[data-trade="in2"]'));
      main.querySelector('.cardTradeDecline[data-trade="in2"]').click();
      await wait(() => fake.calls.length >= 2);
      await wait(() => main.querySelector('.cardTradeCancel[data-trade="out1"]'));
      main.querySelector('.cardTradeCancel[data-trade="out1"]').click();
      await wait(() => fake.calls.length >= 3);
      // a refused answer: said, with Try again
      data.cardTrades.in3 = { from: "zed", to: "me", give: "t2", want: "m3", at: 4, state: "open" };
      await firetable.cardTrades.load();
      fail.write = true;
      main.querySelector('.cardTradeAccept[data-trade="in3"]').click();
      await wait(() => main.querySelector('.cardTrade[data-trade="in3"] .cardMoreRetry'));
      out.answerFailed = text('.cardTrade[data-trade="in3"] .cardTradeActions')[0];
      fail.write = false;
      // the wish list's Remove: both sides of the want, in one update
      main.querySelector('.cardWishRemove[data-card="w1"]').click();
      await wait(() => fake.calls.some((c) => c[0] === "update"));
      // trades that can't be read: what failed, with Try again
      fail.read = /^cardTrades/;
      await firetable.cardTrades.load();
      out.tradesFailed = text("#cardTradesBody")[0];
      out.calls = fake.calls.slice(0, 3).concat(fake.calls.filter((c) => c[0] === "update"));
    } finally {
      main.remove();
      ftapi.db = saved.db; ftapi.uid = saved.uid; ftapi.users = saved.users; firetable.utilities.avatarURL = saved.avatarURL;
    }
    return out;
  }, FAKE_DB);
  assert.deepEqual(r.order, ["cardWeek", "cardMore"], "at the top of the case");
  assert.deepEqual(r.week, ["Card of the Week", "ben's card of Ana: Phoenix – 1901", "4 members want it", true]);
  assert.equal(r.trades.open, true, "offers waiting on you open Trades by themselves");
  assert.equal(r.trades.count, "(2 for you)");
  assert.deepEqual(r.trades.heads, ["Offers for your cards", "Your offers", "Finished"]);
  assert.deepEqual(r.trades.rows, ["ben offers Ana's card of Phoenix – 1901 for yours: Ana's card of Air – Kelly.", "zed offers Bo's card of Justice – D.A.N.C.E. for yours: Ana's card of Air – Sexy Boy.",
    "You offered zed Bo's card of Daft Punk – Digital Love for theirs: Bo's card of Justice – D.A.N.C.E.."]);
  assert.deepEqual(r.trades.done, ["Swapped. ben offers Ana's card of Phoenix – 1901 for yours: Ana's card of Air – Sexy Boy.",
    "Didn't go through: ben doesn't have that card any more. You offered ben Bo's card of Daft Punk – Digital Love for theirs: Cy's card of Moby – Porcelain."]);
  assert.deepEqual(r.trades.buttons, ["Accept", "Decline", "Accept", "Decline", "Cancel"]);
  assert.deepEqual(r.wish, [["Cy's card of Moby – Porcelain"], "(1)"]);
  assert.match(r.setsFailed, /^Couldn't load your sets\. .*Try again$/);
  assert.deepEqual(r.sets, [["Bo · 1 of 1 Complete set", "Ana · 2 of 3"], "(1 complete)", 2]);
  assert.match(r.answerFailed, /^Couldn't save your answer\. .*Try again$/);
  assert.match(r.tradesFailed, /^Couldn't load your trades\. .*Try again$/);
  assert.deepEqual(r.calls, [["set", "cardTrades/in1/state", "accepted"], ["set", "cardTrades/in2/state", "declined"], ["set", "cardTrades/out1/state", "cancelled"],
    ["update", "/", { "cardWants/w1/me": null, "wishlist/me/w1": null }]]);
});
const AVATAR_BASE_URL_FOR_TEST = "https://indiediscotheque.com/robots/";

test("dates and times", async () => {
  const r = await run(() => {
    const thisYear = new Date().getFullYear();
    return [
      firetable.utilities.format_time(new Date(2026, 0, 1, 0, 5)), firetable.utilities.format_time(new Date(2026, 0, 1, 12, 30)),
      firetable.utilities.format_time(new Date(2026, 0, 1, 23, 9)),
      firetable.utilities.shortDate(new Date(thisYear, 10, 10)), firetable.utilities.shortDate(new Date(2011, 10, 10)),
      firetable.utilities.pluralize(1, "play"), firetable.utilities.pluralize(2, "play"), firetable.utilities.pluralize(2, "person", "people"), firetable.utilities.pluralize(170236, "play")
    ];
  });
  assert.deepEqual(r, ["12:05am", "12:30pm", "11:09pm", "Nov 10", "Nov 10, 2011", "1 play", "2 plays", "2 people", "170,236 plays"]);
});

test("saveFailed: tells the person once per burst, and swallows the error", async () => {
  const r = await run(() => {
    const shown = [];
    const toast = firetable.ui.toast, log = console.error;
    firetable.ui.toast = (msg, type) => shown.push(type + ": " + msg);
    console.error = () => {};
    ftapi._saveFailedShown = null;
    const back = ftapi.saveFailed("the new order")(new Error("PERMISSION_DENIED"));
    for (let i = 0; i < 5; i++) ftapi.saveFailed("the new order")(new Error("again"));
    ftapi.saveFailed("x", "Couldn't send that message.")(new Error("no"));
    firetable.ui.toast = toast;
    console.error = log;
    return { shown, back: back === undefined };
  });
  assert.deepEqual(r.shown, ["error: Couldn't save the new order. Try again in a moment.", "error: Couldn't send that message."]);
  assert.ok(r.back);
});

// ─── :emoji suggestions (CH-20) ─────────────────────────────────────────────

test("typedShortname finds the :name being typed, and not times, links or :)", async () => {
  const r = await run(() => {
    const t = firetable.emojis.typedShortname;
    return {
      start: t(":cow", 4), mid: t("hi :cow", 7), inside: t("hi :co_face: x", 6), paren: t("(:fire", 6),
      one: t("hi :c", 5), time: t("12:30", 5), link: t("https://x", 9), smiley: t("hi :)", 5), word: t("a:cow", 5)
    };
  });
  assert.deepEqual(r.start, { start: 0, end: 4, query: "cow" });
  assert.deepEqual(r.mid, { start: 3, end: 7, query: "cow" });
  assert.deepEqual(r.inside, { start: 3, end: 12, query: "co" }); // the rest of the name, and its colon, is replaced too
  assert.deepEqual(r.paren, { start: 1, end: 6, query: "fire" });
  for (const k of ["one", "time", "link", "smiley", "word"]) assert.equal(r[k], null, k);
});

test("suggest ranks the exact name, then names that start with it, then words in names, each emoji once", async () => {
  await page.waitForFunction(() => firetable.emojiMap && firetable.emojiMap.cow, null, { timeout: 30000 });
  const r = await run(() => {
    const words = firetable.emojis.searchWords;
    firetable.emojis.searchWords = null; // names alone first
    const s = (q, n) => firetable.emojis.suggest(q, n).map((e) => e.name);
    const out = {
      cow: s(":cow", 4), fire: s("fire", 3), plus: s("+1", 1), none: s("zzzzqx"), empty: s(""), bad: s("<b>"),
      rohn: firetable.emojis.suggest("rohn")[0], happyNames: s("happy"), limit: firetable.emojis.suggest("a").length,
      once: new Set(firetable.emojis.suggest("smile", 20).map((e) => e.emoji)).size === firetable.emojis.suggest("smile", 20).length
    };
    firetable.emojis.searchWords = words;
    return out;
  });
  assert.deepEqual(r.cow.slice(0, 3), ["cow", "cow2", "cowboy_hat_face"]); // :cow_face: is 🐮 too: shown once, as :cow:
  assert.deepEqual(r.fire.slice(0, 1), ["fire"]);
  assert.deepEqual(r.plus, ["+1"]);
  assert.deepEqual(r.none, []);
  assert.deepEqual(r.empty, []);
  assert.deepEqual(r.bad, []);
  assert.deepEqual(r.rohn, { name: "rohn", emoji: "", custom: "rohnmoji" });
  assert.deepEqual(r.happyNames, []);
  assert.equal(r.limit, 10);
  assert.ok(r.once);
});

test("suggest finds emoji by their search words once the picker's data is in", async () => {
  const r = await run(async () => {
    firetable.emojis.setSearchWords(await firetable.emojis.pickerData());
    const s = (q) => firetable.emojis.suggest(q, 8);
    return { happy: s("happy"), beef: s("beef").map((e) => e.name), cow: s("cow").map((e) => e.name), map: firetable.emojiMap };
  });
  assert.ok(r.happy.length >= 5 && r.happy.every((e) => r.map[e.name] === e.emoji), "every suggestion is a name the chat understands");
  assert.equal(r.happy[0].emoji, "😀");
  assert.ok(r.beef.includes("ox"));
  assert.equal(r.cow[0], "cow");
  assert.ok(r.cow.includes("cut_of_meat") || r.cow.includes("water_buffalo"), "related emoji follow the names: " + r.cow);
});

test("the bus in words: after this song, after a number of songs, at a time (the bot's lib/bus.js)", async () => {
  const r = await run(() => {
    const b = firetable.people.bus;
    const at = new Date(2026, 10, 25, 21, 45).getTime();
    return [b(null), b({}), b({ removeAfter: false }), b({ removeAfter: true }), b({ removeAfter: true }, true),
      b({ busSongs: 3 }), b({ busSongs: 3 }, true), b({ busSongs: 2 }, true),
      b({ busAt: at }) === "at " + new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })];
  });
  assert.deepEqual(r, ["", "", "", "after next play", "after this song", "after 3 more songs", "after this song and 2 more", "after this song and 1 more", true]);
});

test("the bus menu: loads on first use, offers a song, a few or a while, and sends the bot's own commands", async () => {
  const r = await run(async () => {
    const sent = [];
    const was = { send: ftapi.actions.sendBotCommand, uid: ftapi.uid, users: ftapi.users, table: firetable.tableData, wait: firetable.waitlistData, song: firetable.song };
    const loadedBefore = !!document.querySelector('script[src*="bus-menu.js"]');
    ftapi.actions.sendBotCommand = (c) => { sent.push(c); return Promise.resolve(); };
    ftapi.uid = "me";
    ftapi.users = { me: { username: "Me" }, bea: { username: "Bea" } };
    firetable.tableData = [{ id: "me", name: "Me", plays: 1, busSongs: 3 }, { id: "bea", name: "Bea", plays: 0 }];
    firetable.waitlistData = [];
    firetable.song = { djid: "me", cid: "x" };
    const btn = document.createElement("button");
    document.body.appendChild(btn);
    const menu = () => document.getElementById("busMenu");
    const items = () => [...menu().querySelectorAll("button[data-bus]")].map((b) => b.textContent.trim());
    const out = {};
    await firetable.busMenu.open(btn, "me");
    out.loaded = !loadedBefore && !!document.querySelector('script[src*="bus-menu.js"]');
    out.open = menu().matches(":popover-open");
    out.title = menu().querySelector(".ft-menu-title").textContent;
    out.now = menu().querySelector(".bus-now").textContent;
    out.mine = items();
    menu().querySelector('[data-bus="s:3"]').click();
    out.closed = !menu().matches(":popover-open");
    for (const pick of ["m:30", "s:1", "stay"]) {
      firetable.busMenu.open(btn, "me");
      menu().querySelector('[data-bus="' + pick + '"]').click();
    }
    firetable.busMenu.open(btn, "me");
    menu().querySelector(".bus-own-n").value = "90";
    menu().querySelector(".bus-own").requestSubmit();
    out.tooMany = menu().matches(":popover-open") && sent.length === 4 && menu().querySelector(".bus-own-n").getAttribute("aria-invalid");
    menu().querySelector(".bus-own-unit").value = "minutes";
    menu().querySelector(".bus-own").requestSubmit();
    firetable.busMenu.open(btn, "bea");
    out.theirTitle = menu().querySelector(".ft-menu-title").textContent;
    out.theirs = items();
    menu().querySelector('[data-bus="s:2"]').click();
    out.sent = sent;
    out.commands = [firetable.busMenu.command({ songs: 1 }), firetable.busMenu.command({ songs: 4 }, "Bea Smith"), firetable.busMenu.command({ minutes: 45 }), firetable.busMenu.command({ stay: true }, "Bea")];
    btn.remove();
    Object.assign(ftapi, { uid: was.uid, users: was.users });
    ftapi.actions.sendBotCommand = was.send;
    firetable.tableData = was.table; firetable.waitlistData = was.wait; firetable.song = was.song;
    return out;
  });
  assert.equal(r.loaded, true, "js/bus-menu.js is loaded the first time, not with the page");
  assert.equal(r.open, true);
  assert.equal(r.title, "Catch the bus");
  assert.equal(r.now, "You're stepping down after this song and 2 more.");
  assert.deepEqual(r.mine, ["departure_board After this song", "2 songs", "3 songs", "5 songs", "15 min", "30 min", "1 hr", "2 hrs", "close Stay on (cancel the bus)"]);
  assert.equal(r.closed, true, "a choice closes it");
  assert.equal(r.tooMany, "true", "more than 50 songs: not sent, the menu stays open and the box says so");
  assert.equal(r.theirTitle, "Send Bea home");
  assert.deepEqual(r.theirs, ["departure_board After their next song", "2 songs", "3 songs", "5 songs", "15 min", "30 min", "1 hr", "2 hrs"], "not on a bus: nothing to cancel");
  assert.deepEqual(r.sent, ["!removeafter 3", "!removeafter 30m", "!removeafter", "!dontremoveme", "!removeafter 90m", "!removeafter 2 Bea"]);
  assert.deepEqual(r.commands, ["!removeafter", "!removeafter 4 Bea Smith", "!removeafter 45m", "!dontremoveme Bea"]);
});

test("usersSig: changes with what's shown of the people here, not with idle", async () => {
  const r = await run(() => {
    const was = ftapi.users;
    const sig = (users, fields) => { ftapi.users = users; return firetable.utilities.usersSig(fields); };
    const base = sig({ b: { username: "Bea", mod: true, idle: { isIdle: false } }, a: { username: "Al" } });
    const out = {
      idle: sig({ a: { username: "Al" }, b: { username: "Bea", mod: true, idle: { isIdle: true, since: 5 } } }) === base,
      role: sig({ a: { username: "Al" }, b: { username: "Bea", idle: { isIdle: false } } }) === base,
      left: sig({ a: { username: "Al" } }) === base,
      nameOnly: sig({ a: { username: "Al", avatarStyle: "x" } }, ["username"]) === sig({ a: { username: "Al" } }, ["username"]),
      renamed: sig({ a: { username: "Alan" } }, ["username"]) === sig({ a: { username: "Al" } }, ["username"]),
      none: sig(null)
    };
    ftapi.users = was;
    return out;
  });
  assert.equal(r.idle, true, "going idle or coming back redraws nothing");
  assert.equal(r.role, false, "a role change does");
  assert.equal(r.left, false, "someone leaving does");
  assert.equal(r.nameOnly, true, "only the fields asked for count");
  assert.equal(r.renamed, false, "a new name does");
  assert.equal(r.none, "null");
});

test("the emoji picker's search: by the emoji or its words, headers hidden, all back when cleared", async () => {
  const r = await run(async () => {
    await firetable.emojis.buildPicker();
    const root = firetable.emojis.results(); // in the app shell, detached for a visitor
    const els = [...root.querySelectorAll(".pickerResult")];
    const shown = () => els.filter((el) => el.style.display !== "none");
    const heads = () => [...root.querySelectorAll("h3")].filter((h) => h.style.display !== "none").length;
    firetable.emojis.niceSearch("Mirror");
    const mirror = shown().map((el) => el.textContent);
    const mirrorHeads = heads();
    firetable.emojis.niceSearch("🪩");
    const byEmoji = shown().map((el) => el.textContent);
    firetable.emojis.niceSearch("");
    return { all: els.length, mirror, mirrorHeads, byEmoji, back: shown().length, headsBack: heads() };
  });
  assert.ok(r.all > 1500, "the whole picker is built: " + r.all);
  assert.ok(r.mirror.includes("🪩"), "found by its words, whatever the case: " + r.mirror.join(" "));
  assert.ok(r.mirror.length < 20, "and only the ones that match");
  assert.equal(r.mirrorHeads, 0, "section headers hide while searching");
  assert.deepEqual(r.byEmoji, ["🪩"], "found by the emoji itself");
  assert.equal(r.back, r.all, "clearing the search shows them all again");
  assert.ok(r.headsBack > 0);
});

test("the people list: DJs in deck order (playing, next, plays, leaving), then the rest by name; away times, fires, you", async () => {
  const r = await run(() => {
    const byId = (id) => document.getElementById(id) || firetable.appShell.querySelector("#" + id);
    const was = { users: ftapi.users, table: firetable.tableData, wait: firetable.waitlistData, song: firetable.song, limit: firetable.playlimit, fires: firetable.fireReactors, uid: ftapi.uid };
    const now = Date.now() + (ftapi.serverTimeOffset || 0);
    ftapi.users = { zed: { username: "Zed" }, amy: { username: "amy", idle: { isIdle: true, since: now - 47 * 60000 } },
      bob: { username: "Bob", mod: true, idle: { isIdle: true, since: now - 60000 } }, bot: { username: "hostbot", hostbot: true, idle: { isIdle: true, since: 5 } },
      d1: { username: "Dee" }, d2: { username: "Duo", supermod: true }, w1: { username: "Wes" } };
    firetable.tableData = [{ name: "Dee", id: "d1", plays: 1 }, { name: "Duo", id: "d2", plays: 2, removeAfter: true }, { name: "gone", id: "g1", plays: 0 }];
    firetable.waitlistData = [{ name: "Wes", id: "w1" }];
    firetable.song = { cid: "x", djid: "d1" };
    firetable.playlimit = 2;
    firetable.fireReactors = { zed: true, d1: true };
    ftapi.uid = "amy";
    firetable.people.render();
    const says = (el) => el.getAttribute("aria-label") || el.textContent;
    const row = (el) => el.id.slice(4) + ":" + el.querySelector(".prsnName").textContent + "[" + [...el.classList].filter((c) => c !== "prson").join(",") + "]" +
      (el.querySelector(".pe-meta") ? " " + [...el.querySelector(".pe-meta").children].map(says).join(",") : "");
    const rows = (id) => [...byId(id).children].map(row);
    const out = {
      djs: rows("usersDJs"), bot: rows("usersBot"), supers: rows("usersSuper"), mods: rows("usersMod"), members: rows("usersRegular"),
      heads: [byId("pe-djHead").hidden, byId("pe-djHead").textContent.replace(/^headphones/, ""), byId("pe-floorHead").hidden].join("|"),
      you: [...byId("allUsers").querySelectorAll(".pe-you")].map((y) => y.closest(".prson").id).join(","),
      dots: byId("allUsers").querySelectorAll(".prson:not(.ghost) .pe-dot").length + "|" + byId("allUsers").querySelectorAll(".prson.ghost .pe-dot").length,
      roles: [...byId("allUsers").querySelectorAll(".prsnRole")].map((i) => i.closest(".prson").id.slice(4) + "=" + i.title).join(","),
      away: [now - 4 * 60000, now - 5 * 60000, now - 3 * 3600000, now - 2 * 86400000, 0].map(firetable.people.awayFor).join("|"),
      status: ["amy", "bob", "bot", "zed", "g1"].map((u) => firetable.people.status(u).label).join("|")
    };
    // plays in words: with no limit tonight (the bot's "∞"), "2 plays", and the tooltip says so
    out.limitTip = byId("usersDJs").querySelector(".pe-plays").title;
    firetable.playlimit = "∞";
    firetable.people.render();
    out.noLimit = [...byId("usersDJs").querySelectorAll(".pe-plays")].map((p) => p.textContent + "=" + p.title).join("|");
    firetable.playlimit = 2;
    // nobody DJing: one plain list, no headings
    firetable.tableData = null;
    firetable.people.render();
    out.noDjs = byId("pe-djHead").hidden + "|" + byId("pe-floorHead").hidden + "|" + rows("usersSuper").join() + "|" + byId("usersDJs").children.length;
    ftapi.users = was.users; firetable.tableData = was.table; firetable.waitlistData = was.wait; firetable.song = was.song;
    firetable.playlimit = was.limit; firetable.fireReactors = was.fires; ftapi.uid = was.uid;
    firetable.people.render();
    return out;
  });
  assert.deepEqual(r.djs, ["d1:Dee[is-dj,is-playing] Playing now,1 of 2", "d2:Duo[is-dj] Next,Steps down after next play,2 of 2", "g1:gone[ghost,is-dj] 0 of 2,away"],
    "the DJs lead in deck order: who's playing, who's next, who steps down, each one's plays (in words: 1 of 2); a DJ who dropped off says away");
  assert.equal(r.limitTip, "1 of 2 plays this turn", "the plays' tooltip says what the numbers are");
  assert.equal(r.noLimit, "1 play=1 play this turn, no limit|2 plays=2 plays this turn, no limit|0 plays=0 plays this turn, no limit",
    "with no limit, each DJ's plays this turn in words (it was 1/∞), and the tooltip says there's no limit");
  assert.deepEqual(r.bot, ["bot:hostbot[]"], "the bot is never idle");
  assert.deepEqual(r.supers, [], "a DJ isn't listed twice");
  assert.deepEqual(r.mods, ["bob:Bob[idle] "], "away under five minutes: the dot, no time");
  assert.deepEqual(r.members, ["amy:amy[idle,is-me] 47m", "zed:Zed[] Fired this song"], "the rest by name whatever its case, with how long away and who fired; nobody from the waitlist");
  assert.equal(r.heads, "false|On the decks 3/4|false", "both groups are named once there are DJs");
  assert.equal(r.you, "useramy", "your own row says so");
  assert.equal(r.dots, "6|0", "everyone here has a presence dot; a DJ who dropped off has none");
  assert.equal(r.roles, "d2=Supermod,bot=Room bot,bob=Mod", "only the bot, mods and supermods have a role icon, named");
  assert.equal(r.away, "|5m|3h|2d|", "away times start at five minutes");
  assert.equal(r.status, "Away for 47m|Away|Here|Here|Not on the site", "status (the profile card's, the Turntable theme's): the bot is always here");
  assert.equal(r.noDjs, "true|true|d2:Duo[]|0", "with nobody DJing it's one list with no headings");
});

test("a DJ's plays in words, the same everywhere they show (the card, the stage, the Turntable theme)", async () => {
  const r = await run(() => [[1, 3], [2, "∞"], [1, "∞"], [0, undefined]].map(([n, lim]) => { const w = firetable.people.plays(n, lim); return w.shown + "=" + w.tip; }));
  assert.deepEqual(r, ["1 of 3=1 of 3 plays this turn", "2 plays=2 plays this turn, no limit", "1 play=1 play this turn, no limit", "0 plays=0 plays this turn, no limit"],
    "with a limit \"1 of 3\", with none (the bot's ∞) \"2 plays\"; never \"1/∞\"");
});

test("a playlist's name: the built-in list by the name its owner gave it, older escaped names decoded", async () => {
  const r = await run(() => {
    const was = { prefs: firetable.plPrefs.defaultName, lists: firetable.allPlaylists };
    firetable.allPlaylists = { p1: { name: "Rock &amp; Roll" }, p2: { name: "Tom's <b>" }, p3: {} };
    const out = [firetable.utilities.listName("0")];
    firetable.plPrefs.defaultName = "Smoke Crate";
    out.push(firetable.utilities.listName("0"), firetable.utilities.listName(0), firetable.utilities.listName("p1"), firetable.utilities.listName("p2"), firetable.utilities.listName("p3"));
    firetable.plPrefs.defaultName = was.prefs; firetable.allPlaylists = was.lists;
    return out;
  });
  assert.deepEqual(r, ["Default Playlist", "Smoke Crate", "Smoke Crate", "Rock & Roll", "Tom's <b>", "your playlist"],
    "its own name, as plain text (callers escape it, a toast shows it as text)");
});

test("the people header and the waitlist's card say only what there is", async () => {
  const r = await run(() => {
    const shell = firetable.appShell;
    document.getElementById("mainGrid").appendChild(shell); // the waitlist's card is drawn in the page
    const byId = (id) => document.getElementById(id);
    const shown = () => [...byId("usersStats").querySelectorAll(".listenerType")].filter((t) => !t.hidden).map((t) => t.querySelector("i").textContent + " " + t.querySelector("span").textContent + " (" + t.title + ")").join(", ");
    const heads = () => [...byId("pe-audience").querySelectorAll(".pe-audHead")].map((h) => h.textContent.replace(/^(radio|person)/, "")).join(", ");
    const out = {};
    firetable.audience.take({ guests: 0, guestsLive: 0, stream: { listeners: 1, unplaced: 0, countries: [{ code: "US", name: "United States", n: 1 }] } });
    out.radioOnly = shown() + " / " + heads();
    firetable.audience.take({ guests: 1, guestsLive: 1, guestCountries: [{ code: "GB", name: "", n: 1 }], stream: { listeners: 0, unplaced: 0, countries: [] } });
    out.guestOnly = shown() + " / " + heads();
    firetable.audience.take({ guests: 0, guestsLive: 0, stream: null });
    out.neither = shown() + " / " + heads() + " / " + byId("pe-audience").hidden;

    const was = { table: firetable.tableData, wait: firetable.waitlistData, uid: ftapi.uid };
    const card = () => byId("usersWaitlist").querySelector(".waitlist-empty-msg").textContent + "|" + [...byId("usersWaitlist").querySelectorAll(".wlAddMeBtn")].map((b) => (b.disabled ? "off" : "on")).join();
    ftapi.uid = "me";
    firetable.tableData = [{ name: "a", id: "a", plays: 0 }];
    ftapi.events.emit("waitlistChanged", null);
    out.canHop = card();
    firetable.tableData = [{ name: "me", id: "me", plays: 0 }];
    ftapi.events.emit("waitlistChanged", null);
    out.onDeck = card();
    firetable.tableData = ["a", "b", "c", "d"].map((n) => ({ name: n, id: n, plays: 0 }));
    ftapi.events.emit("waitlistChanged", null);
    out.full = card();
    ftapi.uid = was.uid; firetable.tableData = was.table;
    ftapi.events.emit("waitlistChanged", was.wait || null);
    shell.remove();
    return out;
  });
  assert.equal(r.radioOnly, "room 0 (0 members in the room), radio 1 (1 person listening on the radio) / On the radio 1", "no guests: no guests count and no empty Guests group");
  assert.equal(r.guestOnly, "room 0 (0 members in the room), person 1 (1 guest without an account, 1 listening live) / Guests 1", "nobody on the radio: no radio count or group");
  assert.equal(r.neither, "room 0 (0 members in the room) /  / true", "neither: only the members");
  assert.equal(r.canHop, "Less than 4 DJs = no need to wait!|on", "someone who can hop on is offered it");
  assert.equal(r.onDeck, "Less than 4 DJs = no need to wait!|", "a DJ on the decks isn't shown a greyed-out Hop on");
  assert.equal(r.full, "The decks are full. Nobody is waiting yet.|on", "four DJs: the note doesn't say there's no wait");
});

test("audience: one country reads the same on the radio and among the guests, whatever name the radio's geo-IP gave it", async () => {
  const r = await run(() => {
    const was = firetable.audience.data();
    firetable.audience.take({ guests: 2, guestsLive: 0, guestsUnplaced: 0,
      guestCountries: [{ code: "RU", name: "Russia", n: 1 }, { code: "KR", name: "", n: 1 }],
      stream: { listeners: 4, unplaced: 0, countries: [{ code: "RU", name: "Russian Federation", n: 2 }, { code: "KR", name: "Korea, Republic of", n: 1 }, { code: "", name: "Atlantis", n: 1 }] } });
    const d = firetable.audience.data();
    const out = { radio: d.stream.countries.map((c) => c.name).join(), guests: d.guestCountries.map((c) => c.name).join() };
    if (was) firetable.audience.take(was);
    return out;
  });
  assert.equal(r.radio, "Russia,South Korea,Atlantis", "the radio's countries are named from their codes, as the guests' are; a place without a code keeps its name");
  assert.equal(r.guests, "Russia,South Korea", "the guests' countries are named the same way");
});

test("chat lines: a heading between two days, a flame on the bot's fire lines, quiet commands, the DANCE button", async () => {
  const r = await run(() => {
    const chats = document.getElementById("chats") || firetable.appShell.querySelector("#chats");
    const kept = [...chats.childNodes];
    const was = { person: firetable.lastChatPerson, id: firetable.lastChatId };
    chats.replaceChildren();
    const D = 86400000, noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const t = noon.getTime();
    // a message as chat.js draws it: the heading (if any) first, then its block with its time
    const add = (time) => {
      const headed = firetable.chatLines.day(time);
      const el = document.createElement("div");
      el.className = "newChat";
      el.innerHTML = '<span class="chatTime" data-time="' + time + '"></span>';
      chats.appendChild(el);
      return headed;
    };
    const song = () => { const el = document.createElement("div"); el.className = "newChat nowplayn"; el.innerHTML = '<span class="chatTime npmsg-time">9:00pm</span>'; chats.appendChild(el); };
    const out = { todayFirst: add(t) + "|" + chats.querySelectorAll(".ch-day").length };
    chats.replaceChildren();
    firetable.lastChatPerson = "someone";
    const seq = [add(t - 3 * D), add(t - 3 * D + 60000), add(t - D)];
    out.newBlock = firetable.lastChatPerson;
    song(); // a song announcement carries no time of its own
    seq.push(add(t - D + 5000), add(t), add(t + 1000));
    out.seq = seq.join();
    out.heads = [...chats.querySelectorAll(".ch-day")].map((h) => h.textContent + "|" + h.getAttribute("role"));
    out.order = [...chats.children].map((c) => (c.classList.contains("ch-day") ? "H" : c.classList.contains("nowplayn") ? "s" : "m")).join("");
    out.label = [firetable.chatLines.dayLabel(t, t), firetable.chatLines.dayLabel(t - D, t), firetable.chatLines.dayLabel(t, t + D)].join();
    // midnight passes: a heading that said Today is brought up to date
    const last = [...chats.querySelectorAll(".ch-day")].pop();
    last.firstChild.textContent = "Tomorrow";
    firetable.chatLines.relabel();
    out.relabel = last.textContent;

    const line = (chatData) => { const el = document.createElement("div"); el.className = "chatText"; firetable.chatLines.mark(el, chatData); firetable.chatLines.mark(el, chatData); return el; };
    const cls = (chatData) => [...line(chatData).classList].filter((c) => c !== "chatText").join() || "-";
    out.marks = [
      cls({ id: "x", name: "jarvis", txt: "Chris thinks this track is h0t! A small fire has started." }),
      cls({ id: "x", name: "jarvis", txt: "Chris thinks this track is h0t! FIRE LEVEL IS OFF THE CHARTS. CHARTS ON FIRE!" }),
      cls({ id: "x", name: "jarvis", txt: "Chris has played this 3 times." }),
      cls({ id: "x", name: "Pat", txt: "jarvis thinks this track is h0t! not really" }),
      cls({ id: "x", name: "Pat", txt: "!skip" }),
      cls({ id: "x", name: "Pat", txt: "!plays daft punk" }),
      cls({ id: "x", name: "Pat", txt: "!!! wow" }),
      cls({ id: "x", name: "Pat", txt: "try !skip" }),
      cls({ id: "x", name: "Pat", txt: "!skip", hidden: true })
    ].join(" ");
    out.dance = line({ id: "x", name: "jarvis", txt: "Pat gifted everyone a dance! Type !dance" }).querySelectorAll(".chat-dance-btn").length + "|" +
      line({ id: "x", name: "Pat", txt: "I gifted a dance" }).querySelectorAll(".chat-dance-btn").length;

    chats.replaceChildren(...kept);
    firetable.lastChatPerson = was.person;
    firetable.lastChatId = was.id;
    return out;
  });
  assert.equal(r.todayFirst, "false|0", "a chat that starts today has no heading");
  assert.equal(r.seq, "true,false,true,false,true,false", "a heading goes in where the day changes, and only there");
  assert.equal(r.newBlock, false, "the message under a heading starts a block of its own");
  assert.equal(r.order, "HmmHmsmHmm", "each heading sits above its day's first message");
  assert.match(r.heads[0], /^(Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day, [A-Z][a-z]{2} \d{1,2}(, \d{4})?\|separator$/, "an older day is its weekday and date (" + r.heads[0] + ")");
  assert.deepEqual(r.heads.slice(1), ["Yesterday|separator", "Today|separator"]);
  assert.equal(r.label, "Today,Yesterday,Yesterday");
  assert.equal(r.relabel, "Today", "headings are brought up to date");
  assert.equal(r.marks, "ch-fire ch-fire - - ch-cmd ch-cmd - - -", "only the bot's fire lines get the flame; only a command that starts a person's message is quiet");
  assert.equal(r.dance, "1|0", "the bot's gift line gets one DANCE button");
});

test("a visitor's people list (#pe-here) shows in Live's left column, and never in the Turntable theme's grid", async () => {
  const r = await run(() => {
    const here = document.getElementById("pe-here");
    const grid = document.getElementById("mainGrid");
    const was = { html: here.innerHTML, login: grid.classList.contains("login"), pre: grid.classList.contains("pre-auth"), discover: document.body.classList.contains("ft-discover") };
    grid.classList.add("login");
    grid.classList.remove("pre-auth");
    document.body.classList.remove("ft-discover");
    here.innerHTML = '<h2 class="pe-head">In the room <span class="pe-count">1</span></h2><ul class="pe-list"><li class="pe-row"><span class="pe-name">dj1</span></li></ul>';
    const out = { wide: innerWidth >= 1024, live: getComputedStyle(here).display };
    document.body.classList.add("tt-skin");
    out.turntable = getComputedStyle(here).display;
    document.body.classList.remove("tt-skin");
    here.innerHTML = was.html;
    grid.classList.toggle("login", was.login);
    grid.classList.toggle("pre-auth", was.pre);
    document.body.classList.toggle("ft-discover", was.discover);
    return out;
  });
  assert.equal(r.wide, true, "the test page is a computer's width");
  assert.equal(r.live, "block", "Live: in the left column");
  assert.equal(r.turntable, "none", "the Turntable theme has its own People here: an area its grid doesn't name made an extra row and column");
});

test("a member's light mode and About are in the account menu at every width; a visitor's stay in the header", async () => {
  const sizes = [[390, 844], [800, 1024], [1440, 900]];
  const out = [];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    out.push(await run((w) => {
      const grid = document.getElementById("mainGrid");
      const was = { login: grid.classList.contains("login"), pre: grid.classList.contains("pre-auth") };
      const shown = (id) => !!document.getElementById(id).offsetParent;
      const display = (id) => getComputedStyle(document.getElementById(id)).display !== "none";
      grid.classList.add("login");
      grid.classList.remove("pre-auth");
      const visitor = [shown("nav-look"), shown("roomInfo")];
      grid.classList.remove("login");
      const member = [shown("nav-look"), shown("roomInfo"), display("nav-acctAbout")];
      document.body.classList.add("tt-skin");
      const turntable = display("nav-acctAbout");
      document.body.classList.remove("tt-skin");
      grid.classList.toggle("login", was.login);
      grid.classList.toggle("pre-auth", was.pre);
      return w + ": visitor " + visitor + " member " + member + " turntable " + turntable;
    }, width));
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  assert.deepEqual(out, sizes.map(([w]) => w + ": visitor true,true member false,false,true turntable false"));
});

// The player bar shows its reload when YouTube stops on the song (yt-stalled), but not where
// reloading the room's song can't help: the browser held it back (media-blocked), or what
// stopped is a playlist preview's video (preview-stalled). css/discover.css reads these.
test("the media state: YouTube stopped on the song, held back by the browser, or a playlist preview's video", async () => {
  const r = await run(() => {
    const m = firetable.media, body = document.body;
    const was = { song: firetable.song, preview: firetable.preview, type: firetable.previewType, off: firetable.disableMediaPlayback,
      state: m.ytState, error: m.ytError, tap: m.directTap, cls: body.className };
    const at = (preview, state) => {
      firetable.preview = preview;
      firetable.previewType = preview ? MEDIA_YOUTUBE : null;
      m.ytState = state;
      m.refresh();
      return ["yt-stalled", "media-blocked", "preview-stalled"].filter((c) => body.classList.contains(c)).join() || "none";
    };
    firetable.song = { type: MEDIA_YOUTUBE, cid: "abc", started: Date.now() };
    firetable.disableMediaPlayback = false;
    m.ytError = false;
    m.directTap = false;
    // the room's song: playing, buffering, ended early, paused; a preview's: ended, paused, then playing; a Discover pick's, paused
    const out = [at(false, 1), at(false, 3), at(false, 0), at(false, 2), at("pl1", 0), at("pl1", 2), at("pl1", 1), at("discover", 2)];
    m.ytError = true; // the room's video failed
    out.push(at(false, -1));
    Object.assign(firetable, { song: was.song, preview: was.preview, previewType: was.type, disableMediaPlayback: was.off });
    Object.assign(m, { ytState: was.state, ytError: was.error, directTap: was.tap });
    body.className = was.cls;
    return out;
  });
  assert.deepEqual(r, ["none", "none", "yt-stalled", "yt-stalled,media-blocked", "yt-stalled,preview-stalled", "yt-stalled,preview-stalled", "none", "yt-stalled", "yt-stalled"]);
});

// A listener left the room playing and walked away: a few minutes in, YouTube (or a headset,
// or a media key) paused the room's song by itself and the stage offered Listen live. Live has
// no pause, so it plays on; a pause that keeps coming back stands.
test("the room's song pausing by itself part way through plays on, unless it keeps pausing", async () => {
  const r = await run(async () => {
    const m = firetable.media;
    const was = { player: window.player, yt: firetable.ytLoaded, song: firetable.song, preview: firetable.preview, off: firetable.disableMediaPlayback,
      state: m.ytState, played: m.roomPlayed, cls: document.body.className };
    let plays = 0;
    window.player = { playVideo() { plays++; }, getVideoData: () => ({ video_id: "abc" }), getCurrentTime: () => 60, seekTo() {} };
    firetable.ytLoaded = true;
    firetable.disableMediaPlayback = false;
    firetable.preview = false;
    const song = { type: MEDIA_YOUTUBE, cid: "abc", started: ftapi.now() - 60000, duration: 300 };
    // a pause, then however many times it was started again (js/yt-resume.js loads on the first)
    const pause = async () => { const p = plays; m.onYouTubeState(2); await new Promise((ok) => setTimeout(ok, 0)); await m._resumeJs; await new Promise((ok) => setTimeout(ok, 0)); return plays - p; };
    m._resumeJs = ftLazy.own("resume-js", "js/yt-resume.js");
    firetable.song = song;
    m.songChanged();
    const beforePlaying = await pause(); // held back before it ever played: the browser's, Listen live
    m.onYouTubeState(1);
    const mid = await pause();
    firetable.preview = "discover"; // Stop, or a Discover pick: its own pause
    const discover = await pause();
    firetable.preview = false;
    const again = [await pause(), await pause(), await pause()];
    m._resumes = [];
    m.onYouTubeState(1);
    m.ytState = 1; // playing again by the time it would start it: nothing to do
    const late = m.selfResume();
    firetable.song = { ...song, started: ftapi.now() - 298000 }; // its last seconds
    m.songChanged(); m.onYouTubeState(1);
    const ending = await pause();
    window.player.getVideoData = () => ({ video_id: "other" });
    firetable.song = song;
    const otherVideo = await pause();
    clearTimeout(m._stallTimer);
    window.player = was.player;
    Object.assign(firetable, { ytLoaded: was.yt, song: was.song, preview: was.preview, disableMediaPlayback: was.off });
    Object.assign(m, { ytState: was.state, roomPlayed: was.played, _resumes: [] });
    document.body.className = was.cls;
    return { beforePlaying, mid, discover, again, late, ending, otherVideo };
  });
  assert.deepEqual(r, { beforePlaying: 0, mid: 1, discover: 0, again: [1, 1, 0], late: false, ending: 0, otherVideo: 0 });
});

// An iPhone plays sound only after a tap on the page that makes it, and Listen live is a tap on
// this page, not on SoundCloud's widget: SoundCloud stayed silent however often it was told to
// play. Its own play button comes up on a card (js/sc-tap.js) and goes once it plays.
test("a SoundCloud song held back: SoundCloud's own play button comes up on a card, and goes once it plays", async () => {
  const r = await run(async () => {
    const m = firetable.media, body = document.body, frame = document.getElementById("sc-widget");
    const was = { song: firetable.song, preview: firetable.preview, type: firetable.previewType, off: firetable.disableMediaPlayback,
      loaded: firetable.scLoaded, blocked: m.scBlocked, resume: firetable.utilities.resumeCurrentSong, cls: body.className };
    const look = () => ({ inert: frame.inert, display: getComputedStyle(frame).display, opacity: getComputedStyle(frame).opacity });
    const atFirst = look(); // as on every visit that never needs the card
    await ftLazy.own("sc-tap-js", "js/sc-tap.js");
    const t = firetable.scTap, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    t.TAP_MS = 20; t.PREVIEW_MS = 20;
    const state = () => ({ shown: t.shown(), card: !!document.getElementById("scTap") && !document.getElementById("scTap").hidden,
      cls: body.classList.contains("sc-tap"), live: !frame.inert });
    firetable.utilities.resumeCurrentSong = () => {};
    Object.assign(firetable, { scLoaded: true, preview: false, previewType: null, disableMediaPlayback: false,
      song: { type: MEDIA_SOUNDCLOUD, cid: "123", started: ftapi.now() - 30000, duration: 300 } });
    m.scBlocked = true;
    m.refresh();
    const notYet = state(); // not an iPhone, and Listen live not tried yet: just the pill
    m.tapToPlay(); // Listen live: on a computer it gets a moment to start SoundCloud first
    await wait(5);
    const soon = state();
    await wait(60);
    const after = state();
    const css = document.getElementById("sc-tap-css");
    for (let i = 0; i < 100 && !css.sheet; i++) await wait(20);
    const up = look();
    m.onSoundCloudPlay(); // the listener tapped SoundCloud's play: the card goes, the widget plays on out of sight
    const played = state(), after2 = look();
    m.scBlocked = true; m.refresh(); // the next song held back the same way: the card comes by itself
    const again = state();
    firetable.song = { type: MEDIA_YOUTUBE, cid: "abc", started: ftapi.now() };
    m.refresh(); // a YouTube song: nothing for it
    const youtube = state();
    firetable.song = { type: MEDIA_SOUNDCLOUD, cid: "456", started: ftapi.now() };
    m.refresh();
    document.getElementById("scTapClose").click(); // closed: it waits for Listen live again
    m.scBlocked = true; m.refresh();
    const closed = state();
    // a preview that doesn't start gets the card too, until it ends; one that starts doesn't
    Object.assign(firetable, { preview: "pl1", previewType: MEDIA_SOUNDCLOUD });
    m.scBlocked = false;
    t.watch("pl1"); await wait(60);
    const preview = state();
    firetable.preview = false; m.refresh();
    const previewOver = state();
    firetable.preview = "pl2";
    t.watch("pl2"); m.onSoundCloudPlay(); await wait(60);
    const previewPlayed = state();
    t.watch("pl2"); t.failed(); await wait(60); // a removed track: nothing for its button to start
    const failed = state();
    // who counts as an iPhone or iPad (an iPad says it's a Mac, with a touch screen)
    const as = (ua, touch) => {
      Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
      Object.defineProperty(navigator, "maxTouchPoints", { value: touch, configurable: true });
      const yes = ftLazy.ios();
      delete navigator.userAgent; delete navigator.maxTouchPoints;
      return yes;
    };
    const ios = [as("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15", 5),
      as("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15", 5),
      as("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15", 0),
      as("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", 5)];
    t.hide(); t.TAP_MS = 3000; t.PREVIEW_MS = 4000;
    firetable.utilities.resumeCurrentSong = was.resume;
    Object.assign(firetable, { song: was.song, preview: was.preview, previewType: was.type, disableMediaPlayback: was.off, scLoaded: was.loaded });
    m.scBlocked = was.blocked;
    body.className = was.cls;
    return { atFirst, up, after2, notYet, soon, after, played, again, youtube, closed, preview, previewOver, previewPlayed, failed, ios };
  });
  const down = { shown: null, card: false, cls: false, live: false };
  const up = (shown) => ({ shown, card: true, cls: true, live: true });
  assert.deepEqual(r.atFirst, { inert: true, display: "none", opacity: "1" });
  assert.deepEqual(r.up, { inert: false, display: "block", opacity: "1" });
  assert.deepEqual(r.after2, { inert: true, display: "block", opacity: "0" }, "out of sight and inert, but still drawn, so it plays on");
  assert.deepEqual(r.notYet, down);
  assert.deepEqual(r.soon, down, "Listen live gets its moment first");
  assert.deepEqual(r.after, up("room"));
  assert.deepEqual(r.played, down);
  assert.deepEqual(r.again, up("room"));
  assert.deepEqual(r.youtube, down);
  assert.deepEqual(r.closed, down);
  assert.deepEqual(r.preview, up("pl1"));
  assert.deepEqual(r.previewOver, down);
  assert.deepEqual(r.previewPlayed, down);
  assert.deepEqual(r.failed, down);
  assert.deepEqual(r.ios, [true, true, false, false]);
});

// ─── SoundCloud in the site's own <audio> (js/sc-audio.js) ───────────────────

/** Ten seconds of silence as a WAV (8 kHz, 8 bits, mono), for the <audio> to play. */
const quietWav = (() => {
  const n = 80000, b = Buffer.alloc(44 + n, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
})();

/**
 * api/soundcloud.php?action=stream and SoundCloud's media, answered here:
 * track 403 is one SoundCloud only previews, track 500's address doesn't play.
 * @returns {Promise<string[]>} the track ids asked for, in order
 */
async function fakeStreams(pg, site) {
  const asked = [];
  await pg.route("**/api/soundcloud.php*", (route) => {
    const q = new URL(route.request().url()).searchParams, id = q.get("id");
    asked.push(q.get("action") + ":" + id);
    if (id === "403") return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "SoundCloud only offers a preview of this track outside its own player." }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: site + "sc-media/" + id + ".wav", kind: "mp3" }) });
  });
  await pg.route("**/sc-media/*.wav", (route) => {
    if (/\/500\.wav/.test(route.request().url())) return route.fulfill({ status: 404, body: "gone" });
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || "");
    const from = m ? Number(m[1]) : 0, to = m && m[2] ? Number(m[2]) : quietWav.length - 1;
    route.fulfill({ status: m ? 206 : 200, contentType: "audio/wav", body: quietWav.subarray(from, to + 1),
      headers: { "Accept-Ranges": "bytes", ...(m ? { "Content-Range": "bytes " + from + "-" + to + "/" + quietWav.length } : {}) } });
  });
  return asked;
}

// On an iPhone the site can't start SoundCloud's widget, so every SoundCloud song would need a tap
// on SoundCloud's own play button. In the site's own <audio> (with a SoundCloud app's credentials
// in the proxy, and config.js soundcloudOwnAudio) one song follows another by itself.
test("SoundCloud in the site's own <audio>: it stands in for the widget, song after song, and the widget takes what it can't play", async () => {
  const asked = await fakeStreams(page, SITE);
  const r = await run(async () => {
    await ftLazy.own("sc-audio-js", "js/sc-audio.js");
    const A = firetable.scAudio, track = (id) => SC_API_TRACK_URL + id;
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const until = async (fn, ms = 8000) => { for (let t = 0; t < ms && !fn(); t += 25) await wait(25); return !!fn(); };
    const wasDown = firetable.scProxyDown;
    firetable.scProxyDown = false;
    // SoundCloud's widget, as far as the stand-in uses it
    const frames = [];
    const frame = (url, opts) => {
      const h = {}, w = { first: url.split("/").pop(), auto: !!opts.auto_play, calls: [],
        bind(n, fn) { h[n] = fn; if (n === "ready") setTimeout(fn, 0); }, fire(n) { if (h[n]) h[n](); },
        load(u, o) { w.calls.push("load:" + u.split("/").pop()); if (o && o.callback) o.callback(); },
        play() { w.calls.push("play"); }, pause() { w.calls.push("pause"); }, seekTo(ms) { w.calls.push("seek:" + ms); },
        setVolume(v) { w.calls.push("vol:" + v); }, getPosition(cb) { cb(1234); }, getDuration(cb) { cb(5678); }, isPaused(cb) { cb(false); } };
      frames.push(w);
      return w;
    };
    const events = [];
    const heard = async (name) => { const ok = await until(() => events.includes(name)); events.length = 0; return ok; };
    const ask = (fn) => new Promise((ok) => fn(ok));
    const idle = A.native(); // not standing in yet (the widget was made before this file came): the card is still the widget's
    // as firetable.media.scLoad does: the first track, then READY binds the rest and plays
    const w = A.start(track(101), { auto_play: true, callback() {} }, frame);
    let ready = 0;
    w.bind("ready", () => { ready++; ["play", "finish", "error"].forEach((n) => w.bind(n, () => events.push(n))); w.setVolume(80); w.play(); });
    const el = () => A.state().el;
    const first = { played: await heard("play"), ready, file: el().src.split("/").pop(), paused: el().paused, native: A.native(), vol: el().volume, widgets: frames.length };
    // where it is, how long it is, moving through it
    w.seekTo(3000);
    await until(() => el().currentTime >= 3);
    const at = { pos: Math.floor(await ask(w.getPosition) / 1000), len: Math.round(await ask(w.getDuration) / 1000), paused: await ask(w.isPaused) };
    events.length = 0; // (a seek isn't a start: the site isn't told the song plays again)
    await wait(150);
    const seekSaysPlay = events.includes("play");
    // Mute: an iPhone ignores a page's volume, so silence is the <audio>'s own mute
    w.setVolume(0);
    const muted = el().muted;
    w.setVolume(50);
    // the next song, with no tap: it starts by itself
    let called = 0;
    w.load(track(102), { auto_play: true, callback() { called++; w.play(); } });
    const next = { played: await heard("play"), file: el().src.split("/").pop(), called, unmuted: !el().muted };
    // the same song again (Listen live, the reload button): it's here already, and the site still hears that it plays
    w.load(track(102), { auto_play: true });
    const same = await heard("play");
    // pause and play (Discover's)
    w.pause();
    const paused = el().paused && await ask(w.isPaused);
    w.play();
    const resumed = await heard("play");
    // a track SoundCloud only previews outside its player: the widget takes it, and its events pass through
    w.load(track(403), { auto_play: true, callback() { called += 10; } });
    await until(() => frames.length === 1 && !A.native());
    await wait(30); // (the widget's READY)
    frames[0].fire("play");
    const widget = { native: A.native(), first: frames[0].first, auto: frames[0].auto, quiet: el().paused, played: await heard("play"), called,
      pos: await ask(w.getPosition), calls: frames[0].calls.join() };
    // back to a song that streams: the <audio> again, the widget stopped; its late events aren't the song's
    frames[0].calls.length = 0;
    w.load(track(104), { auto_play: true });
    const back = { played: await heard("play"), native: A.native(), widgetCalls: frames[0].calls.join() };
    frames[0].fire("finish");
    await wait(30);
    const stray = events.includes("finish");
    // the previewed one again: straight to the widget, SoundCloud isn't asked twice
    frames[0].calls.length = 0;
    w.load(track(403), { auto_play: true });
    const refusedAgain = frames[0].calls.join();
    // a song's end
    w.load(track(105), { auto_play: true });
    await heard("play");
    w.seekTo(9800);
    const finished = await heard("finish");
    // an address that doesn't play: asked for once more (they're short-lived), then the widget's
    frames[0].calls.length = 0;
    w.load(track(500), { auto_play: true });
    await until(() => frames[0].calls.includes("load:500"));
    const broken = { native: A.native(), calls: frames[0].calls.join() };
    // the proxy not there (no SoundCloud app): everything is the widget's, as before
    firetable.scProxyDown = true;
    frames[0].calls.length = 0;
    w.load(track(106), { auto_play: true });
    const down = { native: A.native(), calls: frames[0].calls.join() };
    w.pause();
    firetable.scProxyDown = wasDown;
    delete firetable.scAudio; // the other tests' SoundCloud is the widget
    return { idle, first, at, seekSaysPlay, muted, next, same, paused, resumed, widget, back, stray, refusedAgain, finished, broken, down };
  });
  await page.unroute("**/api/soundcloud.php*");
  await page.unroute("**/sc-media/*.wav");
  assert.equal(r.idle, false);
  assert.deepEqual(r.first, { played: true, ready: 1, file: "101.wav", paused: false, native: true, vol: 0.8, widgets: 0 });
  assert.deepEqual(r.at, { pos: 3, len: 10, paused: false });
  assert.equal(r.seekSaysPlay, false);
  assert.equal(r.muted, true);
  assert.deepEqual(r.next, { played: true, file: "102.wav", called: 1, unmuted: true });
  assert.equal(r.same, true);
  assert.equal(r.paused, true);
  assert.equal(r.resumed, true);
  assert.deepEqual(r.widget, { native: false, first: "403", auto: true, quiet: true, played: true, called: 11, pos: 1234, calls: "vol:50,play" });
  assert.deepEqual(r.back, { played: true, native: true, widgetCalls: "pause" });
  assert.equal(r.stray, false);
  assert.equal(r.refusedAgain, "load:403");
  assert.equal(r.finished, true);
  assert.deepEqual(r.broken, { native: false, calls: "pause,pause,load:500" });
  assert.deepEqual(r.down, { native: false, calls: "load:106" });
  assert.deepEqual(asked, ["stream:101", "stream:102", "stream:403", "stream:104", "stream:105", "stream:500", "stream:500"],
    "one address a song; the same song and a refused one aren't asked for again; a broken one once more");
});

// What an iPhone does, as far as Chromium can be made to: no sound without a tap on the page. The
// song waits; a tap anywhere starts it; after that the next one needs none. (Running a function
// in the page counts as a tap to Chromium, so the page sets itself up and says where it is in its
// console, and the only tap is the mouse's.)
test("SoundCloud in the site's own <audio>: held back until a tap anywhere on the site, then it starts songs by itself", async () => {
  const opts = launchOptions();
  const strict = await chromium.launch({ ...opts, args: [...(opts.args || []), "--autoplay-policy=document-user-activation-required"] });
  try {
    const pg = await (await strict.newContext()).newPage();
    const said = {};
    const hear = (key) => new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error("the page never said " + key)), 30000);
      const check = () => { if (key in said) { clearTimeout(t); ok(said[key]); } else setTimeout(check, 25); };
      check();
    });
    pg.on("console", (m) => { const x = /^sc-test (\w+) (.*)$/.exec(m.text()); if (x) said[x[1]] = JSON.parse(x[2]); });
    await fakeStreams(pg, SITE);
    await pg.addInitScript(() => {
      const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
      const say = (key, what) => console.log("sc-test " + key + " " + JSON.stringify(what));
      const events = [];
      const heard = async () => { for (let t = 0; t < 8000 && !events.includes("play"); t += 25) await wait(25); return events.includes("play"); };
      (async () => {
        while (!(window.firetable && firetable.started && window.ftLazy && firetable.actions.scProxy)) await wait(50);
        await ftLazy.own("sc-audio-js", "js/sc-audio.js");
        firetable.scProxyDown = false;
        const A = firetable.scAudio;
        const w = A.start(SC_API_TRACK_URL + "201", { auto_play: true }, () => { throw new Error("no widget wanted"); });
        w.bind("ready", () => { w.bind("play", () => events.push("play")); w.play(); });
        while (!A.state().track) await wait(25);
        await wait(400);
        say("before", { tapped: navigator.userActivation.hasBeenActive, loaded: A.state().track, paused: await new Promise((ok) => w.isPaused(ok)), plays: events.length });
        const started = await heard(); // the test taps
        events.length = 0;
        w.load(SC_API_TRACK_URL + "202", { auto_play: true }); // the room's next song: nobody taps
        const next = await heard(), s = A.state();
        say("after", { started, next, file: s.el.src.split("/").pop(), paused: s.el.paused, unlocked: s.unlocked });
      })();
    });
    await openPage(pg, SITE);
    assert.deepEqual(await hear("before"), { tapped: false, loaded: "201", paused: true, plays: 0 },
      "no tap yet: the song is there but silent (the stage offers Listen live)");
    await pg.mouse.click(5, 5); // anywhere at all
    assert.deepEqual(await hear("after"), { started: true, next: true, file: "202.wav", paused: false, unlocked: true });
  } finally {
    await strict.close();
  }
});

test("between songs, with the screen down: the video running out as its song ends isn't a stall, and only a SoundCloud song gets a cover", async () => {
  // SoundCloud's biggest cover, answered here
  const png = readFileSync(new URL("../favicon.png", import.meta.url));
  const pics = /^https:\/\/i1\.sndcdn\.com\//;
  await page.route(pics, (route) => route.fulfill({ status: 200, contentType: "image/png", body: png }));
  const r = await run(async () => {
    const m = firetable.media, body = document.body;
    const was = { song: firetable.song, preview: firetable.preview, state: m.ytState, error: m.ytError, tap: m.directTap, cls: body.className };
    firetable.preview = false;
    m.ytError = false;
    m.directTap = false;
    const stalledAt = (secsIn, duration) => {
      firetable.song = { type: MEDIA_YOUTUBE, cid: "abc", started: ftapi.now() - secsIn * 1000, duration };
      m.ytState = 0; // ENDED
      m.refresh();
      return body.classList.contains("yt-stalled");
    };
    // ended two seconds early, at its end, waiting for the next; ended a minute early
    const stalled = [stalledAt(178, 180), stalledAt(180, 180), stalledAt(183, 180), stalledAt(120, 180)];
    const poster = () => document.getElementById("screenPoster");
    const settle = () => new Promise((ok) => setTimeout(ok, 400));
    const shot = async (song) => {
      firetable.song = song;
      m.songChanged();
      await m._poster;
      await settle();
      const b = poster();
      if (!b) return null;
      const pic = b.querySelector(".sp-pic");
      return { hidden: b.hidden, src: pic ? pic.getAttribute("src") : null, fill: !!b.querySelector(".sp-fill") };
    };
    body.classList.remove("screen", "pv-full-video");
    m._poster = null;
    firetable.song = { type: MEDIA_SOUNDCLOUD, cid: "0a", image: "https://i1.sndcdn.com/artworks-y-large.jpg", started: ftapi.now() };
    m.songChanged();
    const before = !!poster();
    body.classList.add("screen");
    const shots = [
      await shot({ type: MEDIA_YOUTUBE, cid: "vid1", started: ftapi.now() }),
      await shot({ type: MEDIA_SOUNDCLOUD, cid: "1", image: "https://i1.sndcdn.com/artworks-x-large.jpg", started: ftapi.now() }),
      await shot({ type: MEDIA_YOUTUBE, cid: "vid2", started: ftapi.now() }),
      await shot(null)
    ];
    const css = !!document.getElementById("screen-poster-css");
    Object.assign(firetable, { song: was.song, preview: was.preview });
    Object.assign(m, { ytState: was.state, ytError: was.error, directTap: was.tap });
    body.className = was.cls;
    return { stalled, before, shots, css };
  });
  await page.unroute(pics);
  assert.deepEqual(r.stalled, [false, false, false, true]);
  assert.equal(r.before, false, "nothing loads while the screen has never been down");
  assert.equal(r.shots[0], null, "a YouTube song doesn't even load the poster");
  assert.deepEqual(r.shots[1], { hidden: false, src: "https://i1.sndcdn.com/artworks-x-t500x500.jpg", fill: true });
  assert.deepEqual(r.shots[2], { hidden: true, src: null, fill: false }, "a YouTube song after it: no still");
  assert.equal(r.shots[3].hidden, true, "no song: no picture");
  assert.equal(r.css, true, "its stylesheet came with it");
});

test("the screen shows a YouTube video from the moment it plays to its end, never YouTube's own still", async () => {
  const r = await run(() => {
    const m = firetable.media, body = document.body;
    const was = { song: firetable.song, preview: firetable.preview, state: m.ytState, tap: m.directTap, cls: body.className, sync: m.syncYouTube };
    firetable.preview = false;
    m.directTap = false;
    m.syncYouTube = () => {};
    firetable.song = { type: MEDIA_YOUTUBE, cid: "abc", started: ftapi.now(), duration: 180 };
    const shown = () => body.classList.contains("yt-revealed");
    m.songChanged();
    const loading = shown();
    m.onYouTubeState(-1); // unstarted: YouTube's thumbnail
    const unstarted = shown();
    m.onYouTubeState(1);
    const playing = shown(); // at once, no wait
    m.onYouTubeState(3);
    const buffering = shown();
    m.onYouTubeState(0); // ended: YouTube's grid of other videos
    const ended = shown();
    clearTimeout(m._stallTimer);
    Object.assign(firetable, { song: was.song, preview: was.preview });
    Object.assign(m, { ytState: was.state, directTap: was.tap, syncYouTube: was.sync });
    body.className = was.cls;
    return { loading, unstarted, playing, buffering, ended };
  });
  assert.deepEqual(r, { loading: false, unstarted: false, playing: true, buffering: true, ended: false });
});

test("ytErrorText: a failed YouTube request in words (never \"nothing found\"): no connection, the day's quota, anything else", async () => {
  const r = await run(() => [
    ytErrorText(new TypeError("Failed to fetch")),
    ytErrorText({ status: 403, body: { error: { code: 403, errors: [{ reason: "quotaExceeded" }] } } }),
    ytErrorText({ status: 500, body: null })
  ]);
  assert.match(r[0], /^Couldn't reach YouTube\. Check your connection/);
  assert.match(r[1], /used up for today\. Paste a YouTube link instead/);
  assert.equal(r[2], "YouTube didn't answer (error 500). Try again in a moment.");
});

test("ytAPI: a refused request still calls back, with no items and the reason", async () => {
  const r = await run(async () => {
    const was = window.fetch;
    window.fetch = () => Promise.resolve(new Response(JSON.stringify({ error: { code: 403, errors: [{ reason: "dailyLimitExceeded" }] } }), { status: 403 }));
    try { return await new Promise((ok) => ytAPI("search", { q: "x" }, ok)); } finally { window.fetch = was; }
  });
  assert.deepEqual(r.items, []);
  assert.match(r.error, /used up for today/);
});

test("authErrorMessage: one it doesn't know still says what failed, and Firebase's code", async () => {
  const r = await run(() => [
    firetable.ui.authErrorMessage({ code: "auth/internal-error" }, "log in"),
    firetable.ui.authErrorMessage(null, "send the reset link"),
    firetable.ui.authErrorMessage({ code: "auth/odd" }),
    firetable.ui.authErrorMessage({ code: "auth/wrong-password" }, "log in")
  ]);
  assert.equal(r[0], "Couldn't log in (auth/internal-error). Check your connection and try again.");
  assert.equal(r[1], "Couldn't send the reset link. Check your connection and try again.");
  assert.equal(r[2], "Couldn't finish that (auth/odd). Check your connection and try again.");
  assert.match(r[3], /^That email and password don't match/, "the ones it knows are unchanged");
  for (const text of r) assert.doesNotMatch(text, /something went wrong/i);
});

test("coverTone.pick: the most vivid colour family, lifted to read on the bar; grey or tiny art keeps the accent", async () => {
  const r = await run(async () => {
    await ftLazy.own("tone-js", "js/cover-tone.js");
    const field = (rgb, n = 24 * 24) => { const px = []; for (let i = 0; i < n; i++) px.push(rgb[0], rgb[1], rgb[2], 255); return px; };
    const mixed = field([200, 30, 30], 400).concat(field([30, 30, 200], 176));
    return { red: firetable.coverTone.pick(field([200, 30, 30])), grey: firetable.coverTone.pick(field([128, 128, 128])), mixed: firetable.coverTone.pick(mixed), few: firetable.coverTone.pick(field([200, 30, 30], 4)) };
  });
  assert.equal(r.red, "hsl(0 74% 58%)");
  assert.equal(r.grey, null, "grey says nothing");
  assert.match(r.mixed, /^hsl\(0 /, "the bigger family wins");
  assert.equal(r.few, null, "too little colour to go on");
});

// ─── What Discover plays (js/discover-play.js) ──────────────────────────────

test("discoverPlay: a song plays its published copy (YouTube Music track, or a working copy of a broken link), else itself", async () => {
  const r = await run(async () => {
    const dp = firetable.discoverPlay;
    const was = ftapi.db, wasWhere = firetable.saved.session;
    const reads = [];
    const data = {
      "1brokenvid01": { t: 2, c: "900", k: "s", u: "https://soundcloud.com/a/b", i: "https://i1.sndcdn.com/x.jpg", at: 1 },
      "1musicvid001": { t: 1, c: "ytmaudio001", k: "a", at: 1 },
      "1badentry001": { t: 1, c: "no/slashes", k: "a" }
    };
    ftapi.db = () => ({ ref: (p) => ({ once: () => { reads.push(p); return p.endsWith("/1slowsong001") ? new Promise(() => {}) : Promise.resolve({ val: () => data[p.split("/").pop()] || null }); } }) });
    try {
      const sc = await dp.ask({ type: 1, cid: "brokenvid01" });
      const ytm = await dp.ask({ type: 1, cid: "musicvid001" });
      const none = await dp.ask({ type: 1, cid: "fineaudio01" });
      const bad = await dp.ask({ type: 1, cid: "badentry001" });
      const again = await dp.ask({ type: 1, cid: "musicvid001" });
      const asIs = dp.as({ type: 1, cid: "fineaudio01", a: "A", t: "T" });
      const swapped = dp.as({ type: 1, cid: "musicvid001", a: "A", t: "T", img: "https://example.com/old.jpg" });
      const toSc = dp.as({ type: "1", cid: "brokenvid01", a: "A", t: "T" });
      // saved as its copy counts as saved
      firetable.saved.session = { "1_ytmaudio001": "My list" };
      const where = firetable.saved.where(1, "musicvid001");
      firetable.saved.session = wasWhere;
      // a slow answer doesn't hold the song up for more than a moment
      const t0 = Date.now();
      const slow = await dp.ask({ type: 1, cid: "slowsong001" });
      return { sc, ytm, none, bad, again, asIs, swapped, toSc, where, slow, waited: Date.now() - t0, reads,
        keys: [dp.keyOf({ type: 2, cid: 123 }), dp.keyOf({ cid: "a b" }), dp.keyOf(null)] };
    } finally { ftapi.db = was; }
  });
  assert.deepEqual(r.sc, { type: 2, cid: "900", kind: "s", img: "https://i1.sndcdn.com/x.jpg", url: "https://soundcloud.com/a/b" });
  assert.deepEqual(r.ytm, { type: 1, cid: "ytmaudio001", kind: "a", img: null, url: null });
  assert.equal(r.none, null);
  assert.equal(r.bad, null, "a cid that isn't one is ignored");
  assert.deepEqual(r.again, r.ytm);
  assert.equal(r.reads.filter((p) => p === "discover/play/1musicvid001").length, 1, "each song is read once a visit");
  assert.deepEqual(r.asIs, { type: 1, cid: "fineaudio01", a: "A", t: "T" });
  assert.deepEqual(r.swapped, { type: 1, cid: "ytmaudio001", a: "A", t: "T", img: null, url: null, playsAs: "a" });
  assert.equal(r.toSc.type, 2);
  assert.equal(r.toSc.url, "https://soundcloud.com/a/b");
  assert.equal(r.where, "My list");
  assert.equal(r.slow, null);
  assert.ok(r.waited >= 2000 && r.waited < 5000, "waited " + r.waited + " ms");
  assert.deepEqual(r.keys, ["2123", null, null]);
});

test("discoverPlay.load: a SoundCloud song is told to play once loaded, and nudged while it sits paused (auto_play is ignored without a tap)", async () => {
  const r = await run(async () => {
    const dp = firetable.discoverPlay;
    const saved = { media: firetable.media.scLoad, w: firetable.scwidget, loaded: firetable.scLoaded, yt: firetable.ytLoaded, hearing: firetable.discover.hearing, preview: firetable.preview };
    const log = [];
    let paused = true, hearing = true;
    firetable.scwidget = { play: () => log.push("play"), pause: () => log.push("pause"), setVolume: () => {}, isPaused: (cb) => cb(paused) };
    firetable.scLoaded = true;
    firetable.ytLoaded = false;
    firetable.preview = "discover";
    firetable.discover.hearing = () => (hearing ? {} : null);
    firetable.media.scLoad = (cid, opts) => { log.push("load " + cid + " " + opts.auto_play); setTimeout(opts.callback, 0); };
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    try {
      // SoundCloud songs that are their own copy (known, so no read)
      dp.load({ type: 2, cid: "" }, 0); // no key: plays as is
      await wait(50);
      const first = log.splice(0);
      await wait(1700); // still paused: nudged
      const nudged = log.splice(0);
      paused = false;
      await wait(1700); // playing: left alone
      const playing = log.splice(0);
      // paused in Discover meanwhile: no more nudges
      paused = true; hearing = false;
      await wait(1700);
      const heldBack = log.splice(0);
      return { first, nudged, playing, heldBack };
    } finally {
      firetable.media.scLoad = saved.media; firetable.scwidget = saved.w; firetable.scLoaded = saved.loaded;
      firetable.ytLoaded = saved.yt; firetable.discover.hearing = saved.hearing; firetable.preview = saved.preview;
      firetable.previewType = null; firetable.scSeek = false;
    }
  });
  assert.deepEqual(r.first, ["load  true", "play"]);
  assert.deepEqual(r.nudged, ["play"]);
  assert.deepEqual(r.playing, []);
  assert.deepEqual(r.heldBack, []);
});

test("discoverPlay.scan: asks once for each song on the page and gives a broken video the copy's art", async () => {
  const r = await run(async () => {
    const dp = firetable.discoverPlay;
    const was = ftapi.db;
    const reads = [];
    ftapi.db = () => ({ ref: (p) => ({ once: () => { reads.push(p); return Promise.resolve({ val: () => (p.endsWith("1scangone001") ? { t: 1, c: "scanfixed01", k: "a" } : null) }); } }) });
    const box = document.createElement("div");
    box.innerHTML = '<div class="pvbar" data-cid="scangone001" data-type="1"><div class="pv-art" style="background-image:url(x.jpg)"></div></div>' +
      '<div class="pvbar" data-cid="scanfine001" data-type="1"><div class="pv-art" style="background-image:url(y.jpg)"></div></div>';
    try {
      dp.scan(box);
      dp.scan(box);
      await new Promise((ok) => setTimeout(ok, 50));
      return { reads, arts: [...box.querySelectorAll(".pv-art")].map((a) => a.style.backgroundImage) };
    } finally { ftapi.db = was; }
  });
  assert.deepEqual(r.reads, ["discover/play/1scangone001", "discover/play/1scanfine001"]);
  assert.match(r.arts[0], /i\.ytimg\.com\/vi\/scanfixed01\/mqdefault\.jpg/);
  assert.match(r.arts[1], /y\.jpg/);
});

test("no page errors while the site loaded and ran these", () => {
  assert.deepEqual(errors, []);
});

// ─── The Turntable theme's Konami code ──────────────────────────────────────

test("Konami code: heard in the chat box too, and its \"b\" and \"a\" don't stay there as text", async () => {
  const r = await run(() => {
    const box = document.createElement("textarea");
    document.body.appendChild(box);
    box.value = "hi";
    box.focus();
    box.setSelectionRange(2, 2);
    let done = 0;
    const heard = ftLazy.konami(() => { done++; });
    const press = (key) => {
      const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      box.addEventListener("keydown", heard, { once: true });
      box.dispatchEvent(e);
      if (!e.defaultPrevented && key.length === 1) { // what the browser would type
        const at = box.selectionStart;
        box.value = box.value.slice(0, at) + key + box.value.slice(at);
        box.setSelectionRange(at + 1, at + 1);
      }
    };
    const code = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
    code.forEach(press);
    const first = { done, value: box.value };
    ["ArrowUp", "b", "a"].forEach(press); // not the code: typed as usual
    const after = { done, value: box.value };
    box.remove();
    return { first, after };
  });
  assert.deepEqual(r.first, { done: 1, value: "hi" });
  assert.deepEqual(r.after, { done: 1, value: "hiba" });
});

// ─── The phone's tab bar (js/discover-tabs.js) ──────────────────────────────
test("the phone's tab bar lights the tab for where you are: Discover, Live, Library (a member's playlists, a visitor's crate)", async () => {
  const r = await run(() => {
    // a member in Live on Chat, unless said otherwise; a visitor's Live is the stage over the welcome
    const at = (s) => firetable.discoverTabs.lit(Object.assign({ mode: "live", member: true, crate: false, view: "playlists", section: "chat", welcome: false }, s));
    const visitor = (s) => at(Object.assign({ member: false, welcome: true }, s));
    return {
      discover: at({ mode: "discover" }),
      visitorCrate: visitor({ mode: "discover", crate: true }),
      visitorDiscover: visitor({ mode: "discover" }),
      memberSheet: at({ mode: "discover", crate: true }),
      chat: at({}),
      people: at({ section: "people" }),
      library: at({ section: "view" }),
      recent: at({ section: "view", view: "history" }),
      cards: at({ section: "view", view: "cards" }),
      visitorLive: visitor({}),
      visitorWelcome: visitor({ section: "view" }),
      liveCrate: visitor({ crate: true })
    };
  });
  assert.deepEqual(r, {
    discover: "discover", visitorCrate: "library", visitorDiscover: "discover", memberSheet: "discover",
    chat: "live", people: "live", library: "library", recent: "live", cards: "live",
    visitorLive: "live", visitorWelcome: "live", liveCrate: "live"
  });
});

// ─── The player bar's click zones (js/bar-tap.js) ───────────────────────────
test("the player bar opens the full-screen player only clear of its controls: a button keeps its column, the progress line a band", async () => {
  const r = await run(() => {
    const T = firetable.barTap, k = T.KEEP;
    const bar = { left: 0, right: 1000, top: 800, bottom: 872 };
    const play = { left: 480, right: 520, top: 816, bottom: 856 };       // a button
    const volume = { left: 800, right: 896, top: 834, bottom: 838 };     // a short slider
    const line = { left: 0, right: 1000, top: 793, bottom: 808 };        // the progress line, along the top edge
    const clear = (x, y, boxes) => T.clear(x, y, bar, boxes || [play, volume, line], k);
    return {
      keep: k,
      empty: clear(300, 840),
      beside: [clear(480 - k, 840), clear(480 - k - 1, 840), clear(520 + k, 840), clear(520 + k + 1, 840)],
      column: [clear(500, 810 + k), clear(500, 870), clear(470, 870)],
      slider: [clear(850, 820), clear(850, 860), clear(800 - k - 1, 836)],
      line: [clear(300, 808 + k), clear(300, 808 + k + 1)],
      none: clear(500, 840, [])
    };
  });
  assert.ok(r.keep >= 8, "a margin wide enough to matter (" + r.keep + "px)");
  assert.equal(r.empty, true, "the bar's empty space opens it");
  assert.deepEqual(r.beside, [false, true, false, true], "a button keeps the margin either side, and no more");
  assert.deepEqual(r.column, [false, false, false], "above and below a button, to the bar's edges, is the button's");
  assert.deepEqual(r.slider, [false, false, true], "a short slider keeps its column as a button does");
  assert.deepEqual(r.line, [false, true], "the progress line keeps a band, not the whole bar");
  assert.equal(r.none, true);
});

// ─── Without jQuery: the parts taken off it (CLAUDE.md, "jQuery") ───────────

test("a list of songs: a CSV export by its columns, else one song per line (js/import-songs.js)", async () => {
  const r = await run(() => {
    const L = firetable.songList;
    return {
      same: firetable.importer.readSongs === L.readSongs,
      csv: L.readSongs("Artist,Title,Duration\nMen I Trust,Show Me How,3:35\nPoolside,\"Harvest Moon, Pt. 2\",\n"),
      lines: L.readSongs("1. Khruangbin - Maria También (4:05)\n# a note\n\nJust A Title"),
      notCsv: L.parseCsv("Khruangbin - Maria\nMen I Trust - Show Me How")
    };
  });
  assert.equal(r.same, true, "the importer reads lists with it");
  assert.deepEqual(r.csv, [{ a: "Men I Trust", t: "Show Me How", d: 215 }, { a: "Poolside", t: "Harvest Moon, Pt. 2" }]);
  assert.deepEqual(r.lines, [{ a: "Khruangbin", t: "Maria También", d: 245 }, { a: "", t: "Just A Title" }]);
  assert.equal(r.notCsv, null);
});

test("a link dropped on Your playlists: a playlist or a Spotify album opens Import for the list on screen, a Spotify song goes straight in (js/import-drop.js)", async () => {
  const r = await run(async () => {
    const I = firetable.importer, A = firetable.actions, U = firetable.ui;
    const P = "6rqhFgbbKwnb9MLmUQDhG6";
    const saved = { showSpotify: I.showSpotify, show: I.show, peek: I.peek, shownList: U.shownList, toast: U.toast, yt: A.queueYoutubeWithFallback, sc: A.resolveSCLink,
      queueTrack: A.queueTrack, uid: ftapi.uid, db: ftapi.db };
    const seen = [];
    const box = document.getElementById("importPromptBox");
    const spotifyWas = I.spotifyOn;
    I.showSpotify = (id, kind) => seen.push("spotify:" + id + (kind ? "/" + kind : ""));
    I.show = (meta) => seen.push("show:" + meta.name);
    I.peek = (p) => Promise.resolve(p.id === "PLgone00000" ? null : p.url && /on\.soundcloud/.test(p.url) ? null : { type: p.type, id: p.id || "1", name: p.id ? "YT list" : "SC set" });
    U.shownList = () => "L7";
    U.toast = (msg, kind) => { if (kind) seen.push(kind + ":" + msg.split(":")[0]); };
    A.queueTrack = (cid, name, type, bottom, extra) => seen.push("added:" + [cid, name, type, extra.img].join(","));
    // the room's bot, for a dropped song: its job, then its answer
    const jobs = [];
    ftapi.uid = "u1";
    ftapi.db = () => ({ ref: (path) => ({ push: () => {
      const job = { path, val: null, fn: null, removed: false };
      jobs.push(job);
      return { key: "j" + jobs.length, set: (v) => { job.val = v; return Promise.resolve(); }, on: (e, fn) => { job.fn = fn; return fn; }, off: () => { job.fn = null; },
        remove: () => { job.removed = true; return Promise.resolve(); } };
    } }) });
    const answer = (job, val) => job.fn && job.fn({ val: () => val });
    A.queueYoutubeWithFallback = (id) => seen.push("song:" + id);
    A.resolveSCLink = (url) => { seen.push("sc-song:" + url); };
    const settle = () => new Promise((res) => setTimeout(res, 50));
    const out = {};
    try {
      out.grabbed = U.LinkGrabber.extractFromRawText(["spotify:playlist:" + P, "<a href=\"https://open.spotify.com/playlist/" + P + "?si=x\">x</a>"]).join(" ");
      // the bot can't read Spotify: says so, opens nothing
      I.spotifyOn = false;
      A.queueFromLink("https://open.spotify.com/playlist/" + P + "?si=x");
      await settle();
      out.noBot = seen.splice(0).join("|") + "|" + box.open;
      // it can: one drop carrying both its address and URI opens it once, aimed at the list on screen
      I.spotifyOn = true;
      A.queueFromLink("https://open.spotify.com/playlist/" + P + "?si=y");
      A.queueFromLink("spotify:playlist:" + P);
      await settle();
      out.spotify = seen.splice(0).join("|") + "|" + box.open + "|" + document.querySelector('input[name="im-dest"]:checked').value + "|" + I.destNext;
      box.close();
      I.destNext = null;
      A.queueFromLink("https://open.spotify.com/album/" + P);
      await settle();
      out.album = seen.splice(0).join("|") + "|" + box.open;
      box.close();
      A.queueFromLink("https://open.spotify.com/artist/" + P);
      await settle();
      out.artist = seen.splice(0).join("|");
      // a song dragged from Spotify: its link, its URI, and its album's, artist's and playlist's links in the
      // same drop add the song once and open nothing
      U.LinkGrabber.queueLinks(U.LinkGrabber.extractFromRawText([
        "https://open.spotify.com/track/2222222222222222222222",
        "<a href=\"https://open.spotify.com/track/2222222222222222222222\">Song</a> <a href=\"https://open.spotify.com/artist/3333333333333333333333\">Artist</a> " +
          "<a href=\"https://open.spotify.com/album/4444444444444444444444\">Album</a>",
        "spotify:track:2222222222222222222222", "spotify:playlist:" + P]));
      await settle();
      out.dragged = jobs.length + "|" + (jobs[0] && jobs[0].val.spotify + "," + jobs[0].val.spotifyKind) + "|" + box.open + "|" + seen.splice(0).join("|");
      jobs.splice(0);
      // a YouTube song carried twice in one drop goes in once
      U.LinkGrabber.queueLinks(["https://www.youtube.com/watch?v=abcdefghijk", "https://youtu.be/abcdefghijk", "https://www.youtube.com/watch?v=abcdefghijk&list=PLdrop00001"]);
      await settle();
      out.ytOnce = seen.splice(0).join("|");
      // a Spotify song: the bot reads it and finds it, and its best match goes in
      A.queueFromLink("https://open.spotify.com/intl-fr/track/4uLU6hMCjMI75M1A2tKUQC?si=z");
      A.queueFromLink("spotify:track:4uLU6hMCjMI75M1A2tKUQC");
      await settle();
      out.asked = jobs.length + "|" + jobs[0].path + "|" + [jobs[0].val.spotify, jobs[0].val.spotifyKind, jobs[0].val.format, jobs[0].val.status].join(",");
      answer(jobs[0], { status: "working" });
      answer(jobs[0], { status: "done", items: [{ a: "Rick Astley", t: "Never Gonna Give You Up" }],
        results: [{ s: "song", picks: [{ type: 1, cid: "dQw4w9WgXcQ", artist: "Rick Astley", title: "Never Gonna Give You Up", img: "i.jpg" }, { type: 1, cid: "other000000" }] }] });
      out.song = seen.splice(0).join("|") + "|" + jobs[0].removed;
      A.queueFromLink("spotify:track:0000000000000000000000");
      await settle();
      answer(jobs[1], { status: "done", items: [{ a: "Nobody", t: "Knows This" }], results: [{ s: "none", picks: [] }] });
      A.queueFromLink("spotify:track:1111111111111111111111");
      await settle();
      answer(jobs[2], { status: "failed", note: "Spotify won't share that song: it's gone." });
      out.notFound = seen.splice(0).join("|") + "|" + jobs[1].removed + "|" + jobs[2].removed;
      // YouTube and SoundCloud playlists, as Import shows them; a song still goes straight in
      A.queueFromLink("https://www.youtube.com/playlist?list=PLdrop00001");
      await settle();
      box.close();
      A.queueFromLink("https://soundcloud.com/someone/sets/night-drive");
      await settle();
      box.close();
      A.queueFromLink("https://www.youtube.com/playlist?list=PLgone00000");
      A.queueFromLink("https://www.youtube.com/watch?v=abcdefghijk&list=PLdrop00001");
      A.queueFromLink("https://on.soundcloud.com/abc123");
      await settle();
      out.others = seen.splice(0).sort().join("|") + "|" + box.open;
    } finally {
      Object.assign(I, { showSpotify: saved.showSpotify, show: saved.show, peek: saved.peek });
      Object.assign(U, { shownList: saved.shownList, toast: saved.toast });
      Object.assign(A, { queueYoutubeWithFallback: saved.yt, resolveSCLink: saved.sc, queueTrack: saved.queueTrack });
      ftapi.uid = saved.uid;
      ftapi.db = saved.db;
      I.spotifyOn = spotifyWas;
      I.destNext = null;
      if (box.open) box.close();
    }
    return out;
  });
  assert.equal(r.grabbed, "spotify:playlist:6rqhFgbbKwnb9MLmUQDhG6 https://open.spotify.com/playlist/6rqhFgbbKwnb9MLmUQDhG6?si=x", "a Spotify drag's links are picked up, its spotify: URI too");
  assert.equal(r.noBot, "error:Spotify can't be read right now|false", "without the bot, a Spotify link says it can't be read now");
  assert.equal(r.spotify, "spotify:6rqhFgbbKwnb9MLmUQDhG6|true|have|L7", "a Spotify playlist opens Import once, into the list on screen");
  assert.equal(r.album, "spotify:6rqhFgbbKwnb9MLmUQDhG6/album|true", "a Spotify album opens Import too");
  assert.equal(r.artist, "error:That's a Spotify artist or podcast. Drop a Spotify song, album or playlist.", "an artist's link says what can be dropped");
  assert.equal(r.dragged, "1|2222222222222222222222,track|false|", "a song dragged from Spotify (with its album, artist and playlist links) asks for the song once and opens nothing");
  assert.equal(r.ytOnce, "song:abcdefghijk", "a YouTube song carried several ways in one drop goes in once");
  assert.equal(r.asked, "1|importJobs/u1|4uLU6hMCjMI75M1A2tKUQC,track,ytm,new", "a Spotify song (dropped as its link and its URI) asks the bot once");
  assert.equal(r.song, "added:dQw4w9WgXcQ,Rick Astley - Never Gonna Give You Up,1,i.jpg|true", "its best match goes into the list, and the job is cleared");
  assert.equal(r.notFound, "error:Couldn\u2019t find \u201cNobody - Knows This\u201d to play here.|error:Spotify won't share that song|true|true".replace("Couldn\u2019t", "Couldn't"),
    "a song nobody has, or one Spotify won't share, says so");
  assert.equal(r.others, "error:That playlist isn't public, or it's gone.|sc-song:https://on.soundcloud.com/abc123|show:SC set|show:YT list|song:abcdefghijk|false",
    "YouTube and SoundCloud playlists open Import; a gone one says so; a song (with a list, or a short link) goes straight in");
});

test("fillPlaylistSelect: the lead options, then your lists in order with their counts, keeping what was chosen", async () => {
  const r = await run(() => {
    const sel = document.createElement("select");
    sel.innerHTML = '<option value="b">old</option><option value="gone">gone</option>';
    sel.value = "b";
    const counts = Object.assign({}, firetable.listCounts);
    firetable.listCounts = { b: { n: 3, broken: 1 } };
    const lists = { a: { name: "Alpha" }, b: { name: "Beta &amp; Co" } };
    firetable.ui.fillPlaylistSelect(sel, lists, [{ value: "-1", text: "Where to?" }], "pdopt");
    const kept = sel.value;
    const opts = [...sel.options].map((o) => [o.value, o.textContent, o.getAttribute("data-name"), o.id]);
    sel.value = "gone-for-good";
    firetable.ui.fillPlaylistSelect(sel, lists);
    const fresh = sel.selectedIndex;
    firetable.ui.fillPlaylistSelect(null, lists); // no picker on the page: nothing happens
    firetable.listCounts = counts;
    return { kept, opts, fresh };
  });
  assert.equal(r.kept, "b", "the choice stays when its list is still there");
  assert.deepEqual(r.opts[0], ["-1", "Where to?", null, ""]);
  assert.deepEqual(r.opts.slice(1).map((o) => o[0]).sort(), ["0", "a", "b"], "every list, the built-in one too");
  const beta = r.opts.find((o) => o[0] === "b");
  assert.deepEqual(beta, ["b", "Beta & Co · 3 songs, 1 broken", "Beta & Co", "pdoptb"], "its name decoded, its count, its id");
  assert.equal(r.opts.find((o) => o[0] === "0")[3], "", "the built-in list gets no id");
  assert.equal(r.fresh, 0, "nothing chosen that's still there: the first");
});

test("the @-mention picker: names as you type, the first selected, Up and Down round the ends, taking one into the box", async () => {
  const r = await run(() => {
    // the room's own are in the app shell, put away for a visitor: stand-ins
    const scratch = document.createElement("div");
    scratch.innerHTML = '<textarea id="newchat"></textarea><div id="atPicker" role="listbox"></div>';
    document.body.appendChild(scratch);
    const picker = scratch.querySelector("#atPicker"), box = scratch.querySelector("#newchat");
    const names = () => [...picker.querySelectorAll(".butt")].map((b) => b.textContent + (b.getAttribute("aria-selected") === "true" ? "*" : ""));
    const users = ftapi.users;
    ftapi.users = { u1: { username: "matt" }, u2: { username: "Mara <b>" }, u3: { username: "zed" } };
    firetable.utilities.initAtLand();
    firetable.utilities.drawAtPicker();
    const all = names();
    firetable.atString = "ma";
    firetable.utilities.updateAtLand();
    const ma = names();
    const html = picker.innerHTML;
    const btns = firetable.atPicker.buttons();
    firetable.atPicker.step(btns[0], -1);
    const up = names();
    firetable.atPicker.step(firetable.atPicker.buttons()[1], 1);
    const down = names();
    firetable.atString = "q";
    firetable.utilities.updateAtLand();
    const none = picker.textContent;
    box.value = "hi @ma";
    firetable.atString = "ma";
    firetable.utilities.chooseAt("matt");
    const took = { value: box.value, open: firetable.atLand, left: picker.children.length, shown: picker.classList.contains("show") };
    ftapi.users = users;
    scratch.remove();
    return { all, ma, html, up, down, none, took };
  });
  assert.deepEqual(r.all, ["@Mara <b>*", "@everyone", "@matt", "@zed"], "every name and everyone, sorted as before (capitals first)");
  assert.deepEqual(r.ma, ["@Mara <b>*", "@matt"], "narrowed, whatever the case");
  assert.ok(r.html.includes("@Mara &lt;b&gt;"), "names are escaped");
  assert.deepEqual(r.up, ["@Mara <b>", "@matt*"], "Up from the first goes round to the last");
  assert.deepEqual(r.down, ["@Mara <b>*", "@matt"], "Down from the last goes round to the first");
  assert.equal(r.none, "No users match");
  assert.deepEqual(r.took, { value: "hi @matt ", open: false, left: 0, shown: false });
});

test("the add-to-playlist picker: opens by its button (marked) or Grab, the same button closes it, a click outside does too", async () => {
  const r = await run(async () => {
    const P = firetable.stealPicker, names = ftapi.lookup.listNames;
    ftapi.lookup.listNames = (cb) => Promise.resolve().then(() => cb({ x1: { name: "Mix" } }));
    const tick = () => new Promise((res) => setTimeout(res, 0));
    const btn = document.createElement("button");
    btn.className = "histeal";
    document.body.appendChild(btn);
    const out = {};
    P.open(btn, { cid: "c1", type: 1, title: "A - B" });
    await tick();
    const sel = document.getElementById("stealpicker");
    out.opened = { open: P.isOpen(), marked: btn.classList.contains("on"), source: firetable.stealSourceBtn === btn, target: firetable.stealTarget.cid, first: sel.options[0].textContent, value: sel.value, lists: sel.options.length };
    P.open(btn, { cid: "c1", type: 1 });
    out.again = { open: P.isOpen(), marked: btn.classList.contains("on"), source: firetable.stealSourceBtn };
    P.openGrab();
    await tick();
    out.grab = { open: P.isOpen(), at: P.pointsAt("grab"), marked: document.getElementById("grab").classList.contains("on") };
    P.openGrab(true); // the ▾: stays open
    out.keep = P.isOpen();
    btn.click(); // a row's own button doesn't count as outside
    out.ownButton = P.isOpen();
    document.body.click();
    out.outside = { open: P.isOpen(), marked: document.getElementById("grab").classList.contains("on"), target: firetable.stealTarget };
    ftapi.lookup.listNames = names;
    btn.remove();
    return out;
  });
  assert.deepEqual(r.opened, { open: true, marked: true, source: true, target: "c1", first: "Where to?", value: "-1", lists: 3 });
  assert.deepEqual(r.again, { open: false, marked: false, source: null });
  assert.deepEqual(r.grab, { open: true, at: true, marked: true });
  assert.equal(r.keep, true);
  assert.equal(r.ownButton, true);
  assert.deepEqual(r.outside, { open: false, marked: false, target: null });
});

test("push settings: the toggles, the hint and this account's devices, newest first, each with its own Stop", async () => {
  const r = await run(() => {
    const p = firetable.push;
    const keep = {}, stub = { canWork: () => true, enabled: () => true, wantsEveryone: () => false, thisDevice: () => "d1", isApp: () => true, isPhone: () => true };
    Object.keys(stub).forEach((k) => { keep[k] = p[k]; p[k] = stub[k]; });
    const was = { key: p.key, devices: p.devices, busy: p.busy };
    p.key = "k"; p.busy = false;
    p.devices = { d1: { device: "Pixel", seen: 1 }, d2: { device: "Mac <i>", seen: 5 } };
    p.render();
    const $ = (id) => document.getElementById(id);
    const list = [...$("pushDevices").querySelectorAll("li")].map((li) => [li.querySelector(".pushDeviceName").textContent, li.querySelector(".pushDeviceRemove").getAttribute("data-id"), li.querySelector(".pushDeviceRemove").getAttribute("aria-label")]);
    const on = { toggle: $("pushMentionsToggle").checked, every: $("pushEveryoneToggle").disabled, line: $("pushEveryoneLine").classList.contains("is-disabled"), hint: $("pushHint").textContent, test: $("pushTest").hidden, listHidden: $("pushDevices").hidden };
    p.devices = {};
    p.key = "";
    p.render();
    const off = { toggle: $("pushMentionsToggle").checked, disabled: $("pushMentionsToggle").disabled, line: $("pushEveryoneLine").classList.contains("is-disabled"), hint: $("pushHint").textContent, hintHidden: $("pushHint").hidden, listHidden: $("pushDevices").hidden, items: $("pushDevices").children.length };
    Object.assign(p, keep, was);
    p.render();
    return { list, on, off };
  });
  assert.deepEqual(r.list, [["Mac <i>", "d2", "Stop push notifications on this device"], ["Pixel (this device)", "d1", "Stop push notifications on this device"]]);
  assert.deepEqual(r.on, { toggle: true, every: false, line: false, hint: "You'll get a notification when someone @mentions you while you're away from the room.", test: false, listHidden: false });
  assert.deepEqual(r.off, { toggle: false, disabled: true, line: true, hint: "Push notifications aren't set up on the room's bot yet.", hintHidden: false, listHidden: true, items: 0 });
});

test("the mute button shows its state: pressed, named, its glyph and tooltip", async () => {
  const r = await run(() => {
    const was = localStorage.getItem(STORAGE.mute);
    const read = () => {
      const b = document.getElementById("volstatus");
      return [b.classList.contains("on"), b.getAttribute("aria-pressed"), b.getAttribute("aria-label"), b.querySelector("i").textContent.codePointAt(0).toString(16), document.getElementById("tip-volstatus").textContent];
    };
    localStorage.setItem(STORAGE.mute, "true");
    firetable.ui.renderMuteButton();
    const muted = read();
    localStorage.setItem(STORAGE.mute, "false");
    firetable.ui.renderMuteButton();
    const on = read();
    if (was == null) localStorage.removeItem(STORAGE.mute); else localStorage.setItem(STORAGE.mute, was);
    firetable.ui.renderMuteButton();
    return { muted, on };
  });
  assert.deepEqual(r.muted, [true, "true", "Unmute", "e04e", "Unmute"]);
  assert.deepEqual(r.on, [false, "false", "Mute", "e050", "Mute"]);
});

test("SoundCloud through the site's proxy: search and links; a missing proxy falls back to the legacy one for links", async () => {
  const asked = [];
  await page.route("**/api/soundcloud.php*", (route) => {
    const q = new URL(route.request().url()).searchParams;
    asked.push(q.get("action"));
    if (q.get("action") === "search") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ collection: [{ id: 1, title: "A" }] }) });
    if (q.get("action") === "resolve") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ item: { id: 2, kind: "track" } }) });
    return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "Slow down" }) });
  });
  const up = await run(async () => {
    firetable.scProxyDown = false;
    const found = await firetable.actions.scSearch("tracks", "x");
    let called = null;
    const item = await firetable.actions.resolveSCLink("https://soundcloud.com/a/b", (i) => { called = i.id; });
    const busy = await firetable.actions.scPlaylist(7).then(() => "resolved", (e) => e);
    return { found: found.map((t) => t.id), item: item.id, called, busy, down: firetable.scProxyDown };
  });
  await page.unroute("**/api/soundcloud.php*");
  assert.deepEqual(up, { found: [1], item: 2, called: 2, busy: { status: 429, message: "Slow down", unavailable: false }, down: false });
  assert.deepEqual(asked, ["search", "resolve", "playlist"]);

  await page.route("**/api/soundcloud.php*", (route) => route.fulfill({ status: 404, contentType: "text/html", body: "<p>no</p>" }));
  await page.route("https://thompsn.com/resolvesc/**", (route) => route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
    body: JSON.stringify({ response: { id: 3, kind: "track", path: route.request().url().split("?q=")[1] } }) }));
  const down = await run(async () => {
    firetable.scProxyDown = false;
    const search = await firetable.actions.scSearch("tracks", "x").then(() => "found", (e) => e);
    const wasDown = firetable.scProxyDown;
    const item = await firetable.actions.resolveSCLink("https://soundcloud.com/some%20one/a-song/");
    const short = await firetable.actions.resolveSCLink("https://on.soundcloud.com/abc").then(() => "found", (e) => e.status);
    firetable.scProxyDown = false;
    return { search, wasDown, item, short };
  });
  await page.unroute("**/api/soundcloud.php*");
  await page.unroute("https://thompsn.com/resolvesc/**");
  assert.equal(down.wasDown, true, "a 404 marks the proxy down for this visit");
  assert.equal(down.search.unavailable, true);
  assert.match(down.search.message, /keyword search isn't available/);
  assert.deepEqual(down.item, { id: 3, kind: "track", path: "some%20one/a-song" }, "the legacy resolver gets the path, slashes intact");
  assert.equal(down.short, 400, "a short on.soundcloud.com link can't go to the legacy resolver");
});

test("the broken-track check: flags what can't play, clears automatic flags that play again, keeps manual ones, counts what it couldn't check", async () => {
  await page.route("**/api/soundcloud.php*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ collection: [
    { id: 11, access: "playable" }, { id: 13, access: "playable" }, { id: 14, access: "blocked" }, { id: 15, access: "preview" }] }) }));
  await page.route("https://www.googleapis.com/youtube/v3/videos**", (route) => route.fulfill({ status: 200, contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" },
    body: JSON.stringify({ items: [{ id: "yOK", status: { embeddable: true, privacyStatus: "public" } }, { id: "yPriv", status: { privacyStatus: "private" } }] }) }));
  const r = await run(async () => {
    const tracks = {
      k1: { type: 1, cid: "yOK" }, k2: { type: 1, cid: "yPriv" }, k3: { type: 1, cid: "yGone", flagged: { date: 1, code: 9 } },
      k11: { type: 2, cid: 11 }, k12: { type: 2, cid: 12 }, k13: { type: 2, cid: 13, flagged: { date: 1, code: 5 }, swap: { cid: "s" } },
      k14: { type: 2, cid: 14, flagged: { date: 1, code: 8 } }, k15: { type: 2, cid: 15 }
    };
    const saved = [];
    const ref = { once: () => Promise.resolve({ val: () => tracks }), update: (u) => { saved.push(u); return Promise.resolve(); } };
    const keep = { listRef: ftapi.lookup.listRef, key: ftconfigs.youtubeKey, now: ftapi.now };
    ftapi.lookup.listRef = () => ref;
    ftapi.now = () => 42;
    const progress = [];
    const noKey = await firetable.actions.checkBrokenTracks("t1", { onProgress: (d, t) => progress.push(d + "/" + t) });
    ftconfigs.youtubeKey = "test-key";
    firetable.brokenCheck.running = true;
    const busy = await firetable.actions.checkBrokenTracks("t1").then(() => "ran", (e) => e.message);
    firetable.brokenCheck.running = false;
    saved.length = 0;
    const withKey = await firetable.actions.checkBrokenTracks("t1");
    Object.assign(ftapi.lookup, { listRef: keep.listRef });
    ftapi.now = keep.now;
    ftconfigs.youtubeKey = keep.key;
    try { Object.keys(localStorage).filter((k) => k.indexOf(STORAGE.brokenCheck) === 0).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* none */ }
    return { noKey, progress, busy, withKey, saved, running: firetable.brokenCheck.running, summary: firetable.utilities.brokenSummary(withKey) };
  });
  await page.unroute("**/api/soundcloud.php*");
  await page.unroute("https://www.googleapis.com/youtube/v3/videos**");
  assert.equal(r.noKey.error, "YouTube checks need an API key.");
  assert.equal(r.noKey.skipped, 3, "the YouTube songs are counted as not checked");
  assert.equal(r.progress[r.progress.length - 1], "8/8", "progress reaches every song");
  assert.equal(r.busy, "A check is already running.");
  assert.deepEqual({ checked: r.withKey.checked, broken: r.withKey.broken, newlyBroken: r.withKey.newlyBroken, fixed: r.withKey.fixed, skipped: r.withKey.skipped },
    { checked: 8, broken: 5, newlyBroken: 3, fixed: 1, skipped: 0 }, "k3 and k14 were flagged already");
  assert.deepEqual(r.saved, [{
    "k2/flagged": { date: 42, code: 2 }, "k12/flagged": { date: 42, code: 5 }, "k15/flagged": { date: 42, code: 5 },
    "k13/flagged": null, "k13/swap": null
  }], "a manual flag (k3's 9, k14's 8) is never touched; the gone video (k3) has one already");
  assert.equal(r.running, false);
  assert.match(r.summary, /^5 tracks can't play and are flagged ⚠ 1 old flag cleared\.$/);
});

test("the card case: filters by text and DJ, sorts by number, DJ or temp (hotter first), each card's details on its spot", async () => {
  const r = await run(async () => {
    await ftLazy.own("cardcase-js", "js/card-case.js"); // loaded the first time the case opens
    // the case is in the app shell, put away for a visitor: a stand-in
    const main = document.createElement("div");
    main.id = "cardsMain";
    document.body.appendChild(main);
    const data = {
      ka: { djname: "Zed", title: "Alpha", artist: "Band", cardnum: 2, temp: 120, num: 5 },
      kb: { djname: "Amy", title: "Beta", artist: "Other", cardnum: 9, temp: 300, num: 1 },
      kc: { djname: "Amy", title: "Gamma", artist: "Band", cardnum: "?", temp: 110, num: 3 }
    };
    main.insertAdjacentHTML("beforeend", firetable.actions.renderCardStats(data));
    Object.keys(data).forEach((k) => main.appendChild(caseCardSpot(k, data[k])));
    const order = () => [...main.querySelectorAll(".caseCardSpot")].filter((s) => s.style.display !== "none").map((s) => s.dataset.cardkey).join(",");
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
    const out = { details: Object.assign({}, main.querySelector("#caseCardSpotkc").dataset) };
    firetable.actions.applyCardFilters();
    out.byNumber = order();
    set("cardSortBy", "temp");
    out.byTemp = order();
    set("cardSortBy", "djname");
    out.byDj = order();
    set("cardFilterText", "band");
    out.band = order();
    set("cardFilterDj", "Amy");
    out.bandAmy = order();
    out.djs = [...document.querySelectorAll("#cardFilterDj option")].map((o) => o.value).join(",");
    main.remove();
    return out;
  });
  assert.deepEqual(r.details, { cardkey: "kc", djname: "Amy", title: "Gamma", artist: "Band", cardnum: "Infinity", temp: "110", num: "3", search: "amy gamma band ? 3 110" });
  assert.equal(r.byNumber, "kc,kb,ka", "no number counts as the highest");
  assert.equal(r.byTemp, "kb,ka,kc");
  assert.equal(r.byDj, "kc,kb,ka", "by DJ, then the newest key first");
  assert.equal(r.band, "kc,ka");
  assert.equal(r.bandAmy, "kc");
  assert.equal(r.djs, ",Amy,Zed");
});

test("Recent: plays by day and hour (a marker where the hour changes), older ones below, and the filter keeps the timeline's shape", async () => {
  const r = await run(() => {
    // the list is in the app shell, put away for a visitor: a stand-in
    const list = document.createElement("div");
    list.id = "thehistory";
    document.body.appendChild(list);
    const at = (h, m) => new Date(2026, 10, 30, h, m).getTime();
    const play = (id, h, m, artist, title, dj) => ({ histID: id, cid: "c" + id, type: 1, artist, title, dj, djid: "u" + id, when: at(h, m), img: "img/x.png", url: "https://youtu.be/c" + id });
    firetable.recent.render(play("a", 9, 5, "Khruangbin", "María", "amy"));
    firetable.recent.render(play("b", 9, 40, "Poolside", "Harvest Moon", "zed"));
    firetable.recent.render(play("c", 10, 2, "Men I Trust", "Show Me How", "amy"));
    firetable.recent.render(play("z", 8, 15, "Old", "Song", "kit"), true); // an older page
    const shape = () => [...list.querySelectorAll(".hist-entry, .hist-hour-marker")].map((el) => el.classList.contains("hist-hour-marker") ? "|" : el.querySelector(".pvbar").getAttribute("data-histid")).join("");
    const out = { groups: list.querySelectorAll(".hist-day-group").length, shape: shape() };
    const row = list.querySelector('.pvbar[data-histid="b"]');
    out.row = [row.id, row.getAttribute("data-tag"), row.querySelector(".hist-track-title").textContent, row.querySelector(".hist-track-artist").textContent,
      row.querySelector(".tracklink-btn").getAttribute("aria-label"), row.closest(".hist-entry").querySelector(".pv-dj-avatar").getAttribute("aria-label")].join("|");
    const filter = document.createElement("input");
    filter.id = "histFilter";
    document.body.appendChild(filter);
    filter.value = "amy";
    firetable.recent.filter();
    out.amy = [...list.querySelectorAll(".hist-entry:not(.ft-filtered) .pvbar")].map((p) => p.getAttribute("data-histid")).join();
    filter.value = "nobody";
    firetable.recent.filter();
    out.none = list.classList.contains("overFiltered") + "|" + list.querySelectorAll(".hist-hour-marker").length;
    filter.value = "";
    firetable.recent.filter();
    out.back = list.querySelectorAll(".hist-entry.ft-filtered").length;
    list.remove();
    filter.remove();
    return out;
  });
  assert.equal(r.groups, 1);
  assert.equal(r.shape, "c|ba|z", "newest first; a marker between 10 and 9, and between 9 and the older 8");
  assert.equal(r.row, "pvbarytcidcb|Poolside - Harvest Moon|Harvest Moon|Poolside|Open on YouTube|zed");
  assert.equal(r.amy, "c,a", "by the DJ's name too");
  assert.equal(r.none, "true|2", "no match says so; the markers stay");
  assert.equal(r.back, 0);
});

test("the decks: the playing DJ in the spotlight (kept there when seats move), the next three in rotation, empty seats to Hop on", async () => {
  const r = await run(() => {
    const D = firetable.deck;
    const keep = { shown: firetable.displayedDjId, timer: firetable._djActiveTimer, song: firetable.song, uid: ftapi.uid };
    const all = D.djs({ a: { id: "u1", name: "One", plays: 2 }, b: { id: "u2", name: "Two" }, c: { id: "u3", name: "Three" } });
    firetable._djActiveTimer = undefined;
    firetable.song = { djid: "u3" };
    const out = { songDj: D.activeSeat(all, 0, false) };
    firetable.displayedDjId = "u2";
    out.anchored = D.activeSeat(all, 0, true);
    firetable.song = null;
    out.clamped = D.activeSeat(all, 7, false);
    out.noSeat = [null, "1", 1.5, true].map((i) => D.activeSeat(all, i, false)).join();
    const box = document.createElement("div");
    box.innerHTML = D.ondeckHtml([all[1], all[2]], true);
    out.ondeck = [...box.querySelectorAll(".ondeck-slot")].map((s) => s.classList.contains("empty") ? "empty" + (s.disabled ? "(off)" : "") : s.getAttribute("data-djid")).join();
    ftapi.uid = "u1";
    const spot = document.createElement("div");
    spot.innerHTML = D.spotHtml(Object.assign({}, all[0], { name: "One <b>" }));
    out.spot = [spot.querySelector(".djname").textContent, spot.querySelector(".deckRemoveBtn").title, !!spot.querySelector(".deckDepartureBtn"), spot.querySelector(".playcount").getAttribute("data-plays")].join("|");
    Object.assign(firetable, { displayedDjId: keep.shown, _djActiveTimer: keep.timer, song: keep.song });
    ftapi.uid = keep.uid;
    return out;
  });
  assert.equal(r.songDj, 2, "the DJ whose song is playing, wherever the seat number points");
  assert.equal(r.anchored, 1, "the DJ already shown stays in the spotlight when seats move");
  assert.equal(r.clamped, 0);
  assert.equal(r.noSeat, "0,0,0,0", "playdex null between turns (or not a seat number): the first seat, never all[null]");
  assert.equal(r.ondeck, "u2,u3,empty(off)", "an empty seat you can't take while you're on the decks");
  assert.equal(r.spot, "One <b>|Step down|true|2", "your own seat: Step down and your bus, the name as text");
});

test("the sign-in forms: tabs and arrow keys, show password, notes as you type, and Create account's checks before anything is sent", async () => {
  const r = await run(async () => {
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const $ = (id) => document.getElementById(id);
    const out = {};
    firetable.ui.loginEventsInit(); // bound again: still one listener each (below)
    firetable.ui.openAuth("create");
    out.create = [$("createscreen").hidden, $("logscreen").hidden, $("signuplink").getAttribute("aria-selected"), $("joinTitle").textContent.startsWith("Join ")].join("|");
    // the arrow key moves to Log in, and Forgot your password? to the reset form, with the email carried over
    $("signuplink").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    out.login = [$("logscreen").hidden, $("loginlink").classList.contains("on"), document.activeElement.id, $("authBox").getAttribute("data-auth")].join("|");
    $("loginemail").value = "amy@example.com";
    $("resetpass").click();
    out.reset = [$("resetscreen").hidden, $("theAddress").value, $("joinTitle").textContent].join("|");
    // show password: once per press (bound once, however often the forms are bound)
    firetable.ui.showAuth("create");
    const eye = document.querySelector("#createscreen .showPass");
    eye.click();
    out.shown = [$("newpass").type, eye.getAttribute("aria-pressed"), eye.getAttribute("aria-label")].join("|");
    eye.click();
    out.hidden = $("newpass").type;
    // notes as you type
    const type = (id, v, ev = "input") => { $(id).value = v; $(id).dispatchEvent(new Event(ev, { bubbles: true })); };
    type("newusername", "dj amy!");
    out.nameNote = $("newusernameNote").getAttribute("data-state") + ":" + $("newusernameNote").textContent + ":" + $("newusername").getAttribute("aria-invalid");
    type("newusername", "");
    out.nameHint = String($("newusernameNote").getAttribute("data-state")) + ":" + $("newusernameNote").textContent + ":" + $("newusername").hasAttribute("aria-invalid");
    type("newpass", "abcd");
    out.passNote = $("newpassNote").textContent;
    type("newpass", "abcdef");
    out.passGood = $("newpassNote").getAttribute("data-state");
    type("newemail", "amy@", "focusout");
    out.emailNote = $("newemailNote").getAttribute("data-state");
    // Create account: every field checked, the first that's wrong focused, nothing sent
    let sent = 0;
    const signUp = firetable.actions.signUp;
    firetable.actions.signUp = () => { sent++; };
    type("newemail", "");
    type("newpass", "abc");
    $("createAccountFormShell").requestSubmit();
    out.checks = [$("newemailNote").textContent, $("newusernameNote").textContent, $("newpassNote").textContent, document.activeElement.id].join("|");
    type("newemail", "amy@example.com");
    type("newusername", "amy");
    type("newpass", "abcdef");
    $("agreetoterms").checked = false;
    $("createAccountFormShell").requestSubmit();
    out.terms = $("termsAgreement").getAttribute("data-state") + ":" + /Terms of Service/.test(document.querySelector("#createAccountFormShell .formMessage").textContent);
    $("agreetoterms").checked = true;
    $("createAccountFormShell").requestSubmit();
    out.sent = sent + ":" + $("createAccountBttn").disabled + ":" + $("createAccountBttn").textContent;
    // signed in: the forms stop listening; bound again (signed out), they start fresh
    firetable.ui.loginEventsDestroy();
    eye.click();
    out.unbound = $("newpass").type;
    firetable.ui.loginEventsInit();
    out.fresh = [$("createAccountBttn").disabled, $("createAccountBttn").textContent, document.querySelectorAll("#authBox [aria-invalid]").length, $("newusernameNote").hasAttribute("data-state")].join("|");
    firetable.actions.signUp = signUp;
    ["newemail", "newusername", "newpass", "loginemail", "theAddress"].forEach((id) => { $(id).value = ""; });
    $("agreetoterms").checked = false;
    firetable.ui.closeAuth();
    await wait(0);
    return out;
  });
  assert.equal(r.create, "false|true|true|true");
  assert.equal(r.login, "false|true|loginlink|login");
  assert.equal(r.reset, "false|amy@example.com|Reset your password");
  assert.equal(r.shown, "text|true|Hide password");
  assert.equal(r.hidden, "password");
  assert.equal(r.nameNote, "bad:Only letters, numbers and underscores.:true");
  assert.equal(r.nameHint, "null:The name people see in the room. Letters, numbers and underscores.:false", "an empty box shows the hint again");
  assert.equal(r.passNote, "2 more characters");
  assert.equal(r.passGood, "good");
  assert.equal(r.emailNote, "bad");
  assert.equal(r.checks, "Enter your email.|Choose the name people see in the room.|At least 6 characters.|newemail");
  assert.equal(r.terms, "bad:true");
  assert.equal(r.sent, "1:true:Creating your account…");
  assert.equal(r.unbound, "password", "no listeners once signed in");
  assert.equal(r.fresh, "false|Create account|0|false");
});

test("a visitor's view of the room: who's here (DJs first, the bot last) and \"N people here now\"", async () => {
  const r = await run(() => {
    const keep = { users: ftapi.users, table: firetable.tableData };
    ftapi.users = {
      u1: { username: "zed" }, u2: { username: "Amy <b>" }, bot: { username: "hostbot", hostbot: true }, u3: { username: "kit", mod: true, idle: { isIdle: true } }
    };
    firetable.tableData = { 0: { id: "u1", name: "zed" } };
    firetable.ui.renderRoomPulse();
    const here = document.getElementById("pe-here"), pulse = document.getElementById("roomPulse");
    const out = {
      rows: [...here.querySelectorAll(".pe-row")].map((li) => li.querySelector(".pe-name").textContent + (li.classList.contains("is-dj") ? "*" : "") + (li.classList.contains("is-idle") ? "~" : "") + (li.querySelector(".pe-role") ? "(" + li.querySelector(".pe-role").getAttribute("aria-label") + ")" : "")).join(","),
      count: here.querySelector(".pe-count").textContent,
      faces: [...pulse.querySelectorAll(".pulse-faces .ft-avatar")].map((f) => f.title).join(","),
      text: pulse.querySelector(".pulse-text").textContent
    };
    ftapi.users = {};
    firetable.tableData = {};
    firetable.ui.renderRoomPulse();
    out.empty = pulse.childNodes.length + ":" + here.childNodes.length;
    ftapi.users = keep.users;
    firetable.tableData = keep.table;
    firetable.ui.renderRoomPulse();
    return out;
  });
  assert.equal(r.rows, "zed*,Amy <b>,kit~(Mod),hostbot(Room bot)");
  assert.equal(r.count, "3", "the bot isn't counted");
  assert.equal(r.faces, "zed,Amy <b>,kit");
  assert.match(r.text, /^3 people here now(.*) · DJing: zed$/);
  assert.equal(r.empty, "0:0");
});

test("hover delegation (tooltips.js): once on the way in, not again crossing its children, once on the way out", async () => {
  const r = await run(() => {
    const root = document.createElement("div");
    root.innerHTML = '<p class="a" title="Hi"><b>in</b><i>side</i></p><p class="z">no</p>';
    document.body.appendChild(root);
    const log = [];
    firetable.ui.tooltip.hover(root, ".a", function () { log.push("in:" + this.className); }, ".a", function () { log.push("out:" + this.className); });
    const a = root.querySelector(".a"), b = root.querySelector("b"), i = root.querySelector("i"), z = root.querySelector(".z");
    const move = (type, target, related) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: related }));
    move("mouseover", b, z);   // into .a's child, from outside .a
    move("mouseout", b, i);    // child to child: still inside .a
    move("mouseover", i, b);
    move("mouseout", i, z);    // out of .a
    move("mouseover", z, i);   // not .a
    root.remove();
    return log.join();
  });
  assert.equal(r, "in:a,out:a");
});

test("formMessage: the form's message slot (success or not), else a toast; Settings shows density and the screen button's state", async () => {
  const r = await run(() => {
    const form = document.createElement("form");
    form.id = "fmTest";
    form.innerHTML = '<div class="formMessage"></div>';
    document.body.appendChild(form);
    firetable.ui.formMessage("#fmTest", "Saved.", "success");
    const out = { ok: form.textContent + ":" + form.querySelector(".formMessage").classList.contains("is-success") };
    firetable.ui.formMessage(form, "Nope.");
    out.bad = form.textContent + ":" + form.querySelector(".formMessage").classList.contains("is-success");
    const toast = firetable.ui.toast;
    let toasted = "";
    firetable.ui.toast = (m, t) => { toasted = m + ":" + t; };
    firetable.ui.formMessage("#noSuchForm", "Couldn't save.");
    firetable.ui.formMessage("#noSuchForm", "");
    firetable.ui.toast = toast;
    out.toast = toasted;
    form.remove();
    const was = [...document.body.classList].find((c) => c.startsWith("density-")).slice(8);
    out.density = firetable.ui.applyDensity("roomy") + ":" + document.body.classList.contains("density-cozy") + ":" + (document.getElementById("densityPicker") || { value: "cozy" }).value;
    firetable.ui.applyDensity(was);
    const keepScreen = firetable.screenSyncPos;
    firetable.screenSyncPos = false;
    firetable.ui.updateScreenBtn("off");
    const btn = document.getElementById("screenControl");
    out.screen = btn.getAttribute("aria-label") + ":" + btn.querySelector('[class*="material-symbols-"]').textContent + ":" + btn.classList.contains("on");
    firetable.ui.updateScreenBtn("on");
    out.on = btn.classList.contains("on");
    firetable.screenSyncPos = keepScreen;
    firetable.ui.updateScreenBtn(firetable.screenControl);
    return out;
  });
  assert.equal(r.ok, "Saved.:true");
  assert.equal(r.bad, "Nope.:false");
  assert.equal(r.toast, "Couldn't save.:error", "no slot: a toast, and nothing for an empty message");
  assert.equal(r.density, "cozy:true:cozy", "an unknown density is Cozy");
  assert.equal(r.screen, "Screen: disabled:tv_off:false");
  assert.equal(r.on, true);
});

test("toast (js/toast.js): time to read it and to press its button, an error said at once, held while pointed at or focused, Escape puts it away", async () => {
  const r = await run(async () => {
    const el = document.getElementById("ft-toast"), out = {};
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const ms = () => el.style.getPropertyValue("--toast-ms");
    firetable.ui.toast("Saved.", "success");
    out.plain = ms() + "|" + el.getAttribute("aria-live") + "|" + el.textContent;
    firetable.ui.toast("x".repeat(200), "error");
    out.long = ms() + "|" + el.getAttribute("aria-live");
    firetable.ui.toast("Deleted 2 songs", "success", { action: { label: "Undo", fn() {} } });
    out.undo = ms() + "|" + el.textContent;
    // held while its button has the focus, and on its way again once it hasn't
    firetable.ui.toast("Deleted 1 song", "success", { duration: 300, action: { label: "Undo", fn() {} } });
    await wait(50);
    const btn = el.querySelector(".ft-toast-action");
    btn.focus();
    await wait(600);
    out.held = el.classList.contains("show") + "," + el.classList.contains("is-paused");
    btn.blur();
    await wait(2000);
    out.after = el.classList.contains("show");
    // Escape, from inside it
    firetable.ui.toast("Moved", "notice", { action: { label: "Undo", fn() {} } });
    await wait(50);
    el.querySelector(".ft-toast-action").focus();
    el.querySelector(".ft-toast-action").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    out.escaped = el.classList.contains("show");
    await wait(300);
    return out;
  });
  assert.equal(r.plain, "3500ms|polite|Saved.", "a short notice: 3.5 s, polite, and only its words (the mark is drawn by CSS)");
  assert.equal(r.long, "10000ms|assertive", "a long error: more time, up to 10 s, and said at once");
  assert.equal(r.undo, "6000ms|Deleted 2 songsUndo", "a button: at least 6 s to press it");
  assert.equal(r.held, "true,true", "focused, it stays past its time");
  assert.equal(r.after, false, "and goes once the focus leaves");
  assert.equal(r.escaped, false, "Escape puts it away");
});

test("Discover's pages (js/discover-nav.js): the rail is links; a new page starts at the top, Back opens where you were", async () => {
  const r = await run(async () => {
    const out = {};
    const links = [...document.querySelectorAll("#dNav .d-nav[data-view]")];
    out.links = links.length + "|" + links.every((a) => a.tagName === "A" && a.getAttribute("href")) + "|" + /charts/.test(document.querySelector('#dNav [data-view="charts"]').getAttribute("href"));
    const start = location.href;
    const frame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const box = document.createElement("div");
    box.style.cssText = "height:100px;overflow:auto";
    box.innerHTML = '<h2>A page</h2><div style="height:3000px"></div>';
    document.body.appendChild(box);
    const nav = firetable.discoverNav;
    history.pushState(null, "", "#nav-test-a");
    nav.arrived(box);
    box.scrollTop = 500;
    box.dispatchEvent(new Event("scroll"));
    await frame();
    history.pushState(null, "", "#nav-test-b");
    nav.arrived(box);
    out.fresh = box.scrollTop;
    history.pushState(null, "", "#nav-test-a"); // as Back would leave it
    window.dispatchEvent(new PopStateEvent("popstate"));
    nav.arrived(box);
    out.back = box.scrollTop;
    box.scrollTop = 200;
    nav.arrived(box);
    out.again = box.scrollTop;
    box.remove();
    history.replaceState(null, "", start);
    return out;
  });
  assert.equal(r.links, "9|true|true", "every page in the rail is a link to its address");
  assert.equal(r.fresh, 0, "a page you go to starts at the top");
  assert.equal(r.back, 500, "Back opens it where you left it");
  assert.equal(r.again, 0, "the same page again: its top");
});

test("nav state: the view and side panel on the grid, one tab on in each set (and aria-selected says so)", async () => {
  const r = await run(() => {
    const n = firetable.nav;
    const shellWasIn = !!document.getElementById("appShell");
    if (firetable.appShell && !shellWasIn) document.getElementById("mainGrid").appendChild(firetable.appShell);
    const keep = { view: n.view, side: n.side, mobile: n.mobileSection, cards: n._cardsShown, cls: document.getElementById("mainGrid").className };
    const watch = ftapi.watchFeed;
    ftapi.watchFeed = () => Promise.resolve();
    n.view = "history"; n.side = "people"; n.mobileSection = "people";
    n.apply();
    const g = document.getElementById("mainGrid");
    const on = (sel) => [...document.querySelectorAll(sel)].filter((t) => t.classList.contains("on")).map((t) => t.id + "=" + t.getAttribute("aria-selected")).join();
    const out = {
      wide: innerWidth >= 640,
      grid: ["view-history", "mmusrs", "mmchat", "view-playlists"].map((c) => g.classList.contains(c)).join(),
      mini: on("#minimodeoptions .tab"),
      side: on("#sidepanel-tabs .tab"),
      off: [...document.querySelectorAll("#minimodeoptions .tab:not(.on)")].every((t) => t.getAttribute("aria-selected") === "false")
    };
    Object.assign(n, { view: keep.view, side: keep.side, mobileSection: keep.mobile });
    n.apply();
    n._cardsShown = keep.cards;
    g.className = keep.cls;
    ftapi.watchFeed = watch;
    if (!shellWasIn && firetable.appShell) firetable.appShell.remove();
    return out;
  });
  assert.equal(r.wide, true, "the unit page is wide (640+)");
  assert.equal(r.grid, "true,true,false,false");
  assert.equal(r.mini, "mm-history=true");
  assert.equal(r.side, "sp-people=true");
  assert.equal(r.off, true);
});

test("a playlist row (queue-rows.js): Title · Artist, its place, tags, length and actions, every value escaped", async () => {
  const r = await run(() => {
    const box = document.createElement("div");
    box.innerHTML = firetable.ui.queueRowHTML("k1", { type: 1, cid: "abc<\"x", name: "Röyksopp - Running <b>(Remix)</b>", duration: "3:05", flagged: { code: 9, date: 0 } }, false, 1);
    const row = box.firstChild;
    return {
      key: row.getAttribute("data-key") + "|" + row.getAttribute("data-cid") + "|" + row.getAttribute("data-tags") + "|" + row.getAttribute("data-broken") + "|" + row.getAttribute("data-track-seconds"),
      shown: row.querySelector(".q-title").textContent + " · " + row.querySelector(".q-artist").textContent,
      tags: [...row.querySelectorAll(".q-tag")].map((t) => t.textContent).join(","),
      len: row.querySelector(".trackDuration").textContent,
      flag: row.querySelector("button.track-warning").textContent.trim(),
      acts: [...row.querySelectorAll(".row-icon")].map((b) => b.classList[2]).join(","),
      bold: row.querySelectorAll("b").length
    };
  });
  assert.equal(r.key, 'k1|abc<"x|Röyksopp - Running <b>(Remix)</b>|1|185');
  assert.equal(r.shown, "Running <b>(Remix)</b> · Röyksopp");
  assert.equal(r.tags, "Next,Low audio,Remix");
  assert.equal(r.len, "3:05");
  assert.equal(r.flag, "disc_full");
  assert.equal(r.acts, "deletesong,histeal,tracklink-btn,bottomsongs,closeeditor,bumpsongs,row-more", "no ⇄ without a swap");
  assert.equal(r.bold, 0, "a name is text, never markup");
});

test("the playlist filter (queue-filter.js): words, Remixes, Duplicates; blocks with nothing shown hide, and nothing matching says so", async () => {
  const r = await run(() => {
    const keep = document.getElementById("mainqueue");
    const list = keep || document.createElement("div");
    const was = list.innerHTML, wasId = list.id;
    list.id = "mainqueue";
    if (!keep) document.body.appendChild(list);
    const row = (k, cid, name) => firetable.ui.queueRowHTML(k, { type: 1, cid, name }, false);
    list.innerHTML = firetable.ui.queueBlockHTML(row("a", "1", "Amy - One") + row("b", "2", "Zed - Two (Remix)"), 2) +
      firetable.ui.queueBlockHTML(row("c", "1", "Amy - One"), 1);
    const shown = () => [...list.querySelectorAll(".pvbar:not(.ft-filtered)")].map((p) => p.getAttribute("data-key")).join("");
    const box = (id, on) => { let b = document.getElementById(id); if (!b) { b = document.createElement("input"); b.type = "checkbox"; b.id = id; b.dataset.made = "1"; document.body.appendChild(b); } b.checked = on; };
    const out = {};
    firetable.actions.filterQueue("amy");
    out.words = shown() + ":" + list.querySelectorAll(".pvchunk.ft-filtered").length;
    box("queueFilterRemixOnly", true);
    firetable.actions.filterQueue("");
    out.remix = shown() + ":" + list.querySelectorAll(".pvchunk.ft-filtered").length + ":" + list.querySelector(".pvchunk").style.getPropertyValue("--rows");
    box("queueFilterRemixOnly", false);
    box("cr-dupesOnly", true);
    firetable.actions.filterQueue("");
    out.dupes = shown();
    firetable.actions.filterQueue("nothing like it");
    out.none = list.classList.contains("overFiltered");
    box("cr-dupesOnly", false);
    firetable.actions.filterQueue("");
    out.all = shown() + ":" + list.classList.contains("overFiltered");
    document.querySelectorAll("input[data-made]").forEach((b) => b.remove());
    list.innerHTML = was;
    list.classList.remove("overFiltered");
    if (keep) list.id = wasId; else list.remove();
    return out;
  });
  assert.equal(r.words, "ac:0");
  assert.equal(r.remix, "b:1:1", "the second block has no remix: hidden; the first holds one row");
  assert.equal(r.dupes, "ac");
  assert.equal(r.none, true);
  assert.equal(r.all, "abc:false");
});

// ─── Captions ────────────────────────────────────────────────────────────────

test("media.noCaptions: unloads YouTube's captions (which it turns on by itself) and survives a player not ready for it", async () => {
  const r = await run(() => {
    const calls = [];
    const fake = {
      setOption: (...a) => calls.push(["setOption", ...a]),
      unloadModule: (m) => calls.push(["unloadModule", m])
    };
    firetable.media.noCaptions(fake);
    const throws = { setOption: () => { throw new Error("not ready"); }, unloadModule: () => {} };
    let threw = false;
    try { firetable.media.noCaptions(throws); firetable.media.noCaptions(null); firetable.media.noCaptions({}); } catch (e) { threw = true; }
    return { calls, threw };
  });
  assert.deepEqual(r.calls, [["setOption", "captions", "track", {}], ["unloadModule", "captions"], ["unloadModule", "cc"]]);
  assert.equal(r.threw, false);
});

// ─── Chat replies (js/chat-reply.js, js/chat-reply-compose.js) ───────────────

test("chatReply: a reply shows what it answers, lights up when it's to you, and follows a removal", async () => {
  const r = await run(async () => {
    const R = firetable.chatReply, wasUid = ftapi.uid, shell = firetable.appShell, inPage = !shell || shell.isConnected;
    if (!inPage) document.getElementById("mainGrid").append(shell); // a visitor's page: the room's panels in
    const tick = () => new Promise((res) => setTimeout(res, 50));
    ftapi.uid = "replyme";
    const emit = (chatID, extra) => ftapi.events.emit("newChat", Object.assign({ chatID, feedID: "-Frep", txt: "x", time: Date.now() }, extra));
    emit("-Nrep1", { id: "replyme", name: "Mia", txt: "**first** <b>tag</b>   line\nnext" });
    emit("-Nrep2", { id: "replybob", name: "Bob", txt: "agreed", replyTo: "-Nrep1" });
    emit("-Nrep3", { id: "replybob", name: "Bob", txt: "a stray", replyTo: 'x"><b id="pwnr">' });
    await tick();
    const line = document.getElementById("chattxt-Nrep2"), q = line && line.previousElementSibling;
    const out = {
      quote: q && q.classList.contains("chatQuote") ? q.querySelector("b").textContent + "|" + q.querySelector("span").textContent + "|" + q.getAttribute("data-reply") : "",
      label: q ? q.getAttribute("aria-label") : "",
      lit: document.getElementById("chat-Nrep2").classList.contains("badoop"),
      buttons: document.querySelectorAll("#chattxt-Nrep1 > .replyAdd, #chattxt-Nrep2 > .replyAdd").length,
      stray: !!document.getElementById("pwnr") || !!(document.getElementById("chattxt-Nrep3").previousElementSibling || {}).classList?.contains("chatQuote"),
      toYou: [R.toYou({ id: "replybob", replyTo: "-Nrep1" }), R.toYou({ id: "replyme", replyTo: "-Nrep1" }), R.toYou({ id: "replybob", replyTo: "-Nrep2" })].join(),
      snips: [R.snippet(null), R.snippet({ hidden: true, txt: "x" }), R.snippet({ txt: "a".repeat(200) }).length].join("|")
    };
    ftapi.events.emit("chatRemoved", { chatID: "-Nrep1", feedID: "-Frep", hidden: true });
    out.afterRemoval = q.querySelector("span").textContent;
    ftapi.events.emit("chatRemoved", { chatID: "-Nrep2", feedID: "-Frep", hidden: true });
    out.replyQuoteGone = !line.previousElementSibling || !line.previousElementSibling.classList.contains("chatQuote");
    ftapi.uid = wasUid;
    if (!inPage) shell.remove();
    return out;
  });
  assert.equal(r.quote, "Mia|first tag line next|-Nrep1");
  assert.equal(r.label, "In reply to Mia: first tag line next. Show that message");
  assert.equal(r.lit, true, "a reply to your message lights up as a mention");
  assert.equal(r.buttons, 2);
  assert.equal(r.stray, false, "a hand-made replyTo draws no quote and injects nothing");
  assert.equal(r.toYou, "true,false,false");
  assert.equal(r.snips, "a message no longer in the chat|[message removed]|90");
  assert.equal(r.afterRemoval, "[message removed]");
  assert.equal(r.replyQuoteGone, true);
});

// (the chat box taking the focus is checked signed in, in tests/rules.mjs: a visitor's page has no chat on screen)
test("chatReply: ↩ opens the reply bar over the chat box (loaded on first use); × and Escape drop it", async () => {
  const r = await run(async () => {
    const R = firetable.chatReply, wasUid = ftapi.uid, shell = firetable.appShell, inPage = !shell || shell.isConnected;
    if (!inPage) document.getElementById("mainGrid").append(shell); // a visitor's page: the room's panels in
    const box = document.getElementById("newchat"), wasDisabled = box.disabled;
    const wait = async (fn) => { for (let i = 0; i < 60 && !fn(); i++) await new Promise((res) => setTimeout(res, 50)); return fn(); };
    ftapi.uid = "replyme";
    box.disabled = false;
    ftapi.events.emit("newChat", { chatID: "-Nrep9", feedID: "-Frep", id: "replybob", name: "Bob", txt: "pick me", time: Date.now() });
    document.querySelector("#chattxt-Nrep9 > .replyAdd").click();
    const bar = await wait(() => { const b = document.getElementById("replyBar"); return b && !b.hidden && b.querySelector("b").textContent === "Bob" && b; });
    const out = {
      shown: bar ? bar.querySelector(".replyBarText").textContent : "",
      pending: R.compose && R.compose.pending, described: box.getAttribute("aria-describedby")
    };
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    out.escaped = bar && bar.hidden && R.compose.pending === null && !box.hasAttribute("aria-describedby");
    R.start("-Nrep9");
    await wait(() => R.compose.pending);
    bar.querySelector(".replyBarX").click();
    out.closed = bar.hidden && R.compose.pending === null;
    box.disabled = wasDisabled;
    ftapi.uid = wasUid;
    if (!inPage) shell.remove();
    return out;
  });
  assert.equal(r.shown, "Replying to Bob pick me");
  assert.equal(r.pending, "-Nrep9");
  assert.equal(r.described, "replyBar");
  assert.equal(r.escaped, true);
  assert.equal(r.closed, true);
});

// ─── Editing your messages (js/chat-edit.js, js/chat-edit-compose.js) ───────

test("chatEdit: ✎ only on your own ordinary messages; an edit redraws the line, keeps its buttons and moves its quotes", async () => {
  const r = await run(async () => {
    const E = firetable.chatEdit, wasUid = ftapi.uid, shell = firetable.appShell, inPage = !shell || shell.isConnected;
    if (!inPage) document.getElementById("mainGrid").append(shell); // a visitor's page: the room's panels in
    ftapi.uid = "editme";
    const emit = (chatID, extra) => ftapi.events.emit("newChat", Object.assign({ chatID, feedID: "-F" + chatID.slice(2), time: Date.now() }, extra));
    emit("-Nedit1", { id: "editme", name: "Ed", txt: "helo wrold" });
    emit("-Nedit2", { id: "editbob", name: "Bob", txt: "yours?", replyTo: "-Nedit1" });
    emit("-Nedit3", { id: "editme", name: "Ed", txt: "!addme", botCmd: false });
    emit("-Nedit4", { id: "editme", name: "Ed", txt: ":fire:" });
    emit("-Nedit5", { id: "editme", name: "Ed", txt: "fixed already", edited: Date.now() });
    await new Promise((res) => setTimeout(res, 50));
    const has = (id) => !!document.querySelector("#chattxt" + id + " > .editAdd");
    const line = document.getElementById("chattxt-Nedit1");
    const out = {
      buttons: ["-Nedit1", "-Nedit2", "-Nedit3", "-Nedit5"].map(has).join(),
      feed: line.getAttribute("data-feed"),
      mark5: (document.querySelector("#chattxt-Nedit5 > .chatEdited") || {}).textContent,
      mark1: !!line.querySelector(".chatEdited"),
      latest: E.latest()
    };
    await E.redraw({ chatID: "-Nedit1", txt: "hello **world** <b id=\"pwne\">x</b>", edited: Date.now() });
    const kids = [...line.children].map((c) => c.className.split(" ")[0]);
    out.after = line.querySelector("strong") && line.querySelector("strong").textContent;
    out.injected = !!document.getElementById("pwne");
    out.order = kids.slice(-4).join();
    out.quote = document.getElementById("chattxt-Nedit2").previousElementSibling.querySelector("span").textContent;
    out.info = (await firetable.chatReply.info("-Nedit1")).txt;
    ftapi.events.emit("chatRemoved", { chatID: "-Nedit1", feedID: "-Fedit1", hidden: true });
    await E.redraw({ chatID: "-Nedit1", txt: "back from the dead", edited: Date.now() });
    out.removed = line.textContent;
    ftapi.uid = wasUid;
    if (!inPage) shell.remove();
    return out;
  });
  assert.equal(r.buttons, "true,false,false,true", "yours only; not a command");
  assert.equal(r.feed, "-Fedit1");
  assert.equal(r.mark5, "(edited)");
  assert.equal(r.mark1, false);
  assert.equal(r.latest, "-Nedit5");
  assert.equal(r.after, "world");
  assert.equal(r.injected, false);
  assert.equal(r.order, "chatEdited,reactAdd,replyAdd,editAdd", "the words, (edited), then the buttons as before");
  assert.equal(r.quote, "hello world x", "a reply's quote follows the edit");
  assert.equal(r.info, "hello **world** <b id=\"pwne\">x</b>");
  assert.equal(r.removed, "[message removed]", "a removed message stays removed");
});

test("chatEdit: ✎ puts the words in the box with a bar; Enter saves one write; Escape brings the draft back", async () => {
  const r = await run(async () => {
    const E = firetable.chatEdit, wasUid = ftapi.uid, wasDb = ftapi.db, shell = firetable.appShell, inPage = !shell || shell.isConnected;
    if (!inPage) document.getElementById("mainGrid").append(shell);
    const box = document.getElementById("newchat"), wasDisabled = box.disabled;
    const wait = async (fn) => { for (let i = 0; i < 60 && !fn(); i++) await new Promise((res) => setTimeout(res, 50)); return fn(); };
    const key = (k) => box.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    const writes = [];
    ftapi.uid = "editme";
    box.disabled = false;
    ftapi.events.emit("newChat", { chatID: "-Nedit8", feedID: "-Fedit8", id: "editme", name: "Ed", txt: "teh words", time: Date.now() });
    box.value = "half a thought";
    (await wait(() => document.querySelector("#chattxt-Nedit8 > .editAdd"))).click();
    ftapi.db = () => ({ ref: () => ({ update: (u) => { writes.push(u); return Promise.resolve(); } }) }); // (after it's drawn: its reactions read the database)
    const bar = await wait(() => { const b = document.getElementById("editBar"); return b && !b.hidden && b; });
    const out = { box: box.value, pending: E.compose.pending, lit: document.getElementById("chattxt-Nedit8").classList.contains("is-editing") };
    key("Escape");
    out.escaped = bar.hidden && !E.pending() && box.value === "half a thought";
    box.value = "";
    key("ArrowUp"); // ↑ in an empty box: your latest
    await wait(() => E.pending());
    out.up = box.value;
    box.value = "the words";
    key("Enter");
    await wait(() => !E.pending());
    out.write = writes[0];
    out.afterSave = box.value + "|" + bar.hidden;
    E.start("-Nedit8");
    await wait(() => E.pending());
    box.value = "!skip";
    key("Enter");
    out.command = E.pending() && box.value === "!skip" && writes.length === 1;
    E.compose.cancel();
    ftapi.db = wasDb;
    box.disabled = wasDisabled;
    ftapi.uid = wasUid;
    if (!inPage) shell.remove();
    return out;
  });
  assert.equal(r.box, "teh words");
  assert.equal(r.pending, "-Nedit8");
  assert.equal(r.lit, true);
  assert.equal(r.escaped, true, "Escape drops the edit and the draft comes back");
  assert.equal(r.up, "teh words");
  assert.deepEqual(Object.keys(r.write).sort(), ["chatData/-Nedit8/edited", "chatData/-Nedit8/txt", "chatFeed/-Fedit8/edited"]);
  assert.equal(r.write["chatData/-Nedit8/txt"], "the words");
  assert.equal(r.afterSave, "|true");
  assert.equal(r.command, true, "an edit into a command isn't saved, and the text stays");
});

test("chatGate.reason: an edit is held back by a mute and by links for mods only, never by slow mode", async () => {
  const r = await run(() => {
    const G = firetable.chatGate, now = 1e12;
    const s = (o) => Object.assign({ staff: false, resident: false, now, muteUntil: null, joined: now - 1e9, settings: {}, lastSent: now }, o);
    return [
      G.reason(s({ settings: { slowSeconds: 60 } }), "fixed", "edit"),
      G.reason(s({ muteUntil: now + 60000 }), "fixed", "edit") !== "",
      G.reason(s({ settings: { linksModsOnly: true } }), "see example.com", "edit"),
      G.reason(s({ staff: true, settings: { linksModsOnly: true } }), "see example.com", "edit")
    ];
  });
  assert.equal(r[0], "");
  assert.equal(r[1], true);
  assert.equal(r[2], "Only mods can post links here right now.");
  assert.equal(r[3], "");
});

test("ttAvatars: seasonal tabs only in their months, Supermod only for supermods, and a default that stays someone's own", async () => {
  const r = await run(async () => {
    await ftLazy.own("tt-avatars-js", "js/ttavatars.js");
    const A = firetable.ttAvatars;
    const tabs = (month, sm) => A.openTiers(sm, new Date(2026, month - 1, 15)).map((t) => t.id).join(",");
    return {
      oct: tabs(10), nov: tabs(11), dec: tabs(12), jan: tabs(1), feb: tabs(2), mar: tabs(3), decSm: tabs(12, true),
      unknown: A.isOpen("nope", true), seasons: [A.season("halloween"), A.season("winter"), A.season("classic")],
      defaults: A.DEFAULTS.join(","),
      stable: A.fallback("someone") === A.fallback("someone"), guest: A.DEFAULTS.includes(A.fallback(null)),
      spread: new Set(Array.from({ length: 200 }, (_, i) => A.fallback("u" + i))).size
    };
  });
  assert.equal(r.oct, "classic,halloween,gold,special");
  assert.equal(r.nov, "classic,thanksgiving,gold,special");
  assert.equal(r.dec, "classic,holiday,winter,gold,special");
  assert.equal(r.jan, "classic,winter,gold,special");
  assert.equal(r.feb, "classic,winter,gold,special");
  assert.equal(r.mar, "classic,gold,special");
  assert.equal(r.decSm, "classic,holiday,winter,gold,special,supermod");
  assert.equal(r.unknown, false);
  assert.deepEqual(r.seasons, ["October", "December to February", ""]);
  assert.equal(r.defaults, "1,2,3,4,5,6,7,8,34,1002,1003,1004");
  assert.ok(r.stable && r.guest);
  assert.equal(r.spread, 12, "everyone without a pick is spread over all twelve defaults");
});

test("ttAvatars.person: someone in the room as they are; someone gone keeps their pick (read once, remembered)", async () => {
  const r = await run(async () => {
    await ftLazy.own("tt-avatars-js", "js/ttavatars.js");
    const A = firetable.ttAvatars;
    const realUsers = ftapi.users, realDb = ftapi.db;
    const reads = [];
    const data = { "users/gone1": { username: "Gone", ttAvatar: "3000", ttCat: "4.5.6", supermod: true, selectedList: "x" } };
    ftapi.db = () => ({ ref: (p) => ({ once: () => { reads.push(p); return Promise.resolve({ val: () => data[p] || null }); } }) });
    const heard = [];
    A.onLearn((uid) => heard.push(uid));
    try {
      ftapi.users = { here1: { username: "here1", ttAvatar: "65", supermod: false } };
      const here = A.person("here1");
      // they leave: what was seen stays
      ftapi.users = {};
      const left = A.person("here1");
      const before = A.person("gone1");
      await new Promise((ok) => setTimeout(ok, 50));
      const after = A.person("gone1");
      A.person("gone1");
      const bad = A.person("../users");
      // (only its own: the page's other parts read too while the database is stubbed)
      return { here, left, before, after, reads: reads.filter((p) => /^users\/(gone1|here1|\.)|\.\./.test(p)), heard, bad };
    } finally { ftapi.users = realUsers; ftapi.db = realDb; }
  });
  assert.deepEqual(r.here, { ttAvatar: "65", ttCat: null, supermod: false, username: "here1" });
  assert.deepEqual(r.left, r.here, "someone who left keeps the pick they were seen with");
  assert.deepEqual(r.before, {});
  assert.deepEqual(r.after, { ttAvatar: "3000", ttCat: "4.5.6", supermod: true, username: "Gone" });
  assert.deepEqual(r.reads, ["users/gone1"], "read once, and never for an id that isn't a database key");
  assert.deepEqual(r.heard, ["gone1"]);
  assert.deepEqual(r.bad, {});
});

test("ttCat: head.body.visor kept and checked, more than 1,000 plays (by id, else name), drawn from the parts it wears", async () => {
  const r = await run(async () => {
    await ftLazy.own("tt-cat-js", "js/ttcat.js");
    const C = firetable.ttCat;
    await C.load();
    const realDb = ftapi.db, reads = [];
    const djs = { a: { name: "Vet", djid: "vet1", plays: 1001 }, b: { name: "Newbie", djid: "new1", plays: 40 },
      c: { name: "OldTimer", djid: null, plays: 5000 }, d: { name: "Edge", djid: "edge1", plays: 1000 } };
    ftapi.db = () => ({ ref: (p) => ({ once: () => { reads.push(p); return Promise.resolve({ val: () => djs }); } }) });
    const heard = [];
    C.onChange(() => heard.push(1));
    try {
      const before = C.eligible("vet1", "Vet");
      const savedBefore = C.wornBy("new1", "Newbie", "1.2.3");
      // read through js/discover-lib.js (the web host's copy, else the database): wait for it
      for (let i = 0; i < 100 && !C.ready() && !reads.includes("discover/lib/djs"); i++) await new Promise((ok) => setTimeout(ok, 100));
      await new Promise((ok) => setTimeout(ok, 50));
      const fig = C.figure("cat.4.5.6", "f"), back = C.figure("cat.4.5.6", "b");
      const parts = (el) => [...el.querySelectorAll("span")].map((s) => s.className + ":" + (/cat\/(\w+)\/(\d+)\.webp/.exec(s.style.backgroundImage) || []).slice(1).join("/"));
      return {
        parse: [C.parse("32.1.17"), C.parse("33.1.1"), C.parse("1.1"), C.parse("0.1.1"), C.parse(null)],
        ids: [C.idOf({ head: 4, body: 5, screen: 6 }), C.isCat("cat.4.5.6"), C.isCat("3000"), C.isCat("cat.40.1.1")],
        before, savedBefore,
        vet: C.eligible("vet1", "Vet"), newbie: C.eligible("new1", "Newbie"), byName: C.eligible("someUid", "oldtimer"),
        edge: C.eligible("edge1", "Edge"), stranger: C.eligible("x", "Nobody"),
        worn: [C.wornBy("vet1", "Vet", "1.2.3"), C.wornBy("new1", "Newbie", "1.2.3"), C.wornBy("vet1", "Vet", "bad")],
        front: parts(fig), back: parts(back), size: [fig.style.getPropertyValue("--w"), fig.style.getPropertyValue("--h")],
        visorInHead: !!fig.querySelector(".tt-head > .tt-catvisor"),
        // (only its own: the page's other parts read too while the database is stubbed)
        face: C.faceStyle("cat.4.5.6"), reads: reads.filter((p) => /^discover\//.test(p) && p !== "discover/lib/meta/at"), heard: heard.length
      };
    } finally { ftapi.db = realDb; }
  });
  assert.deepEqual(r.parse, [{ head: 32, body: 1, screen: 17 }, null, null, null, null]);
  assert.deepEqual(r.ids, ["cat.4.5.6", true, false, false]);
  assert.equal(r.before, null, "unknown while the room's history is read");
  assert.equal(r.savedBefore, "cat.1.2.3", "a saved cat shows while the history is read");
  assert.deepEqual([r.vet, r.newbie, r.byName, r.edge, r.stranger], [true, false, true, false, false], "more than 1,000 plays: by id, else by name");
  assert.deepEqual(r.worn, ["cat.1.2.3", null, null]);
  assert.deepEqual(r.front, ["tt-body:bodyfront/5", "tt-head:headfront/4", "tt-catvisor:screenfront/6"], "the room fetches only the three parts worn");
  assert.deepEqual(r.back, ["tt-body:bodyback/5", "tt-head:headback/4"]);
  assert.deepEqual(r.size, ["128px", "176px"]);
  assert.ok(r.visorInHead, "the visor turns with the head");
  assert.match(r.face, /--tt-face:url\([^)]*screenfront\/6\.webp[^)]*\), url\([^)]*headfront\/4\.webp/);
  assert.deepEqual(r.reads, ["discover/lib/djs"], "the room's history read once");
  assert.equal(r.heard, 1);
});

test("ttFloor: members by their own spots, then the guests (a guest looking is one of them), then radio listeners; each a random basic avatar", async () => {
  const r = await run(async () => {
    await Promise.all([ftLazy.own("tt-avatars-js", "js/ttavatars.js"), ftLazy.own("tt-floor-js", "js/ttfloor.js")]);
    const F = firetable.ttFloor, A = firetable.ttAvatars;
    const realUsers = ftapi.users, realUid = ftapi.uid, realData = firetable.audience.data;
    try {
      ftapi.users = { m1: { username: "m1" }, m2: { username: "m2" }, dj: { username: "dj" } };
      firetable.audience.data = () => ({ guests: 3 });
      ftapi.uid = "m1";
      const member = { guests: F.guests(), place: F.place({ dj: true }) };
      ftapi.uid = null;
      const guest = F.guests();
      firetable.audience.data = () => null;
      const early = F.guests();
      // the whole floor taken: members keep theirs, guests fill what's left
      firetable.audience.data = () => ({ guests: 500 });
      ftapi.uid = "m1";
      const full = F.place({});
      const picks = Array.from({ length: 300 }, (_, i) => A.fallback("guest:" + i));
      // the radio's listeners stand after the guests, as guests do
      firetable.audience.data = () => ({ guests: 1, stream: { listeners: 2, countries: [] } });
      const radio = F.guests(), radioPlace = F.place({});
      const radioPicks = Array.from({ length: 50 }, (_, i) => A.fallback("guest:radio:" + i));
      return {
        member: member.guests, placedIds: Object.keys(member.place.placed).sort(), overflow: member.place.overflow,
        guest, early, fullMembers: "m1" in full.placed && "m2" in full.placed && "dj" in full.placed,
        fullCount: Object.keys(full.placed).length, spots: F.spots().length, fullOverflow: full.overflow,
        guestsBasic: picks.every((p) => A.DEFAULTS.includes(p)), guestsSpread: new Set(picks).size,
        isGuest: [F.isGuest("guest:3"), F.isGuest(F.YOU), F.isGuest("m1"), F.isGuest(null)],
        radio, radioPlaced: ["guest:radio:1", "guest:radio:2"].every((u) => u in radioPlace.placed),
        radioBasic: radioPicks.every((p) => A.DEFAULTS.includes(p)),
        isRadio: [F.isRadio("guest:radio:1"), F.isGuest("guest:radio:1"), F.isRadio("guest:1"), F.isRadio(F.YOU), F.isRadio(null)]
      };
    } finally { ftapi.users = realUsers; ftapi.uid = realUid; firetable.audience.data = realData; }
  });
  assert.deepEqual(r.member, ["guest:1", "guest:2", "guest:3"]);
  assert.deepEqual(r.placedIds, ["guest:1", "guest:2", "guest:3", "m1", "m2"], "the DJs aren't on the floor");
  assert.equal(r.overflow, 0);
  assert.deepEqual(r.guest, ["guest:you", "guest:1", "guest:2"], "a guest looking is one of the guests counted");
  assert.deepEqual(r.early, ["guest:you"], "a guest looking stands on the floor before the counts come back");
  assert.ok(r.fullMembers, "members keep their place on a full floor");
  assert.equal(r.fullCount, r.spots);
  assert.equal(r.fullOverflow, 503 - r.spots);
  assert.ok(r.guestsBasic, "guests are basic avatars");
  assert.equal(r.guestsSpread, 12, "spread over all twelve");
  assert.deepEqual(r.isGuest, [true, true, false, false]);
  assert.deepEqual(r.radio, ["guest:1", "guest:radio:1", "guest:radio:2"], "radio listeners stand after the guests");
  assert.ok(r.radioPlaced, "radio listeners are on the floor");
  assert.ok(r.radioBasic, "radio listeners are basic avatars");
  assert.deepEqual(r.isRadio, [true, true, false, false, false], "a radio listener is a guest (no card), and only they are radio");
});

test("discoverStats: weeks are named as the bot names the room's (ISO, Monday to Monday), and the drawings say their numbers in words", async () => {
  const got = await run(async () => {
    await ftLazy.own("stats-js", "js/discover-stats.js");
    await ftLazy.own("stats-draw-js", "js/stats-draw.js");
    const S = firetable.discoverStats, D = firetable.statsDraw;
    const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
    const r = S.weekRange("2026-W45");
    const box = document.createElement("div");
    box.innerHTML = D.days({ title: "t", now: [1, 2, 0, 0, 0, 0, 0], prev: [2, 2, 2, 2, 2, 2, 2], avg: null, unit: ["play", "plays"], nowLabel: "This week", prevLabel: "Week before", show: { prev: true, avg: true } });
    return {
      ids: [S.weekId(at(2026, 11, 2, 0)), S.weekId(at(2026, 11, 8, 23)), S.weekId(at(2026, 11, 9, 0)), S.weekId(at(2027, 1, 1)), S.weekId(at(2027, 1, 4))],
      range: [r.from === at(2026, 11, 2, 0), r.to === at(2026, 11, 9, 0)],
      durations: [D.duration(45 * 60), D.duration(14 * 3600 + 20 * 60), D.duration(52 * 3600)],
      deltas: [D.delta(40, 32, "the week before"), D.delta(5, 10, "x"), D.delta(3, 0, "x")].map((h) => { const d = document.createElement("div"); d.innerHTML = h; return (d.querySelector(".sr-only") || {}).textContent || ""; }),
      tips: [...box.querySelectorAll(".st-day")].slice(0, 2).map((e) => e.getAttribute("aria-label")),
      hostile: (() => { const d = document.createElement("div"); d.innerHTML = D.ranks("Top", [{ name: "<img src=x onerror=alert(1)>", n: 3 }], ["play", "plays"]); return d.querySelectorAll("img").length; })()
    };
  });
  assert.deepEqual(got.ids, ["2026-W45", "2026-W45", "2026-W46", "2026-W53", "2027-W01"]);
  assert.deepEqual(got.range, [true, true]);
  assert.deepEqual(got.durations, ["45 min", "14 h 20 min", "2 days, 4 h"]);
  assert.deepEqual(got.deltas, ["25% more than the week before", "50% fewer than x", ""]);
  assert.deepEqual(got.tips, ["Monday: 1 play · week before 2", "Tuesday: 2 plays · week before 2"]);
  assert.equal(got.hostile, 0, "names are escaped");
});
