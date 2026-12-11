/**
 * discover-full.js — the full-screen player.
 *
 * Made to be left on: a TV, a projector, a second monitor. The bar opens it
 * (its cover, its full-screen button, or F), in Discover and Live alike; it
 * grows out of the bar and shrinks back into it, and plays what the bar
 * plays. Its background is the song's colour (the room's, as the stage has
 * it; a Discover song's, read from its cover), changing with every song.
 * The stage's own screen button moves in: screen off shows the song's own
 * artwork, screen on lowers the video behind the same view, like the stage
 * (the room's own player, moved into place by CSS: an iframe that's moved
 * in the page reloads). Beside the song: up next in Discover, the decks and
 * what just played in the room, and for members a tab with the room's own
 * chat. Everyone has what their role allows: the stage's Fire, Grab, Link,
 * Skip and Mod tools move in from the bar, members can hop on or step down,
 * and visitors get Save to the crate and Join. The theme, the :id: mark and
 * the clock stay on screen; the controls rest when nobody's touching
 * anything, and the screen is kept awake while it's open.
 *
 * discover.js loads it once the page has settled, or the first time it opens
 * (js/lazy.js), and makes the one there is with firetable.discoverFull(deps),
 * which puts its markup in the page, hidden; deps are its state (P, D, lists,
 * tones, shuffle) and its helpers, handed over as they are: liveTrack,
 * peopleHere, artOf, placeStage, announce, closeMenu, barKind, toRoomNote,
 * discoverActive, djShown, robotLink, nameLink, blocked, artistLinks,
 * fillDetails, linkOf, paint, renderVolume, tick, stageColor, toneOf,
 * ensureData, startTicking, lingerData, renderBar, renderSide, redraw,
 * fullView, RELOAD_SONG.
 * It returns {render, renderTools, open, close, isOpen, track, setView}.
 */
