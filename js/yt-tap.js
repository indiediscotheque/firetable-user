/**
 * yt-tap.js — YouTube's own play button, when Listen live can't start it.
 *
 * Listen live is a tap on this page, and YouTube plays in a frame of its
 * own. Most browsers pass the tap on to it; a few don't (an app's built-in
 * browser, a browser set to let a player start only its own sound), and the
 * video stays silent however often it's told to play. Its own play button is
 * the one thing that can start it there.
 *
 * So when Listen live hasn't started the room's video after a moment
 * (firetable.media.tapToPlay, js/player.js, which loads this then), the
 * screen comes down with YouTube's own player on it, in front of the DJs,
 * and takes taps, and a line says what to tap. The moment the video plays,
 * or the room's song changes, the screen goes back to how it was set and
 * takes no taps again (firetable.media.onYouTubeState, songChanged).
 *
 * Until December 16, 2026 the screen came down and couldn't be tapped: it
 * takes no taps (css/looks.css #screenBox), its frame is inert so YouTube's
 * page can't take the keyboard (js/player.js keepFocusOut), and the DJ stood
 * over its play button.
 *
 * Like SoundCloud's card (js/sc-tap.js), for the other player.
 */
(function () {
  "use strict";
  var m = firetable.media;

  /** The screen, in front of the DJs, and YouTube's frame take taps; or only show again. */
  function tappable(on) {
    var box = document.getElementById("screenBox"), frame = document.getElementById("playerArea");
    if (box) {
      box.style.pointerEvents = on ? "auto" : "";
      box.style.zIndex = on ? "5" : "";
    }
    if (frame && frame.tagName === "IFRAME") frame.inert = !on;
  }

  /** Is the room's YouTube song still waiting to start here? */
  function heldBack() {
    var s = firetable.song;
    return !firetable.preview && !firetable.disableMediaPlayback && !firetable.radioOn && !!(s && s.type == MEDIA_YOUTUBE && s.cid != 0) && !m._isPlaying(m.ytState);
  }

  /**
   * Bring YouTube's own player up to be tapped, or put it back. The caller
   * redraws the stage after putting it back (firetable.media.refresh).
   * @param {boolean} on
   */
  m.ytTap = function (on) {
    if (!on) {
      if (!m.directTap) return;
      m.directTap = false;
      tappable(false);
      if (m.forcedScreen) {
        m.forcedScreen = false;
        firetable.ui.applyScreenSetting(); // the screen as it was set, not as the tap needed it
      }
      return;
    }
    if (m.directTap || !heldBack()) return;
    m.directTap = true;
    if (!document.body.classList.contains("screen")) {
      m.forcedScreen = true;
      firetable.utilities.screenDown();
    }
    tappable(true);
    m.refresh();
    firetable.ui.toast("Tap play on the video to hear the room. This browser only lets YouTube start its own sound.", "notice", { duration: 9000 });
  };
})();
