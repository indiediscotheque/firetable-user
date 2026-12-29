/**
 * room.js — the room's state as it changes.
 *
 * Handles the ftapi events about the room itself:
 * - newSong: load the track, the now-playing card and chat line, the clocks
 *   and progress bar (Last.fm follows on its own: lastfm.js)
 * - tagUpdate / songBpm: corrected tags and plays, the song's tempo
 * - modCheck: mods' buttons (and the mods' tools load: js/mod-tools.js)
 * - newTheme: the room's theme in the header
 * - screenStateChanged / danceStateChanged / lightsChanged / colorsChanged:
 *   the video screen, dance mode, festive lights, the song's colours
 * - banListChanged: active suspensions in the mod panel
 *
 * Elsewhere: Recent (js/recent-list.js), the decks and the waitlist
 * (js/stage-deck.js), the mods' tools (js/mod-tools.js).
 */

// ─── Beat (#143) ──────────────────────────────────────────────────────────────

/**
 * Match the stage animations to the playing song's tempo (from songBpm). Sets
 * --beat (one beat), --bop (one DJ bob: two beats, so the DJ bobs at half the
 * song's tempo) and --beat-phase (so the bobbing lines up with the song's
 * start, not page load)
 * on <html>, and shows "128 BPM" on the plays line, before the play count.
 */
firetable.ui.applyBeat = function () {
  var b = firetable.songBpm, s = firetable.song, root = document.documentElement;
  var bpm = b && s && b.started === s.started && Number(b.bpm);
  var label = document.getElementById("npBpm");
  if (!(bpm >= 40 && bpm <= 250)) {
    document.body.classList.remove("has-beat");
    root.style.removeProperty("--beat");
    root.style.removeProperty("--bop");
    root.style.removeProperty("--beat-phase");
    if (label) { label.hidden = true; label.textContent = ""; }
    return;
  }
  var beat = 60 / bpm;
  var bop = beat * 2; // half speed: one bob every two beats
  var elapsed = Math.max(0, (ftapi.now() - s.started) / 1000);
  root.style.setProperty("--beat", beat.toFixed(4) + "s");
  root.style.setProperty("--bop", bop.toFixed(4) + "s");
  root.style.setProperty("--beat-phase", (-(elapsed % bop)).toFixed(3) + "s");
  document.body.classList.add("has-beat");
  if (!label) return;
  label.hidden = false;
  label.textContent = Math.round(bpm) + " BPM";
  label.title = b.src === "manual" ? "Tempo set by the DJ or a mod" : "Tempo from Deezer. The DJ or a mod can fix it with !bpm 128";
};

// (Recent's rows: js/recent-list.js)

/**
 * Format whole seconds as MM:SS (minutes keep counting past 59, e.g. 62:08).
 * @param {number} secs
 * @returns {string}
 */
function formatClock(secs) {
  secs = Math.max(0, secs || 0);
  var m = Math.floor(secs / 60), sec = secs % 60;
  return (m < 10 ? "0" : "") + m + ":" + (sec < 10 ? "0" : "") + sec;
}

/**
 * Make a song title / artist / DJ name safe to place inside HTML.
 * strip() matches how #track and #artist display these values (entities
 * decoded, tags dropped); htmlEscape() stops the result being parsed as HTML.
 * @param {*} value
 * @returns {string}
 */
function nowPlayingText(value) {
  if (value === undefined || value === null) return '';
  return firetable.utilities.htmlEscape(firetable.ui.strip(String(value)));
}