firetable.discoverFull = (function () {
  "use strict";
  // discover.js's state and helpers (there's one full player a page)
  var esc, ms, P, D, lists, tones, shuffle, liveTrack, peopleHere, artOf, placeStage, announce, closeMenu, barKind, toRoomNote, discoverActive, djShown, robotLink, nameLink, blocked, artistLinks, fillDetails, linkOf, paint, renderVolume, tick, stageColor, toneOf, ensureData, startTicking, lingerData, renderBar, renderSide, redraw, fullView, RELOAD_SONG;

  function fullEl() { return document.getElementById("pv-full"); }

  /** The song's original release under its artist, as on the stage (js/np-release.js, loaded on first use). */
  function releaseLine(t) {
    var el = document.getElementById("pv-frelease");
    if (!el) return;
    if (!t) { el.hidden = true; delete el.dataset.release; return; }
    ftLazy.own("np-release-js", "js/np-release.js").then(function () {
      var now = fullTrack();
      if (now && String(now.cid) === String(t.cid)) firetable.npRelease.forSong(el, t.type, t.cid, t.a);
    }, function () { /* no line: the rest of the player is unchanged */ });
  }
  /** What the full player shows: what the bar shows, what you hear. */
  function fullKind() { return barKind(); }
  var F = { open: false, closing: null, idle: null, from: null, shown: null, art: null, bgLayer: 0, lock: null };

  function fullTrack() {
    var k = fullKind();
    return k === "discover" || k === "pick" ? P.track : liveTrack();
  }
  function canVideo(t) { return !!t && Number(t.type || 1) === MEDIA_YOUTUBE && !firetable.disableMediaPlayback; }

  /**
   * The song's own artwork, as the stage's now playing shows it: the image the
   * room (or the library) has for the song, SoundCloud's at 500px. Never a
   * video frame blown up.
   */
  function songArt(t) {
    var art = artOf(t);
    return /-large\.(jpg|png)/.test(art) ? art.replace(/-large\.(jpg|png)/, "-t500x500.$1") : art;
  }

  /**
   * A YouTube song's sharpest still, for the big cover: the 320px thumbnail
   * goes soft blown up on a TV. YouTube keeps several sizes, not all of them
   * for every video, and a missing one comes back as a 120px grey stand-in,
   * so try them largest first and keep the first real one. maxres is the 16:9
   * frame; sd and hq are 4:3 with the frame letterboxed inside (box: true, the
   * cover zooms past the bars). Resolves null when none beats the thumbnail.
   */
  var hiArts = {};
  function hiArt(t) {
    var art = artOf(t);
    if (!t || Number(t.type || 1) !== MEDIA_YOUTUBE || !t.cid || (t.img && !/ytimg\.com\/vi(_webp)?\//i.test(art))) return Promise.resolve(null);
    var id = String(t.cid);
    if (hiArts[id]) return hiArts[id];
    var base = "https://i.ytimg.com/vi/" + encodeURIComponent(id) + "/";
    var sizes = [{ f: "maxresdefault.jpg", box: false }, { f: "sddefault.jpg", box: true }, { f: "hqdefault.jpg", box: true }];
    hiArts[id] = new Promise(function (resolve) {
      var i = 0;
      (function next() {
        if (i >= sizes.length) return resolve(null);
        var size = sizes[i++];
        var img = new Image();
        img.onload = function () { if (img.naturalWidth > 120) resolve({ url: base + size.f, box: size.box }); else next(); };
        img.onerror = next;
        img.src = base + size.f;
      })();
    });
    return hiArts[id];
  }

  function fullHtml() {
    var name = esc((document.getElementById("roomlogo") || {}).title || "Indie Discotheque");
    var iconBtn = function (id, icon, label, extra) {
      return '<button type="button" id="' + id + '" class="butt graybutt iconbutt pvf-iconbtn" title="' + label + '" aria-label="' + label + '"' + (extra || "") + ">" + ms(icon) + "</button>";
    };
    return '<header class="pvf-top">' +
      '<div class="pvf-brand"><span class="pvf-logo" role="img" aria-label="' + name + '"></span>' +
      '<span class="pvf-roomtext"><b>' + name + '</b><span id="pv-ftheme"></span></span></div>' +
      '<div class="pvf-tools">' +
      // the stage's own screen and reload (placeStage moves them in): screen on, off or synced; a
      // Discover song's own reload where the room's is; then the stage's cast button
      '<span class="pb-host" id="pv-fscreen"></span><span class="pb-host" id="pv-fdtools"></span><span class="pb-host" id="pv-fcast"></span>' +
      iconBtn("pv-ffs", "fullscreen", "Fill the screen", " hidden") +
      iconBtn("pv-fclose", "close_fullscreen", "Close the player (Esc)") +
      "</div></header>" +
      '<div class="pvf-body">' +
      '<section class="pvf-now" aria-labelledby="pv-ftitle">' +
      '<div class="pvf-visual"><div class="pvf-art" id="pv-fart"><span class="pvf-cover"></span></div>' +
      "</div>" +
      '<div class="pvf-text"><div class="pvf-src" id="pv-fsrc"></div>' +
      '<h2 class="pvf-title" id="pv-ftitle"></h2><p class="pvf-artist" id="pv-fartist"></p>' +
      '<p class="np-release pvf-release" id="pv-frelease" hidden></p>' +
      '<div class="d-tags pvf-tags" id="pv-ftags"></div><div class="d-hist pvf-hist" id="pv-fhist"></div>' +
      '<div class="pvf-next" id="pv-fnext"></div></div>' +
      "</section>" +
      "</div>" +
      '<footer class="pvf-bar">' +
      '<div class="pvf-time"><span id="pv-fat" class="pb-at"></span><span class="pb-track pvf-track"><span class="d-bar"><i id="pv-fbar"></i></span>' +
      '<input type="range" id="pv-fseek" min="0" max="1" step="1" value="0" aria-label="Seek" /></span><span id="pv-flen" class="pb-len"></span></div>' +
      '<div class="pvf-ctrls">' +
      '<div class="pvf-keep"><span class="pb-host" id="pv-fstage"></span><span class="pb-host" id="pv-fkeep"></span></div>' +
      '<div class="pvf-transport" id="pv-ftransport"></div>' +
      '<div class="pvf-right"><span class="pb-host" id="pv-facts"></span>' +
      '<div class="pb-vol"><button type="button" class="butt graybutt iconbutt d-mute" aria-label="Mute">' + ms("volume_up") + "</button>" +
      '<input type="range" id="pv-fvol" min="0" max="100" step="5" value="50" aria-label="Volume" /></div></div>' +
      // phones: the rest of the controls wait behind this
      '<button type="button" class="butt graybutt iconbutt pvf-morebtn" title="More controls" aria-label="More controls" aria-expanded="false">' + ms("more_horiz") + "</button>" +
      "</div></footer>";
  }
  function buildFull() {
    if (fullEl()) return;
    var el = document.createElement("div");
    el.id = "pv-full";
    el.className = "pvf";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Full-screen player");
    el.hidden = true;
    el.innerHTML = fullHtml();
    // the song's colour and cover, behind everything: under the stage's screen, so
    // lowering the screen for Video covers it as it covers the stage's backdrop
    var bg = document.createElement("div");
    bg.id = "pv-fullbg";
    bg.setAttribute("aria-hidden", "true");
    bg.hidden = true;
    bg.innerHTML = '<i class="pvf-bgart"></i><i class="pvf-bgart"></i>';
    document.body.appendChild(bg);
    document.body.appendChild(el);
    window.addEventListener("resize", firetable.utilities.oncePerFrame(placeScreen));
    ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"].forEach(function (ev) { el.addEventListener(ev, wake, { passive: true }); });
    var fs = document.getElementById("pv-ffs");
    if (fs && document.documentElement.requestFullscreen && document.fullscreenEnabled) fs.hidden = false;
    document.addEventListener("fullscreenchange", renderFsButton);
    document.addEventListener("visibilitychange", function () { if (F.open && document.visibilityState === "visible") keepScreenOn(true); });
  }

  /** The room's theme, as the header shows it. */
  function themeText() {
    var pill = document.getElementById("themePill");
    var text = document.getElementById("themePillText");
    return pill && text && !pill.classList.contains("no-theme") ? text.textContent.trim() : "";
  }

  /**
   * Under the song, quietly (the player is for listening): what's next in the
   * list, Play it in the room's Undo once it's used, and the other source one
   * tap away (the room's song with Listen live, or a paused pick with Back to it).
   */
  function fullNext(kind) {
    var s = liveTrack();
    var line = function (cls, label, t, act, attrs) {
      return '<button type="button" class="pvf-line ' + cls + '"' + (attrs || "") + ' title="' + esc(act + ": " + t.t) + '">' +
        '<span class="pvf-linelabel">' + label + '</span><span class="pvf-linetext"><b>' + esc(t.t) + "</b>" + (t.a ? "<span>" + esc(t.a) + "</span>" : "") + "</span>" +
        '<span class="pvf-linedo">' + act + "</span></button>";
    };
    var out = "";
    if (kind === "discover" || kind === "pick") {
      var t = P.track;
      var list = lists[P.list];
      var next = list && list.tracks[shuffle.after(P.i)];
      if (next) out += line("pvf-playnext", "Next", next, "Play now");
      if (t && P.inRoom && String(P.inRoom.cid) === String(t.cid)) out += '<p class="pvf-line pvf-note" id="pv-toRoomNote">' + toRoomNote(t, firetable.saved.where(t.type, t.cid)) + "</p>";
      if (s) out += line("d-listen", '<i class="d-dot" aria-hidden="true"></i>The room', s, "Listen live");
    } else if (P.track && !(s && String(s.cid) === String(P.track.cid))) {
      out += line("d-mypick", ms("explore") + "Your pick", P.track, "Back to it");
    }
    return out;
  }


  function renderFsButton() {
    var b = document.getElementById("pv-ffs");
    if (!b) return;
    var on = document.fullscreenElement === document.documentElement;
    b.innerHTML = ms(on ? "fullscreen_exit" : "fullscreen");
    b.setAttribute("aria-label", on ? "Leave full screen" : "Fill the screen");
    b.setAttribute("title", on ? "Leave full screen" : "Fill the screen");
  }
  function renderFullTools() {
    var el = fullEl();
    if (!el) return;
    var theme = themeText();
    var th = document.getElementById("pv-ftheme");
    if (th) th.innerHTML = theme ? ms("palette") + "<span>" + esc(theme) + "</span>" : esc(peopleHere() ? firetable.utilities.pluralize(peopleHere(), "person", "people") + " here" : "");
  }

  /** A song's own buttons: keep (Save, Play it in the room; a visitor's Join to fire) and the rest (Open, ⋮, Playlists). */
  function fullControls(t, disc, room) {
    var keep = "", acts = "";
    var saved = t ? firetable.saved.where(t.type, t.cid) : "";
    var url = t ? linkOf(t) : "";
    var openOn = t && Number(t.type || 1) === MEDIA_YOUTUBE ? "YouTube" : "SoundCloud";
    if (disc) {
      keep = '<button type="button" class="butt graybutt iconbutt d-savebtn' + (saved ? " is-saved" : "") + '" title="' + esc(saved ? "Saved in " + saved + ". Save again" : D.signedIn ? "Save to a playlist" : "Save to your crate") + '" aria-label="' + esc(saved ? "Saved in " + saved : "Save") + '">' + ms(saved ? SAVED_ICON : SAVE_ICON) + "</button>";
      var done = P.inRoom && String(P.inRoom.cid) === String(t.cid);
      var label = !D.signedIn ? "Join to play it in the room" : done ? "First in your DJ playlist" : "Play it in the room";
      keep += '<button type="button" class="butt graybutt iconbutt d-toroom' + (done ? " is-done" : "") + '" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + ms(done ? "check" : "queue_play_next") + "</button>";
      acts = (url ? '<a class="butt graybutt iconbutt" target="_blank" rel="noopener" href="' + esc(url) + '" title="Open on ' + openOn + '" aria-label="Open on ' + openOn + '">' + ms("open_in_new") + "</a>" : "") +
        '<button type="button" class="butt graybutt iconbutt d-more" title="More" aria-label="More about this song" aria-haspopup="menu">' + ms("more_vert") + "</button>";
    } else if (room && !D.signedIn) {
      keep = '<button type="button" class="butt graybutt iconbutt pb-joinfire" title="Join to fire this song" aria-label="Join to fire this song">' + ms("mode_heat") + "</button>" +
        '<button type="button" class="butt graybutt iconbutt pb-savelive' + (saved ? " is-saved" : "") + '" title="' + esc(saved ? "In your crate" : "Save to your crate") + '" aria-label="' + esc(saved ? "In your crate" : "Save to your crate") + '">' + ms(saved ? SAVED_ICON : SAVE_ICON) + "</button>";
    }
    if (D.mode === "discover") acts += '<button type="button" class="butt graybutt iconbutt pvf-list" title="' + (D.signedIn ? "Playlists" : "Your crate") + '" aria-label="' + (D.signedIn ? "Playlists" : "Your crate") + '">' + ms("queue_music") + "</button>";
    return { keep: keep, acts: acts };
  }

  /** The transport, as the bar's: the same in Discover and Live, since it plays what you hear. */
  function fullTransport(kind, disc) {
    var mainIcon, mainLabel;
    if (disc) { mainIcon = P.paused || kind === "pick" ? "play_arrow" : "pause"; mainLabel = mainIcon === "pause" ? "Pause" : "Play"; }
    else if (kind === "live") { mainIcon = "stop"; mainLabel = "Stop listening to the room"; }
    else if (kind === "onair") { mainIcon = "play_arrow"; mainLabel = "Listen live"; }
    else { mainIcon = "play_arrow"; mainLabel = "Play"; }
    return (disc ? '<button type="button" class="butt graybutt iconbutt d-prev" title="Previous (Shift + ←)" aria-label="Previous"' + (shuffle.before(P.i) < 0 && P.at <= 3 ? " disabled" : "") + ">" + ms("skip_previous", true) + "</button>" : "") +
      '<button type="button" class="butt iconbutt pvf-main d-big" title="' + mainLabel + ' (Space)" aria-label="' + mainLabel + '"' + (kind === "quiet" ? " disabled" : "") + ">" + ms(mainIcon, true) + "</button>" +
      (disc ? '<button type="button" class="butt graybutt iconbutt d-next" title="Next (Shift + →)" aria-label="Next"' + (shuffle.after(P.i) < 0 ? " disabled" : "") + ">" + ms("skip_next", true) + "</button>" + shuffle.button("pb-small") : "");
  }

  /**
   * Draw the full player for what's playing now. Everything but the song's
   * details (looked up once per song, or again when asked) comes from what's
   * already on hand, so this is cheap to call on any change.
   */
  function renderFull(details) {
    var el = fullEl();
    if (!el || !F.open) return;
    placeStage();
    var kind = fullKind();
    var t = fullTrack();
    var room = kind === "live" || kind === "onair";
    var disc = kind === "discover" || kind === "pick";
    var s = liveTrack();
    var key = t ? t.type + "_" + t.cid + (room ? "_room" : "") : kind;
    // the stage's screen down: the video behind (a Discover song's own, or the room's screen)
    var video = fullView() === "video" && (room ? !!t : canVideo(t));
    var vol = firetable.utilities.getEffectiveVolume();
    var sounding = disc ? discoverActive() && !P.paused : kind === "live" && vol > 0;
    ["discover", "pick", "live", "onair", "quiet"].forEach(function (k) { el.classList.toggle("is-" + k, k === kind); });
    el.classList.toggle("is-room", room);
    el.classList.toggle("is-member", !!D.signedIn);
    el.classList.toggle("is-video", video);
    el.classList.toggle("is-sounding", sounding);
    el.classList.toggle("is-paused", disc && P.paused);
    document.body.classList.toggle("pv-full-video", video);
    applyFullTone(t, room);
    placeScreen();

    // where it's from
    var n = peopleHere();
    var src;
    if (disc) src = '<span class="pb-kind">' + ms("explore") + "Discover</span><span>" + esc((lists[P.list] && lists[P.list].label) || "Discover") + "</span>";
    else if (kind === "live") {
      var dj = s && s.dj ? djShown(s.djid, s.dj) : null;
      src = '<span class="pb-kind pb-livekind"><i class="d-dot" aria-hidden="true"></i>Live</span>' + (dj ? robotLink(dj) : "") +
        "<span>" + (dj ? nameLink(dj) + " on the decks" : esc(s && s.dj ? s.dj + " on the decks" : "The room")) + esc(n ? " · " + n + " here" : "") + "</span>";
    } else if (kind === "onair") {
      src = '<span class="pb-kind pb-livekind is-off"><i class="d-dot" aria-hidden="true"></i>On air</span><span>' +
        esc(blocked() ? "Your browser held the room's sound back. Press play" : "Not listening · press play to listen live") + "</span>";
    } else src = '<span class="pb-kind is-off">' + ms("music_off") + "Nothing playing</span><span>" + esc(n ? n + " here · " : "") + "The room is quiet</span>";
    redraw(document.getElementById("pv-fsrc"), src);

    // the song
    var titleEl = document.getElementById("pv-ftitle");
    var artistEl = document.getElementById("pv-fartist");
    var title = t ? '<span class="d-sheetlink" role="button" tabindex="0" data-src="' + (room ? "live" : "discover") + '" title="About this song">' + esc(t.t) + "</span>"
      : esc(D.mode === "discover" ? "Pick any song to play it here" : "The room is quiet");
    redraw(titleEl, title);
    redraw(artistEl, t ? artistLinks(t.a) : esc(D.mode === "discover" ? "New, Charts, Genres: everything the room has played" : "When someone hops on the decks, their song shows here."));
    if (key !== F.shown || details) {
      F.shown = key;
      document.getElementById("pv-ftags").innerHTML = "";
      document.getElementById("pv-fhist").innerHTML = t ? "<p>" + ms("hourglass_empty") + "Looking it up…</p>" : "";
      if (t) fillDetails(t, room);
      releaseLine(t);
      setFullArt(t);
    }

    // controls
    var c = fullControls(t, disc, room);
    var acts = c.acts;
    var factsEl = document.getElementById("pv-facts");
    if (disc) { factsEl.setAttribute("data-list", P.list || ""); factsEl.setAttribute("data-i", String(P.i)); } else factsEl.removeAttribute("data-list");
    redraw(document.getElementById("pv-fkeep"), c.keep);
    redraw(factsEl, acts);

    redraw(document.getElementById("pv-ftransport"), fullTransport(kind, disc));
    // reload is at the top with the screen and cast, not beside play: the room's is the stage's own (placeStage)
    redraw(document.getElementById("pv-fdtools"), disc ? RELOAD_SONG : "");
    var seekEl = document.getElementById("pv-fseek");
    seekEl.disabled = !disc;
    seekEl.setAttribute("aria-label", disc ? "Seek" : "The room's song so far (it plays live)");
    if (kind === "quiet") paint(0, 0);

    // under the song: what's next, and the other source
    redraw(document.getElementById("pv-fnext"), fullNext(kind));
    renderFullTools();
    renderVolume();
    firetable.ui.markSaved();
    tick();
  }

  /** The song's own artwork, big (it turns over to the next song's, as the stage's does), and the backdrop behind everything. */
  function setFullArt(t) {
    var el = fullEl();
    var art = el.querySelector(".pvf-art");
    var cover = el.querySelector(".pvf-cover");
    var layers = document.querySelectorAll("#pv-fullbg .pvf-bgart");
    if (!t) {
      cover.style.backgroundImage = "";
      cover.classList.remove("is-box");
      F.art = null;
      layers.forEach(function (l) { l.classList.remove("on"); });
      return;
    }
    var src = songArt(t);
    if (F.art === src) return;
    var first = !F.art;
    F.art = src;
    var url = "url(" + JSON.stringify(src) + ")";
    // the cover: the sharpest still once it's in, the thumbnail until then
    var best = null;
    var swapped = false;
    var paint = function () {
      cover.style.backgroundImage = best ? "url(" + JSON.stringify(best.url) + ")" : url;
      cover.classList.toggle("is-box", !!(best && best.box));
    };
    var swap = function () { swapped = true; paint(); };
    hiArt(t).then(function (hi) {
      if (!hi || F.art !== src) return;
      best = hi;
      if (swapped) paint(); // else the flip's swap paints it
    });
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (first || reduce || !art.animate || !art.offsetParent) swap();
    else {
      art.animate([{ transform: "perspective(900px) rotateY(0)" }, { transform: "perspective(900px) rotateY(90deg)" }], { duration: 260, easing: "ease-in" })
        .finished.then(function () {
          swap();
          art.animate([{ transform: "perspective(900px) rotateY(-90deg)" }, { transform: "perspective(900px) rotateY(0)" }], { duration: 340, easing: "cubic-bezier(.2,.8,.2,1)" });
        }, swap);
    }
    F.bgLayer = 1 - F.bgLayer;
    layers[F.bgLayer].style.backgroundImage = url;
    layers[F.bgLayer].classList.add("on");
    layers[1 - F.bgLayer].classList.remove("on");
  }
  /**
   * The song's colour: the background, the progress and the labels.
   * The room's song has the colour the bot gives it (the stage's, firetable.color);
   * a Discover song the one read from its cover, as the bar takes it.
   */
  function applyFullTone(t, room) {
    var el = fullEl();
    var bg = document.getElementById("pv-fullbg");
    var set = function (tone) {
      [el, bg].forEach(function (x) {
        if (!x) return;
        if (tone) x.style.setProperty("--pb-art", tone); else x.style.removeProperty("--pb-art");
      });
    };
    var roomColor = room ? stageColor() : null;
    var k = !t ? "" : t.type + "_" + t.cid + (roomColor ? "|" + roomColor : "");
    if (el.getAttribute("data-tone-for") === k) return;
    el.setAttribute("data-tone-for", k);
    if (!t) return set(null);
    if (roomColor) return set(roomColor);
    var key = t.type + "_" + t.cid;
    var done = function (tone) { if (el.getAttribute("data-tone-for") === k) set(tone); };
    if (key in tones) done(tones[key]); else toneOf(t).then(done);
  }
  /**
   * On a phone the video goes where the cover is (the screen is as wide as
   * the phone), not in the middle of the page under the words.
   */
  function placeScreen() {
    if (!F.open) return;
    var art = document.querySelector("#pv-full .pvf-art");
    var r = art && art.getBoundingClientRect();
    if (r && r.width) document.documentElement.style.setProperty("--pvf-art-top", Math.round(r.top) + "px");
  }


  /** V: the screen on or off, as the stage's screen button sets it (and for the stage too). */
  function setFullView(view) {
    var val = view === "video" ? "on" : "off";
    try { localStorage[STORAGE.screenControl] = val; } catch (e) { /* private window */ }
    firetable.screenControl = val;
    firetable.ui.applyScreenSetting();
    firetable.ui.updateScreenBtn(val);
    renderFull();
    announce(val === "on" ? "Screen on: the video" : "Screen off: the artwork");
  }

  /** The rectangle the player grows out of, and shrinks back into. */
  function originRect(from) {
    var bar = document.getElementById("dMini");
    if (bar && bar.offsetParent) return bar.getBoundingClientRect();
    var stage = document.getElementById("djStage");
    if (from && from.id === "fullscreenBtn" && stage && stage.offsetParent) return stage.getBoundingClientRect();
    if (from && from.isConnected && from.getBoundingClientRect) {
      var r = from.getBoundingClientRect();
      if (r.width) return r;
    }
    return null;
  }
  function animateFull(opening, r) {
    var el = fullEl();
    if (!el.animate) return Promise.resolve();
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var W = window.innerWidth, H = window.innerHeight;
    var px = function (v) { return Math.round(Math.max(0, v)) + "px"; };
    var from = r ? "inset(" + px(r.top) + " " + px(W - r.right) + " " + px(H - r.bottom) + " " + px(r.left) + " round 12px)" : "inset(100% 0px 0px 0px round 12px)";
    var full = "inset(0px 0px 0px 0px round 0px)";
    var frames = reduce ? [{ opacity: 0 }, { opacity: 1 }] : [{ clipPath: from, opacity: 0.5 }, { clipPath: full, opacity: 1 }];
    if (!opening) frames.reverse();
    var timing = { duration: reduce ? 160 : opening ? 480 : 320, easing: opening ? "cubic-bezier(.2,.8,.2,1)" : "cubic-bezier(.4,0,.7,.2)" };
    var a = el.animate(frames, timing);
    var bg = document.getElementById("pv-fullbg");
    if (bg && bg.animate) bg.animate(frames, timing);
    if (opening && !reduce) {
      // the bar's cover flies up into the big one
      var small = document.querySelector("#pv-art .pb-cover");
      var big = el.querySelector(".pvf-art");
      if (small && small.offsetParent && big && big.offsetParent) {
        var s = small.getBoundingClientRect(), b = big.getBoundingClientRect();
        if (b.width && b.height) {
          big.animate([{ transformOrigin: "0 0", transform: "translate(" + (s.left - b.left) + "px," + (s.top - b.top) + "px) scale(" + (s.width / b.width) + "," + (s.height / b.height) + ")" },
            { transformOrigin: "0 0", transform: "none" }], { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" });
        }
      }
      el.querySelectorAll(".pvf-top, .pvf-text, .pvf-bar").forEach(function (part, i) {
        part.animate([{ opacity: 0, transform: "translateY(" + (i === 0 ? -12 : 16) + "px)" }, { opacity: 1, transform: "none" }],
          { duration: 420, delay: 120 + i * 50, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
      });
    }
    return a.finished.catch(function () {});
  }

  function openFull(from) {
    var el = fullEl();
    if (!el || F.open) return;
    F.open = true;
    F.closing = null;
    F.from = from || document.activeElement;
    ensureData();
    closeMenu();
    document.body.classList.remove("d-sheet-open");
    el.hidden = false;
    el.classList.remove("is-idle", "show-more");
    document.getElementById("pv-fullbg").hidden = false;
    document.body.classList.remove("pv-full-closing");
    document.body.classList.add("pv-full-on");
    // the page and the bar wait underneath: the player is the page now
    ["mainGrid", "dMini"].forEach(function (id) { var x = document.getElementById(id); if (x) x.inert = true; });
    renderFull(true);
    startTicking();
    renderFsButton();
    animateFull(true, originRect(F.from));
    var close = document.getElementById("pv-fclose");
    if (close) close.focus({ preventScroll: true });
    wake();
    keepScreenOn(true);
    announce("Full-screen player open. Escape closes it.");
  }

  function closeFull() {
    if (!F.open) return;
    var el = fullEl();
    closeMenu();
    if (document.fullscreenElement === document.documentElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
    F.open = false;
    clearTimeout(F.idle);
    keepScreenOn(false);
    lingerData();
    ["mainGrid", "dMini"].forEach(function (id) { var x = document.getElementById(id); if (x) x.inert = false; });
    placeStage();
    renderBar();
    if (D.mode === "discover") renderSide();
    var to = originRect(F.from);
    document.body.classList.add("pv-full-closing"); // the video fades as the player shrinks
    var closing = F.closing = animateFull(false, to).then(function () {
      if (F.open || F.closing !== closing) return; // opened again meanwhile
      el.hidden = true;
      document.getElementById("pv-fullbg").hidden = true;
      document.body.classList.remove("pv-full-on", "pv-full-video", "pv-full-closing");
      window.dispatchEvent(new Event("resize")); // the stage measures itself again
    });
    var back = F.from && F.from.isConnected && F.from.offsetParent ? F.from : document.getElementById("fullscreenBtn");
    if (back && back.focus) back.focus({ preventScroll: true });
  }

  /** The controls rest when nobody's touching anything; the song and the room stay. */
  function wake() {
    var el = fullEl();
    if (!el || !F.open) return;
    el.classList.remove("is-idle");
    clearTimeout(F.idle);
    F.idle = setTimeout(function () {
      if (!F.open) return;
      var a = document.activeElement;
      var busy = document.querySelector("dialog[open], #dMenu:not([hidden])") || firetable.stealPicker.isOpen() || (a && el.contains(a) && a.matches("input[type=range]"));
      try { busy = busy || document.querySelector(".ft-popover:popover-open"); } catch (e) { /* no popovers */ }
      if (busy) return wake();
      el.classList.add("is-idle");
      el.classList.remove("show-more");
      var more = el.querySelector(".pvf-morebtn");
      if (more) more.setAttribute("aria-expanded", "false");
    }, 3500);
  }

  /** Keep a TV's screen on while the player is open (where the browser can). */
  function keepScreenOn(on) {
    if (!on) {
      if (F.lock) F.lock.release().catch(function () {});
      F.lock = null;
      return;
    }
    if (F.lock || !navigator.wakeLock || document.visibilityState !== "visible") return;
    navigator.wakeLock.request("screen").then(function (lock) {
      if (!F.open) return lock.release();
      F.lock = lock;
      lock.addEventListener("release", function () { if (F.lock === lock) F.lock = null; });
    }).catch(function () { /* not allowed here; the screen may sleep */ });
  }

  return function (d) {
    esc = d.esc;
    ms = d.ms;
    P = d.P;
    D = d.D;
    lists = d.lists;
    tones = d.tones;
    shuffle = d.shuffle;
    liveTrack = d.liveTrack;
    peopleHere = d.peopleHere;
    artOf = d.artOf;
    placeStage = d.placeStage;
    announce = d.announce;
    closeMenu = d.closeMenu;
    barKind = d.barKind;
    toRoomNote = d.toRoomNote;
    discoverActive = d.discoverActive;
    djShown = d.djShown;
    robotLink = d.robotLink;
    nameLink = d.nameLink;
    blocked = d.blocked;
    artistLinks = d.artistLinks;
    fillDetails = d.fillDetails;
    linkOf = d.linkOf;
    paint = d.paint;
    renderVolume = d.renderVolume;
    tick = d.tick;
    stageColor = d.stageColor;
    toneOf = d.toneOf;
    ensureData = d.ensureData;
    startTicking = d.startTicking;
    lingerData = d.lingerData;
    renderBar = d.renderBar;
    renderSide = d.renderSide;
    redraw = d.redraw;
    fullView = d.fullView;
    RELOAD_SONG = d.RELOAD_SONG;
    buildFull();
    return {
      render: renderFull,
      renderTools: renderFullTools,
      open: openFull,
      close: closeFull,
      isOpen: function () { return F.open; },
      track: fullTrack,
      setView: setFullView
    };
  };
})();
