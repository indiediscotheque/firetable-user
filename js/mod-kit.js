/**
 * mod-kit.js — the mods' moderation in chat and on a person's card.
 *
 * - Slash commands (typed in chat, never sent as they are):
 *   /mute name [5m|15m|1h|1d] (15 minutes unless said), /unmute name,
 *   /slow [seconds|off] (slow mode; alone, what it is now), and for the bot:
 *   /lock, /unlock (the decks), /move name 2 (a place in the waitlist),
 *   /maxlength 10|off (the longest track, in minutes).
 * - A person's card (js/user-tip.js): its shield opens a menu to mute them
 *   (15 minutes, an hour, a day) or unmute them, make or unmake them a
 *   Resident DJ (they may hop on while the decks are locked), and move them
 *   up, down or to the front of the waitlist (the bot's !move). Mods,
 *   supermods and the bot are never muted, and are Resident DJs already.
 * - Who's muted now (muted/, mods only), for the card and the Mod tab's list.
 *
 * Every change is logged in the mod log with it (js/mod-actions.js).
 * Loaded with the mod tools (js/lazy.js); the Mod tab's Room safety section
 * is js/mod-safety.js.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), mod-actions.js,
 *   ui.js (positionPopover, toast), chat.js (localChatResponse), recent-list.js
 *   (menuArrows), chat-gate.js (when, wait)
 */

