/**
 * radio.js — Radio: the room from its radio stream instead of YouTube's and
 * SoundCloud's players.
 *
 * The room's Icecast stream (RADIO_STREAM_URL; Broadcast Pal plays the room
 * into it, with Eve, the station's announcer, between songs) plays in an
 * <audio> here while the room's own players stay stopped: no video, a
 * lighter load, and one connection that plays on through what stops a
 * player (a video blocked here, a SoundCloud track held back on an iPhone).
 * The stream runs a few seconds behind the stage.
 *
 * It's for members: its button (#radioBtn, beside cast; R) shows only while
 * someone's signed in, and turns it on and off, remembered on this device
 * (STORAGE.radio). js/lazy.js sets firetable.radioOn at start (so the room's
 * first song never starts in a player), loads this file on the button's
 * first press or at sign-in when it was left on, and passes on signing in
 * and out (member()): signed out, the players play and the radio stays
 * saved on for the next sign-in.
 *
 * The rest of the room's sound works as before, on the radio:
 * - the volume, Mute and Snooze (firetable.utilities.setPlayersVolume);
 * - Reload audio: a fresh connection at the stream's live edge;
 * - "Listen live" when the browser holds the sound back, and when it was
 *   paused from outside the page (the media keys, a headset): held()
 *   (firetable.media.refresh);
 * - the screen shows the song's cover (js/screen-poster.js);
 * - Last.fm and your listening log count it (js/lastfm.js).
 * A preview or Discover's song still borrows the players: the radio lets go
 * of the stream while firetable.preview is set and comes back after (watched
 * below), and a preview over the room turns it down (js/preview-over.js).
 * Where the browser can hand a media element to a speaker itself (the Remote
 * Playback API: AirPlay in Safari, Google Cast in Chrome on Android), "Play
 * on a speaker or TV" offers to send the radio there (#st-castRadio).
 *
 * Nothing is read from or written to the database.
 */