// The bot's counts for the song on the decks: this version's plays, and every
// version's together (remixes, live versions, edits; all_versions_playcount,
// sent only when it's more). Missing counts are 0.
function playCounts(ad) {
  return { plays: Number(ad && ad.playcount) || 0, all: Number(ad && ad.all_versions_playcount) || 0 };
}
// Anything to say: the song has been played before, in this version or another
// (the first play of a remix still has the original's plays behind it)
function hasPlayCount(ad) {
  var c = playCounts(ad);
  return c.plays > 0 || c.all > 0;
}
// "12 plays", "12 plays · 31 all versions", or "first play · 31 all versions"
function playCountLabel(ad) {
  var c = playCounts(ad);
  var label = c.plays > 0 ? firetable.utilities.pluralize(c.plays, "play") : "first play";
  if (c.all > c.plays) label += " · " + c.all.toLocaleString("en-US") + " all versions";
  return label;
}
function playedSentence(ad) {
  var c = playCounts(ad);
  var text = c.plays > 0 ? "This song has been played " + firetable.utilities.pluralize(c.plays, "time") : "First play of this version";
  if (c.all > c.plays) text += " (" + c.all.toLocaleString("en-US") + " counting every version)";
  return nowPlayingText(text) + ".";
}

// ─── Room Event Binding ──────────────────────────────────────────────────────

/**
 * Set up all room-state ftapi event handlers.
 * Called once from firetable.ui.init().
 */
/**
 * Show or hide the stage string lights: manual switch OR seasonal (December).
 */
firetable.ui.applyLights = function () {
  firetable.lights = firetable.lightsManual || firetable.utilities.seasonalLights(new Date());
  document.body.classList.toggle("lights-on", !!firetable.lights);
};

/** Set an element's text by id, when it's there. */
function roomText(id, text) {
  var el = document.getElementById(id);
  if (el) el.textContent = text;
}

/** The now-playing line in chat for this song (the latest one): its words, as HTML. */
function setNowPlayingLine(cid, html) {
  var lines = document.getElementsByClassName("npmsg" + cid);
  var line = lines.length ? lines[lines.length - 1] : null;
  if (line) line.querySelectorAll(".npmsg").forEach(function (el) { el.innerHTML = html; });
}

