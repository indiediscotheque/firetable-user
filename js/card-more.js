/**
 * card-more.js — what the card case has besides your cards, and what a
 * card's larger view has besides the card. Loaded the first time either is
 * needed (js/card-case.js's caseMore), with css/card-more.css.
 *
 * At the top of the case:
 * - the Card of the Week (cardOfWeek, picked by the hostbot every Monday from
 *   members' featured cards: the one most members want), drawn as a card;
 * - Trades (js/card-trades.js, loaded with it): offers for your cards, yours
 *   for others', and the last few finished;
 * - your wish list (wishlist/<uid>), each with Remove;
 * - your sets: how many of each DJ's cards you have of all that were ever
 *   printed (cardSets/<djid>), and a Complete set badge.
 *
 * In the larger view (js/card-offer.js, loaded the first time): wanting a
 * card, offering a trade for it, and how many members want yours.
 *
 * A read that fails says what didn't load and offers to try again, never an
 * empty list. The data contract is the hostbot's (its firebase-rules.json).
 *
 * Depends on: state.js (firetable), helpers.js, lazy.js (ftLazy), cards.js
 *   (displayCard), card-case.js (viewLargerCard), firetable.js (ftapi)
 */
firetable.cardMore = (function () {
  "use strict";
  var esc = function (s) { return firetable.utilities.htmlEscape(String(s == null ? "" : s)); };
  var names = {};

  /** css/card-more.css, once. */
  function css() {
    if (document.getElementById("cardmore-css")) return;
    var meta = document.querySelector('meta[name="cardmore-css"]');
    var link = document.createElement("link");
    link.id = "cardmore-css";
    link.rel = "stylesheet";
    link.href = meta ? meta.content : "css/card-more.css";
    document.head.appendChild(link);
  }

  /** A path's (or query's) value, once; rejects when it can't be read. */
  function read(ref) {
    if (typeof ref === "string") ref = ftapi.db().ref(ref);
    return ref.once("value").then(function (s) { return s.val(); });
  }

  /** Someone's name (their username; "someone" when they have none), from the room's list or the database. */
  function nameOf(uid) {
    var u = ftapi.users && ftapi.users[uid];
    if (u && u.username) return Promise.resolve(u.username);
    if (!names[uid]) {
      names[uid] = read("users/" + uid + "/username").then(function (n) { return n || "someone"; }, function () {
        delete names[uid]; // ask again next time
        return "someone";
      });
    }
    return names[uid];
  }

  /**
   * Something didn't load (or save): say what, with Try again.
   * @param {Element} el - where the note goes (its contents are replaced)
   * @param {string} what - "Couldn't load " + what
   * @param {Function} retry
   * @param {string} [verb] - "load" (default) or "save"
   */
  function fail(el, what, retry, verb) {
    if (!el) return;
    el.innerHTML = '<p class="cardMoreFail" role="status">Couldn\'t ' + (verb || "load") + " " + esc(what) +
      '. Check your connection, then <button type="button" class="butt graybutt cardMoreRetry">Try again</button></p>';
    el.querySelector(".cardMoreRetry").addEventListener("click", function () { retry(); });
  }

  /** A card in words: whose card, and the song. */
  function label(c) {
    if (!c) return "a card that's no longer here";
    return (c.djname || "Unknown DJ") + "'s card of " + (c.artist || "") + (c.title ? " – " + c.title : "");
  }

  /** A small card (drawn by drawSmall once it's on the page), a button that opens it larger. */
  function smallCard(suffix, c, cls) {
    return '<button type="button" class="cardMoreCardBtn ' + (cls || "") + '" aria-label="' + esc(label(c) + ": view larger") + '">' +
      '<canvas width="225" height="300" class="cardMoreCard" id="cardMaker' + esc(suffix) + '"></canvas></button>';
  }

  /** Draw a small card onto its canvas (a copy: displayCard adjusts what it's given). */
  function drawSmall(suffix, key, c) {
    if (c) firetable.actions.displayCard(JSON.parse(JSON.stringify(c)), suffix, { key: key });
  }

  /** A section of the case that folds: a <details> with its summary and body. */
  function folding(id, title, bodyId) {
    return '<details id="' + id + '" class="cardMoreBox"><summary><span class="cardMoreTitle">' + title + '</span> <span class="cardMoreCount"></span></summary>' +
      '<div id="' + bodyId + '" class="cardMoreBody"><p class="cardMoreWait">Loading…</p></div></details>';
  }

  // ─── the Card of the Week ────────────────────────────────────────────────

  /** cardOfWeek, with its card; drawn in #cardWeek, which stays hidden until one has been picked. */
  function week() {
    var el = document.getElementById("cardWeek");
    if (!el) return;
    read("cardOfWeek").then(function (w) {
      if (!w || !w.card) { el.hidden = true; return null; }
      return read("cards/" + w.card).then(function (c) {
        if (!c) { el.hidden = true; return; }
        el.hidden = false;
        var wants = Number(w.wants) || 0;
        el.innerHTML = '<h3 class="cardWeekHead">Card of the Week</h3>' + smallCard("Week", c, "cardWeekCard") +
          '<div class="cardWeekWords"><p class="cardWeekWhose">' + esc((w.ownerName || "A member") + "'s card of " + (c.djname || "Unknown DJ") + ": " + (c.artist || "") + (c.title ? " – " + c.title : "")) + "</p>" +
          '<p class="cardWeekWants">' + (wants ? esc(firetable.utilities.pluralize(wants, "member wants", "members want")) + " it." : "") +
          " Picked every Monday from members' featured cards: the one most members want.</p></div>";
        drawSmall("Week", w.card, c);
      });
    }).catch(function () {
      el.hidden = false;
      fail(el, "the Card of the Week", week);
    });
  }

  // ─── your wish list ──────────────────────────────────────────────────────

  /** Take a card off your wish list (and off its wanters). */
  function unwant(key) {
    var u = {};
    u["cardWants/" + key + "/" + ftapi.uid] = null;
    u["wishlist/" + ftapi.uid + "/" + key] = null;
    return ftapi.db().ref().update(u);
  }

  /** Your wish list, each card drawn small with Remove. */
  function wishes() {
    var body = document.getElementById("cardWishBody");
    if (!body) return;
    read("wishlist/" + ftapi.uid).then(function (list) {
      var keys = Object.keys(list || {});
      count("cardWishBox", keys.length ? String(keys.length) : "");
      if (!keys.length) {
        body.innerHTML = '<p class="cardMoreEmpty">Nothing on your wish list. Open someone\'s card larger (in chat, on a DJ page, or the Card of the Week) and choose Want.</p>';
        return null;
      }
      return Promise.all(keys.map(function (k) { return read("cards/" + k); })).then(function (cards) {
        body.innerHTML = '<ul class="cardWishList">' + keys.map(function (k, i) {
          return '<li class="cardWish" data-card="' + esc(k) + '">' + smallCard("wish" + k, cards[i]) + '<span class="cardWishWords">' + esc(label(cards[i])) + "</span>" +
            '<button type="button" class="butt graybutt cardWishRemove" data-card="' + esc(k) + '">Remove</button></li>';
        }).join("") + "</ul>";
        keys.forEach(function (k, i) { drawSmall("wish" + k, k, cards[i]); });
      });
    }).catch(function () { fail(body, "your wish list", wishes); });
  }

  /** Remove pressed: off the list, or say it didn't save. */
  function removeWish(btn) {
    var key = btn.getAttribute("data-card");
    btn.disabled = true;
    unwant(key).then(wishes, function () {
      btn.disabled = false;
      firetable.ui.toast("Couldn't take that card off your wish list. Try again in a moment.", "error");
    });
  }

  // ─── your sets ───────────────────────────────────────────────────────────

  /**
   * Your cards by DJ, against how many of theirs were ever printed.
   * @param {Object} mine - your cards, by key
   * @param {Object} printed - cardSets: {djid: {name, printed}}
   * @returns {Array<{djid: string, name: string, have: number, of: number, done: boolean}>}
   */
  function setsOf(mine, printed) {
    var by = {};
    Object.keys(mine || {}).forEach(function (k) {
      var c = mine[k] || {};
      var id = c.djid || ("name:" + (c.djname || ""));
      by[id] = by[id] || { djid: id, name: c.djname || "Unknown DJ", have: 0 };
      by[id].have++;
    });
    return Object.keys(by).map(function (id) {
      var s = by[id], p = (printed || {})[id] || {};
      s.name = p.name || s.name;
      s.of = Math.max(Number(p.printed) || 0, 0);
      s.done = s.of > 0 && s.have >= s.of;
      return s;
    }).sort(function (a, b) {
      var fa = a.of ? a.have / a.of : 0, fb = b.of ? b.have / b.of : 0;
      return (b.done - a.done) || (fb - fa) || (b.have - a.have) || a.name.localeCompare(b.name);
    });
  }

  /** Your sets, each "Ana · 3 of 12" with a bar, and Complete set when you have them all. */
  function sets(mine) {
    var body = document.getElementById("cardSetsBody");
    if (!body) return;
    read("cardSets").then(function (printed) {
      var rows = setsOf(mine, printed);
      var done = rows.filter(function (s) { return s.done; }).length;
      count("cardSetsBox", done ? done + " complete" : "");
      if (!rows.length) {
        body.innerHTML = '<p class="cardMoreEmpty">Grab a card in chat to start a set: every card of a DJ that was ever printed.</p>';
        return;
      }
      body.innerHTML = '<ul class="cardSetList">' + rows.map(function (s) {
        var words = s.name + " · " + (s.of ? s.have + " of " + s.of : firetable.utilities.pluralize(s.have, "card", "cards"));
        return '<li class="cardSetRow' + (s.done ? " is-done" : "") + '"><span class="cardSetName">' + esc(words) + "</span>" +
          (s.of ? '<progress class="cardSetBar" max="' + s.of + '" value="' + Math.min(s.have, s.of) + '" aria-label="' + esc(words) + '"></progress>' : "") +
          (s.done ? ' <span class="cardSetBadge">Complete set</span>' : "") + "</li>";
      }).join("") + "</ul>";
    }, function () { fail(body, "your sets", function () { sets(mine); }); });
  }

  /** A folding section's count, beside its title. */
  function count(boxId, text) {
    var el = document.querySelector("#" + boxId + " .cardMoreCount");
    if (el) el.textContent = text ? "(" + text + ")" : "";
  }

  // ─── the case and the larger view ────────────────────────────────────────

  /**
   * The top of the case, drawn fresh each time it opens: the Card of the
   * Week, then Trades, your wish list and your sets, folded.
   * @param {Object} mine - your cards, by key (what the case shows)
   */
  function caseTop(mine) {
    var main = document.getElementById("cardsMain");
    if (!main || !ftapi.uid) return;
    css();
    ["cardWeek", "cardMore"].forEach(function (id) { var old = document.getElementById(id); if (old) old.remove(); });
    main.insertAdjacentHTML("afterbegin", '<section id="cardWeek" class="cardWeek" aria-label="Card of the Week" hidden></section>' +
      '<div id="cardMore" class="cardMore">' + folding("cardTradesBox", "Trades", "cardTradesBody") +
      folding("cardWishBox", "Wish list", "cardWishBody") + folding("cardSetsBox", "Sets", "cardSetsBody") + "</div>");
    week();
    wishes();
    sets(mine);
    trades();
  }

  /** Trades (js/card-trades.js, loaded the first time). */
  function trades() {
    var body = document.getElementById("cardTradesBody");
    ftLazy.own("cardtrades-js", "js/card-trades.js").then(function () { firetable.cardTrades.load(); }, function () {
      fail(body, "your trades", trades);
    });
  }

  /**
   * A card's larger view: wanting it and offering a trade for it, or how many
   * want yours (js/card-offer.js, loaded the first time). Not for visitors.
   * @param {string} key - the card's key (null when it isn't known)
   */
  function larger(key) {
    var info = document.querySelector("#cardViewLargerModal .cardInfo");
    if (!info) return;
    var box = document.getElementById("cardMarket");
    if (!box) {
      box = document.createElement("div");
      box.id = "cardMarket";
      box.className = "cardMarket";
      info.appendChild(box);
    }
    box.replaceChildren();
    box.hidden = !key || !ftapi.uid;
    if (box.hidden) return;
    css();
    ftLazy.own("cardoffer-js", "js/card-offer.js").then(function () { firetable.cardOffer.show(key); }, function () {
      fail(box, "wanting and trading", function () { larger(key); });
    });
  }

  // a small card opens larger; Remove on the wish list
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t.closest) return;
    var c = t.closest(".cardMoreCardBtn");
    if (c) return firetable.actions.viewLargerCard(c.querySelector("canvas").id.replace(/^cardMaker/, ""));
    var rm = t.closest("#cardWishBody .cardWishRemove");
    if (rm) removeWish(rm);
  });

  return {
    caseTop: caseTop, larger: larger, css: css, read: read, nameOf: nameOf, fail: fail, label: label,
    smallCard: smallCard, drawSmall: drawSmall, count: count, unwant: unwant, setsOf: setsOf, esc: esc
  };
})();
