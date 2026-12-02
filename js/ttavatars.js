/**
 * ttavatars.js — who may wear which Turntable avatar, and when.
 *
 * The avatars' tiers come with their list (img/tt/avatars.json `t`, written
 * by tools/tt-avatars.py, which says which ids are in each). This is what each
 * tier means in the room:
 *   classic, gold, special: worn all year by anyone
 *   halloween (October), thanksgiving (November), holiday (December),
 *   winter (December to February): worn only in their months, by the
 *   visitor's local date
 *   supermod: worn only by supermods
 *
 * A member stays the avatar they picked (users/<uid>/ttAvatar), here or gone
 * from the room: someone not in the room now (a DJ whose connection dropped,
 * a chat line from someone who left) has theirs read once. Out of its months,
 * or a supermod's for someone who isn't one, they stand as one of DEFAULTS
 * until it's back; nothing is written for them, so a seasonal pick comes back
 * with its season. Someone who hasn't picked stands as one of DEFAULTS too,
 * chosen from their id, so it stays theirs. A guest (on the site without an
 * account, js/ttfloor.js) is one of DEFAULTS at random.
 *
 * And the few avatars' own dances (reel).
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttAvatars = (function () {
  "use strict";

  // The picker's tabs, in order (a seasonal one only in its months, Supermod only for supermods)
  var TIERS = [
    { id: "classic", label: "Classic" },
    { id: "halloween", label: "Halloween", months: [10] },
    { id: "thanksgiving", label: "Thanksgiving", months: [11] },
    { id: "holiday", label: "Holiday", months: [12] },
    { id: "winter", label: "Winter", months: [12, 1, 2] },
    { id: "gold", label: "Gold" },
    { id: "special", label: "Specials" },
    { id: "supermod", label: "Supermod", supermod: true }
  ];
  var BY_ID = {};
  TIERS.forEach(function (t) { BY_ID[t.id] = t; });
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  /** Everyone without a pick (or whose pick is out of season) stands as one of these. */
  var DEFAULTS = ["1", "2", "3", "4", "5", "6", "7", "8", "34", "1002", "1003", "1004"];

  /** A string's small stable number (FNV-1a), for what shouldn't change between visits. */
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /** Today, by the visitor's clock (a test can put another day here). */
  var api = { today: function () { return new Date(); } };

  /** Whether a tier's avatars can be worn (or picked) now, by a supermod or not. */
  function isOpen(tier, supermod, date) {
    var t = BY_ID[tier];
    if (!t) return false;
    if (t.supermod && !supermod) return false;
    return !t.months || t.months.indexOf((date || api.today()).getMonth() + 1) !== -1;
  }

  /** The tabs the picker shows now. */
  function openTiers(supermod, date) {
    return TIERS.filter(function (t) { return isOpen(t.id, supermod, date); });
  }

  /** When a seasonal tier is next worn: "October", "December to February" (else ""). */
  function season(tier) {
    var m = BY_ID[tier] && BY_ID[tier].months;
    if (!m) return "";
    return MONTHS[m[0] - 1] + (m.length > 1 ? " to " + MONTHS[m[m.length - 1] - 1] : "");
  }

  // a guest's (js/ttfloor.js "guest:…") is random, drawn again on each visit: nobody knows who they are
  var GUEST_SALT = Math.random().toString(36).slice(2);

  /** The default avatar that's someone's own, from their id; a guest's, at random. */
  function fallback(uid) {
    uid = String(uid || "guest");
    return DEFAULTS[hash(uid.indexOf("guest:") === 0 ? GUEST_SALT + uid : uid) % DEFAULTS.length];
  }

  // ─── Members not in the room now ───────────────────────────────────────────

  var known = {}; // uid -> { ttAvatar, ttCat, supermod, username } as last seen, or read
  var asking = {};
  var heard = [];
  var UID = /^[A-Za-z0-9_-]{1,128}$/; // a database key, never a path

  /** What the theme needs of a member's users/<uid>. */
  function seen(u) {
    return { ttAvatar: typeof u.ttAvatar === "string" ? u.ttAvatar : null, ttCat: typeof u.ttCat === "string" ? u.ttCat : null,
      supermod: u.supermod === true, username: typeof u.username === "string" ? u.username : null };
  }

  /**
   * Someone's pick (and cat), whether they're a supermod, and their name:
   * from the room while they're in it, else as last seen, else read once
   * (onLearn hears when it arrives). { } until then.
   */
  function person(uid) {
    var u = uid && ftapi.users && ftapi.users[uid];
    if (u) {
      known[uid] = seen(u);
      return known[uid];
    }
    if (!uid || known[uid]) return known[uid] || {};
    if (!asking[uid] && UID.test(uid) && ftapi.db) read(uid);
    return {};
  }

  function read(uid) {
    asking[uid] = true;
    ftapi.db().ref("users/" + uid).once("value").then(function (s) {
      known[uid] = seen(s.val() || {});
      heard.forEach(function (fn) { fn(uid); });
    }, function () {
      known[uid] = {}; // can't be read: they stand as their default
    });
  }

  /** fn(uid) when the pick of someone not in the room arrives. */
  function onLearn(fn) { heard.push(fn); }

  // ─── The dance ─────────────────────────────────────────────────────────────

  /**
   * A front's dance frames, for the few whose art moves as they bob (its `d`, from
   * tools/tt-avatars.py): Turntable's own for the gold avatars (bolts that flicker,
   * hair and antennae that glow, scarves that flap, light sticks that spin) and
   * deepcut's for 35 (its visor shows a heart, then an arrow). css/ttskin.css plays
   * them while a DJ bobs, in place of the parts after them. "" for everyone else.
   */
  function reel(s) {
    var d = s && s.d;
    if (!d) return "";
    // [x in the sprite, w, h, dx, dy in the box, frames, from one to the next, ms, bobs]
    return '<span class="tt-reel" style="left:' + d[3] + "px;top:" + d[4] + "px;width:" + d[1] + "px;height:" + d[2] +
      "px;background-position:-" + d[0] + "px 0;--r0:-" + d[0] + "px;--r1:-" + (d[0] + d[5] * d[6]) + "px;--rn:" + d[5] +
      ";--rt:" + d[7] + "ms;--rk:" + d[8] + '"></span>';
  }

  api.TIERS = TIERS;
  api.DEFAULTS = DEFAULTS;
  api.hash = hash;
  api.isOpen = isOpen;
  api.openTiers = openTiers;
  api.season = season;
  api.fallback = fallback;
  api.person = person;
  api.onLearn = onLearn;
  api.reel = reel;
  return api;
})();
