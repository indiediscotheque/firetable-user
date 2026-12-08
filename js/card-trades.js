/**
 * card-trades.js — Trades, in the card case (js/card-more.js loads it the
 * first time the case opens): offers for your cards, with both cards and
 * Accept or Decline; your offers for others' cards, with Cancel; and the last
 * few that finished.
 *
 * A trade (cardTrades/<id>, the hostbot's firebase-rules.json) is made by
 * "Offer a trade" in a card's larger view (js/card-offer.js): {from, to, give,
 * want, at, state: "open"}. Whoever it's for answers by setting its state to
 * "accepted" or "declined"; whoever made it may set "cancelled". Nothing else
 * may change. The bot does the swap: on "accepted" it checks both still own
 * their cards, swaps them and sets "done" (or "failed", with why); an open
 * offer a week old becomes "expired".
 *
 * Read with the two queries the rules allow: orderByChild("to") and
 * orderByChild("from"), each equal to your uid.
 */
firetable.cardTrades = (function () {
  "use strict";
  var M = firetable.cardMore;
  var esc = M.esc;
  var RECENT = 6;
  var DONE = {
    done: "Swapped", declined: "Declined", cancelled: "Cancelled", expired: "Expired (a week with no answer)", failed: "Didn't go through"
  };

  /** Your trades, both ways: {id: trade}. */
  function mine() {
    var q = function (side) { return M.read(ftapi.db().ref("cardTrades").orderByChild(side).equalTo(ftapi.uid)); };
    return Promise.all([q("to"), q("from")]).then(function (r) { return Object.assign({}, r[0] || {}, r[1] || {}); });
  }

  /** Every card the trades name, and everyone in them: {cards: {key: card}, names: {uid: name}}. */
  function details(trades) {
    var keys = {}, uids = {};
    Object.keys(trades).forEach(function (id) {
      var t = trades[id];
      keys[t.give] = keys[t.want] = true;
      uids[t.from === ftapi.uid ? t.to : t.from] = true;
    });
    var cards = {}, names = {};
    return Promise.all(Object.keys(keys).map(function (k) {
      return M.read("cards/" + k).then(function (c) { cards[k] = c; }, function () { cards[k] = null; });
    }).concat(Object.keys(uids).map(function (u) {
      return M.nameOf(u).then(function (n) { names[u] = n; });
    }))).then(function () { return { cards: cards, names: names }; });
  }

  /**
   * Sort trades into what's waiting on you, what's waiting on them, and the
   * last few finished (newest first). An accepted one is on its way: it stays
   * with the open ones until the bot has swapped the cards.
   */
  function sortOut(trades) {
    var out = { incoming: [], outgoing: [], recent: [] };
    Object.keys(trades).forEach(function (id) {
      var t = Object.assign({ id: id }, trades[id]);
      if (t.state === "open" || t.state === "accepted") out[t.to === ftapi.uid ? "incoming" : "outgoing"].push(t);
      else if (DONE[t.state]) out.recent.push(t);
    });
    var newest = function (a, b) { return (b.at || 0) - (a.at || 0); };
    out.incoming.sort(newest);
    out.outgoing.sort(newest);
    out.recent = out.recent.sort(newest).slice(0, RECENT);
    return out;
  }

  /** Both cards of a trade: the one you'd get, and the one you'd give. */
  function pair(t, d) {
    var yours = t.from === ftapi.uid ? t.give : t.want, theirs = t.from === ftapi.uid ? t.want : t.give;
    var half = function (key, words) {
      return '<figure class="cardTradeSide">' + M.smallCard("tr" + t.id + key, d.cards[key]) + "<figcaption>" + words + "</figcaption></figure>";
    };
    return '<div class="cardTradeCards">' + half(theirs, "You get") + '<span class="cardTradeArrow" aria-hidden="true">⇄</span>' + half(yours, "You give") + "</div>";
  }

  /** A trade in words: who, and which cards. */
  function words(t, d) {
    var them = esc(d.names[t.from === ftapi.uid ? t.to : t.from] || "someone");
    var c = function (k) { return esc(M.label(d.cards[k])); };
    return t.from === ftapi.uid
      ? "You offered " + them + " " + c(t.give) + " for theirs: " + c(t.want) + "."
      : them + " offers " + c(t.give) + " for yours: " + c(t.want) + ".";
  }

  /** One open trade: both cards, the words, and what you can do (or that it's on its way). */
  function openRow(t, d) {
    var acts = t.state === "accepted" ? '<p class="cardTradeState">Accepted: the cards swap in a moment.</p>'
      : t.to === ftapi.uid
        ? '<button type="button" class="butt cardTradeAccept" data-trade="' + esc(t.id) + '">Accept</button>' +
          '<button type="button" class="butt graybutt cardTradeDecline" data-trade="' + esc(t.id) + '">Decline</button>'
        : '<button type="button" class="butt graybutt cardTradeCancel" data-trade="' + esc(t.id) + '">Cancel</button>';
    return '<li class="cardTrade" data-trade="' + esc(t.id) + '">' + pair(t, d) + '<p class="cardTradeWords">' + words(t, d) + "</p>" +
      '<div class="cardTradeActions">' + acts + "</div></li>";
  }

  /** One finished trade, in a line. */
  function recentRow(t, d) {
    var why = t.state === "failed" && t.why ? ": " + esc(t.why) : "";
    return '<li class="cardTradeDone is-' + esc(t.state) + '"><b>' + esc(DONE[t.state]) + why + ".</b> " + words(t, d) + "</li>";
  }

  /** The section: what's waiting on you first (it opens by itself when there's any), then yours, then the finished. */
  function render(body, s, d) {
    var list = function (rows, fn, cls) { return '<ul class="' + cls + '">' + rows.map(function (t) { return fn(t, d); }).join("") + "</ul>"; };
    var waiting = s.incoming.filter(function (t) { return t.state === "open"; }).length;
    M.count("cardTradesBox", waiting ? waiting + " for you" : "");
    if (waiting) document.getElementById("cardTradesBox").open = true;
    if (!s.incoming.length && !s.outgoing.length && !s.recent.length) {
      body.innerHTML = '<p class="cardMoreEmpty">No trades yet. Open someone\'s card larger (in chat, on a DJ page, or the Card of the Week) and choose Offer a trade.</p>';
      return;
    }
    body.innerHTML =
      (s.incoming.length ? '<h4 class="cardTradeHead">Offers for your cards</h4>' + list(s.incoming, openRow, "cardTradeList") : "") +
      (s.outgoing.length ? '<h4 class="cardTradeHead">Your offers</h4>' + list(s.outgoing, openRow, "cardTradeList") : "") +
      (s.recent.length ? '<h4 class="cardTradeHead">Finished</h4>' + list(s.recent, recentRow, "cardTradeRecent") : "");
    s.incoming.concat(s.outgoing).forEach(function (t) {
      [t.give, t.want].forEach(function (k) { M.drawSmall("tr" + t.id + k, k, d.cards[k]); });
    });
  }

  /** Load your trades into the section (again, after an answer). */
  function load() {
    var body = document.getElementById("cardTradesBody");
    if (!body || !ftapi.uid) return Promise.resolve();
    return mine().then(function (trades) {
      var s = sortOut(trades);
      var shown = {};
      s.incoming.concat(s.outgoing, s.recent).forEach(function (t) { shown[t.id] = trades[t.id]; });
      return details(shown).then(function (d) { render(body, s, d); });
    }).catch(function () { M.fail(body, "your trades", load); });
  }

  /**
   * Answer a trade, or take yours back: its state, the one thing that may change.
   * @param {string} id
   * @param {"accepted"|"declined"|"cancelled"} state
   */
  function answer(id, state) {
    return ftapi.db().ref("cardTrades/" + id + "/state").set(state);
  }

  /** Accept, Decline or Cancel pressed: saved, then the section again; or say it didn't save. */
  function pressed(row, id, state) {
    row.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
    answer(id, state).then(function () {
      firetable.ui.toast({ accepted: "Accepted: the cards swap in a moment.", declined: "Offer declined.", cancelled: "Offer cancelled." }[state], "success");
      return load();
    }, function () {
      var acts = row.querySelector(".cardTradeActions");
      M.fail(acts, "your answer", function () { pressed(row, id, state); }, "save");
    });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#cardTradesBody .cardTradeAccept, #cardTradesBody .cardTradeDecline, #cardTradesBody .cardTradeCancel");
    if (!b) return;
    pressed(b.closest(".cardTrade"), b.getAttribute("data-trade"), b.classList.contains("cardTradeAccept") ? "accepted" : b.classList.contains("cardTradeDecline") ? "declined" : "cancelled");
  });

  return { load: load, answer: answer, sortOut: sortOut };
})();
