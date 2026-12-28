/**
 * ttfloor.js — the Turntable theme's floor: its spots, and who stands where.
 *
 * Everyone in the room who isn't at the decks stands on the floor, and so do
 * the guests (people on the site without an account, counted by
 * js/audience.js): each guest is a random one of the basic avatars
 * (js/ttavatars.js DEFAULTS), drawn again on each visit, as nobody knows who
 * they are. A guest looking at the room is one of them: "Guest (you)", as
 * the avatar they picked on this device, else a random basic one. The radio
 * stream's listeners stand there too, the same way, as "Radio listener".
 *
 * They stand as a crowd does: close to the stage and round its middle, in
 * twos and threes with gaps between them, a few right at the front and a few
 * hanging back; the gaps fill, and the crowd spreads, as more come. The rows
 * are staggered, so nobody stands right behind someone. Everyone keeps the
 * place they took for as long as the page is open: someone coming in or
 * leaving never moves anyone. The guests fill in after the members, then the
 * radio's listeners. Rows nearer the stage are further away, and smaller.
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttFloor = (function () {
  "use strict";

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

  var ROWS = 7, ACROSS = 11; // every other row has one fewer, standing between the others
  var GAPS = 38;             // of 100 places, how many stay empty while there's room

  /**
   * The floor's places, the same for everyone: x from -1 (the left) to 1, f
   * from 0 (by the stage) to 1 (the front of the picture), s the size there.
   * X and row are where that is in people, for how far apart things are.
   */
  function makeSpots() {
    var out = [];
    for (var r = 0; r < ROWS; r++) {
      var n = ACROSS - r % 2;
      for (var k = 0; k < n; k++) {
        var j = hash("place" + r + "." + k) >>> 0, x = (k - (n - 1) / 2) / ((ACROSS - 1) / 2);
        var f = r / (ROWS - 1) + ((j >>> 7) % 9 - 4) / 160;
        out.push({
          x: Math.max(-1, Math.min(1, x + (j % 13 - 6) / 200)),
          f: Math.max(0, Math.min(1, f)),
          s: +(0.74 + 0.26 * r / (ROWS - 1)).toFixed(3),
          X: x * 5, row: r,
          gap: (j >>> 11) % 100 < GAPS
        });
      }
    }
    return out;
  }

  /**
   * How little someone likes a place, in steps from the stage. Most want to
   * be near the middle but not alone at the very front; one in six goes right
   * to the front, one in seven hangs back; and everyone's taste differs a bit.
   */
  function dislike(id, i) {
    var p = spots()[i], sort = (hash(id) >>> 0) % 100;
    var taste = ((hash(id + "@" + i) >>> 0) % 100) / 50 + (p.gap ? 2.4 : 0) + Math.max(0, Math.abs(p.X) - 2.5) * 1.3; // the edges fill last
    if (sort < 16) return Math.hypot(p.X * 0.65, p.row * 1.8) + taste;
    if (sort >= 86) return Math.abs(p.row - 4.5) * 1.2 + Math.abs(p.X) * 0.9 + taste;
    return Math.hypot(p.X * 0.65, p.row * 1.25) + (p.row ? 0 : 1.4) + taste;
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

  var home = {}; // id -> the place they took, kept while the page is open (after they go too, until someone takes it)
  var holder = {}; // place -> whose it is

  /** Give `id` the free place they like best (one a guest stands in only when it's much better); -1 on a full floor. */
  function choose(id, taken) {
    var best = -1, least = Infinity;
    for (var i = 0; i < spots().length; i++) {
      if (taken[i]) continue;
      var cost = dislike(id, i) + (!isGuest(id) && isGuest(holder[i]) ? 3 : 0);
      if (cost < least) { best = i; least = cost; }
    }
    return best;
  }

  /**
   * Who stands where: the members (not at the decks, not blocked) where they
   * were, then the ones who just came, then the guests in the places left.
   * @param {Object<string, boolean>} seats - the uids at the decks
   * @returns {{ placed: Object<string, number>, overflow: number }} place by id, and how many didn't fit
   */
  function place(seats) {
    var users = ftapi.users || {}, taken = {}, placed = {}, left = 0;
    var members = Object.keys(users).filter(function (u) { return !seats[u] && users[u] && !(ftapi.blockedUsers && ftapi.blockedUsers[u]); }).sort();
    var stand = function (id, i) {
      if (holder[i] !== undefined && holder[i] !== id) delete home[holder[i]];
      if (home[id] !== undefined && home[id] !== i) delete holder[home[id]];
      home[id] = i;
      holder[i] = id;
      taken[i] = true;
      placed[id] = i;
    };
    [members, guests()].forEach(function (list) {
      var free = list.filter(function (id) {
        if (home[id] === undefined || taken[home[id]]) return true;
        stand(id, home[id]);
        return false;
      });
      free.forEach(function (id) {
        var i = choose(id, taken);
        if (i < 0) left++; else stand(id, i);
      });
    });
    return { placed: placed, overflow: left };
  }

  return { spots: spots, YOU: YOU, isGuest: isGuest, isRadio: isRadio, guests: guests, place: place };
})();
