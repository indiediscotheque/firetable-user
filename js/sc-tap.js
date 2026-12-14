/**
 * sc-tap.js — SoundCloud's own play button, for phones that won't let the
 * site start SoundCloud's sound.
 *
 * SoundCloud plays in its own widget (#sc-widget, kept out of sight), which
 * the site drives by message. An iPhone or iPad plays sound only after a tap
 * on the page that makes it, and a tap on this site (Listen live, a preview's
 * play, Discover's play) is a tap on this page, not on SoundCloud's: the
 * widget stays silent however often it's told to play. Its own play button
 * is the one thing that can start it there.
 *
 * There SoundCloud plays in the site's own <audio> where it can
 * (js/sc-audio.js), which one tap anywhere on the site starts for good; this
 * card is for the tracks that still go to the widget (SoundCloud offers only
 * a preview of them outside its player, or the site's proxy isn't set up).
 *
 * So when a SoundCloud song should be sounding and hasn't started, the widget
 * comes up as a card at the foot of the screen, with a line saying what to
 * tap. The first time it plays, the card goes, the widget keeps playing out
 * of sight, and the room's song joins the room where it is
 * (firetable.media.syncSoundCloud). On an iPhone or iPad the card comes as
 * soon as the room's song is held back; elsewhere after Listen live didn't
 * start it. Once it was needed, it comes by itself for later songs held back
 * the same way, until it's closed.
 *
 * player.js loads this the first time it's needed (firetable.media.scTap),
 * then calls sync() on every change in the media state, tapped() for Listen
 * live, watch() when a preview or Discover loads a SoundCloud song, and
 * played() whenever the widget starts.
 */
firetable.scTap = (function () {
  "use strict";

  var api;
  var card = null;
  /** What the card is up for: "room", a preview's id, or null (down) */
  var shownFor = null;
  /** Bring the card up by itself when the room's song is held back */
  var needed = false;
  /** When the widget last started, and when it was last asked to */
  var lastPlay = 0, lastAsk = 0;
  var timer = null;

  /** The card, made the first time (with its stylesheet). */
  function el() {
    if (card) return card;
    if (!document.getElementById("sc-tap-css")) {
      var meta = document.querySelector('meta[name="sc-tap-css"]');
      var css = document.createElement("link");
      css.id = "sc-tap-css";
      css.rel = "stylesheet";
      css.href = meta ? meta.content : "css/sc-tap.css";
      document.head.appendChild(css);
    }
    card = document.createElement("section");
    card.id = "scTap";
    card.setAttribute("aria-label", "Start SoundCloud");
    card.hidden = true;
    card.insertAdjacentHTML("beforeend",
      '<p id="scTapText" role="status"><b>Tap play in SoundCloud\'s player</b> <span>to hear this song ' +
      '(then Listen in browser, if it asks). Your device only lets SoundCloud start its own sound.</span></p>' +
      '<button type="button" id="scTapClose" class="butt" aria-label="Close SoundCloud\'s player">' +
      '<i class="material-symbols-outlined" aria-hidden="true">close</i></button>');
    card.querySelector("#scTapClose").addEventListener("click", function () {
      needed = false; // closed: it waits for Listen live again
      hide();
    });
    document.body.appendChild(card);
    return card;
  }

  /** The widget, out of sight or on the card. */
  function frame(on) {
    var f = document.getElementById("sc-widget");
    if (!f) return;
    f.inert = !on;
    if (on) f.removeAttribute("tabindex");
    else f.setAttribute("tabindex", "-1");
  }

  /** Clear of the phone's tab bar (Discover · Live · Library · You), where it shows. */
  function lift() {
    var nav = document.getElementById("nav-tabs");
    var top = nav && nav.getClientRects().length ? nav.getBoundingClientRect().top : window.innerHeight;
    document.body.style.setProperty("--sc-tap-lift", Math.max(0, Math.round(window.innerHeight - top)) + "px");
  }

  /** Is a SoundCloud song meant to be sounding for this reason right now? */
  function stillWanted(why) {
    if (firetable.disableMediaPlayback || !firetable.scLoaded) return false;
    // on the site's own <audio> (js/sc-audio.js): any tap on the site starts it, and the widget isn't holding it
    if (firetable.scAudio && firetable.scAudio.native()) return false;
    if (why === "room") {
      return !firetable.preview && !!(firetable.song && firetable.song.type == MEDIA_SOUNDCLOUD && firetable.song.cid != 0);
    }
    return !!why && firetable.preview === why && firetable.previewType == MEDIA_SOUNDCLOUD;
  }

  /**
   * Bring the card up for this reason.
   * @param {string} why - "room", or the preview's id
   */
  function show(why) {
    if (!stillWanted(why) || !el()) return;
    shownFor = why;
    needed = true;
    lift();
    card.hidden = false;
    frame(true);
    document.body.classList.add("sc-tap");
  }

  /** Put the card down; the widget goes back out of sight (still playing, if it is). */
  function hide() {
    clearTimeout(timer);
    shownFor = null;
    if (card) card.hidden = true;
    frame(false);
    document.body.classList.remove("sc-tap");
  }

  /** Has the widget started since it was last asked to? */
  function startedSinceAsked() {
    return lastPlay >= lastAsk;
  }

  /** The media state changed (firetable.media.refresh): down when its reason has gone, up by itself where it's needed. */
  function sync() {
    if (shownFor && !stillWanted(shownFor)) hide();
    if (!shownFor && needed && firetable.media.scBlocked && stillWanted("room")) show("room");
  }

  /**
   * Listen live was tapped for a SoundCloud song. An iPhone or iPad can't be
   * started by it, so the card comes now; elsewhere, if it hasn't started
   * after a moment.
   */
  function tapped() {
    clearTimeout(timer);
    lastAsk = Date.now();
    if (ftLazy.ios()) return show("room");
    timer = setTimeout(function () {
      if (!startedSinceAsked()) show("room");
    }, api.TAP_MS);
  }

  /**
   * A preview, or Discover's pick, loaded a SoundCloud song: if it hasn't
   * started after a moment, the card comes for it.
   * @param {string} id - firetable.preview when it was loaded
   */
  function watch(id) {
    clearTimeout(timer);
    lastAsk = Date.now();
    timer = setTimeout(function () {
      if (!startedSinceAsked() && firetable.preview === id) show(id);
    }, api.PREVIEW_MS);
  }

  /** The widget started playing: the card has done its job. */
  function played() {
    lastPlay = Date.now();
    if (shownFor) hide();
    else clearTimeout(timer);
  }

  needed = ftLazy.ios(); // there Listen live can never start SoundCloud, so the card comes as soon as a song is held back

  api = {
    /** How long after Listen live, or a preview's load, SoundCloud may take to start before its own button is offered */
    TAP_MS: 3000,
    PREVIEW_MS: 4000,
    sync: sync, tapped: tapped, watch: watch, played: played, hide: hide,
    /** The widget couldn't play the song (removed, private…): as if it had started, the card has nothing to do */
    failed: played,
    /** What the card is up for ("room", a preview's id) or null; for the tests */
    shown: function () { return shownFor; }
  };
  return api;
})();
