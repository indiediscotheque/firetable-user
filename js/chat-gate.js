/**
 * chat-gate.js — the room's moderation, as it touches your own chat box and
 * your Hop on buttons, and the send itself.
 *
 * - Sending (ftapi.actions.postChat, moved here from firetable.js): a message
 *   and its feed entry in one write, with lastChat/<uid> beside them. That's
 *   slow mode's clock: the database rules refuse a message that doesn't say
 *   when you last sent one (firetable-hostbot firebase-rules.json).
 * - Before anything goes, why it can't, said plainly: you're muted (until
 *   when), slow mode (how long to wait), your account is new (how long), or
 *   links are for mods only. The rules refuse the same; this says so first.
 * - Muted or too new: the chat box is off and says why. Someone muted can
 *   still hop on and off the decks (those are bot commands, never shown).
 * - Slow mode: after a message, a countdown under the box.
 * - Locked decks (roomSettings/decksLocked, the bot's !lock): Hop on is off
 *   for anyone who isn't a mod or a resident DJ (js/stage-deck.js asks), and
 *   their !addme isn't sent (nor a new account's, which the bot refuses too).
 *
 * Mods, supermods and the bot are never held back.
 *
 * Depends on: firetable.js (ftapi), state.js (firetable), ui.js (toast, at
 *   call time)
 */