firetable.ui.setupRoomEvents = function () {
  var NOW_PLAYING_TEXT_FADE_MS = 180;
  var NOW_PLAYING_ALBUM_FLIP_MS = 560;

  // (The decks, the waitlist and the fire behind the DJ: js/stage-deck.js)

  function toCssBackgroundImage(url) {
    if (!url) return 'none';
    // Resolve against the page: a relative path inside a CSS variable would
    // otherwise resolve against css/ (e.g. the default "img/idlogo.png").
    try { url = new URL(String(url), document.baseURI).href; } catch (e) { /* keep as-is */ }
    return 'url("' + String(url).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '")';
  }

  function setNowPlayingAlbumArt(imageUrl, animate) {
    var artEl = document.getElementById('albumArt');
    if (!artEl) return;
    artEl.classList.remove('skel');

    var currentUrl = artEl.dataset.albumArtCurrent || '';
    var nextUrl = imageUrl || '';
    var cssImage = toCssBackgroundImage(nextUrl);

    clearTimeout(firetable.albumArtFlipTimer);

    if (!animate || !artEl.dataset.albumArtReady) {
      artEl.style.setProperty('--album-art-front', cssImage);
      artEl.style.setProperty('--album-art-back', cssImage);
      artEl.classList.remove('is-flipping');
      artEl.dataset.albumArtReady = 'true';
      artEl.dataset.albumArtCurrent = nextUrl;
      return;
    }

    if (currentUrl === nextUrl) return;

    artEl.style.setProperty('--album-art-back', cssImage);
    artEl.classList.add('is-flipping');
    firetable.albumArtFlipTimer = setTimeout(function () {
      artEl.classList.add('is-flip-resetting');
      artEl.style.setProperty('--album-art-front', cssImage);
      artEl.style.setProperty('--album-art-back', cssImage);
      artEl.classList.remove('is-flipping');
      void artEl.offsetWidth;
      artEl.classList.remove('is-flip-resetting');
      artEl.dataset.albumArtCurrent = nextUrl;
    }, NOW_PLAYING_ALBUM_FLIP_MS);
  }

  function animateNowPlayingChange(updateFn) {
    var nowPlaying = document.getElementById('nowplaying');
    clearTimeout(firetable.nowPlayingTextTimer);

    // the first song shows at once; after that each change fades
    if (!nowPlaying || !firetable.nowPlayingAnimated) {
      updateFn();
      firetable.nowPlayingAnimated = true;
      return;
    }

    nowPlaying.classList.add('is-transitioning');
    firetable.nowPlayingTextTimer = setTimeout(function () {
      updateFn();
      requestAnimationFrame(function () {
        nowPlaying.classList.remove('is-transitioning');
      });
    }, NOW_PLAYING_TEXT_FADE_MS);
  }

  // (Fresh, the first plays here of new uploads, is Discover's page: js/discover-fresh.js)

  // ── Recent: the room's plays (js/recent-list.js) ──
  firetable.recent.init();

  // body.is-current-dj while your own song plays: shows the stage's skip
  // button to DJs who aren't mods (mods skip from Mod tools)
  firetable.ui.markCurrentDj = function () {
    var song = firetable.song;
    document.body.classList.toggle("is-current-dj", !!(ftapi.uid && song && song.cid != 0 && song.djid === ftapi.uid));
  };

  // ── Mod Check (show edit buttons for mods) ──
  ftapi.events.on('modCheck', function (data) {
    document.body.classList.toggle("is-mod", !!data);
    if (data) firetable.ui.loadModTools(); // only mods download them (js/lazy.js)
  });
  ftapi.events.on('loggedOut', function () { document.body.classList.remove("is-mod", "is-current-dj"); });
  ftapi.events.on('loggedIn', function () { firetable.ui.markCurrentDj(); });

  // (The mods' tools: flagging, the stage's mod menu, the decks: js/mod-tools.js, loaded at modCheck)

  // ── Theme (#87) ──
  // A pill in the header (in Live on a computer, the left column's first section: js/theme-slot.js); tapping it opens #themePopover.
  var themePill = document.getElementById('themePill');
  var themePillText = document.getElementById('themePillText');
  var themePop = document.getElementById('themePopover');
  var themePopText = document.getElementById('themePopText');
  var lastTheme;
  var themeHint = function (text) { var h = document.getElementById("themePopHint"); if (h) h.textContent = text; };

  themePill.setAttribute('aria-expanded', 'false');
  themePop.addEventListener('toggle', function (e) {
    var open = e.newState === 'open';
    themePill.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) return;
    // suggesting needs an account
    document.getElementById('themeSuggest').hidden = !ftapi.uid;
    themePop.style.visibility = 'hidden';
    firetable.ui.positionPopover(themePill, themePop, document.getElementById('themeArrow'), 'bottom');
  });

  // Start a !suggest in chat, keeping anything already typed there
  document.getElementById('themeSuggest').addEventListener('click', function () {
    themePop.hidePopover();
    var chat = document.getElementById('actualChat'), box = document.getElementById('newchat');
    if (!(chat && (chat.offsetWidth || chat.offsetHeight || chat.getClientRects().length))) firetable.nav.setMobileTab('mmchat');
    if (!box) return;
    var draft = box.value.trim();
    if (!/^!suggest\b/i.test(draft)) {
      box.value = ('!suggest ' + draft).trim() + ' ';
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    // chat may still be fading in on smaller screens
    setTimeout(function () {
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }, firetable.nav._fadeMs * 2 + 50);
  });

  ftapi.events.on("newTheme", function (data) {
    data = data || null;
    var changed = lastTheme !== undefined && data !== lastTheme;
    lastTheme = data;

    var pillText = themePillText, popText = themePopText;
    themePill.classList.toggle("no-theme", !data);
    popText.classList.toggle("no-theme", !data);

    if (!data) {
      pillText.textContent = "none yet";
      popText.textContent = "No theme right now.";
      themeHint("Suggest one and the room votes on it in chat.");
    } else {
      var plain = firetable.ui.strip(data);
      var dress = function (html) { // emoji + `code`, on already-escaped text
        html = firetable.utilities.emojiShortnamestoUnicode(html);
        return html.replace(/`(.*?)`/g, function (x, code) { return "<code>" + code + "</code>"; });
      };
      // the pill is a button, so no links inside it; the popover gets them
      pillText.innerHTML = dress(firetable.utilities.htmlEscape(plain));
      popText.innerHTML = dress(firetable.ui.textToLinks(plain, true));
      // links in the popover should be reachable by keyboard
      popText.querySelectorAll("a").forEach(function (a) { a.removeAttribute("tabindex"); });
      themeHint("Want something else? Suggest a new theme and the room votes on it in chat.");
      twemoji.parse(pillText);
      twemoji.parse(popText);
    }

    if (changed) {
      themePill.classList.remove("is-new");
      void themePill.offsetWidth; // restart the glow
      themePill.classList.add("is-new");
    }
  });
  themePill.addEventListener("animationend", function () { themePill.classList.remove("is-new"); });

  // "first Apr 14, 2013 by matt"; the DJ only when known (plays from before the
  // room logged its DJs, e.g. Last.fm's, have none)
  function playLine(word, date, dj) {
    return word + " " + firetable.utilities.shortDate(date) + (dj ? " by " + dj : "");
  }

  // ── Tag Update (metadata correction while song is playing) ──
  ftapi.events.on("tagUpdate", function (data) {
    firetable.debug && console.log("TAG UPDATE", data);
    firetable.tagUpdate = data;
    if (!firetable.song) return;
    if (firetable.song.cid !== data.cid || !data.adamData.track_name) return;

    roomText("track", firetable.ui.strip(data.adamData.track_name));
    roomText("artist", firetable.ui.strip(data.adamData.artist));
    firetable.song.title = firetable.ui.strip(data.adamData.track_name);
    firetable.song.artist = firetable.ui.strip(data.adamData.artist);

    var nicename = firetable.song.djname;
    var showPlaycount = hasPlayCount(data.adamData);

    roomText("lastPlay", data.adamData.last_play ? playLine("last", data.adamData.last_play, data.adamData.last_play_dj) : "");
    roomText("firstPlay", data.adamData.first_play ? playLine("first", data.adamData.first_play, data.adamData.first_play_dj) : "");

    var doTheScrollThing = firetable.utilities.isChatPrettyMuchAtBottom();
    roomText("playCount", showPlaycount ? playCountLabel(data.adamData) : "");
    // the song's original release (js/np-release.js, loaded with the first one there is)
    var rel = data.adamData.release || null;
    if (rel || firetable.npRelease) ftLazy.own("np-release-js", "js/np-release.js").then(function () {
      if (firetable.npRelease && firetable.song && firetable.song.cid === data.cid) firetable.npRelease.render(rel);
    }, function () { /* the line waits for the next song */ });
    setNowPlayingLine(data.cid, 'DJ <strong>' + nowPlayingText(nicename) + '</strong> started playing <strong>' + nowPlayingText(data.adamData.track_name) + '</strong> by <strong>' +
      nowPlayingText(data.adamData.artist) + '</strong>' + (showPlaycount ? '<br/>' + playedSentence(data.adamData) : ''));
    if (doTheScrollThing) firetable.utilities.scrollToBottom();
  });

  // ── The bar's facts about the room's song: its year, its plays (js/bar-facts.js, with the first song) ──
  ["newSong", "tagUpdate"].forEach(function (ev) {
    ftapi.events.on(ev, function () { ftLazy.own("bar-facts-js", "js/bar-facts.js").then(function () { firetable.barFacts.render(); }, function () { /* tried again with the next song */ }); });
  });

  // ── Song tempo: the DJ bops (and dance mode dances) on the beat (#143) ──
  ftapi.events.on('songBpm', function (data) {
    firetable.songBpm = data;
    firetable.ui.applyBeat();
  });

  // ── New Song ──
  ftapi.events.on('newSong', function (data) {
    firetable.ui.markSaved();
    firetable.fireCount = 0;
    firetable.fireReactors = {};
    if (firetable.actions.updateFireReactionDisplay) setTimeout(firetable.actions.updateFireReactionDisplay, 0); // Fire's count back to none
    if (typeof window.firetableSetFyreIntensity === 'function') {
      window.firetableSetFyreIntensity(0);
    }
    ["playCount", "lastPlay", "firstPlay"].forEach(function (id) { roomText(id, ""); });
    if (firetable.npRelease) firetable.npRelease.render(null);
    window.dispatchEvent(new Event('resize'));
    firetable.fire.mark(false);

    // Fade the progress bar out, then reset it
    var prg = document.getElementById("prgbar");
    if (prg) prg.style.opacity = "0";
    if (firetable.moveBar != null) {
      clearInterval(firetable.moveBar);
      firetable.moveBar = null;
    }
    setTimeout(function () {
      // ftconfigs.accentColor isn't in config.js.example; fall back to the
      // room's current colour (same one the progress gradient uses).
      var emptyColor = ftconfigs.accentColor || firetable.color;
      if (!prg) return;
      prg.style.background = "color-mix(in srgb, " + emptyColor + " 50%, black)";
      prg.style.opacity = "1";
    }, 450);

    // Nobody playing (no song, or the bot's own "Nothing Is Playing", cid 0): the card says so (js/stage-state.js)
    if (!data || !data.cid || data.cid == 0) return firetable.ui.renderNoSong(data, setNowPlayingAlbumArt, animateNowPlayingChange);

    // Check if tagUpdate has pre-corrected metadata for this track
    var showPlaycount = false;
    if (firetable.tagUpdate && data.cid === firetable.tagUpdate.cid && firetable.tagUpdate.adamData.track_name) {
      data.title = firetable.tagUpdate.adamData.track_name;
      data.artist = firetable.tagUpdate.adamData.artist;
      if (firetable.tagUpdate.adamData.last_play) {
        roomText("lastPlay", playLine("last", firetable.tagUpdate.adamData.last_play, firetable.tagUpdate.adamData.last_play_dj));
      }
      if (firetable.tagUpdate.adamData.first_play) {
        roomText("firstPlay", playLine("first", firetable.tagUpdate.adamData.first_play, firetable.tagUpdate.adamData.first_play_dj));
      }
      if (hasPlayCount(firetable.tagUpdate.adamData)) {
        showPlaycount = true;
        roomText("playCount", playCountLabel(firetable.tagUpdate.adamData));
      }
    }

    if (data.image === "img/idlogo.png" && ftconfigs.defaultAlbumArtUrl.length) {
      data.image = ftconfigs.defaultAlbumArtUrl;
    }
    var displayImage = data.type === MEDIA_SOUNDCLOUD
      ? data.image.replace('-large', '-t500x500')
      : data.image;
    var nextTitle = firetable.ui.strip(data.title);
    var nextArtist = firetable.ui.strip(data.artist);

    animateNowPlayingChange(function () {
      // Re-read from firetable.song at callback time so any tagUpdate correction
      // that arrived during the 180ms animation delay isn't overwritten.
      // Falls back to nextTitle/nextArtist on the synchronous first-paint path
      // where firetable.song hasn't been set to the new song yet.
      var displayTitle  = (firetable.song && firetable.song.cid === data.cid) ? firetable.song.title  : nextTitle;
      var displayArtist = (firetable.song && firetable.song.cid === data.cid) ? firetable.song.artist : nextArtist;
      document.getElementById('track').classList.remove('skel');
      document.getElementById('artist').classList.remove('skel');
      roomText("track", displayTitle);
      roomText("artist", displayArtist);
      var songLink = document.getElementById("songlink");
      // SoundCloud's page (or its player page when the bot had none), as YouTube's watch page
      var songHref = data.url || (data.cid && data.cid != 0 ? firetable.utilities.trackPageUrl(data) : "");
      if (songLink && songHref) songLink.setAttribute("href", songHref);
      else if (songLink) songLink.removeAttribute("href");
      setNowPlayingAlbumArt(displayImage, true);
    });

    // Calculate elapsed time
    var timeSince = ftapi.now() - data.started;
    if (timeSince <= 0) timeSince = 0;
    var secSince = Math.floor(timeSince / 1000);
    firetable.song = data;
    firetable.ui.markCurrentDj();
    firetable.media.songChanged();
    firetable.ui.applyBeat();
    firetable.debug && console.log("NEW TRACK", data);

    // ── Platform-specific UI + playback ──
    if (data.type === MEDIA_YOUTUBE) {
      var scHide = document.getElementById("scScreen");
      if (scHide) scHide.style.display = "none";

      if (firetable.ytLoaded && !firetable.preview) {
        if (firetable.scLoaded) firetable.scwidget.pause();
        var thevol = firetable.utilities.getEffectiveVolume(true);
        player.setVolume(thevol);
        if (firetable.scwidget) firetable.scwidget.setVolume(thevol);
        if (!firetable.disableMediaPlayback && !firetable.radioOn) player.loadVideoById(data.cid, secSince, "large"); // the radio plays it instead (js/radio.js)
      }

    } else if (data.type === MEDIA_SOUNDCLOUD) {
      var scShow = document.getElementById("scScreen");
      if (scShow) scShow.style.display = "";

      var biggerImg = data.image.replace('-large', '-t500x500');
      firetable.scImg = biggerImg;
      setNowPlayingAlbumArt(biggerImg, false);
      try { setup(biggerImg); } catch (e) {
        firetable.debug && console.log('big image error:', e);
      }

      if (!firetable.preview) {
        if (firetable.ytLoaded) player.stopVideo();
        firetable.scSeek = timeSince;
        if (!firetable.disableMediaPlayback && !firetable.radioOn) { // the radio plays it instead (js/radio.js)
          firetable.media.scLoad(data.cid, {
            auto_play: true,
            single_active: false,
            callback: function () {
              var vol = firetable.utilities.getEffectiveVolume(true);
              // (YouTube may not have loaded, e.g. blocked by an extension)
              if (firetable.ytLoaded) player.setVolume(vol);
              firetable.scwidget.setVolume(vol);
              // Explicitly play — auto_play can be suppressed in background tabs
              firetable.scwidget.play();
            }
          });
          firetable.media.watchSoundCloud();
        }
      }
    }

    // ── Now-playing chat message ──
    if (data.cid !== 0) {
      var nicename = data.djid;
      if (ftapi.users[data.djid] && ftapi.users[data.djid].username) {
        nicename = ftapi.users[data.djid].username;
      }

      if (firetable.nonpmsg) {
        firetable.nonpmsg = false;
      } else {
        var doTheScrollThing = firetable.utilities.isChatPrettyMuchAtBottom();
        var npmsgTime = firetable.utilities.format_time(Date.now());
        var npmsgHTML;
        if (showPlaycount) {
          npmsgHTML = '<div class="newChat nowplayn npmsg' + nowPlayingText(data.cid) + '"><span class="material-symbols-outlined" aria-hidden="true">music_note_2</span><div class="npmsg">DJ <strong>' + nowPlayingText(nicename) + '</strong> started playing <strong>' + nowPlayingText(data.title) + '</strong> by <strong>' + nowPlayingText(data.artist) + '</strong><br/>' + playedSentence(firetable.tagUpdate.adamData) + '</div><span class="chatTime npmsg-time">' + npmsgTime + '</span><span class="npmsg-fires"></span>';
        } else {
          npmsgHTML = '<div class="newChat nowplayn npmsg' + nowPlayingText(data.cid) + '"><span class="material-symbols-outlined" aria-hidden="true">music_note_2</span><div class="npmsg">DJ <strong>' + nowPlayingText(nicename) + '</strong> started playing <strong>' + nowPlayingText(data.title) + '</strong> by <strong>' + nowPlayingText(data.artist) + '</strong></div><span class="chatTime npmsg-time">' + npmsgTime + '</span><span class="npmsg-fires"></span>';
        }
        var chats = document.getElementById("chats");
        if (chats) chats.insertAdjacentHTML("beforeend", npmsgHTML);
        firetable.utilities.chatAdded(doTheScrollThing);
        firetable.lastChatPerson = false;
        firetable.lastChatId = false;
      }
    }

    firetable.actions.replayPendingFireReactions();

    // ── Time left, time elapsed and progress bar (one timer, server clock) ──
    var tick = function (withBar) {
      var song = firetable.song;
      if (!song) return;
      var elapsed = Math.max(0, (ftapi.now() - song.started) / 1000);
      roomText("timrUp", formatClock(Math.floor(elapsed)));
      // time left: marked with a minus so it never reads as a second elapsed clock
      roomText("timr", "\u2212" + formatClock(Math.max(0, Math.ceil((song.duration || 0) - elapsed))));
      if (!withBar) return;
      var pcnt = (elapsed / song.duration) * 100;
      var bar = document.getElementById("prgbar");
      if (bar) bar.style.background = "linear-gradient(90deg, " + firetable.color + " " + pcnt + "%, color-mix(in srgb, " + firetable.color + " 50%, black) " + pcnt + "%)";
    };
    tick(false); // the bar fades in on its own (above), so just the clocks now
    firetable.moveBar = setInterval(function () { tick(true); }, PROGRESS_BAR_INTERVAL);
  });

  // ── Screen State ──
  ftapi.events.on("screenStateChanged", function (data) {
    firetable.debug && console.log('thescreen:', data);
    firetable.screenSyncPos = data;
    if (firetable.screenControl === "sync" && !firetable.media.forcedScreen) {
      firetable.ui.applyScreenSetting();
    }
    firetable.ui.updateScreenBtn(firetable.screenControl);
  });

  // ── Dance Mode ──
  ftapi.events.on("danceStateChanged", function (data) {
    firetable.debug && console.log('dance check:', data);
    if (data) {
      var danceTempoSec = 1.15;
      var danceMoves = ['dance-move-1', 'dance-move-2', 'dance-move-3'];
      document.querySelectorAll('.ft-avatar:not(.skel), .avtr').forEach(function (el) {
        el.classList.toggle('dance-start-right', Math.random() >= 0.5);
        el.classList.remove('dance-move-1', 'dance-move-2', 'dance-move-3');
        el.classList.add(danceMoves[Math.floor(Math.random() * danceMoves.length)]);
        el.style.setProperty('--dance-delay', (-Math.random() * danceTempoSec).toFixed(3) + 's');
      });
      var deckOn = document.getElementById("deck");
      if (deckOn) deckOn.classList.add("dance");
      document.body.classList.add("dance-mode");
    } else {
      var deckOff = document.getElementById("deck");
      if (deckOff) deckOff.classList.remove("dance");
      document.body.classList.remove("dance-mode");
      document.querySelectorAll('.ft-avatar, .avtr').forEach(function (el) {
        el.style.removeProperty('--dance-delay');
        el.classList.remove('dance-move-1', 'dance-move-2', 'dance-move-3');
      });
      document.querySelectorAll('.dance-start-right').forEach(function (el) {
        el.classList.remove('dance-start-right');
      });
    }
    if (firetable.actions && typeof firetable.actions.syncDanceCtaButtons === 'function') {
      firetable.actions.syncDanceCtaButtons();
    }
  });

  // ── Festive Lights ──
  // On when the manual Firebase switch is on, or automatically in December.
  ftapi.events.on("lightsChanged", function (data) {
    firetable.debug && console.log('lights check:', data);
    firetable.lightsManual = !!data;
    firetable.ui.applyLights();
  });
  firetable.ui.applyLights();
  // Re-check hourly so an open tab switches on Dec 1 and off Jan 1.
  setInterval(firetable.ui.applyLights, 60 * 60 * 1000);

  // ── The decks and the waitlist (js/stage-deck.js) ──
  firetable.deck.init();

  // ── Ban List ──
  ftapi.events.on("banListChanged", function (data) {
    var list = document.getElementById("activeSuspensions");
    if (!list) return;
    list.replaceChildren();
    for (var key in data) {
      if (data[key]) {
        ftapi.lookup.userByName(key, function (person) {
          list.insertAdjacentHTML("beforeend",
            '<div class="importResult"><div class="imtxt">' + firetable.utilities.htmlEscape(person.username) + '</div>' +
            '<button type="button" data-userid="' + firetable.utilities.htmlEscape(person.userid) + '" class="material-symbols-filled row-icon unbanButton" title="Unsuspend" aria-label="Unsuspend ' + firetable.utilities.htmlEscape(person.username) + '">&#xE5C9;</button></div>'
          );
        });
      }
    }
  });

  var suspensions = document.getElementById("activeSuspensions");
  if (suspensions) suspensions.addEventListener("click", function (e) {
    var btn = e.target.closest(".unbanButton");
    if (btn) firetable.actions.unban(btn.getAttribute("data-userid"));
  });

  // ── Colors Changed (Accent Color) ──
  ftapi.events.on("colorsChanged", function (data) {
    firetable.debug && console.log("COLOR CHANGE!", data);

    data = data || {}; // no colors saved yet → fall back to the default orange
    firetable.color = data.color;
    firetable.countcolor = data.txt;
    if (!data.color || data.color === "#fff" || data.color === "#7f7f7f") {
      firetable.color = firetable.orange;
      firetable.countcolor = "#fff";
    }
    // Apply deferred djActive switch — highlight changes as color transition starts
    if (firetable._djActiveTimer !== undefined) {
      clearTimeout(firetable._djActiveTimer);
      firetable._djActiveTimer = undefined;
      firetable.displayedPlaydex = firetable.playdex;
      firetable.deck.render(firetable.tableData, firetable.displayedPlaydex);
    }
    // The song's colours for the stage (the rules are in css/room-colors.css)
    var root = document.documentElement;
    root.style.setProperty("--room-color", firetable.color);
    root.style.setProperty("--room-on-color", firetable.countcolor);
    root.classList.add("room-colors");

  });
};

