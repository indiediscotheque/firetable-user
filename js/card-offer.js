/**
 * card-offer.js — wanting a card and offering a trade for it, in a card's
 * larger view (js/card-more.js loads it the first time a member opens one):
 *
 * - someone else's card: Want (it goes on your wish list, and its owner sees
 *   one more member wants it) and Offer a trade (pick one of your cards; the
 *   owner answers in their card case's Trades, js/card-trades.js);
 * - your own: how many members want it.
 *
 * An unclaimed card (still to be grabbed in chat) has neither.
 *
 * The writes are the hostbot's contract (its firebase-rules.json): a want is
 * cardWants/<card>/<uid> and wishlist/<uid>/<card>, set or removed together
 * in one update; an offer is a new cardTrades entry {from, to, give, want,
 * at, state: "open"}. Whose card it is is read afresh each time (a card can
 * change hands while it's shown).
 */
firetable.cardOffer = (function () {
  "use strict";
  var M = firetable.cardMore;
  var esc = M.esc;
  var at = null; // the card shown: {key, owner, wants}
  var retry = null; // what Try again does, after a save that failed

  function box() { return document.getElementById("cardMarket"); }
  var n = function (wants) { return Object.keys(wants || {}).length; };

  /**
   * Want a card, or stop wanting it: its wanters and your wish list in one update.
   * @param {string} key
   * @param {boolean} on
   * @returns {Promise}
   */
  function want(key, on) {
    if (!on) return M.unwant(key);
    var u = {};
    u["cardWants/" + key + "/" + ftapi.uid] = true;
    u["wishlist/" + ftapi.uid + "/" + key] = true;
    return ftapi.db().ref().update(u);
  }

  /**
   * Offer one of your cards for someone else's.
   * @param {string} give - your card's key
   * @param {string} wanted - their card's key
   * @param {string} to - their uid
   * @returns {Promise}
   */
  function offer(give, wanted, to) {
    return ftapi.db().ref("cardTrades").push({ from: ftapi.uid, to: to, give: give, want: wanted, at: firebase.database.ServerValue.TIMESTAMP, state: "open" });
  }

  /** "3 members want this", or for someone else's card nothing when nobody does. */
  function wantWords(count, mine) {
    if (!count) return mine ? "No members want this card yet." : "";
    return firetable.utilities.pluralize(count, "member wants", "members want") + " this card.";
  }

  /** Draw the controls for the card shown. */
  function paint() {
    var el = box();
    if (!el || !at) return;
    var mine = at.owner === ftapi.uid;
    var wanted = !!(at.wants && at.wants[ftapi.uid]);
    el.hidden = false;
    el.innerHTML = '<p id="cardWantCount" class="cardWantCount">' + esc(wantWords(n(at.wants), mine)) + "</p>" +
      (mine ? "" : '<div class="cardMarketActions">' +
        '<button type="button" id="cardWantBtn" class="butt graybutt cardWantBtn" aria-pressed="' + wanted + '">' +
        '<i class="material-symbols-' + (wanted ? "filled" : "outlined") + '" aria-hidden="true">favorite</i> Want this card</button>' +
        '<button type="button" id="cardOfferBtn" class="butt cardOfferBtn">Offer a trade</button></div>' +
        '<div id="cardOfferPick" class="cardOfferPick" hidden></div>') +
      '<div id="cardMarketStatus" class="cardMarketStatus" role="status"></div>';
  }

  /** Say how a save went: a plain line, or what failed with Try again. */
  function status(text, failed, again) {
    var el = document.getElementById("cardMarketStatus");
    if (!el) return;
    retry = failed ? again : null;
    if (failed) M.fail(el, text, function () { if (retry) retry(); }, "save");
    else el.textContent = text;
  }

  /**
   * Show the controls for a card (js/card-more.js's larger, each time a card
   * is shown larger): whose it is and who wants it, read afresh.
   * @param {string} key
   */
  function show(key) {
    var el = box();
    if (!el) return;
    at = { key: key };
    el.innerHTML = '<p class="cardMoreWait">Loading…</p>';
    Promise.all([M.read("cards/" + key + "/owner"), M.read("cardWants/" + key)]).then(function (r) {
      if (!at || at.key !== key) return; // another card is shown now
      at.owner = r[0];
      at.wants = r[1] || {};
      if (!at.owner) { el.hidden = true; el.replaceChildren(); return; } // unclaimed: grabbed in chat, not traded
      paint();
    }, function () {
      if (at && at.key === key) M.fail(el, "who wants this card", function () { show(key); });
    });
  }

  /** Want pressed: on or off, then the count again; or say it didn't save. */
  function toggleWant() {
    var c = at, btn = document.getElementById("cardWantBtn");
    if (!c || !btn) return;
    var on = btn.getAttribute("aria-pressed") !== "true";
    btn.disabled = true;
    want(c.key, on).then(function () {
      if (at !== c) return;
      if (on) c.wants[ftapi.uid] = true;
      else delete c.wants[ftapi.uid];
      paint();
      document.getElementById("cardWantBtn").focus(); // drawn again: the focus stays on it
      status(on ? "On your wish list. Its owner sees one more member wants it." : "Off your wish list.");
    }, function () {
      if (at !== c) return;
      btn.disabled = false;
      status(on ? "that you want this card" : "that you don't want this card any more", true, toggleWant);
    });
  }

  /** Your cards, for picking one to give: newest number first. */
  function yourCards() {
    return M.read(ftapi.db().ref("cards").orderByChild("owner").equalTo(ftapi.uid)).then(function (all) {
      return Object.keys(all || {}).map(function (k) { return { key: k, c: all[k] }; }).sort(function (a, b) {
        return (Number(b.c.cardnum) || 0) - (Number(a.c.cardnum) || 0);
      });
    });
  }

  /** Offer a trade pressed: pick which of your cards to give. */
  function openPick() {
    var pick = document.getElementById("cardOfferPick");
    if (!pick || !at) return;
    var c = at;
    pick.hidden = false;
    pick.innerHTML = '<p class="cardMoreWait">Loading your cards…</p>';
    yourCards().then(function (cards) {
      if (at !== c) return;
      if (!cards.length) {
        pick.innerHTML = '<p class="cardMoreEmpty">You have no cards to offer yet. Grab one in chat when it\'s printed.</p>';
        return;
      }
      pick.innerHTML = '<label for="cardOfferGive">Your card to give</label>' +
        '<select id="cardOfferGive" class="cardFilterSelect">' + cards.map(function (x) {
          return '<option value="' + esc(x.key) + '">' + esc(M.label(x.c) + (x.c.cardnum ? " (No. " + x.c.cardnum + ")" : "")) + "</option>";
        }).join("") + "</select>" +
        '<div class="cardMarketActions"><button type="button" id="cardOfferSend" class="butt">Send offer</button>' +
        '<button type="button" id="cardOfferCancel" class="butt graybutt">Cancel</button></div>';
      document.getElementById("cardOfferGive").focus();
    }, function () {
      if (at === c) M.fail(pick, "your cards", openPick);
    });
  }

  /** Send offer pressed: the offer goes to the card's owner; or say it didn't save. */
  function send() {
    var c = at, sel = document.getElementById("cardOfferGive"), btn = document.getElementById("cardOfferSend");
    if (!c || !sel || !btn) return;
    var give = sel.value;
    btn.disabled = true;
    offer(give, c.key, c.owner).then(function () {
      return M.nameOf(c.owner);
    }).then(function (name) {
      if (at !== c) return;
      document.getElementById("cardOfferPick").hidden = true;
      status("Offer sent. " + name + " can accept it in their card case's Trades.");
    }, function () {
      if (at !== c) return;
      btn.disabled = false;
      status("your offer", true, send);
    });
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t.closest || !t.closest("#cardMarket")) return;
    if (t.closest("#cardWantBtn")) toggleWant();
    else if (t.closest("#cardOfferBtn")) openPick();
    else if (t.closest("#cardOfferSend")) send();
    else if (t.closest("#cardOfferCancel")) {
      var pick = document.getElementById("cardOfferPick");
      pick.hidden = true;
      pick.replaceChildren();
      document.getElementById("cardOfferBtn").focus();
    }
  });

  return { show: show, want: want, offer: offer, wantWords: wantWords };
})();
