/**
 * countdown-watch.js — notices the year-end countdown, so its part of the
 * site (js/countdown-stage.js and css/countdown.css: the promo on the stage
 * and atop Discover's Home, and the show on the stage) loads only when
 * there's one: from when the bot puts the plan together in December, through
 * the night (or while a countdown song plays, songToPlay.cd), until a week
 * after number one. Every other day of the year this is all that loads.
 *
 * countdown/info is one small node the hostbot writes (firetable-hostbot,
 * README "the year-end countdown"): the show's name, size, start, midnight
 * and status. It's followed from the first song on, so before ftapi.init it
 * asks nothing.
 */
(function () {
  "use strict";
  var loaded = false, watching = false;
  var HOUR = 3600000;

  /** Is there a countdown to promote or show now? (A rehearsal only on the day.) */
  function near(info) {
    if (!info || !info.start || info.status === "stopped") return false;
    var now = ftapi.now();
    if (info.rehearsal) return now > info.start - 2 * HOUR && now < info.midnight + HOUR;
    return now < info.midnight + 7 * 24 * HOUR;
  }

  function load(info) {
    if (loaded) return;
    loaded = true;
    if (firetable.countdownStage) return firetable.countdownStage.start(info); // the home page brought it (tools/plain-pages.mjs)
    ftLazy.own("countdown-js", "js/countdown-stage.js").then(function () {
      firetable.countdownStage.start(info);
    }, function () {
      loaded = false; // try again with the next song or change
    });
  }

  ftapi.events.on("newSong", function (song) {
    if (song && song.cd) load(null);
    if (watching) return;
    watching = true;
    ftapi.db().ref("countdown/info").on("value", function (snap) {
      var info = snap.val();
      // (a show called off since the home page was built: its card, already there, goes)
      if (near(info) || firetable.countdownStage) load(info);
    }, function () { /* older rules: nothing to show */ });
  });
})();