firetable.modKit = (function () {
  "use strict";
  var K = { mutes: {} };
  var byId = function (id) { return document.getElementById(id); };
  var esc = function (s) { return firetable.utilities.htmlEscape(s); };
  var say = function (txt) { firetable.actions.localChatResponse(txt); };
  var listeners = [];
  var mutedRef = null;

  var UNITS = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  var WORDS = { s: "second", m: "minute", h: "hour", d: "day" };

  /**
   * "15m", "1h", "1d", "90s" (or "15 minutes"): how long, and in words.
   * @param {string} txt
   * @returns {{ms: number, label: string}|null}
   */
  K.parseDuration = function (txt) {
    var m = /^(\d{1,4})\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)$/i.exec(String(txt || "").trim());
    if (!m) return null;
    var n = Number(m[1]), unit = m[2].charAt(0).toLowerCase();
    var ms = n * UNITS[unit];
    if (!n || ms > 7 * 86400000) return null;
    return { ms: ms, label: n + " " + WORDS[unit] + (n === 1 ? "" : "s") };
  };

  /**
   * "/mute some name 1h": who, and for how long (15 minutes unless said).
   * @param {string} args
   * @returns {{name: string, ms: number, label: string}}
   */
  K.parseMute = function (args) {
    var parts = String(args || "").trim().split(/\s+/);
    var last = parts.length > 1 ? K.parseDuration(parts[parts.length - 1]) : null;
    if (last) parts.pop();
    var d = last || { ms: 15 * 60000, label: "15 minutes" };
    return { name: parts.join(" ").replace(/^@/, ""), ms: d.ms, label: d.label };
  };

  /** Someone here, by name (any case, with or without @). */
  K.uidByName = function (name) {
    var want = String(name || "").trim().replace(/^@/, "").toLowerCase();
    if (!want) return null;
    for (var uid in ftapi.users || {}) {
      var u = ftapi.users[uid];
      if (u && u.username && u.username.toLowerCase() === want) return uid;
    }
    return null;
  };

  /** A mod, a supermod or the bot: never muted. */
  K.isStaff = function (uid) {
    var u = (ftapi.users && ftapi.users[uid]) || {};
    return !!(u.mod || u.supermod || u.hostbot);
  };

  /** Muted now (the mute's end, or 0). */
  K.mutedUntil = function (uid) {
    var m = K.mutes[uid];
    return m && m.until > ftapi.now() ? m.until : 0;
  };

  // ── Slash commands ──

  function findOrSay(name, cmd) {
    if (!name) { say("Like this: /" + cmd + " name"); return null; }
    var uid = K.uidByName(name);
    if (!uid) say("Nobody called " + name + " is here.");
    return uid;
  }

  var COMMANDS = {
    mute: function (args) {
      var p = K.parseMute(args), uid = findOrSay(p.name, "mute");
      if (!uid) return;
      if (K.isStaff(uid)) return say("Mods, supermods and the bot can't be muted.");
      K.mute(uid, p.ms, p.label);
    },
    unmute: function (args) {
      var uid = findOrSay(String(args || "").trim(), "unmute");
      if (uid) K.unmute(uid);
    },
    slow: function (args) {
      var arg = String(args || "").trim().toLowerCase().replace(/\s*(s|sec|secs|seconds?)$/, "");
      var now = Number((ftapi.roomSettings || {}).slowSeconds) || 0;
      if (!arg) return say(now ? "Slow mode is on: one message every " + now + " seconds." : "Slow mode is off. /slow 30 turns it on.");
      var n = /^(off|none|no|0)$/.test(arg) ? 0 : Number(arg);
      if (!(n >= 0 && n <= 600 && Math.floor(n) === n)) return say("Like this: /slow 30 (seconds, up to 600) or /slow off");
      K.setSlow(n);
    },
    lock: function () { ftapi.actions.sendBotCommand("!lock"); },
    unlock: function () { ftapi.actions.sendBotCommand("!unlock"); },
    move: function (args) {
      if (!/\S\s+\S/.test(String(args || ""))) return say("Like this: /move name 2 (1 is next in line)");
      ftapi.actions.sendBotCommand("!move " + String(args).trim());
    },
    maxlength: function (args) { ftapi.actions.sendBotCommand(("!maxlength " + String(args || "").trim()).trim()); }
  };

  /** Run a mod's slash command (js/chat-commands.js hands them here). */
  K.command = function (name, args) {
    if (COMMANDS[name]) COMMANDS[name](args);
  };

  // ── The changes, with a word in chat (only you see it) ──

  K.mute = function (uid, ms, label) {
    var name = (ftapi.users[uid] || {}).username || "them";
    return ftapi.actions.mute(uid, ms, label).then(function (ok) {
      if (ok) say("Muted " + name + " for " + label + ". They can still DJ.");
    });
  };

  K.unmute = function (uid) {
    var name = (ftapi.users[uid] || {}).username || "them";
    if (!K.mutedUntil(uid)) return Promise.resolve(say(name + " isn't muted."));
    return ftapi.actions.unmute(uid).then(function (ok) { if (ok) say("Unmuted " + name + "."); });
  };

  K.setSlow = function (n) {
    return ftapi.actions.setRoomSetting("slowSeconds", n, n ? n + " seconds" : "off").then(function (ok) {
      if (ok) say(n ? "Slow mode is on: one message every " + n + " seconds (mods aren't slowed)." : "Slow mode is off.");
    });
  };

  // ── Who's muted (mods can read muted/) ──

  /** Be told when the mutes change: fn(mutes). */
  K.onMutes = function (fn) { listeners.push(fn); fn(K.mutes); };

  function watchMutes() {
    if (mutedRef) mutedRef.off();
    mutedRef = ftapi.db().ref("muted");
    mutedRef.on("value", function (snap) {
      K.mutes = snap.val() || {};
      listeners.forEach(function (fn) { fn(K.mutes); });
    }, function () { K.mutes = {}; });
  }

  // ── A person's card: the mods' menu ──

  function menuEl() {
    var menu = byId("modCardMenu");
    if (menu) return menu;
    document.body.insertAdjacentHTML("beforeend", '<div id="modCardMenu" popover="auto" class="ft-popover"><div id="modCardArrow" class="ft-arrow"></div>' +
      '<div class="ft-popover-box ft-menu" role="menu" aria-labelledby="modCardWho"><p class="modCardWho" id="modCardWho"></p><div class="modCardItems"></div></div></div>');
    menu = byId("modCardMenu");
    menu.addEventListener("click", function (e) {
      var item = e.target.closest("[data-mk]");
      if (!item) return;
      menu.hidePopover();
      K.cardAction(item.getAttribute("data-mk"), menu.getAttribute("data-for"));
    });
    if (firetable.ui.menuArrows) firetable.ui.menuArrows(menu);
    return menu;
  }

  /** Where they are in the waitlist: {pos (1 is next), count}, or null. */
  K.linePlace = function (uid) {
    var keys = Object.keys(firetable.waitlistData || {});
    for (var i = 0; i < keys.length; i++) if (firetable.waitlistData[keys[i]].id === uid) return { pos: i + 1, count: keys.length };
    return null;
  };

  /**
   * The menu's items for this person: [data-mk, icon, words].
   * @param {string} uid
   * @returns {Array<Array<string>>}
   */
  K.cardItems = function (uid) {
    var u = (ftapi.users && ftapi.users[uid]) || {};
    var items = [];
    if (!K.isStaff(uid)) {
      var until = K.mutedUntil(uid);
      if (until) items.push(["unmute", "volume_off", "Unmute (muted until " + firetable.chatGate.when(until) + ")"]);
      items.push(["mute:15m", "volume_off", "Mute for 15 minutes"], ["mute:1h", "volume_off", "Mute for an hour"], ["mute:1d", "volume_off", "Mute for a day"]);
      items.push(u.resident ? ["unresident", "headphones", "Remove Resident DJ"] : ["resident", "headphones", "Make Resident DJ"]);
    }
    var at = K.linePlace(uid);
    if (at && at.pos > 1) items.push(["move:top", "vertical_align_top", "Move to the front of the waitlist"], ["move:" + (at.pos - 1), "arrow_upward", "Move up the waitlist"]);
    if (at && at.pos < at.count) items.push(["move:" + (at.pos + 1), "arrow_downward", "Move down the waitlist"]);
    return items;
  };

  /** Open the menu for `uid` beside `anchor`. */
  K.cardMenu = function (anchor, uid) {
    var u = ftapi.users && ftapi.users[uid];
    if (!u || !anchor) return;
    var menu = menuEl(), items = K.cardItems(uid);
    menu.setAttribute("data-for", uid);
    byId("modCardWho").textContent = u.username || "";
    menu.querySelector(".modCardItems").innerHTML = items.length ? items.map(function (it) {
      return '<button type="button" role="menuitem" class="butt graybutt" data-mk="' + esc(it[0]) + '"><i class="material-symbols-outlined" aria-hidden="true">' + it[1] + "</i> " + esc(it[2]) + "</button>";
    }).join("") : '<p class="settingHint">Nothing to do for a mod here.</p>';
    if (menu.matches(":popover-open")) menu.hidePopover();
    menu.style.visibility = "hidden";
    menu.showPopover();
    firetable.ui.positionPopover(anchor, menu, byId("modCardArrow"), "bottom").then(function () {
      var first = menu.querySelector('[role="menuitem"]');
      if (first) first.focus();
    });
  };

  /** What a menu item does. */
  K.cardAction = function (act, uid) {
    var u = ftapi.users && ftapi.users[uid];
    if (!u) return;
    var parts = act.split(":");
    if (parts[0] === "mute") {
      var d = K.parseDuration(parts[1]);
      return K.mute(uid, d.ms, d.label);
    }
    if (parts[0] === "unmute") return K.unmute(uid);
    if (parts[0] === "resident" || parts[0] === "unresident") {
      var on = parts[0] === "resident";
      return ftapi.actions.setResident(uid, on).then(function (ok) {
        if (ok) say(on ? u.username + " is a Resident DJ: they can hop on while the decks are locked." : u.username + " isn't a Resident DJ any more.");
      });
    }
    if (parts[0] === "move") ftapi.actions.sendBotCommand("!move " + u.username + " " + parts[1]);
  };

  // ── Starting ──

  /** The Mod tab: every mod gets it (Room safety); suspensions and avatars stay supermods'. */
  function showModTab() {
    var me = (ftapi.users && ftapi.users[ftapi.uid]) || {};
    var tab = byId("modTab"), item = byId("nav-acctMod"), panel = byId("mod-tab");
    if (tab) tab.style.display = "inline-block";
    if (item) item.hidden = false;
    // suspensions and everyone's avatars: supermods only
    ["mo-suspendLabel", "mo-activeLabel", "mo-avatarLabel"].forEach(function (id) {
      var sec = panel && panel.querySelector('[aria-labelledby="' + id + '"]');
      if (sec) sec.hidden = !me.supermod;
    });
  }

  var started = false;

  /** Once you're a mod (a script that loaded these for someone else does nothing). */
  function start() {
    if (started || !ftapi.isMod) return;
    started = true;
    watchMutes();
    showModTab();
    if (firetable.modSafety) firetable.modSafety.init();
  }

  K.init = function () {
    start();
    ftapi.events.on("modCheck", function (on) {
      if (!on) return;
      if (!started) return start();
      watchMutes();
      showModTab();
    });
    ftapi.events.on("loggedOut", function () {
      if (mutedRef) mutedRef.off();
      mutedRef = null;
      K.mutes = {};
      var tab = byId("modTab");
      if (tab) tab.style.display = "";
    });
  };

  return K;
})();
