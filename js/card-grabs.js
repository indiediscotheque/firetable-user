/**
 * card-grabs.js — GRAB buttons on printed cards (#247).
 *
 * The bot's "A new trading card has been printed!" names the card (grab). Its
 * button sends "!grab <card>" as a bot command (nothing shows in chat) and
 * follows the card's owner: GRAB → YOURS! SEE IT, or GRABBED BY <name>. It
 * greys out as GONE once a newer card is printed or the bot says you were too
 * late. The room sees "<name> grabbed the card!" with the card (#245).
 *
 * Before the bot's database rules allow it to name the card, it still says
 * "...printed. Type !grab to grab it for yourself!". That message gets a
 * button too, without a card id (""): it sends a plain "!grab" and learns
 * which card it was from the bot's "<name> grabbed the card!".
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), ui.js (toast), nav-state.js (nav)
 */

firetable.actions = firetable.actions || {};

firetable.cardGrabs = {}; // card id -> { ref, fn, timer, loaded, superseded, state, who }

firetable.cardGrab = {
  /** The old printing message's ask, taken off what's shown (a button does it). */
  ASK_RE: /\s*Type !grab to grab it for yourself!\s*$/,
  /** The bot's "<name> grabbed the card!", with the card. */
  GRABBED_RE: /grabbed the card!$/,
  LABELS: { open: "Grab", pending: "Grabbing…", mine: "Yours! See it", gone: "Gone" }
};

/** The GRAB buttons for a card (normally one). */
firetable.ui.grabButtons = function (cardid) {
  return Array.prototype.filter.call(document.querySelectorAll(".chat-grab-btn"), function (b) {
    return b.getAttribute("data-card") === cardid;
  });
};

/**
 * @param {string} cardid
 * @param {"open"|"pending"|"mine"|"taken"|"gone"} state
 * @param {string} [who] - Who got it (for "taken")
 */
firetable.ui.setGrabState = function (cardid, state, who) {
  var label = state === "taken" ? "Grabbed by " + (who || "someone") : firetable.cardGrab.LABELS[state];
  firetable.ui.grabButtons(cardid).forEach(function (b) {
    b.setAttribute("data-state", state);
    b.disabled = state !== "open" && state !== "mine";
    b.setAttribute("aria-label", state === "open" ? "Grab this card" : state === "mine" ? "Your card: open your card case" : label);
    b.textContent = label;
  });
  var g = firetable.cardGrabs[cardid];
  if (g && state !== "pending") {
    clearTimeout(g.timer);
    g.timer = null;
    g.state = state;
    g.who = who;
  }
};

/** Settle a card's button for good: someone has it, or it's gone. */
firetable.actions.settleGrab = function (cardid, state, who) {
  firetable.ui.setGrabState(cardid, state, who);
  firetable.actions.unwatchGrab(cardid, true);
};

/** Follow a card's owner until someone has it (or a newer card replaces it). */
firetable.actions.watchGrab = function (cardid) {
  var g = firetable.cardGrabs[cardid] = { ref: ftapi.db().ref("cards/" + cardid), fn: null, timer: null, loaded: false, superseded: false };
  var fn = g.fn = function (snap) {
    var card = snap.val();
    g.loaded = true;
    if (card && card.owner) {
      var who = (ftapi.users[card.owner] && ftapi.users[card.owner].username) || "someone";
      firetable.actions.settleGrab(cardid, card.owner === ftapi.uid ? "mine" : "taken", who);
    } else if (!card || g.superseded) {
      firetable.actions.settleGrab(cardid, "gone");
    }
  };
  g.ref.on("value", fn, function () { firetable.actions.settleGrab(cardid, "gone"); });
  if (g.fn !== fn) g.ref.off("value", fn); // settled straight from the cache
};

/**
 * @param {string} cardid
 * @param {boolean} [keepState] - Stop listening but remember how it ended
 */
firetable.actions.unwatchGrab = function (cardid, keepState) {
  var g = firetable.cardGrabs[cardid];
  if (!g) return;
  if (g.fn) g.ref.off("value", g.fn);
  clearTimeout(g.timer);
  g.fn = g.timer = null;
  if (!keepState) delete firetable.cardGrabs[cardid];
};

/**
 * Add the GRAB button to a message; older cards nobody grabbed are gone.
 * @param {?Element} chatText - the message's text (.chatText)
 * @param {string} cardid - the card, or "" when the bot didn't name it
 */
firetable.ui.addGrabButton = function (chatText, cardid) {
  if (!chatText || cardid == null) return;
  Object.keys(firetable.cardGrabs).forEach(function (id) {
    var g = firetable.cardGrabs[id];
    if (id === cardid || !g.fn) return;
    g.superseded = true;
    // still loading: its first answer says whether someone got it
    if (g.loaded) firetable.actions.settleGrab(id, "gone");
  });
  if (firetable.ui.unclaimedGrabButtons().length) firetable.ui.setGrabState("", "gone");
  var wrap = document.createElement("div");
  wrap.className = "chat-grab-wrap";
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "butt chat-grab-btn";
  btn.setAttribute("data-card", cardid);
  wrap.appendChild(btn);
  chatText.appendChild(wrap);
  if (!cardid) return firetable.ui.setGrabState("", "open");
  var known = firetable.cardGrabs[cardid];
  if (known && !known.fn) return firetable.ui.setGrabState(cardid, known.state || "gone", known.who);
  firetable.ui.setGrabState(cardid, "open");
  if (!known) firetable.actions.watchGrab(cardid);
};

/** Buttons without a card id still waiting to hear which card it was. */
firetable.ui.unclaimedGrabButtons = function () {
  return firetable.ui.grabButtons("").filter(function (b) {
    var st = b.getAttribute("data-state");
    return st === "open" || st === "pending";
  });
};

/** "<name> grabbed the card!": the card-less button was for this card. */
firetable.actions.claimGrab = function (cardid) {
  var btns = firetable.ui.unclaimedGrabButtons();
  if (!btns.length || !cardid) return;
  btns.forEach(function (b) { b.setAttribute("data-card", cardid); });
  var known = firetable.cardGrabs[cardid];
  if (known && !known.fn) firetable.ui.setGrabState(cardid, known.state || "gone", known.who);
  else if (!known) firetable.actions.watchGrab(cardid);
};

firetable.actions.grabCard = function (cardid) {
  if (!ftapi.uid) return firetable.ui.toast("Join to grab cards.", "error");
  firetable.ui.setGrabState(cardid, "pending");
  ftapi.actions.sendBotCommand(cardid ? "!grab " + cardid : "!grab");
  // no answer (the bot is restarting?): let them try again
  var timer = setTimeout(function () {
    var first = firetable.ui.grabButtons(cardid)[0];
    if (first && first.getAttribute("data-state") === "pending") firetable.ui.setGrabState(cardid, "open");
  }, 10000);
  var g = firetable.cardGrabs[cardid];
  if (g) g.timer = timer;
};

document.addEventListener("click", function (e) {
  var btn = e.target.closest && e.target.closest(".chat-grab-btn");
  if (!btn) return;
  var cardid = btn.getAttribute("data-card"), state = btn.getAttribute("data-state");
  if (state === "open") firetable.actions.grabCard(cardid);
  else if (state === "mine") firetable.nav.setView("cards");
});
