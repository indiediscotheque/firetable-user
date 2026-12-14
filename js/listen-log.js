/**
 * listen-log.js — your listening, kept for you alone, for Charts › You
 * (js/discover-stats.js).
 *
 * What a member hears here, Live or Discover, as Last.fm would count it
 * (js/lastfm.js _hearing: only while it's really sounding, not paused,
 * muted, held back by the browser or under a preview), whether or not
 * Last.fm is connected. A song is kept once 30 seconds of it have been heard
 * (all of it, for a shorter one), with how long it was heard, updated as it
 * plays on:
 *
 *   listens/<uid>/<YYYY-MM-DD>/<id>   {k, a, t, w, h, d, src, dj}: the upload,
 *                                     artist, title, when it started, seconds
 *                                     heard, its length, live or discover,
 *                                     and the room's DJ
 *   listenWeeks/<uid>/<YYYY-Www>      {n, s, d, h}: the week's songs, seconds,
 *                                     songs each day and each hour (for the
 *                                     week before and the average, without
 *                                     downloading every song of them)
 *   listens/<uid>/off = true          when it's switched off
 *
 * Days and weeks are this device's (Monday to Sunday). The database rules
 * (firetable-hostbot firebase-rules.json) let only the member read or write
 * theirs; nobody else, the bot included, ever reads it. Settings › Privacy
 * turns it off or clears it.
 *
 * Loaded once a member is signed in (js/init.js, the listen-js meta).
 */
