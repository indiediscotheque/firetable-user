/**
 * player.js — YouTube + SoundCloud media playback.
 *
 * Handles:
 * - YouTube IFrame API ready callback + player initialization
 * - SoundCloud Widget initialization (in init.js, widget events bound here);
 *   its own play button on a card where only that can start it (js/sc-tap.js)
 * - Volume slider + mute toggle
 * - Track preview (play a 30-second snippet of a song in the queue or search)
 * - Reload current track at correct elapsed position
 *
 * Uses the `firetable.utilities.resumeCurrentSong()` helper from helpers.js
 * to avoid duplicating the "calculate elapsed → load YT or SC" logic.
 */

// ─── YouTube IFrame API Callback ─────────────────────────────────────────────
/**
 * Called automatically by the YouTube IFrame API when it finishes loading.
 * Creates the YT.Player instance inside #playerArea.
 */
function onYouTubeIframeAPIReady() {
  if (firetable._ytPlayerCreated || ftPopout) return; // called by YouTube and by the check below; a popped-out chat plays nothing
  firetable._ytPlayerCreated = true;
  var frame = document.getElementById('screenFrame');
  var stage = document.getElementById('djStage');
  var frameH = (frame && frame.offsetHeight) || (stage && stage.offsetHeight);
  var frameW = (frame && frame.offsetWidth) || (frameH * ASPECT_RATIO);
  player = new YT.Player('playerArea', {
    width: frameW,
    height: frameH,
    playerVars: {
      autoplay: 1,
      controls: 0,
      disablekb: 1,
      fs: 0,
      iv_load_policy: 3, // no annotations / cards over the video
      cc_load_policy: 0, // captions off (firetable.media.noCaptions keeps them off)
      rel: 0,            // related videos only from the same channel
      playsinline: 1     // iPhone: play inside the stage instead of going full screen
    },
    videoId: '5mGuCdlCcNM', // placeholder video
    events: {
      onReady: onPlayerReady,
      onStateChange: function (event) {
        // Only clear the reload spinner once the video actually starts playing,
        // not on intermediate states like UNSTARTED(-1) or BUFFERING(3) which
        // fire almost instantly and would kill the animation before it renders.
        if (event.data === YT.PlayerState.PLAYING) firetable.ui.reloadSpinner(false);
        firetable.media.onYouTubeState(event.data);
      },
      onError: function () {
        firetable.media.onYouTubeError();
      }
    }
  });
  keepFocusOut('playerArea');
}

/**
 * The YouTube players only show video (the stage's screen takes no clicks, the
 * preview player is off screen), but YouTube's own page can take the keyboard
 * focus as a video loads: out of the chat box mid-message, out of the search
 * box just opened. Inert, they never can; they still play, and the site still
 * runs them through the API.
 * @param {string} id - the element YT.Player replaced with its iframe
 */
function keepFocusOut(id) {
  var frame = document.getElementById(id);
  if (!frame || frame.tagName !== 'IFRAME') return; // not swapped in yet: onReady calls this again
  frame.inert = true;
  frame.setAttribute('tabindex', '-1');
}

// And if YouTube's page takes the focus all the same (a browser that lets an
// inert frame's own page focus itself), it goes straight back where it was.
(function () {
  var last = null;
  document.addEventListener('focusin', function (e) {
    if (e.target && e.target.tagName !== 'IFRAME') last = e.target;
  });
  window.addEventListener('blur', function () {
    setTimeout(function () {
      var now = document.activeElement;
      if (!now || now.tagName !== 'IFRAME' || (now.id !== 'playerArea' && now.id !== 'pvOverPlayer')) return;
      if (last && last.isConnected && typeof last.focus === 'function') last.focus({ preventScroll: true });
      else now.blur();
    }, 0);
  });
})();

/**
 * Called when the YouTube player is ready. Sets up:
 * - Volume from localStorage (or DEFAULT_VOLUME on first visit)
 * - Mute state from localStorage
 * - Resumes the current song if one is already playing
 *
 * @param {Object} event - YouTube player ready event
 */
function onPlayerReady(event) {
  firetable.ytLoaded = true;
  keepFocusOut('playerArea'); // the iframe is certainly in place now
  player.setVolume(firetable.utilities.getEffectiveVolume(!firetable.preview));

  // ── Resume song if one was already playing when YT loaded ──
  // (with nothing playing, the player's placeholder video doesn't start: firetable.media.hush)
  if (!firetable.song || firetable.song.cid == 0) firetable.media.hush();
  else if (firetable.song.type === MEDIA_YOUTUBE) firetable.utilities.resumeCurrentSong();
}

