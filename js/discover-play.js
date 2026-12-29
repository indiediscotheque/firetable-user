/**
 * discover-play.js — what Discover plays for a song.
 *
 * Every song Discover shows links to one upload. The hostbot looks each one
 * up (firetable-hostbot lib/discover-play.js) and publishes what to play
 * instead, at discover/play/<type><cid>: the best working copy of the song,
 * in this order: its YouTube Music audio track (art track), then a SoundCloud
 * upload that plays in full (never a Go+ preview), then a YouTube video (the
 * artist's, when the song's own link is broken). No entry: the upload itself
 * plays (nothing better plays; a broken link stays until a copy turns up).
 *
 *   {t: 1 | 2, c: cid, k: "a" audio track | "v" video | "s" SoundCloud,
 *    u?: SoundCloud page, i?: SoundCloud artwork}
 *
 * Discover asks here before it plays a song, and saves (to a playlist, the
 * crate or the room) the copy that plays. The songs on the page are asked
 * ahead, a small read each, remembered for the visit: a tap plays at once,
 * inside the tap, and a broken video's grey thumbnail becomes the copy's art.
 *
 * Depends on: state.js (firetable, player), constants.js (MEDIA_YOUTUBE, MEDIA_SOUNDCLOUD),
 *   firetable.js (ftapi), player.js (firetable.media), ui.js (firetable.saved),
 *   discover.js (firetable.discover.hearing, when it plays)
 */