firetable.chatGate = (function () {
  "use strict";
  var G = {};
  var mute = null; // muted/<you>: {until, by, at}
  var joined = null; // users/<you>/joined
  var muteRef = null, muteFn = null;
  var lastSent = 0; // when you last sent a message (the server's clock)
  var tick = null;

  // links: the same as the database rules' (a GIF from the picker alone is fine)
  var TLDS = "(com|net|org|io|co|me|ly|gg|tv|fm|xyz|ru|info|biz|link|app|dev|site|online|club|top|shop|live|to|cc|be)";
  var LINK = [/(https?:|www\.)/i, new RegExp("[a-z0-9-]\\." + TLDS + "(\\W|$)", "i")];
  var GIF_ONLY = /^https:\/\/(static[0-9]?\.klipy\.com|media[0-9]*\.giphy\.com|i\.giphy\.com)\/[A-Za-z0-9._~%/?&=+-]+$/;

  /** Has the text a link, as the rules see one? */
  G.hasLink = function (txt) {
    txt = String(txt || "");
    if (GIF_ONLY.test(txt)) return false;
    return LINK.some(function (re) { return re.test(txt); });
  };

  /** "9:45 PM" (today) or "Dec 3, 9:45 PM" */
  G.when = function (ms) {
    var d = new Date(ms), now = new Date();
    var time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return d.toDateString() === now.toDateString() ? time : d.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + time;
  };

  /** "45 seconds", "12 minutes", "3 hours" */
  G.wait = function (ms) {
    var s = Math.max(1, Math.ceil(ms / 1000));
    if (s < 60) return s + (s === 1 ? " second" : " seconds");
    var m = Math.ceil(s / 60);
    if (m < 60) return m + (m === 1 ? " minute" : " minutes");
    var h = Math.round(m / 60);
    return h + (h === 1 ? " hour" : " hours");
  };

  /** How long a new account still waits (ms; 0 when it doesn't). */
  function newWait(s) {
    var wait = Number((s.settings || {}).newAccountMinutes) || 0;
    if (!(wait > 0) || s.staff) return 0;
    return Math.max(0, (typeof s.joined === "number" ? s.joined : s.now) + wait * 60000 - s.now);
  }

  /**
   * Why this can't go now ("" when it can). Pure, for the tests.
   * @param {{staff: boolean, resident: boolean, now: number, muteUntil: ?number, joined: ?number, settings: Object, lastSent: number}} s
   * @param {string} txt
   * @param {string} [kind] - "bot" (a bot command: only hopping on is held back here), "react" (a reaction: only a mute),
   *   "edit" (an edit of your message, js/chat-edit-compose.js: a mute, and links while they're for mods only)
   * @returns {string}
   */
  G.reason = function (s, txt, kind) {
    var set = s.settings || {};
    if (s.staff) return "";
    if (kind === "bot") {
      if (txt !== "!addme") return "";
      if (set.decksLocked && !s.resident) return "The decks are locked right now: only mods and resident DJs can hop on.";
      var w = newWait(s);
      return w ? "New accounts can hop on the decks in " + G.wait(w) + "." : "";
    }
    if (s.muteUntil && s.muteUntil > s.now) return "You're muted until " + G.when(s.muteUntil) + ".";
    if (kind === "react") return "";
    if (kind === "edit") return set.linksModsOnly && G.hasLink(txt) ? "Only mods can post links here right now." : "";
    var left = newWait(s);
    if (left) return "New accounts can chat in " + G.wait(left) + ".";
    var slow = Number(set.slowSeconds) || 0;
    if (slow > 0 && s.lastSent && s.lastSent + slow * 1000 > s.now) return "Slow mode: you can send another message in " + G.wait(s.lastSent + slow * 1000 - s.now) + ".";
    if (set.linksModsOnly && G.hasLink(txt)) return "Only mods can post links here right now.";
    return "";
  };

  function me() { return (ftapi.uid && ftapi.users && ftapi.users[ftapi.uid]) || {}; }
  function staff() { var u = me(); return !!(ftapi.isMod || u.mod || u.supermod || u.hostbot); }

  /** Your state as G.reason reads it. */
  G.state = function () {
    return { staff: staff(), resident: !!me().resident, now: ftapi.now(), muteUntil: mute && mute.until, joined: joined, settings: ftapi.roomSettings || {}, lastSent: lastSent };
  };

  /** Why this can't be sent now ("" when it can). kind: as G.reason's */
  G.blocked = function (txt, kind) {
    if (!ftapi.uid) return "";
    return G.reason(G.state(), txt, kind);
  };

  /** A message just went (here or as a reply, js/chat-reply-compose.js): slow mode's countdown starts. */
  G.sent = function () {
    lastSent = ftapi.now();
    G.paint();
  };

  // ── The chat box ──

  function note() {
    var el = document.getElementById("chatGateNote");
    if (el) return el;
    var bottom = document.getElementById("chatbottom");
    if (!bottom) return null;
    bottom.insertAdjacentHTML("beforebegin", '<p id="chatGateNote" class="chatGateNote" role="status" hidden></p>');
    return document.getElementById("chatGateNote");
  }

  /** The box off (and why) while muted or too new; the slow mode countdown. */
  G.paint = function () {
    var box = document.getElementById("newchat"), el = note();
    if (!box || !el) return;
    var s = G.state();
    var closed = ftapi.uid ? G.reason(Object.assign({}, s, { lastSent: 0 }), "") : "";
    var slow = !closed && ftapi.uid ? G.reason(s, "") : "";
    if (closed && s.muteUntil > s.now) closed += " You can still DJ.";
    if (closed) {
      box.disabled = true;
      box.setAttribute("data-gate", "1");
    } else if (box.getAttribute("data-gate")) {
      box.removeAttribute("data-gate");
      box.disabled = document.body.classList.contains("disconnected");
    }
    el.textContent = closed || slow;
    el.hidden = !(closed || slow);
    el.setAttribute("aria-live", slow ? "off" : "polite"); // a countdown isn't read out every second
    clearTimeout(tick);
    if (closed || slow) tick = setTimeout(G.paint, slow ? 1000 : 15000);
  };

  /** The decks are locked and you're not a mod or a resident DJ. */
  G.lockedOut = function () {
    return !!(ftapi.uid && (ftapi.roomSettings || {}).decksLocked && !staff() && !me().resident);
  };

  var wasLocked = null;
  /** Hop on and the waitlist's note, drawn again when the lock (or your part in it) changes. */
  G.paintDecks = function () {
    var now = (ftapi.roomSettings || {}).decksLocked + ":" + G.lockedOut();
    if (now === wasLocked) return;
    wasLocked = now;
    document.body.classList.toggle("decks-locked", !!(ftapi.roomSettings || {}).decksLocked);
    if (firetable.deck && firetable.tableData !== undefined) firetable.deck.tableChanged(firetable.tableData);
  };

  // ── Sending ──

  /**
   * Save a chat message and its feed entry in one write, with slow mode's
   * clock, so a message never exists without its feed entry (or the other
   * way round). Before the database rules allow that, it falls back to the
   * older three steps. What can't be sent now isn't: the reason is shown, and
   * it resolves false.
   * @param {Object} data - {time, id, txt, name, ...}
   * @returns {Promise}
   */
  G.postChat = function (data) {
    var why = G.blocked(data.txt, data.botCmd ? "bot" : "");
    if (why) {
      firetable.ui.toast(why, "notice");
      return Promise.resolve(false);
    }
    var db = ftapi.db();
    var chatID = db.ref("chatData").push().key;
    var feedID = db.ref("chatFeed").push().key;
    var updates = {};
    updates["chatData/" + chatID] = Object.assign({}, data, { feedID: feedID });
    updates["chatFeed/" + feedID] = { chatID: chatID };
    // slow mode's clock: chat only (a bot command doesn't start the wait)
    if (!data.botCmd) updates["lastChat/" + ftapi.uid] = firebase.database.ServerValue.TIMESTAMP;
    return db.ref().update(updates).then(function () {
      if (!data.botCmd) G.sent();
    }, function (err) {
      if (!err || !/permission/i.test(err.code || err.message)) throw err;
      return olderSend(db, data);
    }).catch(ftapi.saveFailed("a chat message", "Couldn't send that message. Try again in a moment."));
  };

  /** Database rules from before the one-write send: the older three steps. */
  function olderSend(db, data) {
    return new Promise(function (resolve, reject) {
      var chatItem = db.ref("chatData").push(data, function (e1) {
        if (e1) return reject(e1);
        var feedItem = db.ref("chatFeed").push({ chatID: chatItem.key }, function (e2) {
          if (e2) return reject(e2);
          chatItem.child("feedID").set(feedItem.key).then(resolve, reject);
        });
      });
    });
  }

  // ── Following your own state ──

  function stop() {
    if (muteRef && muteFn) muteRef.off("value", muteFn);
    muteRef = muteFn = null;
    mute = joined = null;
    lastSent = 0;
  }

  function start() {
    stop();
    var uid = ftapi.uid;
    if (!uid) return;
    muteRef = ftapi.db().ref("muted/" + uid);
    muteFn = muteRef.on("value", function (snap) { mute = snap.val(); G.paint(); }, function () { mute = null; });
    // when you last sent a message (slow mode's clock, kept across reloads)
    ftapi.db().ref("lastChat/" + uid).once("value").then(function (snap) {
      if (ftapi.uid !== uid || typeof snap.val() !== "number") return;
      lastSent = Math.max(lastSent, snap.val());
      G.paint();
    }, function () {});
    ftapi.db().ref("users/" + uid + "/joined").once("value").then(function (snap) {
      if (ftapi.uid !== uid) return;
      joined = typeof snap.val() === "number" ? snap.val() : ftapi.now();
      G.paint();
    }, function () {});
  }

  G.init = function () {
    ftapi.events.on("loggedIn", function () { start(); G.paintDecks(); });
    ftapi.events.on("loggedOut", function () { stop(); G.paint(); G.paintDecks(); });
    ftapi.events.on("roomSettingsChanged", function () { G.paint(); G.paintDecks(); });
    ftapi.events.on("usersChanged", G.paintDecks);
    // a reconnect turns the box back on (js/init.js): off again if it should be
    ftapi.events.on("authReconnected", function () { setTimeout(G.paint, 0); });
  };

  return G;
})();

ftapi.actions.postChat = firetable.chatGate.postChat;
firetable.chatGate.init();