// The stage's states (the decks' note, the song card with nothing playing): js/stage-state.js

/**
 * The stage's avatars, sharp at the size they're drawn: each one is asked for
 * at its drawn height × the screen's pixel density (sharpAvatarSize), after the
 * deck is drawn and whenever the stage changes size. Only ever a bigger
 * picture, so a resize back down doesn't load anything.
 */
firetable.ui.sharpenStage = function () {
  var els = document.querySelectorAll("[data-stage-uid]");
  for (var i = 0; i < els.length; i++) {
    var el = els[i];
    var r = el.getBoundingClientRect();
    var drawn = Math.min(r.width || r.height, r.height || r.width); // the picture is square, drawn to fit
    if (!drawn) continue;
    var size = firetable.utilities.sharpAvatarSize(drawn);
    var px = parseInt(size, 10);
    if (px <= Number(el.getAttribute("data-stage-px") || 0)) continue;
    el.setAttribute("data-stage-px", String(px));
    el.style.backgroundImage = "url(" + JSON.stringify(firetable.utilities.avatarURL(el.getAttribute("data-stage-uid"), el.getAttribute("data-stage-name"), size)) + ")";
  }
};
(function () {
  if (typeof ResizeObserver === "undefined") return;
  var queued = false;
  var watch = function () {
    var stage = document.getElementById("djStage");
    if (!stage) return;
    new ResizeObserver(function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; firetable.ui.sharpenStage(); });
    }).observe(stage);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch);
  else watch();
})();

// ─── Who is DJing where ───────────────────────────────────────────────────────

/**
 * Where someone is DJing: on the decks, on the waitlist (with their place in
 * line out of how many), or neither. The user card and the mod menu ask.
 * @param {string} userid
 * @returns {{where: (string|null), entry: (Object|null), pos?: number, count?: number}}
 */
firetable.ui.djStatus = function (userid) {
  var k;
  for (k in firetable.tableData || {}) {
    if (firetable.tableData.hasOwnProperty(k) && firetable.tableData[k] && firetable.tableData[k].id === userid) {
      return { where: "deck", entry: firetable.tableData[k] };
    }
  }
  var pos = 0, found = null;
  for (k in firetable.waitlistData || {}) {
    if (!firetable.waitlistData.hasOwnProperty(k) || !firetable.waitlistData[k]) continue;
    pos++;
    if (!found && firetable.waitlistData[k].id === userid) found = { where: "waitlist", entry: firetable.waitlistData[k], pos: pos };
  }
  if (found) { found.count = pos; return found; }
  return { where: null, entry: null };
};
