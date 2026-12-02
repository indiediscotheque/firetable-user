/**
 * ttfloor.js — the Turntable theme's floor: its spots, and who stands where.
 *
 * Everyone in the room who isn't at the decks stands on the floor, and so do
 * the guests (people on the site without an account, counted by
 * js/audience.js): each guest is a random one of the basic avatars
 * (js/ttavatars.js DEFAULTS), drawn again on each visit, as nobody knows who
 * they are. A guest looking at the room is one of them: "Guest (you)", as
 * the avatar they picked on this device, else a random basic one. The radio
 * stream's listeners stand there too, the same way, as "Radio listener"
 * with headphones at their feet.
 *
 * Each member has a favourite spot from their id and takes the next free one
 * when it's taken, so their place stays put between visits; the guests fill
 * in after them, then the radio's listeners. Rows further back stand smaller.
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttFloor = (function () {
  "use strict";

  var W = 1468; // the stage art's width (js/ttskin.js W): spots are in its units
  var GUEST = "guest:"; // a guest's place on the floor, "guest:1", "guest:2"…
  var YOU = "guest:you"; // you, a guest
  var RADIO = "guest:radio:"; // a radio listener's place, "guest:radio:1"… (a guest too: random, no card)

  function hash(s) { return firetable.ttAvatars.hash(s); }

  // made on first use: js/ttavatars.js (the hash) loads beside this file
  var SPOTS = null;
  function spots() {
    if (!SPOTS) SPOTS = makeSpots();
    return SPOTS;
  }
  function makeSpots() {
    // rows from the back (f 0) to the front (f 1): further back stands smaller
    // sizes as deepcut's floor: the front row at the avatar's own size, the back row three quarters
    var out = [], rows = [[0, 0.74, 14], [0.18, 0.79, 13], [0.37, 0.84, 13], [0.57, 0.89, 12], [0.78, 0.94, 11], [1, 1.0, 10]];
    rows.forEach(function (r, ri) {
      var n = r[2], span = 1180 - ri * 10;
      for (var k = 0; k < n; k++) {
        var x = W / 2 - span / 2 + span * (k + 0.5) / n + (ri % 2 ? 22 : -22);
        var j = hash("spot" + ri + "." + k) >>> 0;
        out.push({ x: Math.round(x + (j % 30) - 15), f: Math.max(0, Math.min(1, r[0] + (((j >>> 5) % 9) - 4) / 200)), s: r[1] });
      }
    });
    return out;
  }

  function isGuest(id) { return typeof id === "string" && id.indexOf(GUEST) === 0; }
  function isRadio(id) { return typeof id === "string" && id.indexOf(RADIO) === 0; }

  /**
   * The guests on the floor: as many as the site counts (a guest looking is
   * among them, first, even before their own count comes back), then the
   * radio stream's listeners.
   */
  function guests() {
    var d = firetable.audience && firetable.audience.data && firetable.audience.data();
    var n = d ? d.guests | 0 : 0, out = [];
    if (!ftapi.uid) { out.push(YOU); n--; }
    for (var k = 1; k <= n; k++) out.push(GUEST + k);
    var radio = d && d.stream ? d.stream.listeners | 0 : 0;
    for (var r = 1; r <= radio; r++) out.push(RADIO + r);
    return out;
  }

  /**
   * Who stands where: the members (not at the decks, not blocked) by their
   * favourite spots, then the guests in the spots left.
   * @param {Object<string, boolean>} seats - the uids at the decks
   * @returns {{ placed: Object<string, number>, overflow: number }} spot index by id, and how many didn't fit
   */
  function place(seats) {
    var users = ftapi.users || {};
    var members = Object.keys(users).filter(function (u) { return !seats[u] && users[u] && !(ftapi.blockedUsers && ftapi.blockedUsers[u]); }).sort();
    var all = members.concat(guests());
    var taken = {}, placed = {}, n = spots().length;
    all.forEach(function (u) {
      var at = hash(u) % n;
      for (var t = 0; t < n && taken[at]; t++) at = (at + 1) % n;
      if (taken[at]) return; // a full floor
      taken[at] = true;
      placed[u] = at;
    });
    return { placed: placed, overflow: all.length - Object.keys(placed).length };
  }

  return { spots: spots, YOU: YOU, isGuest: isGuest, isRadio: isRadio, guests: guests, place: place };
})();
