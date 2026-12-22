/**
 * sc-player.js — SoundCloud's player: the hidden widget (#sc-widget) and the
 * script it's run with.
 *
 * Both are SoundCloud's, and most visits never play a SoundCloud song, so
 * both come with the first one: the script (w.soundcloud.com/player/api.js,
 * js/lazy.js LIBS), then the widget, pointed straight at that song. Until
 * December 2026 every page waited for the script before it started, and sat
 * blank when SoundCloud was slow.
 *
 * Depends on: constants.js, state.js, lazy.js, player.js (firetable.media)
 * Third-party: SC (the SoundCloud Widget API)
 */
(function () {
  "use strict";
  var media = firetable.media;
  var asked = null; // the song waiting for SoundCloud's script: the last one asked for

  /** What the players are for right now; a song asked for under one isn't started under another. */
  function use() { return { song: firetable.song, preview: firetable.preview, type: firetable.previewType }; }
  /** Is this still the song to play? (Not when the room moved on, or a preview began or ended, meanwhile.) */
  function wanted(a) {
    var now = use();
    if (firetable.disableMediaPlayback || now.preview !== a.use.preview) return false;
    return a.use.preview ? now.type === a.use.type : now.song === a.use.song && !firetable.radioOn;
  }

  /** The song can't be played: the same whether it's the song's fault or SoundCloud's script that didn't come. */
  function failed() {
    if (firetable.scTap) firetable.scTap.failed(); // nothing for its play button to start
    if (firetable.preview === "discover" && firetable.discover) return firetable.discover.onFailed();
    media.onSoundCloudError();
  }

  /** SoundCloud's script, then the last song asked for, if it's still wanted. */
  function fetchFirst(cid, opts) {
    var first = !asked;
    asked = { cid: cid, opts: opts, use: use() };
    if (!first) return; // the script is on its way
    var then = function (ok) {
      return function () {
        var a = asked;
        asked = null;
        if (!wanted(a)) return;
        if (!ok || typeof SC === "undefined" || !SC.Widget) return failed();
        // Discover's pick paused while it came: loaded, and left paused
        if (a.use.preview === "discover" && firetable.discover && !firetable.discover.hearing()) a.opts = Object.assign({}, a.opts, { auto_play: false });
        media.scLoad(a.cid, a.opts);
      };
    };
    ftLazy.load(["soundcloud"]).then(then(true), then(false));
  }

  /** What the widget tells us, once it's ready. */
  function listen(w) {
    // When a SC track starts playing, apply volume + seek
    w.bind(SC.Widget.Events.PLAY, function () {
      w.setVolume(firetable.utilities.getEffectiveVolume(!firetable.preview));
      // Previews start where asked; the room's song joins the room where it is now
      if (firetable.preview) {
        // once: a pause and play later carries on where it was, not back here
        if (firetable.scSeek) { w.seekTo(firetable.scSeek); firetable.scSeek = 0; }
        else if (media.quarterFor === firetable.preview) {
          media.quarterFor = null;
          w.getDuration(function (ms) { if (ms > 0) w.seekTo(ms * PREVIEW_FROM); });
        }
      } else {
        media.syncSoundCloud();
      }
      // Clear reload spinner once SC audio actually starts playing
      firetable.ui.reloadSpinner(false);
      media.onSoundCloudPlay();
    });
    w.bind(SC.Widget.Events.PAUSE, function () {
      if (media.onSoundCloudPause) media.onSoundCloudPause();
    });
    w.bind(SC.Widget.Events.ERROR, failed);
    w.bind(SC.Widget.Events.FINISH, function () {
      if (firetable.preview === "discover" && firetable.discover) firetable.discover.onEnded();
    });
  }

  /**
   * Play a SoundCloud track in the hidden widget. The widget is made the
   * first time, pointed straight at this track, so visits that never play
   * SoundCloud don't load SoundCloud's player at all.
   * @param {number|string} cid - SoundCloud track id
   * @param {Object} [opts] - widget options (auto_play, single_active, callback)
   */
  media.scLoad = function (cid, opts) {
    var url = SC_API_TRACK_URL + cid, pv = firetable.preview;
    opts = opts || {};
    if (ftPopout) return; // a popped-out chat plays nothing
    if (!firetable.scwidget && (typeof SC === "undefined" || !SC.Widget)) return fetchFirst(cid, opts);
    // a preview or Discover's pick held back (an iPhone): SoundCloud's own play button comes up
    if (pv && !firetable.disableMediaPlayback) media.scTap(function (t) { t.watch(pv); });
    if (firetable.scwidget) return firetable.scwidget.load(url, opts);
    var iframe = document.getElementById("sc-widget");
    var params = new URLSearchParams({ url: url, show_artwork: "false" });
    Object.keys(opts).forEach(function (k) { if (k !== "callback") params.set(k, String(opts[k])); });
    iframe.src = "https://w.soundcloud.com/player/?" + params.toString();
    var w = firetable.scwidget = SC.Widget(iframe);
    w.bind(SC.Widget.Events.READY, function () {
      listen(w);
      firetable.scLoaded = true;
      if (opts.callback) opts.callback();
    });
  };
})();