// The YouTube API script can finish loading before this file defines
// onYouTubeIframeAPIReady (it loads asynchronously), and then never calls it,
// so the player was sometimes never created (#8).
if (window.YT && window.YT.loaded && typeof window.YT.Player === "function") {
  onYouTubeIframeAPIReady();
}

// ─── Mute / Volume Toggle ────────────────────────────────────────────────────

firetable.actions = firetable.actions || {};
firetable.ui = firetable.ui || {};

/** Set both players' volume (whichever have loaded). */
firetable.utilities.setPlayersVolume = function (vol) {
  if (firetable.ytLoaded && player && player.setVolume) player.setVolume(vol);
  if (firetable.scwidget) firetable.scwidget.setVolume(vol);
  if (firetable.radio) firetable.radio.volume(vol); // the radio, when it's what plays the room (js/radio.js)
  // An iPhone or iPad ignores the volume a page asks for, in SoundCloud's player too: whoever has just
  // set it by hand (the slider, Mute, Snooze) during a SoundCloud song is told so (js/ios-volume.js)
  if (!ftLazy.ios() || !firetable.scLoaded || (navigator.userActivation && !navigator.userActivation.isActive)) return;
  ftLazy.own("ios-volume-js", "js/ios-volume.js").then(function () { firetable.iosVolume.tried(); }, function () {});
};

/** Show the mute button's state (icon, pressed state, label, tooltip). */
firetable.ui.renderMuteButton = function () {
  var muted = localStorage[STORAGE.mute];
  var isMuted = !!(muted && muted !== "false");
  var label = isMuted ? "Unmute" : "Mute";
  var btn = document.getElementById("volstatus");
  if (btn) {
    btn.classList.toggle("on", isMuted);
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-pressed", String(isMuted));
    var icon = btn.querySelector("i");
    if (icon) icon.textContent = isMuted ? "\uE04E" : "\uE050"; // volume_off, volume_up
  }
  var tip = document.getElementById("tip-volstatus");
  if (tip) tip.textContent = label;
};

/**
 * Volume slider + mute button. Set up with the rest of the UI, so they work
 * whichever player loads first (or if YouTube doesn't load at all).
 */
firetable.ui.initVolume = function () {
  if (typeof localStorage[STORAGE.mute] === "undefined") localStorage[STORAGE.mute] = false;
  var sliderVol = parseInt(localStorage[STORAGE.volume], 10);
  if (isNaN(sliderVol)) sliderVol = DEFAULT_VOLUME;
  firetable.ui.paintVolumeSlider(sliderVol);
  var slider = document.getElementById("slider");
  if (slider) slider.addEventListener("input", function () {
    var v = Number(slider.value);
    firetable.ui.paintVolumeSlider(v);
    firetable.utilities.setPlayersVolume(v);
    localStorage[STORAGE.volume] = v;
    if (localStorage[STORAGE.mute] !== "false") {
      // Moving the slider un-mutes
      localStorage[STORAGE.mute] = false;
    } else if (v === 0) {
      firetable.actions.muteToggle(true);
    }
    firetable.ui.renderMuteButton();
  });
  firetable.ui.renderMuteButton();
};

/**
 * Show a volume (0-100) on the stage's slider (#slider, a native range
 * input; --pct fills the track up to the thumb).
 * @param {number} v
 */
firetable.ui.paintVolumeSlider = function (v) {
  var slider = document.getElementById("slider");
  if (!slider) return;
  v = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
  if (document.activeElement !== slider || Number(slider.value) !== v) slider.value = v;
  slider.style.setProperty("--pct", v + "%");
};

/**
 * Toggle mute on/off. Stores previous volume to restore when un-muting.
 *
 * @param {boolean} [zeroMute=false] - If true, force-mute at volume 0
 *   (used when the slider is dragged to 0)
 */
