/**
 * mod-actions.js — what mods (and supermods) change in the room from the
 * site, each saved in one write with its line in the mod log (modLog/, which
 * the bot's own moderation writes to as well: firetable-hostbot
 * lib/moderation.js). The log says who did what to whom, and when.
 *
 * - Suspend and lift (supermods: banned/<uid>), make and unmake mods
 *   (supermods: users/<uid>/mod)
 * - Hide a chat message (chatFeed/<id>/hidden; the log keeps its start)
 * - Mute for a while, and unmute (muted/<uid>: the rules refuse a message,
 *   a reaction or "typing" from someone muted; never a mod or the bot)
 * - Resident DJ (users/<uid>/resident: may hop on while the decks are locked)
 * - Room settings: slow mode, the wait for new accounts, links from mods only
 *   (roomSettings/), the word filter (modSettings/words), everyone's avatars
 *
 * Each resolves true when saved, false when it wasn't (having said why).
 * Before the database rules know the mod log, the change is saved without it.
 *
 * Loaded with the mod tools (js/lazy.js: until then each of these is a
 * stand-in there that loads them first).
 *
 * Depends on: firetable.js (ftapi), ui.js (toast, at call time)
 */

(function () {
  "use strict";
  var A = ftapi.actions;
  var TIMESTAMP = firebase.database.ServerValue.TIMESTAMP;
  // the mod log's word for each room setting
  var SETTING_ACT = { slowSeconds: "slow", newAccountMinutes: "newaccount", linksModsOnly: "links", avatarStyle: "avatars" };

  /** Someone's name, as the room knows it. */
  function nameOf(uid) {
    var u = ftapi.users && ftapi.users[uid];
    return (u && u.username) || "";
  }

  /**
   * The mod log's line for this: {act, by, at, who?, name?, detail?}
   * @param {{act: string, who?: string, name?: string, detail?: string}} e
   * @returns {Object}
   */
  function logEntry(e) {
    var row = { act: e.act, by: ftapi.uid, at: TIMESTAMP };
    if (e.who) row.who = String(e.who).slice(0, 40);
    var name = e.name || (e.who ? nameOf(e.who) : "");
    if (name) row.name = String(name).slice(0, 80);
    if (e.detail) row.detail = String(e.detail).slice(0, 300);
    return row;
  }

  /**
   * Save `updates` with the log's line beside them, in one write. Refused
   * (older rules without the mod log), once more without it.
   * @param {Object} updates - path -> value
   * @param {Object} entry - for logEntry
   * @param {string} what - for "Couldn't save …"
   * @returns {Promise<boolean>}
   */
  function save(updates, entry, what) {
    var db = ftapi.db();
    var withLog = Object.assign({}, updates);
    withLog["modLog/" + db.ref("modLog").push().key] = logEntry(entry);
    return db.ref().update(withLog).then(function () { return true; }, function (err) {
      if (!err || !/permission/i.test(err.code || err.message)) throw err;
      return db.ref().update(updates).then(function () { return true; });
    }).catch(function (err) {
      ftapi.saveFailed(what)(err);
      return false;
    });
  }
  A.modSave = save;

  /** One path set, logged. */
  function set(path, value, entry, what) {
    var u = {};
    u[path] = value;
    return save(u, entry, what);
  }

  A.banUser = function (uid) { return set("banned/" + uid, true, { act: "ban", who: uid }, "the suspension"); };
  A.unbanUser = function (uid) { return set("banned/" + uid, false, { act: "unban", who: uid }, "the unban"); };
  A.modUser = function (uid) { return set("users/" + uid + "/mod", true, { act: "mod", who: uid }, "the new mod"); };
  A.unmodUser = function (uid) { return set("users/" + uid + "/mod", false, { act: "unmod", who: uid }, "that change"); };

  /**
   * Hide a chat message (the log keeps who said it and how it began).
   * @param {string} feedID
   * @param {Object} [chatData] - the message: {id, name, txt}
   */
  A.deleteChat = function (feedID, chatData) {
    var c = chatData || {};
    return set("chatFeed/" + feedID + "/hidden", true, { act: "delete", who: c.id, name: c.name, detail: String(c.txt || "").slice(0, 120) },
      "the removal of that message");
  };

  /**
   * Mute someone for a while: no chat, reactions or "typing" until then (they
   * can still DJ). The bot tells them.
   * @param {string} uid
   * @param {number} ms - how long (at most a week)
   * @param {string} label - "15 minutes", for the log
   */
  A.mute = function (uid, ms, label) {
    var until = ftapi.now() + Math.min(ms, 7 * 86400000 - 60000);
    return set("muted/" + uid, { until: until, by: ftapi.uid, at: TIMESTAMP }, { act: "mute", who: uid, detail: label }, "the mute");
  };

  /** Unmute: the mute ends now (the bot tells them, and clears it later). */
  A.unmute = function (uid) {
    return set("muted/" + uid, { until: TIMESTAMP, by: ftapi.uid, at: TIMESTAMP }, { act: "unmute", who: uid }, "the unmute");
  };

  /** Resident DJ on or off: they may hop on while the decks are locked. */
  A.setResident = function (uid, on) {
    return set("users/" + uid + "/resident", !!on, { act: on ? "resident" : "unresident", who: uid }, "the Resident DJ change");
  };

  /**
   * A room-wide setting: roomSettings/<key>. Slow mode, the new-account wait
   * and links (mods), everyone's avatars (supermods).
   * @param {string} key
   * @param {*} value
   * @param {string} [detail] - for the log ("30 seconds"), else the value
   */
  A.setRoomSetting = function (key, value, detail) {
    var act = SETTING_ACT[key] || "setting";
    var said = detail || (value === false || value === 0 || value === "" ? "off" : value === true ? "on" : String(value));
    return set("roomSettings/" + key, value, { act: act, detail: said }, "that room setting");
  };

  /** The word filter: one a line (`word*` for every word starting so). */
  A.setFilterWords = function (text) {
    var n = String(text || "").split(/[\n,]+/).filter(function (l) { return l.trim() && l.trim().charAt(0) !== "#"; }).length;
    return set("modSettings/words", String(text || "").slice(0, 4000), { act: "words", detail: n + (n === 1 ? " word" : " words") }, "the word filter");
  };
})();