firetable.radio = (function () {
  "use strict";
  var cfg = typeof ftconfigs !== "undefined" ? ftconfigs : {};
  var STREAM = cfg.radioStreamURL || RADIO_STREAM_URL;
  var RETRY_FIRST = 2000, RETRY_MOST = 30000;
  /** A pause longer than this and playing again joins the stream afresh, not where its buffer stopped */
  var STALE_MS = 10000;
  var byId = function (id) { return document.getElementById(id); };

  var audio = null;
  var asked = false;     // this page asked it to play (a pause it didn't ask for is "held")
  var held = false;      // it isn't sounding and a tap is what it needs: autoplay refused, or paused from outside
  var sounding = false;  // really playing (not loading, buffering or paused)
  var pending = false;   // a play() not yet answered (the pause a new address makes isn't from outside)
  var pausedAt = 0;
  var retry = null, retryWait = RETRY_FIRST;

  // ─── The stream ─────────────────────────────────────────────────────────

  /** Should the radio be sounding now? (Not under a preview or Discover's song.) */
  function due() { return !!firetable.radioOn && !!ftapi.uid && !firetable.preview && !ftPopout; }

  /** The <audio>, made the first time (in the page, where AirPlay and Cast can find it). */
  function el() {
    if (audio) return audio;
    audio = document.createElement("audio");
    audio.id = "radioAudio";
    audio.preload = "none";
    audio.hidden = true;
    audio.setAttribute("aria-hidden", "true");
    document.body.appendChild(audio);
    audio.addEventListener("playing", function () {
      sounding = true;
      pending = false;
      held = false;
      retryWait = RETRY_FIRST;
      firetable.ui.reloadSpinner(false);
      changed();
    });
    audio.addEventListener("waiting", function () { sounding = false; });
    audio.addEventListener("pause", outsidePause);
    audio.addEventListener("play", function () {
      // played again from outside (the media keys): from the live edge if it's been a while
      if (!asked && due()) { asked = true; if (pausedAt && Date.now() - pausedAt > STALE_MS) tuneIn(); }
    });
    ["error", "ended", "stalled"].forEach(function (t) { audio.addEventListener(t, reconnect); });
    return audio;
  }

  /** Paused by something other than this page (a headset, the lock screen): "Listen live" brings it back. */
  function outsidePause() {
    sounding = false;
    pausedAt = Date.now();
    if (!asked || pending || !due()) return;
    asked = false;
    held = true;
    changed();
  }

  /** Join the stream at its live edge: a fresh connection, never a stale buffer. */
  function tuneIn() {
    var a = el();
    clearTimeout(retry);
    sounding = false;
    asked = true;
    a.src = STREAM + (STREAM.indexOf("?") === -1 ? "?" : "&") + "t=" + Date.now();
    volume(firetable.utilities.getEffectiveVolume(true));
    pending = true;
    var p = a.play();
    if (p && p.then) p.then(function () { pending = false; }, refused);
  }

  /** The browser wouldn't start it: autoplay held back (a tap starts it), or the stream failed (tried again). */
  function refused(e) {
    if (e && e.name === "AbortError") return; // a newer tuneIn took over, or stop()
    pending = false;
    if (!due()) return;
    if (e && e.name === "NotAllowedError") {
      asked = false;
      held = true;
      firetable.ui.reloadSpinner(false);
      return changed();
    }
    reconnect();
  }

  /**
   * Play the radio if it's due and not already playing. A tap (Listen live,
   * the button) starts what autoplay held back.
   * @param {boolean} [fresh] - join again at the live edge even if it's playing (Reload audio)
   */
  function play(fresh) {
    if (!due()) return;
    var a = el();
    if (!fresh && asked && a.getAttribute("src") && !a.paused) return;
    tuneIn();
  }

  /** Let go of the stream (a preview, Discover, the radio off): a live stream isn't kept paused. */
  function stop() {
    clearTimeout(retry);
    asked = false;
    held = false;
    sounding = false;
    pending = false;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }

  /** The stream dropped (the network, the server restarting): back in, a little later each time. */
  function reconnect() {
    if (!asked || !due()) return;
    sounding = false;
    clearTimeout(retry);
    retry = setTimeout(function () { if (asked && due()) tuneIn(); }, retryWait);
    retryWait = Math.min(retryWait * 2, RETRY_MOST);
  }

  /** The radio's volume (0–100): the room's, from setPlayersVolume and a preview over the room. */
  function volume(v) {
    if (!audio) return;
    v = Math.max(0, Math.min(100, Number(v) || 0));
    audio.volume = v / 100;
    audio.muted = v <= 0;
  }

  /** The stage's "Listen live", the lock screen and Last.fm, after a change in what's sounding. */
  function changed() {
    firetable.media.refresh();
  }

  // ─── On and off ─────────────────────────────────────────────────────────

  /** The button and the page, as the radio is now. */
  function render() {
    var on = !!firetable.radioOn;
    var btn = byId("radioBtn"), tip = byId("tip-radioBtn");
    var words = on ? "Radio on: the room's stream. Press for YouTube and SoundCloud again" : "Radio: hear the room's stream instead of YouTube and SoundCloud";
    if (btn) {
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", String(on));
    }
    if (tip) tip.textContent = words;
    document.body.classList.toggle("radio-on", on);
    var castWords = document.querySelector("#st-castRadioBtn span");
    if (castWords) castWords.textContent = on ? "Send the radio to a speaker" : "Turn on the radio and send it to a speaker";
    var castBox = byId("st-castRadio");
    if (castBox) castBox.hidden = !ftapi.uid; // members' too
  }

  /**
   * Radio on or off, remembered on this device. On: the room's players stop
   * and the stream plays (now, in this press). Off: the stream goes and the
   * room's song comes back in its player, where the room is now.
   * @param {boolean} on
   * @param {boolean} [quiet] - no toast (a speaker's prompt follows, or a sign-in or out)
   * @param {boolean} [unsaved] - leave what's saved as it is (signing in and out)
   */
  function set(on, quiet, unsaved) {
    on = !!on && !ftPopout && !!ftapi.uid;
    if (!on && !firetable.radioOn && unsaved) return render(); // signed out with it off: the players play on
    firetable.radioOn = on;
    if (!unsaved) try { localStorage.setItem(STORAGE.radio, on ? "1" : "0"); } catch (e) { /* private window: this visit only */ }
    render();
    firetable.media.songChanged(); // the stage starts afresh with the new source: no stale stall, the screen's cover
    if (on) {
      firetable.media.hush();
      play(true);
    } else {
      stop();
      firetable.utilities.resumeCurrentSong();
    }
    if (!quiet) firetable.ui.toast(on ? "Radio on: the room's stream, a few seconds behind the stage, with Eve between songs" : "Radio off: back to YouTube and SoundCloud");
  }

  function toggle() { if (ftapi.uid) set(!firetable.radioOn); }

  /** Signed in (the radio as it was left on this device) or out (the players; it stays saved). */
  function member(on) {
    var saved = false;
    try { saved = localStorage.getItem(STORAGE.radio) === "1"; } catch (e) { /* off */ }
    set(on && saved, true, true);
  }

  // ─── A speaker of its own (Remote Playback) ─────────────────────────────

  function castable() {
    return typeof HTMLMediaElement !== "undefined" && "remote" in HTMLMediaElement.prototype;
  }

  /** Send the radio to a Google Cast or AirPlay speaker: on first (in this press), then the browser's own picker. */
  function cast() {
    if (!castable() || !ftapi.uid) return;
    if (!firetable.radioOn) set(true, true);
    else play();
    var dlg = byId("st-castBox");
    el().remote.prompt().then(function () {
      if (dlg && dlg.open) dlg.close();
    }, function (e) {
      if (e && e.name === "AbortError") return; // closed the picker
      firetable.ui.toast(e && e.name === "NotSupportedError"
        ? "This browser can't send the radio to a speaker. Try another way below."
        : "No speaker found to send the radio to. Check it's on the same Wi-Fi.", "error");
    });
  }

  /** "Play on a speaker or TV" offers the radio's own way first, where the browser has one (#st-castRadio). */
  function offerCast() {
    var ways = byId("st-castWays");
    if (!ways || !castable() || byId("st-castRadio")) return;
    var box = document.createElement("div");
    box.id = "st-castRadio";
    box.className = "castWays"; // its column, with the guide's gap
    box.innerHTML = '<button type="button" class="butt" id="st-castRadioBtn" style="align-self: flex-start"><i class="material-symbols-outlined" aria-hidden="true">cast</i><span></span></button>' +
      "<p class=\"installNext\">The room's radio stream goes straight to a Google Cast or AirPlay speaker, with this browser's own picker. Keep the room open.</p>";
    ways.parentNode.insertBefore(box, ways);
    byId("st-castRadioBtn").addEventListener("click", cast);
  }

  // ─── What it follows ────────────────────────────────────────────────────

  /**
   * firetable.preview, watched: a preview or Discover's song takes the
   * players (the radio lets go of the stream) and gives them back (it plays
   * again). Every place that sets it is covered, Discover's included.
   */
  function watchPreview() {
    var value = firetable.preview;
    Object.defineProperty(firetable, "preview", {
      configurable: true,
      enumerable: true,
      get: function () { return value; },
      set: function (v) {
        var was = !!value;
        value = v;
        if (was === !!v || !firetable.radioOn) return;
        queueMicrotask(function () {
          if (firetable.preview) stop();
          else play();
        });
      }
    });
  }

  document.addEventListener("visibilitychange", function () {
    // back to the tab: the stream dropped while it was away comes back (a held one waits for a tap)
    if (!document.hidden && asked && audio && audio.paused) play(true);
  });
  // the stream holds a connection open: let go of it while the page is gone, and join again if it comes back
  window.addEventListener("pagehide", function () { if (audio) { clearTimeout(retry); audio.pause(); } });
  window.addEventListener("pageshow", function (e) { if (e.persisted && due()) play(true); });

  watchPreview();
  offerCast();
  render();
  if (due()) { firetable.media.songChanged(); firetable.media.hush(); play(); }

  return {
    toggle: toggle,
    member: member,
    set: set,
    play: play,
    stop: stop,
    volume: volume,
    cast: cast,
    /** It's on and really playing (Last.fm, your listening log) */
    sounding: function () { return due() && sounding && !!audio && !audio.paused; },
    /** It's on and waiting for a tap: the stage shows "Listen live" */
    held: function () { return due() && held; }
  };
})();