firetable.actions.muteToggle = function (zeroMute) {
  var muted = localStorage[STORAGE.mute];
  var sliderValue = function (v) {
    var slider = document.getElementById("slider");
    if (v !== undefined) return firetable.ui.paintVolumeSlider(v);
    return slider ? Number(slider.value) : parseInt(localStorage[STORAGE.volume], 10) || 0;
  };

  if (zeroMute) {
    // Slider was dragged to 0 — mark as zero-muted
    muted = 0;
  } else if (muted && muted !== "false") {
    // Currently muted → un-mute, restore the volume saved when muting
    var savedVol = parseInt(muted, 10);
    if (!savedVol) savedVol = DEFAULT_VOLUME; // was zero-muted
    sliderValue(savedVol);
    firetable.utilities.setPlayersVolume(savedVol);
    localStorage[STORAGE.volume] = savedVol;
    muted = false;
  } else {
    // Not muted → mute: remember the current volume, set to 0
    muted = sliderValue() || parseInt(localStorage[STORAGE.volume], 10) || DEFAULT_VOLUME;
    sliderValue(0);
    firetable.utilities.setPlayersVolume(0);
    localStorage[STORAGE.volume] = 0;
  }

  localStorage[STORAGE.mute] = muted;
  firetable.ui.renderMuteButton();
};

// ─── Track Preview ───────────────────────────────────────────────────────────

/**
 * A song's preview button (.previewicon: Live's playlist, Recent, Fresh, Find
 * tracks): its glyph and its name follow the preview, "Preview" or "Stop the
 * preview" (the glyph alone named it a private-use character). Only what
 * changed is written: the preview's bar redraws it five times a second.
 * @param {(Element|string|null)} el - the button, or its id ("pv" + key)
 * @param {boolean} playing
 */
