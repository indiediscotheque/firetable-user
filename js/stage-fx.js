/**
 * stage-fx.js — when the disco balls are down (loaded by js/stage-fx-watch.js
 * the first time they're wanted; js/disco-balls.js draws them).
 *
 *   - !discoball: they come down from above the stage, and go back up when the
 *     song playing ends.
 *   - Midnight on New Year's Eve, in the room's time zone: by themselves, on the
 *     database's clock, for the song playing then (number one of the year-end
 *     countdown).
 *
 * Their light is in the song's own colours: its cover's two strongest
 * (js/cover-tone.js, as the Turntable theme's beams), or the stage's colour when
 * the cover has none. What's on follows from countdown/fx and the song alone, so
 * a page opened halfway has them down too.
 *
 * All of it is drawn inside #djStage, which clips it, under the stage's buttons
 * and never in the way of a tap. Not in the email theme (that's for work).
 * Reduced motion: the balls and their light are there, still.
 */
firetable.stageFx = (function () {
  "use strict";
  var HOUR = 3600000;
  var CARRY = 60000; // a song starting this soon after midnight is still midnight's: the balls stay for it
  var S = { fx: {}, song: null, box: null, balls: null, timer: null, cover: null };
  var still = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

  function load() { return ftLazy.own("discoballs-js", "js/disco-balls.js"); }

  /** The layer they're drawn in (a section: the stage's own rules place every div in it). */
  function box() {
    if (S.box) return S.box;
    var stage = document.getElementById("djStage"), before = document.getElementById("stageTopRight");
    S.box = document.createElement("section");
    S.box.id = "stageFx";
    S.box.setAttribute("aria-hidden", "true");
    stage.insertBefore(S.box, before && before.parentNode === stage ? before : null);
    if (window.ResizeObserver) new ResizeObserver(function () {
      if (S.balls) S.balls.resize();
      apply(); // the stage is back on the page: they may come down
    }).observe(S.box);
    return S.box;
  }

  function seen() {
    return !document.hidden && !document.body.classList.contains("ol-skin") && box().clientWidth > 0 && box().clientHeight > 0;
  }

  /** When the song on the decks ends (0: nothing playing). */
  function songEnd() {
    var s = S.song;
    return s && s.cid && s.started && s.duration ? s.started + s.duration * 1000 : 0;
  }

  /** Should they be down now? */
  function wanted(now) {
    var ny = S.fx.newYear || 0, playing = songEnd() > now;
    if (ny && now >= ny && now < ny + HOUR && (now < ny + CARRY || (playing && S.song.started <= ny + CARRY))) return true;
    return !!(S.fx.disco && playing && S.fx.disco >= S.song.started);
  }

  /** The lamps in the song's colours: the stage's at once, its cover's two once they're read. */
  function light() {
    if (!S.balls) return;
    var url = (S.song && S.song.cid && S.song.image) || "";
    if (S.cover && S.cover.url === url) return S.balls.tint(S.cover.two || [firetable.color, null]);
    var cover = S.cover = { url: url, two: null };
    S.balls.tint([firetable.color, null]);
    if (url) ftLazy.own("tone-js", "js/cover-tone.js").then(function () { return firetable.coverTone.readTwo(url); }).then(function (two) {
      cover.two = two;
      if (two && S.cover === cover) S.balls.tint(two);
    }, function () { /* offline: the stage's colour */ });
  }

  /** Put them where they should be now, and look again when that next changes. */
  function apply() {
    var now = ftapi.now(), ny = S.fx.newYear || 0;
    clearTimeout(S.timer);
    var next = [ny, ny + CARRY, ny - 15000, songEnd()].filter(function (t) { return t > now; });
    if (next.length) S.timer = setTimeout(apply, Math.min(12 * HOUR, Math.min.apply(null, next) - now + 20));
    if (ny > now && ny - now < 16000) load().catch(function () {}); // before it's needed, so they start on the stroke
    if (!wanted(now)) return S.balls && S.balls.raise();
    load().then(function () {
      if (!S.balls) S.balls = firetable.discoBalls.use(box(), still);
      if (!wanted(ftapi.now()) || !seen()) return;
      light();
      S.balls.lower();
    }, function () { S.timer = setTimeout(apply, 20000); });
  }

  document.addEventListener("visibilitychange", apply);
  if (still.addEventListener) still.addEventListener("change", apply);
  ftapi.events.on("colorsChanged", function () { setTimeout(light, 0); }); // (once the room has it: firetable.color)

  return {
    /** countdown/fx or the song changed. */
    update: function (fx, song) { S.fx = fx || {}; S.song = song; apply(); }
  };
})();