firetable.discoverPlay = (function () {
  var WAIT_MS = 2500;     // a song not asked ahead waits this long for its answer at most
  var AHEAD_MAX = 150;    // songs asked ahead in one look at the page
  var KEY = /^[12][A-Za-z0-9_-]{1,64}$/;
  var known = {};         // key -> what plays instead, or null: the upload itself
  var asking = {};        // key -> Promise of the same

  /** An upload's key, as the hostbot names it ("1" + YouTube id, "2" + SoundCloud id); null when it can't be one. */
  function keyOf(t) {
    if (!t || t.cid == null) return null;
    var k = (Number(t.type || 1) === 2 ? "2" : "1") + String(t.cid);
    return KEY.test(k) ? k : null;
  }

  /** The published entry as {type, cid, kind, img, url}, or null. */
  function targetOf(v) {
    if (!v || typeof v !== "object" || v.c == null || !/^[A-Za-z0-9_-]{1,64}$/.test(String(v.c))) return null;
    var sc = Number(v.t) === 2;
    var safe = function (u) { return typeof u === "string" && /^https:\/\//.test(u) ? u : null; };
    return { type: sc ? 2 : 1, cid: String(v.c), kind: String(v.k || ""), img: sc ? safe(v.i) : null, url: sc ? safe(v.u) : null };
  }

  /** What plays instead of a song's upload (null: the upload itself). One read, remembered; never waits past WAIT_MS. */
  function ask(t) {
    var k = keyOf(t);
    if (!k) return Promise.resolve(null);
    if (Object.prototype.hasOwnProperty.call(known, k)) return Promise.resolve(known[k]);
    if (asking[k]) return asking[k];
    var p = new Promise(function (resolve) {
      var timer = setTimeout(function () { resolve(null); }, WAIT_MS);
      Promise.resolve().then(function () { return ftapi.db().ref("discover/play/" + k).once("value"); }).then(function (snap) {
        known[k] = targetOf(snap.val());
        clearTimeout(timer);
        resolve(known[k]);
      }, function () {
        // unreadable (offline, the rules not published yet): the upload itself, asked again next time
        clearTimeout(timer);
        resolve(null);
      });
    });
    asking[k] = p;
    p.then(function () { delete asking[k]; });
    return p;
  }

  /** The song as a copy with the upload that plays: its type, cid, art and link (the rest as it was). */
  function apply(t, target) {
    if (!t || !target) return t;
    return Object.assign({}, t, { type: target.type, cid: target.cid, img: target.img, url: target.url, playsAs: target.kind });
  }

  /** The song as it plays, when that's known already; else the song as it is. */
  function as(t) {
    var k = keyOf(t);
    return k && known[k] ? apply(t, known[k]) : t;
  }

  var NUDGE_MS = 1500;     // a SoundCloud song still paused this long after it loaded is started again
  var NUDGES = 4;         // at most this many times
  var turn = 0;           // counts songs started: an older song's nudges stop

  /** Discover still wants this SoundCloud song to sound: it's the pick, not paused, not left for Live. */
  function wanted(id, still) {
    var d = firetable.discover;
    return id === turn && firetable.previewType === MEDIA_SOUNDCLOUD && firetable.scLoaded &&
      (!still || still()) && !!(d && d.hearing && d.hearing());
  }

  /** Start it again while it sits paused, a few times. */
  function nudge(id, still, n) {
    setTimeout(function () {
      if (!wanted(id, still)) return;
      firetable.scwidget.isPaused(function (paused) {
        if (!paused || !wanted(id, still)) return;
        firetable.scwidget.play();
        if (n + 1 < NUDGES) nudge(id, still, n + 1);
      });
    }, NUDGE_MS);
  }

  /**
   * A SoundCloud song into the widget. The widget's auto_play is ignored when
   * a track is loaded without a tap (the list moving on to the next song, a
   * copy that came after its answer): it played only after pause and play.
   * So once it's loaded it's told to play, and nudged while it stays paused.
   */
  function startSoundCloud(cid, startAt, id, still) {
    firetable.scSeek = (startAt || 0) * 1000;
    firetable.media.scLoad(cid, {
      auto_play: true,
      callback: function () {
        if (!wanted(id, still)) return;
        firetable.scwidget.setVolume(firetable.utilities.getEffectiveVolume());
        firetable.scwidget.play();
        nudge(id, still, 0);
      }
    });
  }

  /** Into the room's players: a YouTube video or a SoundCloud track. */
  function start(u, startAt, still) {
    var type = Number(u.type || 1);
    var id = ++turn;
    firetable.previewType = type;
    if (type === MEDIA_YOUTUBE) {
      if (firetable.scLoaded) firetable.scwidget.pause();
      if (firetable.ytLoaded) {
        player.setVolume(firetable.utilities.getEffectiveVolume());
        player.loadVideoById(String(u.cid), startAt || 0, "large");
      }
    } else {
      if (firetable.ytLoaded) player.stopVideo();
      startSoundCloud(u.cid, startAt, id, still);
    }
  }

  /**
   * Play a Discover song from `startAt` seconds, as the copy that plays. Known
   * (asked ahead), it starts now; else once the answer comes, if `still()`
   * says it's still wanted (nothing else was picked, Live wasn't chosen).
   */
  function load(t, startAt, still) {
    var k = keyOf(t);
    if (!k || Object.prototype.hasOwnProperty.call(known, k)) return start(as(t), startAt, still);
    // what was playing stops while the answer comes
    firetable.previewType = Number(t.type || 1);
    if (firetable.ytLoaded) player.pauseVideo();
    if (firetable.scLoaded) firetable.scwidget.pause();
    ask(t).then(function (target) {
      // its row shows that copy's cover at once, not when the page's rows are next asked about (scan)
      if (target) document.querySelectorAll('#dBrowse [data-cid="' + CSS.escape(t.cid) + '"]').forEach(function (row) { paint(row, t); });
      if (!still || still()) start(apply(t, target), startAt, still);
    });
  }

  /** A song row's new art, once its copy is known (a broken video's thumbnail is grey). */
  function paint(row, t) {
    var to = as(t);
    if (to === t) return;
    var art = row.querySelector(".pv-art, .d-cover");
    var src = to.img || (Number(to.type) === MEDIA_YOUTUBE ? "https://i.ytimg.com/vi/" + encodeURIComponent(to.cid) + "/mqdefault.jpg" : "");
    if (art && src) art.style.backgroundImage = "url(" + JSON.stringify(src) + ")";
  }

  /** Ask ahead for the songs on the page (each once a visit). */
  function scan(root) {
    if (!root || !window.ftapi || !ftapi.db) return;
    var rows = root.querySelectorAll("[data-cid]:not([data-dp])");
    for (var i = 0; i < rows.length && i < AHEAD_MAX; i++) {
      (function (row) {
        row.setAttribute("data-dp", "");
        var t = { type: Number(row.getAttribute("data-type") || 1), cid: row.getAttribute("data-cid") };
        ask(t).then(function (target) { if (target) paint(row, t); });
      })(rows[i]);
    }
  }

  /** Follow the library's pages as they're drawn (Discover makes its page in #mainGrid when it starts). */
  function watch() {
    var grid = document.getElementById("mainGrid");
    if (!grid) return;
    var root = null, timer = null;
    var pages = new MutationObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(function () { scan(root); }, 250);
    });
    var follow = function () {
      var el = document.getElementById("dBrowse");
      if (!el || el === root) return;
      root = el;
      pages.disconnect();
      pages.observe(root, { childList: true, subtree: true });
      scan(root);
    };
    new MutationObserver(follow).observe(grid, { childList: true });
    follow();
  }
  // a song saved as the copy that plays counts as saved (ui.js firetable.saved)
  var whereSaved = firetable.saved.where;
  firetable.saved.where = function (type, cid) {
    var w = whereSaved(type, cid);
    var to = w ? null : known[keyOf({ type: type, cid: cid })];
    return to ? whereSaved(to.type, to.cid) : w;
  };

  // and with a mod's tag fix on (js/discover-fixes.js: it follows the fixes, and redraws the page when there are any)
  function followFixes() {
    if (window.ftLazy) ftLazy.own("fixes-js", "js/discover-fixes.js").then(function () { firetable.discoverFixes.start(); }, function () {});
  }
  // Once every script has run, so Firebase has started. Not on the page's "load": that waits for every
  // picture and for YouTube, and a slow one left the page without the fixes until it came.
  function begin() { watch(); followFixes(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", begin);
  else begin();

  return { ask: ask, as: as, apply: apply, load: load, keyOf: keyOf, scan: scan, targetOf: targetOf };
})();