firetable.ui.previewIcon = function (el, playing) {
  if (typeof el === "string") el = document.getElementById(el);
  if (!el) return;
  var glyph = playing ? "\ue034" : "\ue037"; // pause / play_arrow (escaped: tools/subset-icons.py finds them so)
  var label = playing ? "Stop the preview" : "Preview";
  if (el.textContent !== glyph) el.textContent = glyph;
  if (el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
  if (el.hasAttribute("title") && el.getAttribute("title") !== label) el.setAttribute("title", label);
};

/**
 * Take the preview look off a queue or search row ("pvbar" + its id): the
 * progress bar and the highlight. Nothing happens when the row is gone.
 * @param {string|false} id - the previewing id (firetable.preview)
 */
firetable.ui.unmarkPreviewRow = function (id) {
  var row = id ? document.getElementById("pvbar" + id) : null;
  if (!row) return;
  row.style.backgroundImage = "none";
  row.classList.remove("previewing");
};

/**
 * Preview a song for 30 seconds. If the same song is already being previewed,
 * stop the preview and resume the current room song.
 *
 * @param {string} id - Song key (queue key or "ytcid..."/"sccid..." for search results)
 * @param {boolean} fromSearch - True if previewing from search results (id has prefix)
 * @param {number} type - MEDIA_YOUTUBE or MEDIA_SOUNDCLOUD
 * @param {boolean} [fromHist=false] - True if previewing from history (darker progress bar)
 */
firetable.actions.pview = function (id, fromSearch, type, fromHist) {
  // Settings → "Previews play over the room": the room keeps going, quietly
  if (firetable.overlayPreview.wanted(type)) return firetable.overlayPreview.toggle(id, fromSearch);
  firetable.overlayPreview.stop();
  if (firetable.preview === id) {
    // ── Already previewing this track → stop and resume room song ──
    clearTimeout(firetable.ptimeout);
    firetable.ptimeout = null;
    firetable.ui.previewIcon("pv" + firetable.preview, false);
    firetable.ui.unmarkPreviewRow(firetable.preview);
    clearInterval(firetable.movePvBar);
    firetable.movePvBar = null;
    firetable.preview = false;
    firetable.previewType = null;

    firetable.utilities.resumeCurrentSong();

  } else {
    // ── Stop any existing preview ──
    if (firetable.preview) {
      firetable.ui.previewIcon("pv" + firetable.preview, false);
      firetable.ui.unmarkPreviewRow(firetable.preview);
    }

    firetable.preview = id;
    firetable.previewType = Number(type);
    var cid = fromSearch ? id.slice(5) : firetable.queue[id].cid;

    // Clear any existing preview timer
    if (firetable.ptimeout != null) {
      clearTimeout(firetable.ptimeout);
      firetable.ptimeout = null;
    }
    if (firetable.movePvBar != null) {
      clearInterval(firetable.movePvBar);
      firetable.movePvBar = null;
    }

    // ── Auto-stop after PREVIEW_DURATION ──
    firetable.pvCount = 0;
    firetable.ptimeout = setTimeout(function () {
      firetable.ptimeout = null;
      firetable.ui.previewIcon("pv" + firetable.preview, false);
      firetable.ui.unmarkPreviewRow(firetable.preview);
      clearInterval(firetable.movePvBar);
      firetable.movePvBar = null;
      firetable.pvCount = 0;
      firetable.preview = false;
      firetable.previewType = null;

      // Resume the room's current song
      firetable.utilities.resumeCurrentSong();
    }, PREVIEW_DURATION);

    // ── Show pause icon + animate progress bar ──
    var startRow = document.getElementById("pvbar" + id);
    if (startRow) startRow.classList.add("previewing");
    firetable.ui.previewIcon("pv" + id, true);
    firetable.movePvBar = setInterval(function () {
      var pcnt = (firetable.pvCount / 29) * 100; // 29 = PREVIEW_DURATION/1000 - 1
      firetable.pvCount += 0.2;
      // The playlist may have been redrawn (or the track moved to another
      // row) since the preview started: keep the bar, pause icon and hover
      // style on the row that's playing, and off every other row (#62)
      var row = document.getElementById("pvbar" + firetable.preview);
      document.querySelectorAll("#mainqueue .pvbar.previewing").forEach(function (other) {
        if (other === row) return;
        other.classList.remove("previewing");
        other.style.backgroundImage = "none";
        other.querySelectorAll(".previewicon").forEach(function (b) { firetable.ui.previewIcon(b, false); });
      });
      if (!row) return;
      row.classList.add("previewing");
      row.querySelectorAll(".previewicon").forEach(function (b) { firetable.ui.previewIcon(b, true); });
      // Same accent as the rest of the app (not a separate hardcoded orange)
      row.style.backgroundImage =
        "linear-gradient(90deg, color-mix(in srgb, var(--color-accent) 27%, transparent) " + pcnt + "%, var(--color-bg-t1) " + pcnt + "%)";
    }, PREVIEW_BAR_INTERVAL);

    // ── Start playing the preview, a quarter of the way in once its length is known ──
    firetable.media.quarterFor = id;
    if (type == MEDIA_YOUTUBE) {
      if (firetable.scLoaded) firetable.scwidget.pause();
      if (!firetable.disableMediaPlayback) {
        firetable.media.videoLoading();
        player.loadVideoById(cid, 0, "large");
      }
    } else if (type == MEDIA_SOUNDCLOUD) {
      if (firetable.ytLoaded) player.stopVideo();
      firetable.scSeek = 0;
      if (!firetable.disableMediaPlayback) {
        firetable.media.scLoad(cid, { auto_play: true });
      }
    }
  }
};

// ─── Reload Track ────────────────────────────────────────────────────────────

/** The reload button's spinner: on while the song loads again, off once it plays. */
firetable.ui.reloadSpinner = function (on) {
  var btn = document.getElementById('reloadtrack');
  if (!btn) return;
  btn.classList.toggle('on', on);
  btn.classList.toggle('working', on);
};

/**
 * Reload the current song at the correct elapsed position.
 * Shows a loading spinner on the reload button.
 */
firetable.actions.reloadtrack = function () {
  firetable.ui.reloadSpinner(true);
  if (firetable.media.toRadio(true)) return; // the radio: a fresh connection at the stream's live edge
  firetable.utilities.resumeCurrentSong();
};

// ─── Media State (video screen + autoplay feedback) ──────────────────────────

/**
 * Keeps the stage honest about what the YouTube player is doing:
 * - `yt-stalled` on <body>: YouTube is the active media but not playing, so the
 *   video screen stays up and YouTube's own title / play button / "Watch on
 *   YouTube" bar never show through the stage. The player bar shows its reload
 *   then (css/discover.css), unless one of the next two is on too, or media
 *   playback is off (`media-off`): reloading can't help with those.
 * - `media-blocked` on <body>: the browser blocked autoplay (or paused it), so
 *   the "Tap to start audio" pill is shown.
 * - `preview-stalled` on <body>: what stopped is a playlist preview's video,
 *   not the room's song or a Discover pick, so the room's reload can't help.
 * Short gaps (loading the next video) are ignored via STALL_MS.
 */
firetable.media = {
  /** @type {number|null}  Last YT.PlayerState, or null when unknown (new song) */
  ytState: null,
  /** @type {boolean}  The current video failed to load */
  ytError: false,
  /** @type {boolean}  YouTube's own player is up to be tapped: Listen live couldn't start it (js/yt-tap.js sets both) */
  directTap: false,
  /** @type {boolean}  Screen was lowered only so the user could tap YouTube's play button */
  forcedScreen: false,
  /** @type {boolean}  The video is playing, so it shows (see yt-revealed in CSS) */
  revealed: false,
  /** @type {boolean}  A SoundCloud song should be playing but the browser blocked it */
  scBlocked: false,
  _scTimer: null,
  _scErrorShown: false,
  STALL_MS: 1500,
  _stallTimer: null,
  _tapTimer: null,
  /** Seconds a room song may be off from the room before it is moved back in step
      (YouTube re-buffers on every seek, SoundCloud barely notices) */
  DRIFT_S: 3,
  SC_DRIFT_S: 1.5,
  /** Seconds before the room's song ends within which its video running out is just the song ending */
  ENDING_S: 5,
  _poster: null,
  /** @type {boolean}  The room's current song has played here (a pause after that isn't autoplay being held back) */
  roomPlayed: false,

  /** The preview that starts a quarter of the way in when it first plays (null: none waiting). */
  quarterFor: null,

  /**
   * A preview starts a quarter of the way into its song (PREVIEW_FROM), past
   * the intro: once, when it first plays and its length is known (not again
   * after buffering, or when it's paused and played).
   * @param {object} yt - the YouTube player it plays in
   * @param {string} id - the preview it's playing
   */
  toQuarter: function (yt, id) {
    var m = firetable.media;
    if (!id || m.quarterFor !== id || !yt || !yt.getDuration) return;
    var d = yt.getDuration();
    if (!(d > 0)) return; // not known yet: the next PLAYING tries again
    m.quarterFor = null;
    yt.seekTo(d * PREVIEW_FROM, true);
  },

  /** Seconds into the room's song right now (server clock), or null. */
  roomPosition: function () {
    var song = firetable.song;
    if (!song || !song.started || song.cid == 0) return null;
    var pos = Math.max(0, (ftapi.now() - song.started) / 1000);
    return (song.duration && pos >= song.duration - 1) ? null : pos;
  },

  /**
   * Keep the room's YouTube song in step with everyone else. A video that
   * starts late (slow load, or a background tab whose timers the browser
   * throttles) would otherwise play from where it was when it was loaded.
   */
  syncYouTube: function () {
    var m = firetable.media;
    if (firetable.preview || !firetable.ytLoaded || !firetable.song || firetable.song.type !== MEDIA_YOUTUBE) return;
    var want = m.roomPosition();
    if (want === null) return;
    var data = player.getVideoData && player.getVideoData();
    if (data && data.video_id && data.video_id !== firetable.song.cid) return;
    var at = player.getCurrentTime && player.getCurrentTime();
    if (typeof at === "number" && Math.abs(at - want) > m.DRIFT_S) player.seekTo(want, true);
  },

  /** Same as syncYouTube, for the room's SoundCloud song. */
  syncSoundCloud: function () {
    var m = firetable.media;
    if (firetable.preview || !firetable.scLoaded || !firetable.song || firetable.song.type != MEDIA_SOUNDCLOUD) return;
    var want = m.roomPosition();
    if (want === null) return;
    firetable.scwidget.getPosition(function (ms) {
      if (firetable.preview || Math.abs(ms / 1000 - want) <= m.SC_DRIFT_S) return;
      firetable.scwidget.seekTo(Math.round(m.roomPosition() * 1000));
    });
  },

  _isPlaying: function (state) {
    return state === 1 || state === 3; // PLAYING or BUFFERING
  },

  /** The room's song is in its last few seconds (or past its end, waiting for the next). */
  songEnding: function () {
    var song = firetable.song;
    if (!song || !song.started || !(song.duration > 0)) return false;
    return (ftapi.now() - song.started) / 1000 >= song.duration - firetable.media.ENDING_S;
  },

  /**
   * A SoundCloud song's cover on the screen (js/screen-poster.js): loaded the
   * first time one comes with the screen down, then kept in step. A YouTube
   * song never gets a still: its video shows the whole time it plays.
   */
  poster: function () {
    var m = firetable.media, b = document.body.classList;
    if (!m._poster) {
      if (!b.contains('screen') && !b.contains('pv-full-video')) return;
      if (!(firetable.song && (firetable.song.type == MEDIA_SOUNDCLOUD || firetable.radioOn))) return; // the radio has no video either
      m._poster = ftLazy.own('poster-js', 'js/screen-poster.js');
    }
    m._poster.then(function () { firetable.screenPoster.sync(); }, function () { m._poster = null; });
  },

  /**
   * Captions off. YouTube turns them on by itself: for a viewer who once
   * switched them on anywhere (it remembers that per browser and account), and
   * for some videos whose uploader set them to show. cc_load_policy 0 doesn't
   * stop either, and with controls hidden nobody here could turn them off, so
   * each video, once it plays, has its captions unloaded.
   * @param {YT.Player} p - the room's player or the preview player
   */
  noCaptions: function (p) {
    if (!p) return;
    try {
      if (p.setOption) p.setOption('captions', 'track', {});
      if (p.unloadModule) { p.unloadModule('captions'); p.unloadModule('cc'); } // 'cc': older players' name
    } catch (e) { /* the player isn't ready for it: the next state change tries again */ }
  },

  /** YouTube player state changed. */
  onYouTubeState: function (state) {
    var m = firetable.media;
    m.ytState = state;
    if (state === 1 && !firetable.preview) m.roomPlayed = true;
    // paused by itself part way through: it plays on (js/yt-resume.js); the stall timer below still shows Listen live if it doesn't
    if (state === 2 && m.roomPlayed && !firetable.preview) ftLazy.own("resume-js", "js/yt-resume.js").then(function () { m.selfResume(); }, function () {});
    if (state === 1 || state === 5) m.noCaptions(player); // playing, or a video cued
    m.poster();
    if (state === 0 && firetable.preview === "discover" && firetable.discover) firetable.discover.onEnded();
    clearTimeout(m._stallTimer);
    if (state === 1) {
      if (firetable.preview) m.toQuarter(player, firetable.preview);
      m.syncYouTube();
      // Playing: the video shows from its first frame (refresh() below), never a still first
      m.revealed = true;
    } else if (state !== 3) {
      // Paused, ended, cued or unstarted: YouTube's own still is all it would
      // show (its thumbnail before play, its grid of other videos after the
      // end), so the video hides until it plays again. Buffering leaves it showing.
      m.hideVideo();
    }
    if (m._isPlaying(state)) {
      m.ytError = false;
      // really playing (a held-back video says "buffering" first, then stops): Listen live did it,
      // or YouTube's own play button, which goes back out of reach (js/yt-tap.js)
      if (state === 1) {
        clearTimeout(m._tapTimer);
        if (m.ytTap) m.ytTap(false);
      }
      m.refresh();
      return;
    }
    m._stallTimer = setTimeout(m.refresh, m.STALL_MS);
  },

  /** YouTube could not play the video (removed, private, embed blocked…). */
  onYouTubeError: function () {
    if (firetable.preview === "discover" && firetable.discover) return firetable.discover.onFailed();
    firetable.media.ytError = true;
    firetable.media.refresh();
  },

  /**
   * A SoundCloud room song was just loaded: a few seconds later, check it is
   * actually playing. If the browser blocked autoplay, show "Tap to start
   * audio" (the same pill YouTube uses).
   */
  /**
   * Play a SoundCloud track in the hidden widget (#sc-widget). The widget is
   * made the first time, pointed straight at this track, so visits that never
   * play SoundCloud don't load SoundCloud's player at all.
   * @param {number|string} cid - SoundCloud track id
   * @param {Object} [opts] - widget options (auto_play, single_active, callback)
   */
  scLoad: function (cid, opts) {
    var url = SC_API_TRACK_URL + cid, pv = firetable.preview;
    opts = opts || {};
    // a preview or Discover's pick held back (an iPhone): SoundCloud's own play button comes up
    if (pv && !firetable.disableMediaPlayback) firetable.media.scTap(function (t) { t.watch(pv); });
    if (firetable.scwidget) return firetable.scwidget.load(url, opts);
    if (typeof SC === "undefined" || !SC.Widget || ftPopout) return; // SoundCloud's script was blocked, or a popped-out chat
    var iframe = document.getElementById("sc-widget");
    var params = new URLSearchParams({ url: url, show_artwork: "false" });
    Object.keys(opts).forEach(function (k) { if (k !== "callback") params.set(k, String(opts[k])); });
    iframe.src = "https://w.soundcloud.com/player/?" + params.toString();
    var w = firetable.scwidget = SC.Widget(iframe);
    w.bind(SC.Widget.Events.READY, function () {
      // When a SC track starts playing, apply volume + seek
      w.bind(SC.Widget.Events.PLAY, function () {
        w.setVolume(firetable.utilities.getEffectiveVolume(!firetable.preview));
        // Previews start where asked; the room's song joins the room where it is now
        if (firetable.preview) {
          // once: a pause and play later carries on where it was, not back here
          if (firetable.scSeek) { w.seekTo(firetable.scSeek); firetable.scSeek = 0; }
          else if (firetable.media.quarterFor === firetable.preview) {
            firetable.media.quarterFor = null;
            w.getDuration(function (ms) { if (ms > 0) w.seekTo(ms * PREVIEW_FROM); });
          }
        } else {
          firetable.media.syncSoundCloud();
        }
        // Clear reload spinner once SC audio actually starts playing
        firetable.ui.reloadSpinner(false);
        firetable.media.onSoundCloudPlay();
      });
      w.bind(SC.Widget.Events.PAUSE, function () {
        if (firetable.media.onSoundCloudPause) firetable.media.onSoundCloudPause();
      });
      w.bind(SC.Widget.Events.ERROR, function () {
        if (firetable.scTap) firetable.scTap.failed(); // nothing for its play button to start
        if (firetable.preview === "discover" && firetable.discover) return firetable.discover.onFailed();
        firetable.media.onSoundCloudError();
      });
      w.bind(SC.Widget.Events.FINISH, function () {
        if (firetable.preview === "discover" && firetable.discover) firetable.discover.onEnded();
      });
      firetable.scLoaded = true;
      if (opts.callback) opts.callback();
    });
  },

  /**
   * Is the room's SoundCloud song really sounding? The widget says "play"
   * before the browser has let it, so that's looked into (Listen live when
   * it's held back; on an iPhone, SoundCloud's own play button). All of it is
   * js/sc-watch.js, fetched with the first SoundCloud song: it takes these two
   * over and adds onSoundCloudPause. Until it's here they fetch it and pass
   * the call on.
   */
  watchSoundCloud: function () { firetable.media.scWatch("watchSoundCloud"); },
  onSoundCloudPlay: function () { firetable.media.scWatch("onSoundCloudPlay"); },
  scWatch: function (name) {
    var m = firetable.media, stub = m[name];
    ftLazy.own("sc-watch-js", "js/sc-watch.js").then(function () { if (m[name] !== stub) m[name](); }, function () {});
  },

  /**
   * SoundCloud's own play button on a card (js/sc-tap.js), for a device that
   * only lets SoundCloud start its own sound: loaded the first time it's wanted.
   * @param {Function} fn - called with firetable.scTap
   */
  scTap: function (fn) {
    ftLazy.own("sc-tap-js", "js/sc-tap.js").then(function () { fn(firetable.scTap); }, function () {});
  },

  /** The SoundCloud widget couldn't play the track (removed, private, region-blocked…). */
  onSoundCloudError: function () {
    var m = firetable.media;
    if (m._scErrorShown || firetable.preview) return;
    m._scErrorShown = true; // once per song
    firetable.ui.toast && firetable.ui.toast("SoundCloud couldn't play this track.", "error");
  },

  /** A new YouTube video is being loaded: hide it until it plays. */
  videoLoading: function () {
    firetable.media.hideVideo();
    firetable.media.refresh();
  },

  /** Hide the YouTube player until it plays again. */
  hideVideo: function () {
    var m = firetable.media;
    m.revealed = false;
    // right away (refresh() runs later on purpose, to ignore short gaps)
    if (!m.directTap) document.body.classList.remove('yt-revealed');
  },

  /**
   * Nothing playing in the room: its own players stop, unless a preview or
   * Discover's song is using them (firetable.preview). The room emptying
   * (js/stage-state.js), a preview ending in a quiet room
   * (resumeCurrentSong), and the YouTube player's placeholder video when it's
   * ready in one (onPlayerReady).
   */
  hush: function () {
    if (firetable.preview) return;
    if (firetable.ytLoaded && typeof player !== "undefined" && player && player.stopVideo) player.stopVideo();
    if (firetable.scLoaded && firetable.scwidget) firetable.scwidget.pause();
  },

  /** A new room song started: forget the old player state. */
  songChanged: function () {
    var m = firetable.media;
    clearTimeout(m._stallTimer);
    m.ytState = null;
    m.ytError = false;
    m.roomPlayed = false;
    if (m.ytTap) m.ytTap(false); // the last song's player isn't left up to be tapped (js/yt-tap.js)
    m.hideVideo(); // hide the video again until the new one has been playing a moment
    clearTimeout(m._scTimer);
    m.scBlocked = false;
    m._scErrorShown = false;
    m.poster(); // a SoundCloud song's cover on the screen; a video shows itself as it plays
    m.refresh();
  },

  /**
   * With the radio on (js/radio.js), the room's song plays from its stream,
   * not these players: they stop, and the radio plays, at once, so a tap
   * like Listen live is what starts it (until it's loaded, js/lazy.js has it
   * coming, and it starts itself). False with the radio off, or while a
   * preview or Discover's song has the players.
   * @param {boolean} [fresh] - join the stream again at its live edge (Reload audio)
   */
  toRadio: function (fresh) {
    if (!firetable.radioOn || firetable.preview) return false;
    firetable.media.hush();
    if (firetable.radio) firetable.radio.play(fresh);
    return true;
  },

  /** Re-evaluate the body classes. */
  refresh: function () {
    var m = firetable.media;
    var radio = !!firetable.radioOn && !firetable.preview; // the room's song is the radio's, not the players'
    var ytActive = firetable.preview
      ? firetable.previewType === MEDIA_YOUTUBE
      : !radio && !!(firetable.song && firetable.song.type === MEDIA_YOUTUBE && firetable.song.cid != 0);
    var s = m.ytState;
    var known = s !== null && s !== undefined;
    // The room's video ran out as its song ends: that's between songs, not a stall,
    // so the screen stays down until the next one plays
    var between = s === 0 && !firetable.preview && m.songEnding();
    var stalled = ytActive && known && !m._isPlaying(s) && !m.directTap && !between;
    var blocked = stalled && !firetable.preview && !firetable.disableMediaPlayback &&
      !m.ytError && (s === -1 || s === 2 || s === 5); // UNSTARTED, PAUSED, CUED
    var scActive = !firetable.preview && !radio && !!(firetable.song && firetable.song.type == MEDIA_SOUNDCLOUD);
    if (scActive && m.scBlocked && !firetable.disableMediaPlayback) blocked = true;
    if (radio && firetable.radio && firetable.radio.held()) blocked = true; // the browser held the radio back, or it was paused from outside
    if (firetable.scTap) firetable.scTap.sync();
    else if (scActive && m.scBlocked && !firetable.disableMediaPlayback) m.scTap(function (t) { t.sync(); });
    document.body.classList.toggle('yt-stalled', stalled);
    document.body.classList.toggle('preview-stalled', stalled && !!firetable.preview && firetable.preview !== "discover");
    // Video shows once it plays (or when the user must tap YouTube's own button)
    document.body.classList.toggle('yt-revealed', !!(m.revealed || m.directTap));
    document.body.classList.toggle('media-blocked', blocked);
  },

  /** "Tap to start audio": the tap is a user gesture, so playback is allowed now. */
  tapToPlay: function () {
    var m = firetable.media;
    document.body.classList.remove('media-blocked');
    firetable.utilities.resumeCurrentSong();
    clearTimeout(m._tapTimer);
    if (firetable.radioOn) return; // the radio: this tap started it, no player's own button needed
    // SoundCloud's fallback: its own play button (an iPhone can't be started by this tap)
    if (firetable.song && firetable.song.type == MEDIA_SOUNDCLOUD) return m.scTap(function (t) { t.tapped(); });
    m._tapTimer = setTimeout(function () {
      if (!(firetable.song && firetable.song.type == MEDIA_YOUTUBE)) return; // YouTube-only fallback
      if (m._isPlaying(m.ytState)) return;
      // Still held back (some browsers only take a tap inside the video itself): the
      // screen comes down, in front of the DJs, with YouTube's own play button to tap
      ftLazy.own("yt-tap-js", "js/yt-tap.js").then(function () { m.ytTap(true); }, function () {});
    }, 2500);
  }
};

