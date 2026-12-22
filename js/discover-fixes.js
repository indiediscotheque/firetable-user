/**
 * discover-fixes.js — a mod's tag fix on every song the site shows, at once
 * (the owner, December 10, 2026).
 *
 * Discover's pages are built ahead: the library's weekly (the play history),
 * the charts as they finish, each year's countdown as it's counted down. A
 * fix made since one was built shows there too: the room's bot keeps the
 * fixes those pages may not have yet in discover/fixes (firetable-hostbot
 * lib/tag-fixes.js, a few KB), and every list Discover draws, plays or saves
 * goes through apply() (discover.js setList), so each song shows its fixed
 * tags wherever it is. Loaded once the page's scripts have run (js/discover-play.js,
 * js/lazy.js), then read once a visit and followed: when there are fixes, or
 * one is made while the page is open, Discover's page is drawn again. The bot also puts the fixes on its published
 * pages once a day, and lets one go once the library has it.
 *
 *   discover/fixes/<key>: {a, t, at}, the key one of
 *     "1<cid>" / "2<cid>"  an upload's new tags
 *     "s<track>"           a track's new name (a chart row's key, a countdown row's s)
 *     "a<old artist>"      an artist respelled: {a}, for the rows that name them
 *                          the old way (the name URI-encoded, "." too)
 *
 * The same rule as the bot's (fixFor). The countdown's own page
 * (js/countdown-page.js) and the library's plain pages (tools/plain-pages.mjs,
 * which requires this file) use it too, with the fixes they read themselves.
 */
/* global module */
(function (root) {
  "use strict";
  var fixes = {};
  var started = false;
  var UPLOAD = /^[12][A-Za-z0-9_-]{1,64}$/;

  /** An artist's entry key: "a" and the name, safe as a database key. */
  function artistKey(name) {
    name = String(name == null ? "" : name).trim();
    if (!name || name.length > 200) return null;
    return "a" + encodeURIComponent(name).replace(/\./g, "%2E");
  }

  /**
   * The tags a song should show by the fixes: its upload's, else its track's,
   * else its artist respelled; null when none applies or it shows them already.
   * @param {{type?, cid?, a?, t?, s?, key?}} t
   * @param {Object} [map] - the fixes (the ones followed, when left out)
   * @returns {{a: string, t: string}|null}
   */
  function fixFor(t, map) {
    map = map || fixes;
    if (!t || typeof t !== "object" || !map) return null;
    var up = t.cid == null || t.cid === "" ? null : (Number(t.type) === 2 ? "2" : "1") + String(t.cid);
    var track = t.s || t.key;
    track = track && !/^u/.test(String(track)) ? String(track) : null;
    var f = (up && UPLOAD.test(up) && map[up]) || (track && map["s" + track]);
    var to = f && typeof f.a === "string" && typeof f.t === "string" ? { a: f.a, t: f.t } : null;
    if (!to && typeof t.a === "string") {
      var ak = artistKey(t.a), af = ak && map[ak];
      if (af && typeof af.a === "string") to = { a: af.a, t: String(t.t == null ? "" : t.t) };
    }
    return to && (to.a !== t.a || to.t !== t.t) ? to : null;
  }

  /** A song with its fix on (changed in place); the song itself. */
  function fix(t, map) {
    var to = fixFor(t, map);
    if (to) { t.a = to.a; t.t = to.t; }
    return t;
  }

  /** Every song in a list with its fix on (in place); the list. Starts following the fixes. */
  function apply(tracks, map) {
    if (!map) start();
    if (tracks && typeof tracks.forEach === "function") tracks.forEach(function (t) { fix(t, map); });
    return tracks;
  }

  /** Every song row anywhere in a value (an object with a cid and its tags), fixed in place. */
  function applyDeep(value, map, depth) {
    if (!value || typeof value !== "object" || (depth || 0) > 8) return value;
    if (value.cid != null && (typeof value.a === "string" || typeof value.t === "string")) return fix(value, map);
    Object.keys(value).forEach(function (k) { applyDeep(value[k], map, (depth || 0) + 1); });
    return value;
  }

  /**
   * Follow discover/fixes (once a visit); a change redraws Discover's page.
   * @param {Object} [db] - a database to follow instead (tests)
   */
  function start(db) {
    if (started && !db) return;
    try {
      var d = db || (typeof ftapi !== "undefined" && ftapi.db ? ftapi.db() : null);
      if (!d) return;
      d.ref("discover/fixes").on("value", function (snap) {
        var was = JSON.stringify(fixes);
        fixes = snap.val() || {};
        if (JSON.stringify(fixes) !== was && root.firetable && root.firetable.discover && root.firetable.discover.redraw) root.firetable.discover.redraw();
      }, function () { /* unreadable (the rules not published yet): songs show as published */ });
      started = true;
    } catch (e) { /* before Firebase starts: the next list asks again */ }
  }

  var api = { apply: apply, applyDeep: applyDeep, fix: fix, fixFor: fixFor, artistKey: artistKey, start: start };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else (root.firetable = root.firetable || {}).discoverFixes = api;
})(typeof window !== "undefined" ? window : this);
