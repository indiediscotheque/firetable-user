/**
 * stage-fx-watch.js — notices when the stage's disco balls are wanted, and
 * loads them (js/stage-fx.js) only then.
 *
 * countdown/fx is one small node the hostbot writes (its lib/stage-fx.js):
 * when someone last said !discoball, and the room's next New Year's midnight,
 * when every page brings them down by itself. It's followed from
 * the first song on, as js/countdown-watch.js does; nothing here asks the
 * database for anything on a timer.
 */
(function () {
  "use strict";
  if (ftPopout) return; // the chat in a window of its own has no stage
  var MIN = 60000;
  var early = (1 + Math.random() * 8) * MIN; // how long before midnight this page fetches the script: not every page at once
  var fx = {}, song = null, timer, loading, watching;

  /** Something to draw now, or about to be? Then the script, which takes it from there. */
  function look() {
    if (firetable.stageFx) return firetable.stageFx.update(fx, song);
    var now = ftapi.now(), soon = fx.newYear - early - now;
    clearTimeout(timer);
    if (soon > 0) timer = setTimeout(look, Math.min(720 * MIN, soon + 50));
    if (loading || !((soon <= 0 && now < fx.newYear + 60 * MIN) || (song && song.cid && fx.disco >= song.started))) return;
    loading = true;
    ftLazy.own("stagefx-js", "js/stage-fx.js").then(look, function () {
      loading = false;
      timer = setTimeout(look, 20000); // offline: again in a moment
    });
  }

  ftapi.events.on("newSong", function (s) {
    song = s;
    look();
    if (watching) return;
    watching = true;
    ftapi.db().ref("countdown/fx").on("value", function (snap) { fx = snap.val() || {}; look(); });
  });
})();
