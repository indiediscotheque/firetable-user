/**
 * ios-volume.js — tells an iPhone or iPad listener why Mute, Snooze and the
 * volume did nothing to a SoundCloud song.
 *
 * An iPhone or iPad keeps the volume of a page's sound to itself: a page can
 * ask for a volume and nothing changes. YouTube's and SoundCloud's players
 * are told the volume all the same (js/player.js setPlayersVolume), and
 * SoundCloud's sets it on its own <audio>, where the phone ignores it. The
 * site's Mute and Snooze are volume 0, so they're ignored with it. Left
 * unsaid, the controls just look broken: pressed, drawn as muted, and the
 * song plays on.
 *
 * So when someone there has just tried one of them while a SoundCloud song
 * is sounding, a notice says so and what does work: the phone's own volume
 * buttons. Not more than once in QUIET_MS (the slider reports every step of
 * a drag, and nobody needs telling twice in a row).
 *
 * js/player.js loads this on an iPhone or iPad the first time the volume is
 * changed by hand while SoundCloud's player is there, then calls tried().
 */
firetable.iosVolume = (function () {
  "use strict";
  var api, last = 0;

  /** Is a SoundCloud song what's sounding here? (The room's, a preview's or Discover's.) */
  function soundcloud() {
    if (firetable.disableMediaPlayback || !firetable.scLoaded) return false;
    if (firetable.preview) return firetable.previewType == MEDIA_SOUNDCLOUD;
    var s = firetable.song;
    return !!(s && s.type == MEDIA_SOUNDCLOUD && s.cid != 0) && !firetable.media.scBlocked;
  }

  /** "iPhone" or "iPad" (an iPad says it's a Mac: js/lazy.js ftLazy.ios). */
  function device() {
    return /\b(iPhone|iPod)\b/.test(navigator.userAgent || "") ? "iPhone" : "iPad";
  }

  /**
   * Mute, Snooze or the volume was just used.
   * @returns {boolean} whether the notice was shown
   */
  function tried() {
    var now = Date.now();
    if (!soundcloud() || now - last < api.QUIET_MS) return false;
    last = now;
    var d = device();
    firetable.ui.toast("An " + d + " keeps a SoundCloud song's volume to itself: Mute, Snooze and the volume here can't change it. " +
      "Use your " + d + "'s own volume buttons.", "notice", { duration: 9000 });
    return true;
  }

  api = {
    /** The notice isn't shown again for this long (ms) */
    QUIET_MS: 60000,
    tried: tried
  };
  return api;
})();
