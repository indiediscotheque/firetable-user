/**
 * sc-audio.js — SoundCloud through the site's own <audio>, on iPhones and iPads.
 *
 * Everywhere else SoundCloud plays in its own widget, driven by message. An
 * iPhone or iPad starts sound only after a tap on the page that makes it, and
 * a tap on this site is never a tap on the widget's page: there every
 * SoundCloud song would need a tap on SoundCloud's own play button
 * (js/sc-tap.js). The site's own <audio> is this page's: one tap anywhere on
 * the site lets the site start it from then on, song after song, as a
 * computer does. It also keeps playing with the phone locked, and Mute works
 * (an iPhone ignores a volume set by a page, in the widget too).
 *
 * The sound comes from SoundCloud's API through this site's proxy
 * (api/soundcloud.php?action=stream): a signed, short-lived address on
 * SoundCloud's media hosts, AAC over HLS (which these browsers play
 * themselves) or the MP3 file.
 *
 * What's made here stands in for SoundCloud's widget, with the calls the site
 * uses (load, play, pause, seekTo, setVolume, getPosition, getDuration,
 * isPaused, bind), so nothing else changes: firetable.media.scLoad
 * (js/player.js) makes this its firetable.scwidget when this file is there.
 * A track SoundCloud won't stream this way (a preview only, the proxy not set
 * up, an address that failed twice) goes to the real widget behind it, made
 * the first time one is needed, and from there to the card where it's held
 * back.
 *
 * Off unless config.js says soundcloudOwnAudio: true (the proxy needs a
 * registered SoundCloud app's credentials first: README, "soundcloud"). Then
 * js/lazy.js loads this with the page on an iPhone or iPad, and nowhere else.
 */
