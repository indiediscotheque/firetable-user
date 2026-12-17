/**
 * sc-watch.js — is the room's SoundCloud song really sounding?
 *
 * SoundCloud's widget says "play" when it's told to play, before the browser
 * has let it: a browser that holds sound back until the page is tapped (any
 * phone, and a computer's on a visit where nothing's been clicked yet) then
 * pauses it a moment later. The site used to take that "play" as the song
 * sounding and stop looking, so a held-back SoundCloud song was silent with
 * nothing on the stage to say so: no Listen live, and on an iPhone no card
 * with SoundCloud's own play button (js/sc-tap.js).
 *
 * So "play" is only a reason to look: the song is sounding when the widget
 * is still not paused a moment after. A song that's loaded gets a few
 * seconds to start by itself first (SC_WAIT_MS), as before. A pause that
 * nobody here asked for (the browser's, headphones, a call) is looked at the
 * same way, so Listen live comes back whenever the room's song has stopped.
 *
 * An iPhone or iPad can't start SoundCloud until its own play button has been
 * tapped once in a visit, so until then there's nothing to wait and see: its
 * first SoundCloud song is looked at after SC_FIRST_MS, and the card comes.
 *
 * firetable.media.watchSoundCloud and onSoundCloudPlay (js/player.js) load
 * this with the first SoundCloud song and are replaced by the ones here.
 */
(function () {
  "use strict";
  var m = firetable.media;

  /** How many times a song still paused in a background tab is started again (browsers run a hidden tab's timers late) */
  m.SC_RETRIES = 6;
  /** A song that's just loaded has this long to start by itself before it counts as held back (ms) */
  m.SC_WAIT_MS = 4000;
  /** ...and this long on an iPhone or iPad that hasn't played SoundCloud yet this visit */
  m.SC_FIRST_MS = 1500;
  /** After the widget says play, or pauses by itself: how soon it's asked whether it's paused */
  m.SC_CONFIRM_MS = 600;
  /** @type {boolean}  SoundCloud has really played here this visit */
  m.scPlayed = false;

  /** The room's song being watched, how often it's been looked for or nudged, and when its time to start by itself is up */
  var watched = null, tries = 0, graceEnds = 0;
  var previewTimer = null;

  /** The room's SoundCloud song should be sounding here (not a preview, not Discover, media not turned off). */
  function roomSong() {
    var s = firetable.song;
    return !firetable.preview && !firetable.disableMediaPlayback && !firetable.radioOn && !!(s && s.type == MEDIA_SOUNDCLOUD && s.cid != 0);
  }

  /** An iPhone or iPad that hasn't played SoundCloud yet this visit. */
  function first() {
    return ftLazy.ios() && !m.scPlayed;
  }

  /** Look in `ms`, but never before the song's time to start by itself is up. */
  function look(ms) {
    clearTimeout(m._scTimer);
    m._scTimer = setTimeout(check, Math.max(ms, graceEnds - Date.now()));
  }

  /** Look soon. A hidden tab's song gets the long wait: it's being nudged, and each nudge says "play". */
  function soon() {
    look(document.hidden ? 5000 : m.SC_CONFIRM_MS);
  }

  /**
   * It's really sounding: the stage's Listen live and SoundCloud's card have
   * done their job. The room's song is moved to where the room is once more:
   * it was moved when the widget said "play", but a phone can ignore a move
   * made before the sound has started, and a song started by a late tap (the
   * card's) would otherwise play from where it was when it loaded.
   */
  function sounding() {
    if (roomSong()) m.syncSoundCloud();
    m.scPlayed = true;
    if (firetable.scTap) firetable.scTap.played();
    if (m.scBlocked) {
      m.scBlocked = false;
      m.refresh();
    }
  }

  /** Is the watched song paused? Held back if so (Listen live, and the card on an iPhone: firetable.media.refresh). */
  function check() {
    var song = watched;
    if (!roomSong() || firetable.song !== song) return;
    if (!firetable.scLoaded) { // the widget is still being made (the first SoundCloud song)
      if (tries++ < (first() ? 20 : m.SC_RETRIES)) look(first() ? m.SC_FIRST_MS : 5000);
      return;
    }
    firetable.scwidget.isPaused(function (paused) {
      if (!roomSong() || firetable.song !== song) return;
      if (!paused) return sounding();
      // In a background tab the widget often hasn't started yet: keep nudging it instead of giving up
      if (document.hidden && tries < m.SC_RETRIES) {
        tries++;
        firetable.scwidget.play();
        return look(5000);
      }
      m.scBlocked = true;
      m.refresh();
    });
  }

  /** The room's SoundCloud song was just loaded: once it's had its time to start, see that it did. */
  m.watchSoundCloud = function () {
    watched = firetable.song;
    tries = 0;
    m.scBlocked = false;
    graceEnds = Date.now() + (first() ? m.SC_FIRST_MS : m.SC_WAIT_MS);
    if (first()) m.scTap(function () {}); // its card will be wanted: fetched meanwhile
    look(0);
  };

  /** The widget says it plays. It says so before the browser lets it, so that's looked at a moment later. */
  m.onSoundCloudPlay = function () {
    if (roomSong()) {
      watched = firetable.song;
      return soon();
    }
    // a preview's or Discover's song: sounding once it's still not paused (the card for it goes then: js/sc-tap.js)
    var pv = firetable.preview;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(function () {
      if (firetable.preview !== pv || !firetable.scLoaded) return;
      firetable.scwidget.isPaused(function (paused) {
        if (!paused && firetable.preview === pv) sounding();
      });
    }, m.SC_CONFIRM_MS);
  };

  /**
   * The widget paused. During the room's song nobody here pauses it (Stop,
   * Discover and previews take the players first, and the song's own end
   * isn't one), so the browser did, or headphones, or a call: looked at soon.
   */
  m.onSoundCloudPause = function () {
    if (!roomSong() || m.songEnding()) return;
    watched = firetable.song;
    soon();
  };
})();