firetable.listenLog = (function () {
  "use strict";
  var TICK_MS = 5000;
  var COUNT_AFTER = 30;     // seconds heard before a song is kept
  var UPDATE_EVERY = 60;    // more seconds heard before what's kept is brought up to date
  var S = { uid: null, on: false, known: false, clock: null, last: 0, lastKey: null, cur: null };

  function db() { return ftapi.db(); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function weekId(ms) { return firetable.discoverStats ? firetable.discoverStats.weekId(ms) : isoWeek(ms); }
  /** The ISO week on this device's clock (as js/discover-stats.js names it, for when that isn't loaded). */
  function isoWeek(ms) {
    var monday = function (t) { var d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
    var thu = monday(ms);
    thu.setDate(thu.getDate() + 3);
    var jan4 = monday(new Date(thu.getFullYear(), 0, 4).getTime());
    return thu.getFullYear() + "-W" + pad(1 + Math.round((monday(ms).getTime() - jan4.getTime()) / (7 * 86400000)));
  }
  function text(s, max) { return firetable.utilities.decodeEntities(String(s || "")).slice(0, max); }

  /**
   * The week's sums, one more song (n, its day and hour) and seconds heard (s):
   * added on the database's side (increment), so nothing is downloaded first, as
   * a transaction would every minute (the database bills every byte it sends).
   */
  function addToWeek(at, songs, secs) {
    if (!S.uid) return;
    var day = String((new Date(at).getDay() + 6) % 7), hour = String(new Date(at).getHours());
    var inc = firebase.database.ServerValue.increment;
    var up = { n: inc(songs), s: inc(Math.round(secs)) };
    if (songs) { up["d/" + day] = inc(songs); up["h/" + hour] = inc(songs); }
    db().ref("listenWeeks/" + S.uid + "/" + weekId(at)).update(up)
      .catch(function (err) { firetable.debug && console.log("[listen-log] week:", err && err.message); });
  }

  /** Keep a song once it's been heard long enough. */
  function save(c) {
    c.ref = db().ref("listens/" + S.uid + "/" + dayKey(c.w)).push();
    c.savedH = Math.round(c.h);
    var entry = { k: c.k, w: c.w, h: c.savedH, src: c.src };
    if (c.a) entry.a = c.a;
    if (c.t) entry.t = c.t;
    if (c.d > 0 && c.d <= 86400) entry.d = Math.round(c.d);
    if (c.dj) entry.dj = c.dj;
    // Refused (a device whose clock runs more than ten minutes fast: the rules
    // take no start time in the future): it isn't asked again for this song,
    // and its week gives back what's added below. Asked again on every tick,
    // it was a refused write every five seconds and a song more each time.
    var w = c.w, h = c.savedH;
    c.ref.set(entry).catch(function (err) {
      c.ref = null;
      c.refused = true;
      addToWeek(w, -1, -h);
      firetable.debug && console.log("[listen-log] save:", err && err.message);
    });
    addToWeek(c.w, 1, c.savedH);
  }

  /** Bring the song's time heard up to date (and its week's). */
  function flush(c) {
    if (!c || !c.ref) return;
    var h = Math.min(86400, Math.round(c.h));
    if (h <= c.savedH) return;
    var more = h - c.savedH;
    c.savedH = h;
    c.ref.child("h").set(h).catch(function () { /* kept as it was */ });
    addToWeek(c.w, 0, more);
  }

  /** The song this member hears now, as one to keep. */
  function start(p, now) {
    var s = firetable.song || {};
    return { key: p.key, k: (Number(p.type) || 1) + "" + p.cid, a: text(p.artist, 300), t: text(p.title, 300), d: Number(p.duration) || 0,
      src: p.source === "discover" ? "discover" : "live", dj: p.source === "live" && s.djname ? text(s.djname, 128) : null, w: now, h: 0, ref: null, savedH: 0 };
  }

  /** Every few seconds: count what was heard, keep it once it counts. */
  function tick() {
    var now = Date.now(), elapsed = (now - S.last) / 1000;
    S.last = now;
    if (!S.on || !S.uid || !firetable.lastfm || !firetable.lastfm._hearing) return;
    var p = firetable.lastfm._hearing();
    if (!p || !/^[A-Za-z0-9_-]{1,64}$/.test(String(p.cid))) { S.lastKey = null; return; }
    if (!S.cur || S.cur.key !== p.key) { flush(S.cur); S.cur = start(p, now); }
    // heard since the last tick only if it was the same song then (a late tick counts, a sleep doesn't)
    else if (S.lastKey === p.key) S.cur.h += Math.min(elapsed, document.hidden ? 65 : 10);
    S.lastKey = p.key;
    var c = S.cur;
    if (!c.ref && !c.refused && c.h >= Math.min(COUNT_AFTER, c.d > 0 ? c.d * 0.9 : COUNT_AFTER)) save(c);
    else if (c.ref && c.h - c.savedH >= UPDATE_EVERY) flush(c);
  }

  /** Is it keeping what you hear? (Until it knows, yes.) */
  function isOn() { return S.on || !S.known; }

  /** Switch it on or off for this account (on every device). */
  function setOn(on) {
    if (!S.uid) return Promise.resolve(false);
    flush(S.cur);
    S.on = !!on;
    S.known = true;
    S.cur = null;
    check();
    return db().ref("listens/" + S.uid + "/off").set(on ? null : true).then(function () {
      firetable.ui.toast(on ? "Your listening is kept again, for you alone" : "Your listening isn't kept now", "success");
      if (firetable.discover && firetable.discover.redraw) firetable.discover.redraw();
      return true;
    }, function () {
      firetable.ui.toast("Couldn't save that setting. Try again in a moment.", "error");
      return false;
    });
  }

  /** Everything kept, gone (it keeps going from now, unless it's off). */
  function clear() {
    if (!S.uid) return Promise.resolve(false);
    S.cur = null;
    var updates = {};
    updates["listens/" + S.uid] = S.on ? null : { off: true };
    updates["listenWeeks/" + S.uid] = null;
    return db().ref().update(updates).then(function () {
      S.clearedAt = Date.now();
      firetable.ui.toast("Your listening history is cleared", "success");
      if (firetable.discover && firetable.discover.redraw) firetable.discover.redraw();
      return true;
    }, function () {
      firetable.ui.toast("Couldn't clear it. Try again in a moment.", "error");
      return false;
    });
  }

  // ─── Settings › Privacy ─────────────────────────────────────────────────
  // Its controls are added here, once a member is signed in, so the home page doesn't carry them
  var SETTINGS = '<div class="settingline"><input type="checkbox" id="listenToggle" name="listenToggle" checked aria-describedby="listenHint">' +
    '<label for="listenToggle">Keep my listening stats</label></div>' +
    '<p class="settingHint" id="listenHint">What you hear here, in Live and in Discover, becomes your week in music in Charts › You: your songs, artists and hours. Only you can see it. Turning it off stops it; what\'s kept stays until you clear it.</p>' +
    '<div class="settingline"><button type="button" class="butt graybutt" id="listenClear"><i class="material-symbols-outlined" aria-hidden="true">delete</i><span>Clear my listening history</span></button></div>';
  function check() { var box = document.getElementById("listenToggle"); if (box) box.checked = isOn(); }
  function bindSettings() {
    var after = document.getElementById("shareRookieHint");
    if (after && !document.getElementById("listenToggle")) after.insertAdjacentHTML("afterend", SETTINGS);
    var box = document.getElementById("listenToggle"), btn = document.getElementById("listenClear");
    if (box && !box._bound) {
      box._bound = true;
      box.addEventListener("change", function () { setOn(box.checked); });
    }
    if (btn && !btn._bound) {
      btn._bound = true;
      var armed = null;
      var label = btn.querySelector("span") || btn;
      btn.addEventListener("click", function () {
        if (!armed) {
          label.textContent = "Press again to clear it all";
          armed = setTimeout(function () { armed = null; label.textContent = "Clear my listening history"; }, 4000);
          return;
        }
        clearTimeout(armed);
        armed = null;
        label.textContent = "Clear my listening history";
        clear();
      });
    }
    check();
  }

  /** Start for the member signed in now (again on a new sign-in). */
  function begin() {
    var uid = ftapi.uid;
    if (!uid || uid === S.uid) return;
    flush(S.cur);
    S.uid = uid;
    S.cur = null;
    S.known = false;
    S.on = false;
    db().ref("listens/" + uid + "/off").once("value").then(function (s) {
      if (S.uid !== uid) return;
      S.on = s.val() !== true;
      S.known = true;
      check();
    }, function () { S.known = true; check(); }); // rules not deployed yet: nothing kept
    bindSettings();
    if (!S.clock) {
      S.last = Date.now();
      S.clock = setInterval(tick, TICK_MS);
      // what was heard before the page goes away
      document.addEventListener("visibilitychange", function () { if (document.hidden) flush(S.cur); });
      window.addEventListener("pagehide", function () { flush(S.cur); });
    }
  }
  function end() { flush(S.cur); S.uid = null; S.cur = null; S.on = false; S.known = false; }

  ftapi.events.on("loggedOut", end);
  return { begin: begin, isOn: isOn, setOn: setOn, clear: clear, clearedAt: function () { return S.clearedAt || 0; }, _tick: tick, _state: function () { return S; } };
})();