firetable.scAudio = (function () {
  "use strict";

  /** SC.Widget.Events' names for what the site listens to */
  var E = { READY: "ready", PLAY: "play", ERROR: "error", FINISH: "finish" };
  /** How long a track's address is played from again without asking for a new one */
  var FRESH_MS = 5 * 60000;
  /** A failed address is asked for again at most this often before the widget takes the track */
  var RETRY_MS = 60000;

  var el = null;
  var handlers = {};
  /** SoundCloud's widget, behind this for what the <audio> can't play: how to make it, it, and whether it's ready */
  var makeFrame = null, widget = null, widgetReady = false, widgetNext = null;
  /** The current track is on the <audio> (or its address is on its way), not in the widget. Not before start():
      a visit whose widget was made before this file came keeps the widget, and the card with it. */
  var native = false;
  /** The track on the <audio>, and when its address was fetched */
  var cur = { cid: null, at: 0 };
  /** Counts loads: an older one's answer is dropped */
  var turn = 0;
  var wantPlay = false, starting = false, seekAt = null, volume = 100;
  /** A tap has let the site start the <audio>; the moment of silence a tap plays when nothing's waiting */
  var unlocked = false, onSilence = false, silence = null;
  /** Tracks the widget plays (SoundCloud won't stream them here), and when a track's address last failed */
  var noStream = {}, retried = {};

  function emit(name) {
    if (handlers[name]) handlers[name]();
  }

  /** As the widget answers: later, never inside the call. */
  function later(fn) {
    Promise.resolve().then(fn);
  }

  function trackUrl(cid) {
    return SC_API_TRACK_URL + cid;
  }

  /** The <audio>, made the first time. */
  function audio() {
    if (el) return el;
    el = document.createElement("audio");
    el.preload = "auto";
    el.setAttribute("playsinline", "");
    el.addEventListener("play", function () { starting = true; });
    // a start, not the sound coming back after a seek or a gap in the network: the site moves the song into step on PLAY
    el.addEventListener("playing", function () {
      if (!starting) return;
      starting = false;
      if (onSilence) return;
      unlocked = true;
      emit(E.PLAY);
    });
    el.addEventListener("loadedmetadata", function () {
      if (seekAt === null || onSilence) return;
      el.currentTime = seekAt / 1000;
      seekAt = null;
    });
    el.addEventListener("ended", function () { if (!onSilence) emit(E.FINISH); });
    el.addEventListener("error", failed);
    return el;
  }

  /** Does this browser play HLS itself? (Safari and every browser on an iPhone do.) */
  function hls() {
    return !!audio().canPlayType("application/vnd.apple.mpegurl");
  }

  /** Start what's loaded, or the widget's track. Held back without a tap yet: the next tap anywhere starts it (gesture). */
  function play() {
    wantPlay = true;
    if (!native) { if (widgetReady) widget.play(); return; }
    if (!el || !cur.cid) return; // its address is still on its way: it starts when it's here
    var p = el.play();
    if (p && p.catch) p.catch(function () {});
  }

  /**
   * A track into the <audio>, as the widget's load().
   * @param {string} url - SC_API_TRACK_URL + the track's id
   * @param {Object} [opts] - auto_play, callback (when it's loaded)
   */
  function load(url, opts) {
    opts = opts || {};
    var cid = String(url).split("/").pop(), mine = ++turn;
    wantPlay = !!opts.auto_play;
    seekAt = null;
    if (firetable.scProxyDown || noStream[cid]) return toWidget(url, opts);
    native = true;
    if (widgetReady) widget.pause();
    var loaded = function () {
      if (opts.callback) opts.callback();
      if (wantPlay) play();
    };
    if (cur.cid === cid && !audio().error && Date.now() - cur.at < FRESH_MS) {
      // the same song again (Listen live, the reload button): it's here already
      return later(function () {
        if (mine !== turn) return;
        var playing = !el.paused;
        loaded();
        if (playing) emit(E.PLAY); // nothing starts, so nothing says so: the site still moves it into step
      });
    }
    audio().pause();
    cur = { cid: null, at: 0 };
    firetable.actions.scProxy({ action: "stream", id: cid, hls: hls() ? 1 : 0 }).then(function (res) {
      if (mine !== turn) return;
      if (!res || !res.url) return refused();
      cur = { cid: cid, at: Date.now() };
      onSilence = false;
      el.src = res.url;
      loaded();
    }, function () {
      if (mine === turn) refused();
    });
    function refused() {
      noStream[cid] = true; // a preview only, private, or the proxy isn't there: the widget's from here on
      toWidget(url, opts);
    }
  }

  /** The <audio> couldn't play its track: once with a new address (they're short-lived), then the widget. */
  function failed() {
    if (onSilence || !native || !cur.cid) return;
    var cid = cur.cid, at = el.currentTime || 0, again = !retried[cid] || Date.now() - retried[cid] > RETRY_MS;
    cur = { cid: null, at: 0 };
    if (again) {
      retried[cid] = Date.now();
      return load(trackUrl(cid), { auto_play: wantPlay, callback: function () { if (at > 0) seekTo(at * 1000); } });
    }
    noStream[cid] = true;
    toWidget(trackUrl(cid), { auto_play: wantPlay });
  }

  /** This track is the widget's: SoundCloud's own player, made the first time, its events passed on. */
  function toWidget(url, opts) {
    native = false;
    if (el) el.pause();
    cur = { cid: null, at: 0 };
    if (widget) {
      if (widgetReady) widget.load(url, opts);
      else widgetNext = { url: url, opts: opts }; // still loading its first track
      return;
    }
    if (!makeFrame) return emit(E.ERROR);
    widget = makeFrame(url, opts);
    widget.bind(E.READY, function () {
      widgetReady = true;
      [E.PLAY, E.ERROR, E.FINISH].forEach(function (name) {
        widget.bind(name, function () { if (!native) emit(name); });
      });
      widget.setVolume(volume);
      if (native) return widget.pause(); // a newer song went to the <audio> meanwhile
      var next = widgetNext || { opts: opts };
      widgetNext = null;
      if (next.url) return widget.load(next.url, next.opts);
      if (next.opts.callback) next.opts.callback();
      if (wantPlay) widget.play();
    });
  }

  function seekTo(ms) {
    if (!native) { if (widgetReady) widget.seekTo(ms); return; }
    if (el && cur.cid && el.readyState >= 1) el.currentTime = ms / 1000;
    else seekAt = ms; // once its length is known
  }

  /** A tenth of a second of silence, as a WAV. */
  function silenceUrl() {
    if (silence) return silence;
    var n = 800, b = new DataView(new ArrayBuffer(44 + n)); // 8 kHz, 8 bits, mono
    var text = function (at, s) { for (var i = 0; i < s.length; i++) b.setUint8(at + i, s.charCodeAt(i)); };
    text(0, "RIFF"); b.setUint32(4, 36 + n, true); text(8, "WAVEfmt ");
    b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
    b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true);
    text(36, "data"); b.setUint32(40, n, true);
    for (var i = 0; i < n; i++) b.setUint8(44 + i, 128);
    silence = URL.createObjectURL(new Blob([b.buffer], { type: "audio/wav" }));
    return silence;
  }

  /**
   * A tap or a key anywhere on the site. A song waiting to start starts with
   * it. With nothing waiting, the first one plays a moment of silence: an
   * iPhone lets the site start an <audio> itself once a tap has played it, so
   * the songs after need none.
   */
  function gesture() {
    if (native && wantPlay && el && cur.cid && el.paused) return play();
    if (unlocked || cur.cid) return;
    var a = audio();
    onSilence = true;
    unlocked = true;
    a.src = silenceUrl();
    var p = a.play();
    if (p && p.catch) p.catch(function (err) { if (err && err.name === "NotAllowedError") unlocked = false; });
  }
  ["touchend", "click", "keydown"].forEach(function (name) {
    document.addEventListener(name, gesture, { capture: true, passive: true });
  });

  /** What stands in for SoundCloud's widget. */
  var standIn = {
    load: load,
    play: play,
    pause: function () {
      wantPlay = false;
      if (el) el.pause();
      if (widgetReady) widget.pause();
    },
    seekTo: seekTo,
    /** @param {number} v - 0 to 100. An iPhone ignores a page's volume, so silence is Mute's. */
    setVolume: function (v) {
      volume = Math.max(0, Math.min(100, Number(v) || 0));
      audio().volume = volume / 100;
      el.muted = volume === 0;
      if (widgetReady) widget.setVolume(volume);
    },
    getPosition: function (cb) {
      if (!native && widgetReady) return widget.getPosition(cb);
      later(function () { cb(native && el && cur.cid ? el.currentTime * 1000 : 0); });
    },
    getDuration: function (cb) {
      if (!native && widgetReady) return widget.getDuration(cb);
      later(function () { cb(native && el && cur.cid && isFinite(el.duration) ? el.duration * 1000 : 0); });
    },
    isPaused: function (cb) {
      if (!native && widgetReady) return widget.isPaused(cb);
      later(function () { cb(!native || !el || !cur.cid || el.paused); });
    },
    bind: function (name, fn) {
      handlers[name] = fn;
      if (name === E.READY) later(fn); // ready at once: there's no page of SoundCloud's to wait for
    }
  };

  return {
    /**
     * The stand-in, with its first track on its way. firetable.media.scLoad
     * binds READY on what this returns and calls the load's callback there,
     * as it does for the widget, so it isn't called from here too.
     * @param {string} url - SC_API_TRACK_URL + the track's id
     * @param {Object} opts - the load's options
     * @param {Function} frame - (url, opts) makes SoundCloud's widget, pointed at a track
     */
    start: function (url, opts, frame) {
      makeFrame = frame;
      load(url, { auto_play: !!(opts && opts.auto_play) });
      return standIn;
    },
    /** Is the current track on the <audio>, not in the widget? (The card is for the widget: js/sc-tap.js) */
    native: function () { return native; },
    /** For the tests: the <audio>, and whether a tap has let the site start it */
    state: function () { return { el: el, unlocked: unlocked, track: cur.cid, wantPlay: wantPlay }; }
  };
})();
