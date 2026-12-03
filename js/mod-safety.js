/**
 * mod-safety.js — the Mod tab's Room safety, for every mod.
 *
 * - Slow mode (one message every so many seconds), how long new accounts
 *   wait before they can chat, links from mods only, the word filter (one a
 *   line; the bot hides a member's message with one and tells them): saved
 *   here, with the mod log's line (js/mod-actions.js).
 * - Locking the decks (mods and Resident DJs can still hop on) and the
 *   longest track: the bot's !lock, !unlock and !maxlength, which it logs.
 * - Who's muted now, each with Unmute.
 * - The mod log: the last 50 things mods (and the bot's word filter) did,
 *   newest first, in sentences.
 *
 * The Mod tab's own sections (suspending accounts, everyone's avatars) stay
 * supermods'. Loaded with the mod tools (js/lazy.js).
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), mod-actions.js,
 *   mod-kit.js, chat-gate.js (when), helpers.js (htmlEscape)
 */

firetable.modSafety = (function () {
  "use strict";
  var S = {};
  var byId = function (id) { return document.getElementById(id); };
  var esc = function (s) { return firetable.utilities.htmlEscape(s); };
  var names = {}; // uid -> username, for the log's mods who've left
  var logRef = null, wordsRef = null;
  var logRows = [];

  var SLOW = [[0, "Off"], [5, "5 seconds"], [10, "10 seconds"], [30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"]];
  var NEW_WAIT = [[0, "Off"], [10, "10 minutes"], [60, "1 hour"], [1440, "1 day"]];
  var MAX_LEN = [[0, "No limit"], [5, "5 minutes"], [8, "8 minutes"], [10, "10 minutes"], [15, "15 minutes"], [20, "20 minutes"]];

  function options(list) {
    return list.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + "</option>"; }).join("");
  }

  function selectLine(id, label, list, hint) {
    return '<div class="settingline mo-pick"><label for="' + id + '">' + label + '</label><select id="' + id + '"' + (hint ? ' aria-describedby="' + id + 'Hint"' : "") + ">" +
      options(list) + "</select></div>" + (hint ? '<p class="settingHint" id="' + id + 'Hint">' + hint + "</p>" : "");
  }

  function checkLine(id, label) {
    return '<div class="settingline"><input type="checkbox" id="' + id + '"><label for="' + id + '">' + label + "</label></div>";
  }

  /** The sections, at the top of the Mod tab. */
  function html() {
    return '<section class="ac-section" id="mo-safety" aria-labelledby="mo-safetyLabel"><h3 class="ac-label" id="mo-safetyLabel">Room safety</h3>' +
      selectLine("mo-slow", "Slow mode", SLOW, "How often members can send a message. Mods aren't slowed.") +
      selectLine("mo-newWait", "New accounts wait", NEW_WAIT, "How old an account must be before it can chat or hop on.") +
      checkLine("mo-links", "Links from mods only (a GIF from the picker is fine)") +
      checkLine("mo-lock", "Lock the decks (mods and Resident DJs can still hop on)") +
      selectLine("mo-maxLen", "Longest track", MAX_LEN, "Longer tracks are passed over: the DJ's next one plays.") +
      '<label class="mo-wordsLabel" for="mo-words">Word filter</label>' +
      '<textarea id="mo-words" rows="4" maxlength="4000" spellcheck="false" aria-describedby="mo-wordsHint"></textarea>' +
      '<p class="settingHint" id="mo-wordsHint">One a line. <code>word*</code> catches every word starting so. A member\'s message with one is hidden, and they\'re told why.</p>' +
      '<div class="settingline"><button type="button" class="butt graybutt small" id="mo-wordsSave">Save the word filter</button><span class="settingHint" id="mo-wordsMsg" role="status"></span></div></section>' +
      '<section class="ac-section" aria-labelledby="mo-mutesLabel"><h3 class="ac-label" id="mo-mutesLabel">Muted now</h3><ul class="mo-list" id="mo-mutes"></ul></section>' +
      '<section class="ac-section" aria-labelledby="mo-logLabel"><h3 class="ac-label" id="mo-logLabel">Mod log</h3><ol class="mo-list mo-log" id="mo-log"></ol></section>';
  }

  // ── The settings, as the room has them ──

  /** A select showing `value`, with an option for it if it's not one of the usual. */
  function pick(id, value, unit) {
    var sel = byId(id);
    if (!sel) return;
    var v = String(Number(value) || 0);
    if (!sel.querySelector('option[value="' + v + '"]')) sel.insertAdjacentHTML("beforeend", '<option value="' + v + '">' + v + " " + unit + "</option>");
    sel.value = v;
  }

  S.paint = function () {
    var set = ftapi.roomSettings || {};
    pick("mo-slow", set.slowSeconds, "seconds");
    pick("mo-newWait", set.newAccountMinutes, "minutes");
    pick("mo-maxLen", set.maxSongMinutes, "minutes");
    if (byId("mo-links")) byId("mo-links").checked = !!set.linksModsOnly;
    if (byId("mo-lock")) byId("mo-lock").checked = !!set.decksLocked;
  };

  function label(list, v) {
    for (var i = 0; i < list.length; i++) if (list[i][0] === v) return list[i][1].toLowerCase();
    return v + "";
  }

  function bindSettings() {
    byId("mo-slow").addEventListener("change", function () { firetable.modKit.setSlow(Number(this.value)).then(S.paint); });
    byId("mo-newWait").addEventListener("change", function () {
      var n = Number(this.value);
      ftapi.actions.setRoomSetting("newAccountMinutes", n, label(NEW_WAIT, n)).then(S.paint);
    });
    byId("mo-links").addEventListener("change", function () { ftapi.actions.setRoomSetting("linksModsOnly", this.checked).then(S.paint); });
    // the bot's: it saves them, says so in chat and logs them; the controls follow roomSettings
    byId("mo-lock").addEventListener("change", function () {
      ftapi.actions.sendBotCommand(this.checked ? "!lock" : "!unlock");
      setTimeout(S.paint, 4000); // the bot didn't (yet): back as it is
    });
    byId("mo-maxLen").addEventListener("change", function () {
      ftapi.actions.sendBotCommand("!maxlength " + (Number(this.value) || "off"));
      setTimeout(S.paint, 4000);
    });
    byId("mo-wordsSave").addEventListener("click", function () {
      var msg = byId("mo-wordsMsg");
      msg.textContent = "Saving…";
      ftapi.actions.setFilterWords(byId("mo-words").value).then(function (ok) { msg.textContent = ok ? "Saved." : ""; });
    });
    bindWords();
  }

  /** The word filter, as saved (not while you're editing it). */
  function bindWords() {
    wordsRef = ftapi.db().ref("modSettings/words");
    wordsRef.on("value", function (snap) {
      var box = byId("mo-words");
      if (box && document.activeElement !== box) box.value = snap.val() || "";
    }, function () {
      var msg = byId("mo-wordsMsg");
      if (msg) msg.textContent = "Couldn't load the word filter (the database rules may be older than the site).";
    });
  }

  // ── Who's muted ──

  /** A mod's or member's name, known or looked up once. */
  function nameOf(uid, done) {
    var u = ftapi.users && ftapi.users[uid];
    if (u && u.username) return u.username;
    if (names.hasOwnProperty(uid)) return names[uid];
    names[uid] = "someone";
    ftapi.db().ref("users/" + uid + "/username").once("value").then(function (snap) {
      if (snap.val()) { names[uid] = snap.val(); if (done) done(); }
    }, function () {});
    return names[uid];
  }

  S.paintMutes = function (mutes) {
    var list = byId("mo-mutes");
    if (!list) return;
    var now = ftapi.now();
    var rows = Object.keys(mutes || {}).filter(function (uid) { return mutes[uid] && mutes[uid].until > now; }).map(function (uid) {
      return '<li><span>' + esc(nameOf(uid, function () { S.paintMutes(firetable.modKit.mutes); })) + ", until " + esc(firetable.chatGate.when(mutes[uid].until)) +
        '</span><button type="button" class="butt graybutt small" data-unmute="' + esc(uid) + '">Unmute</button></li>';
    });
    list.innerHTML = rows.length ? rows.join("") : '<li class="settingHint">Nobody is muted.</li>';
  };

  // ── The mod log ──

  /**
   * One line of the log, in words.
   * @param {{act: string, by: string, who?: string, name?: string, detail?: string}} e
   * @param {function(string): string} who - a uid's name
   * @returns {string}
   */
  S.sentence = function (e, who) {
    var by = who(e.by), name = e.name || (e.who ? who(e.who) : "someone"), d = e.detail || "";
    var off = d === "off";
    var lines = {
      mute: by + " muted " + name + (d ? " for " + d : ""),
      unmute: by + " unmuted " + name,
      slow: off ? by + " turned slow mode off" : by + " set slow mode to " + d,
      newaccount: off ? by + " stopped making new accounts wait" : by + " made new accounts wait " + d,
      links: by + (d === "on" ? " allowed links from mods only" : " allowed links from everyone"),
      words: by + " changed the word filter (" + d + ")",
      resident: by + " made " + name + " a Resident DJ",
      unresident: by + " removed " + name + " as a Resident DJ",
      delete: by + " hid a message from " + name + (d ? ": “" + d + "”" : ""),
      ban: by + " suspended " + name,
      unban: by + " lifted " + name + "'s suspension",
      mod: by + " made " + name + " a mod",
      unmod: by + " removed " + name + " as a mod",
      lock: by + " locked the decks",
      unlock: by + " unlocked the decks",
      move: by + " moved " + name + " in the waitlist" + (d ? " (" + d + ")" : ""),
      maxlength: off ? by + " removed the track length limit" : by + " set the longest track to " + d,
      avatars: by + " set everyone's avatars to " + d,
      filter: "The word filter hid a message from " + name + (d ? " (" + d + ")" : "")
    };
    return lines[e.act] || by + ": " + e.act + (e.who || e.name ? " " + name : "") + (d ? " (" + d + ")" : "");
  };

  S.paintLog = function () {
    var list = byId("mo-log");
    if (!list) return;
    var again = function () { S.paintLog(); };
    var who = function (uid) { return nameOf(uid, again); };
    list.innerHTML = logRows.length ? logRows.map(function (e) {
      return '<li><time>' + esc(firetable.chatGate.when(e.at)) + "</time> " + esc(S.sentence(e, who)) + "</li>";
    }).join("") : '<li class="settingHint">Nothing yet.</li>';
  };

  function watchLog() {
    logRef = ftapi.db().ref("modLog").orderByChild("at").limitToLast(50);
    logRef.on("value", function (snap) {
      var rows = [];
      snap.forEach(function (item) { rows.push(item.val()); });
      logRows = rows.reverse();
      S.paintLog();
    }, function () {
      var list = byId("mo-log");
      if (list) list.innerHTML = '<li class="settingHint">Couldn\'t load the mod log (the database rules may be older than the site).</li>';
    });
  }

  // ── Starting ──

  S.init = function () {
    var panel = byId("mod-tab");
    if (!panel || byId("mo-safety")) return;
    panel.insertAdjacentHTML("afterbegin", html());
    bindSettings();
    S.paint();
    ftapi.events.on("roomSettingsChanged", S.paint);
    firetable.modKit.onMutes(S.paintMutes);
    byId("mo-mutes").addEventListener("click", function (e) {
      var b = e.target.closest("[data-unmute]");
      if (b) firetable.modKit.unmute(b.getAttribute("data-unmute"));
    });
    watchLog();
    ftapi.events.on("loggedOut", function () {
      if (logRef) logRef.off();
      if (wordsRef) wordsRef.off();
      logRef = wordsRef = null;
      logRows = [];
    });
    ftapi.events.on("modCheck", function (on) { if (on && !logRef) { watchLog(); bindWords(); } });
  };

  return S;
})();
