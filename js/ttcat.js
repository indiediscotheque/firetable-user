/**
 * ttcat.js — the Turntable theme's cat: deepcut.fm's customizable cat avatar,
 * for DJs with more than 1,000 plays in the room's history.
 *
 * A cat is a head, a visor and a body, each one of 32 (tools/tt-cats.py). It's
 * kept as users/<uid>/ttCat ("head.body.visor", each 1-32) and worn while
 * users/<uid>/ttAvatar is "3000" (deepcut's own id for it). In the theme a cat
 * is the avatar id "cat.<head>.<body>.<visor>", so a changed part draws again.
 *
 * Plays: the room's history (discover/lib/djs, refreshed by the hostbot's
 * weekly history run), the DJ found by their id, else by their name. It's read
 * the first time a cat is in the room or the picker opens; until it's here a
 * saved cat shows, and one whose DJ hasn't the plays stands as their default.
 *
 * Drawing: the room fetches only the parts someone wears (img/tt/cat/<part>/<n>.webp,
 * about 4 KB each); the maker shows each kind of part from one sheet of all 32
 * (img/tt/cat/<part>.webp), so changing a part never waits for anything.
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttCat = (function () {
  "use strict";

  var ID = "3000";
  var PLAYS = 1000; // more than this many plays in the room
  var COUNT = 32;
  var PARTS = ["head", "body", "screen"]; // as kept: head.body.visor
  var LABEL = { head: "Head", screen: "Visor", body: "Body" };
  var STORE = "firetableTurntableCat"; // yours on this device, also kept at users/<uid>/ttCat
  var RE = /^([1-9]|[12][0-9]|3[0-2])\.([1-9]|[12][0-9]|3[0-2])\.([1-9]|[12][0-9]|3[0-2])$/;

  var C = { data: null, loading: null, djs: null, asked: false, heard: [] };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
  };

  /** "3.12.7" as { head, body, screen }, or null. */
  function parse(s) {
    var m = typeof s === "string" && RE.exec(s);
    return m ? { head: +m[1], body: +m[2], screen: +m[3] } : null;
  }
  function stringify(c) { return c.head + "." + c.body + "." + c.screen; }
  /** A cat as an avatar id in the theme, and back. */
  function idOf(c) { return "cat." + stringify(c); }
  function isCat(id) { return typeof id === "string" && id.slice(0, 4) === "cat." && !!parse(id.slice(4)); }
  function catOf(id) { return isCat(id) ? parse(id.slice(4)) : null; }

  function linked(name, path) {
    var meta = document.querySelector('meta[name="' + name + '"]');
    return (meta && meta.content) || path;
  }
  function abs(path) { return new URL(path, document.baseURI).href; }

  /** The cats' boxes (img/tt/cat/cats.json), once. */
  function load() {
    if (C.loading) return C.loading;
    C.loading = fetch(linked("tt-cat", "img/tt/cat/cats.json")).then(function (r) {
      if (!r.ok) throw new Error("cats " + r.status);
      return r.json();
    }).then(function (d) { C.data = d; return d; }, function (e) { C.loading = null; throw e; });
    return C.loading;
  }
  function ready() { return !!C.data; }

  // ─── Who has the plays ────────────────────────────────────────────────────

  function readDjs() {
    if (C.asked || !ftapi.db) return;
    C.asked = true;
    // from the web host's copy when it's current (js/discover-lib.js), else the database
    ftLazy.own("lib-js", "js/discover-lib.js").then(function () { return firetable.discoverLib.read("djs"); }).then(function (djs) {
      C.djs = djs || {};
      C.heard.forEach(function (fn) { fn(); });
    }, function () { C.asked = false; }); // can't be read now: asked again next time
  }

  /** Someone's plays in the room's history, or null while it's being read. */
  function plays(uid, name) {
    readDjs();
    if (!C.djs) return null;
    var byName = null, want = String(name || "").toLowerCase();
    for (var k in C.djs) {
      var d = C.djs[k];
      if (!d) continue;
      if (uid && d.djid === uid) return d.plays | 0;
      if (want && !byName && String(d.name || "").toLowerCase() === want) byName = d;
    }
    return byName ? byName.plays | 0 : 0;
  }

  /** true, false, or null while the room's history is being read. */
  function eligible(uid, name) {
    var n = plays(uid, name);
    return n === null ? null : n > PLAYS;
  }

  /**
   * The cat someone wears (an avatar id), or null: their saved cat, while
   * the cats have loaded and they have the plays (or the plays are being read).
   */
  function wornBy(uid, name, saved) {
    var c = parse(saved);
    if (!c || !ready() || eligible(uid, name) === false) return null;
    return idOf(c);
  }

  // ─── Drawing ──────────────────────────────────────────────────────────────

  var SHEET = { f: { head: "headfront", body: "bodyfront", screen: "screenfront" }, b: { head: "headback", body: "bodyback" } };
  /** A part's picture: its own (the room) or its place in the sheet (the maker), as CSS. */
  function partCss(side, part, n, sheet) {
    var name = SHEET[side][part], v = "?v=" + C.data.v[name], box = C.data[side][part];
    if (!sheet) return "background-image:url(" + abs("img/tt/cat/" + name + "/" + n + ".webp" + v) + ");background-size:100% 100%";
    var step = box[2] + C.data.gap;
    return "background-image:url(" + abs("img/tt/cat/" + name + ".webp" + v) + ");background-size:" + (COUNT * step - C.data.gap) + "px " + box[3] + "px;background-position:-" + ((n - 1) * step) + "px 0";
  }
  function place(box, dx, dy) { return "left:" + (box[0] - (dx || 0)) + "px;top:" + (box[1] - (dy || 0)) + "px;width:" + box[2] + "px;height:" + box[3] + "px;"; }

  /** The parts of a cat as HTML: the body, the head over it with the visor in it (it turns with the head). */
  function partsHtml(c, side, sheet) {
    var s = C.data[side], head = s.head;
    var visor = s.screen ? '<span class="tt-catvisor" style="' + place(s.screen, head[0], head[1]) + partCss(side, "screen", c.screen, sheet) + '"></span>' : "";
    return '<span class="tt-body" style="' + place(s.body) + partCss(side, "body", c.body, sheet) + '"></span>' +
      '<span class="tt-head" style="' + place(head) + partCss(side, "head", c.head, sheet) + '">' + visor + "</span>";
  }

  /** A cat's figure, front (f) or back (b), as js/ttskin.js figure() draws everyone else. */
  function figure(id, side) {
    var el = document.createElement("span");
    el.className = "tt-fig tt-cat";
    var c = catOf(id);
    if (!c || !C.data) return el;
    el.dataset.av = id;
    el.style.cssText = "--w:" + C.data[side].w + "px;--h:" + C.data[side].h + "px";
    el.innerHTML = partsHtml(c, side, false);
    return el;
  }

  /** Its face for lists, chat and the bar: the visor over the head, the head's square as a circle. */
  function faceStyle(id) {
    var c = catOf(id);
    if (!c || !C.data) return "";
    var f = C.data.f, box = f.face, m = box[2];
    var layer = function (part) {
      var p = f[part], url = abs("img/tt/cat/" + SHEET.f[part] + "/" + c[part] + ".webp?v=" + C.data.v[SHEET.f[part]]);
      return { url: "url(" + url + ")", size: (p[2] / m * 100).toFixed(2) + "% " + (p[3] / m * 100).toFixed(2) + "%",
        pos: pct(p[0] - box[0], m - p[2]) + " " + pct(p[1] - box[1], m - p[3]) };
    };
    var v = layer("screen"), h = layer("head");
    return "--tt-face:" + v.url + ", " + h.url + ";--tt-fsize:" + v.size + ", " + h.size + ";--tt-fpos:" + v.pos + ", " + h.pos;
  }
  // a background's place in %, as CSS reads it: (box - picture) x% = offset
  function pct(off, room) { return room ? (off / room * 100).toFixed(2) + "%" : "50%"; }

  function chin() { return C.data ? C.data.f.chin : 62; }

  // ─── The maker (the picker's Make a cat tab, js/ttpicker.js) ─────────────────────

  var M = { draft: null };

  /** Your saved cat, here or in the database. */
  function mine() {
    var me = ftapi.uid && ftapi.users && ftapi.users[ftapi.uid];
    return parse(me && me.ttCat) || parse(store.get(STORE));
  }

  /** A row for each part: the one before, which it is, the one after. */
  function makerHtml() {
    M.draft = mine() || { head: 1, body: 1, screen: 1 };
    var arrow = function (part, by) {
      var what = (by < 0 ? "Previous " : "Next ") + LABEL[part].toLowerCase();
      return '<button type="button" class="tt-catArrow" data-cat="' + part + '" data-step="' + by + '" aria-label="' + what + '" title="' + what + '">' +
        '<i class="material-symbols-outlined" aria-hidden="true">' + (by < 0 ? "chevron_left" : "chevron_right") + "</i></button>";
    };
    return '<div class="tt-catMaker">' + ["head", "screen", "body"].map(function (p) {
      return '<div class="tt-catRow">' + arrow(p, -1) + "<span><b>" + LABEL[p] + '</b><span data-cat-n="' + p + '"></span></span>' + arrow(p, 1) + "</div>";
    }).join("") + '<p class="sr-only" id="tt-catSay" aria-live="polite"></p></div>';
  }
  /** The cat being made, for the picker to put where it shows what's tried on. */
  function makerFigure() {
    var el = document.createElement("span");
    el.className = "tt-fig tt-cat";
    el.id = "tt-catFig";
    el.style.cssText = "--w:" + C.data.f.w + "px;--h:" + C.data.f.h + "px";
    return el;
  }

  /** The maker drawn from the sheets: nothing to fetch when a part changes. */
  function drawMaker(said) {
    var fig = document.getElementById("tt-catFig");
    if (!fig || !M.draft) return;
    fig.innerHTML = partsHtml(M.draft, "f", true);
    document.querySelectorAll("#tt-pickCat [data-cat-n]").forEach(function (el) { el.textContent = M.draft[el.dataset.catN] + " of " + COUNT; });
    if (said) document.getElementById("tt-catSay").textContent = LABEL[said] + " " + M.draft[said] + " of " + COUNT;
  }

  /** A part one along (step 1 or -1), round from the last to the first. */
  function step(part, by) {
    M.draft[part] = ((M.draft[part] - 1 + by + COUNT) % COUNT) + 1;
    drawMaker(part);
  }
  function shuffle() {
    PARTS.forEach(function (p) { M.draft[p] = 1 + Math.floor(Math.random() * COUNT); });
    drawMaker();
  }

  /** Your cat saved, and worn: ttCat first, so the room never sees "3000" without one. */
  function save() {
    var cat = stringify(M.draft);
    store.set(STORE, cat);
    var me = ftapi.uid && ftapi.users && ftapi.users[ftapi.uid];
    if (me) me.ttCat = cat; // drawn now; the database echoes it back
    if (!ftapi.uid) return Promise.resolve();
    return ftapi.db().ref("users/" + ftapi.uid + "/ttCat").set(cat).catch(function () {
      firetable.ui.toast("Your cat shows on this device. The room will see it once the site's database is updated.");
    });
  }

  return {
    ID: ID, PLAYS: PLAYS, COUNT: COUNT,
    parse: parse, stringify: stringify, idOf: idOf, isCat: isCat,
    load: load, ready: ready, eligible: eligible, wornBy: wornBy, mine: mine,
    onChange: function (fn) { C.heard.push(fn); },
    figure: figure, faceStyle: faceStyle, chin: chin,
    makerHtml: makerHtml, makerFigure: makerFigure, drawMaker: drawMaker,
    draft: function () { return M.draft ? stringify(M.draft) : null; }, step: step, shuffle: shuffle, save: save
  };
})();
