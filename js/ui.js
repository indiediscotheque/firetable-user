/**
 * ui.js — Miscellaneous UI bindings, modals, and the LinkGrabber.
 *
 * This module contains:
 * - firetable.ui.hidePlayerControls / showPlayerControls
 * - firetable.ui.LinkGrabber (drag-and-drop link detection)
 * - firetable.ui.toast / formMessage (in-app feedback instead of alert())
 * - Saved songs, the stage's Grab, and grab stats (#47)
 * - firetable.ui.setupMiscEvents(): Live's tabs, keys, Skip, dialogs, volume
 *   (Grab and the add-to-playlist picker are js/steal-picker.js.)
 * - firetable.ui.init(): orchestrator that calls all setup*Events functions
 *
 * Elsewhere: the sign-in forms (auth-forms.js), Settings (settings.js),
 * which part of Live shows (nav-state.js), the tooltips (tooltips.js) and a
 * person's card (user-tip.js).
 *
 * Depends on: constants.js, state.js, helpers.js, player.js
 */

// ─── Player Controls Visibility ──────────────────────────────────────────────

// ─── The decks: one place for each bot command ───────────────────────────────
// The bot owns table/ and waitlist/ (the rules refuse direct writes), so every
// deck change is a bot command. The user card, the name plates' open spots
// and the mod menu on the playing song (1.7) all call these.

/** Hop on the decks, or into line when they're full. */
firetable.actions.hopOn = function () { return ftapi.actions.sendBotCommand("!addme"); };
/**
 * Take the bus (step down after the next play), or cancel it.
 * @param {boolean} on
 * @param {string} [otherName] - a mod sending someone else home
 */
firetable.actions.toggleBus = function (on, otherName) {
  return ftapi.actions.sendBotCommand((on ? "!removeafter" : "!dontremoveme") + (otherName ? " " + otherName : ""));
};
/** Step down from the decks, or leave the waitlist. */
firetable.actions.stepDown = function () { return ftapi.actions.sendBotCommand("!removeme"); };
/** Mods: take someone off the decks or the waitlist (the bot checks rank). */
firetable.actions.removeDj = function (name) { return ftapi.actions.sendBotCommand("!remove " + name); };
/** Mods: put someone on the decks, or in line when they're full. */
firetable.actions.addDj = function (name) { return ftapi.actions.sendBotCommand("!add " + name); };

// ─── Floating UI Popover Positioning ─────────────────────────────────────────
firetable.ui.positionPopover = function (anchorEl, floatingEl, arrowEl, preferredPlacement) {
  var ARROW_SIZE = 8; // px — must match .ft-arrow width/height in CSS

  // Callers hide the popover until it's placed; if placing fails, show it
  // where it is rather than leave an invisible popover over the page.
  var reveal = function () { floatingEl.style.visibility = 'visible'; };

  // Reset to known origin before computePosition measures the element
  floatingEl.style.top  = '0';
  floatingEl.style.left = '0';

  try {
    // When a preferred placement is given, use flip() to respect it but fall
    // back to the opposite side if there's no space.
    // Otherwise use autoPlacement() to always pick the side with most space.
    var options = {
      strategy: 'fixed',
      middleware: [
        FloatingUIDOM.offset(ARROW_SIZE),
        preferredPlacement
          ? FloatingUIDOM.flip()
          : FloatingUIDOM.autoPlacement({ padding: 8 }),
        FloatingUIDOM.shift({ padding: 8, crossAxis: true }), // crossAxis: a tall menu stays on screen
        arrowEl ? FloatingUIDOM.arrow({ element: arrowEl, padding: 8 }) : null
      ]
    };
    if (preferredPlacement) {
      options.placement = preferredPlacement;
    }
    return FloatingUIDOM.computePosition(anchorEl, floatingEl, options).then(place).catch(reveal);
  } catch (e) {
    reveal();
    return Promise.resolve();
  }

  function place(pos) {
    floatingEl.style.left = pos.x + 'px';
    floatingEl.style.top  = pos.y + 'px';

    if (arrowEl && pos.middlewareData.arrow) {
      var ax = pos.middlewareData.arrow.x;
      var ay = pos.middlewareData.arrow.y;
      // staticSide is the edge the arrow pokes out of — opposite the placement side
      var staticSide = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[pos.placement.split('-')[0]];
      Object.assign(arrowEl.style, {
        left:   ax != null ? ax + 'px' : '',
        top:    ay != null ? ay + 'px' : '',
        right:  '',
        bottom: '',
        [staticSide]: -(ARROW_SIZE / 2) + 'px'
      });
    }

    reveal();
  }
};

/**
 * Open the tag editor (#tagEditorPopover) with a tag filled in.
 *
 * Mouse screens: a popover next to the button that opened it. Touch screens
 * and phones: a sheet along the top of the visible area, so the on-screen
 * keyboard can't cover it, kept in place while the keyboard opens or the page
 * scrolls. The field is focused straight away (not after positioning) so iOS
 * opens the keyboard.
 *
 * @param {Element} anchorEl          - Button that opened it
 * @param {string}  tag               - "Artist - Song Title" to edit
 * @param {string}  [placement]       - Preferred side for the popover
 */
firetable.ui.openTagEditor = (function () {
  var SHEET_GAP = 8; // px from the edges of the visible area
  var sheetQuery = window.matchMedia("(max-width: 639px), (pointer: coarse)");
  var vv = window.visualViewport;
  var el = null;

  function placeSheet() {
    if (!el || !el.classList.contains("ft-sheet") || !el.matches(":popover-open")) return;
    var top = vv ? vv.offsetTop : 0;
    var height = vv ? vv.height : window.innerHeight;
    el.style.top = (top + SHEET_GAP) + "px";
    el.style.maxHeight = Math.max(120, height - SHEET_GAP * 2) + "px";
  }
  if (vv) {
    vv.addEventListener("resize", placeSheet);
    vv.addEventListener("scroll", placeSheet);
  }
  window.addEventListener("resize", placeSheet);

  function focusField(input) {
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    var end = input.value.length;
    try { input.setSelectionRange(end, end); } catch (e) { /* not a text field */ }
  }

  return function (anchorEl, tag, placement) {
    el = document.getElementById("tagEditorPopover");
    var input = el.querySelector(".tagMachine");
    if (el.matches(":popover-open")) el.hidePopover();
    input.value = tag || "";
    input.removeAttribute("aria-invalid");
    var sheet = sheetQuery.matches;
    el.classList.toggle("ft-sheet", sheet);
    el.style.maxHeight = "";
    if (sheet) {
      el.style.left = "";
      el.style.visibility = "visible";
      el.showPopover();
      placeSheet();
      focusField(input);
      return;
    }
    el.style.visibility = "hidden";
    el.showPopover();
    firetable.ui.positionPopover(anchorEl, el, document.getElementById("tagEditorArrow"), placement).then(function () {
      focusField(input);
    });
  };
})();

/**
 * Hide player/preview controls (when media playback is disabled).
 */
firetable.ui.hidePlayerControls = function () {
  document.body.classList.add("media-off"); // hides the preview buttons (looks.css)
};

/**
 * Show player/preview controls (re-enables media playback UI).
 */
firetable.ui.showPlayerControls = function () {
  document.body.classList.remove("media-off");
};

// ─── Feedback: toast + inline form messages ──────────────────────────────────

/**
 * Show a short app-styled notice at the bottom of the screen.
 * Replaces browser alert() pop-ups. Uses a manual popover so it also shows
 * above open dialogs.
 * @param {string} msg
 * @param {"error"|"success"|"notice"} [type]
 * @param {Object} [opts]
 * @param {number} [opts.duration] - ms on screen (default 3.5 s, errors 5 s)
 * @param {{label:string, fn:Function}} [opts.action] - a button in the toast
 * @param {Function} [opts.onHide] - called once it has gone
 */
firetable.ui.toast = function (msg, type, opts) {
  var el = document.getElementById('ft-toast');
  if (!el || !msg) return;
  opts = opts || {};
  clearTimeout(firetable.ui._toastTimer);
  clearTimeout(firetable.ui._toastHideTimer);
  // Which toast this is: a background tab runs the fade-in frame only once
  // it's seen again, by which time this toast may have had its time or been
  // replaced. It mustn't show up late then (or, without popovers, stay up).
  var seq = firetable.ui._toastSeq = (firetable.ui._toastSeq || 0) + 1;
  // A toast that replaces one still showing hands on its "gone" callback, so
  // queued notices carry on once this one has gone too.
  var prevHide = firetable.ui._toastOnHide;
  firetable.ui._toastOnHide = (prevHide || opts.onHide) ? function () {
    if (opts.onHide) opts.onHide();
    if (prevHide) prevHide();
  } : null;
  el.textContent = msg;
  el.classList.remove('is-error', 'is-success', 'is-notice', 'show', 'has-action');
  if (type) el.classList.add('is-' + type);
  // one action (opts.action) or several (opts.actions), each a button after the message
  var acts = opts.actions || (opts.action ? [opts.action] : []);
  acts.forEach(function (act) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ft-toast-action';
    btn.textContent = act.label;
    btn.addEventListener('click', function () {
      act.fn();
      if (seq !== firetable.ui._toastSeq) return; // the action put up a toast of its own
      clearTimeout(firetable.ui._toastTimer);
      firetable.ui._toastTimer = null;
      el.classList.remove('show');
      firetable.ui._toastHideTimer = setTimeout(hideToast, 220);
    });
    el.appendChild(btn);
  });
  if (acts.length) el.classList.add('has-action');
  try {
    if (el.showPopover && !el.matches(':popover-open')) el.showPopover();
  } catch (e) { /* popover unsupported: plain fixed element */ }
  requestAnimationFrame(function () {
    if (seq === firetable.ui._toastSeq && firetable.ui._toastTimer) el.classList.add('show');
  });
  function hideToast() {
    try {
      if (el.hidePopover && el.matches(':popover-open')) el.hidePopover();
    } catch (e) { /* ignore */ }
    var done = firetable.ui._toastOnHide;
    firetable.ui._toastOnHide = null;
    if (done) done();
  }
  firetable.ui._toastTimer = setTimeout(function () {
    firetable.ui._toastTimer = null;
    el.classList.remove('show');
    firetable.ui._toastHideTimer = setTimeout(hideToast, 220);
  }, opts.duration || (type === 'error' ? 5000 : 3500));
};

/**
 * Show (or clear) the inline message inside a form.
 * Falls back to a toast when the form has no message slot.
 * @param {string} formSel - Form selector
 * @param {string} msg - Message text; empty clears it
 * @param {"error"|"success"} [type="error"]
 */
firetable.ui.formMessage = function (formSel, msg, type) {
  var forms = typeof formSel === 'string' ? document.querySelectorAll(formSel) : [formSel];
  var slots = [];
  Array.prototype.forEach.call(forms, function (f) { if (f) slots = slots.concat(Array.prototype.slice.call(f.querySelectorAll('.formMessage'))); });
  if (!slots.length) {
    if (msg) firetable.ui.toast(msg, type || 'error');
    return;
  }
  slots.forEach(function (m) {
    m.textContent = msg || '';
    m.classList.toggle('is-success', type === 'success');
  });
};

// (The add-to-playlist picker, shared by the stage, playlists, Recent, Fresh,
// search and Discover, is js/steal-picker.js.)

// ─── Saved songs (round five: one save icon with two states) ──────────────────
// The + on a song becomes a filled check in a disc, in the room's accent
// (SAVED_ICON, js/constants.js; css/looks.css .is-saved), once it's in your
// playlists, and stays that way: in Recent, Fresh, search results and on the stage. The site never
// downloads all your playlists (only their counts), so "saved" means the list
// you have open in Playlists (usually your DJ playlist) or saved to during
// this visit.

firetable.saved = {
  open: {},     // "type_cid" -> true, the list open in Playlists
  session: {},  // "type_cid" -> list name, saved during this visit
  openName: "",
  key: function (type, cid) { return String(type) + "_" + String(cid); },
  /** The list a song is in, or "" when it isn't saved. */
  where: function (type, cid) {
    var k = firetable.saved.key(type, cid);
    return firetable.saved.session[k] || (firetable.saved.open[k] ? firetable.saved.openName || "your playlist" : "");
  },
  /** Note a save (and redraw the buttons). */
  mark: function (type, cid, listName) {
    firetable.saved.session[firetable.saved.key(type, cid)] = listName || "your playlist";
    firetable.ui.markSaved();
  },
  /** Forget a save that was undone. */
  unmark: function (type, cid) {
    delete firetable.saved.session[firetable.saved.key(type, cid)];
    firetable.ui.markSaved();
  },
  /** The open list changed: rebuild its part of the index. */
  setOpen: function (list, listID) {
    var open = {};
    Object.keys(list || {}).forEach(function (k) {
      var t = list[k];
      if (t && t.cid != null) open[firetable.saved.key(t.type, t.cid)] = true;
    });
    firetable.saved.open = open;
    firetable.saved.openName = firetable.utilities.listName(listID);
    firetable.ui.markSaved();
  }
};

/** A playlist's name by id, as its owner sees it: the built-in list ("0") by the name they gave it, and older names (saved escaped) decoded. Plain text. */
firetable.utilities.listName = function (listID) {
  if (listID == null || String(listID) === "0") return firetable.utilities.defaultListName();
  var pl = firetable.allPlaylists && firetable.allPlaylists[listID];
  return (pl && firetable.utilities.decodeEntities(String(pl.name || ""))) || "your playlist";
};

/** Draw one add button as saved or not. */
function drawSaveButton(btn, where) {
  var icon = btn.querySelector("i, .material-symbols-filled, .material-symbols-outlined") || btn;
  var want = where ? SAVED_ICON : SAVE_ICON; // js/constants.js
  if (icon.textContent.trim() !== want) icon.textContent = want;
  btn.classList.toggle("is-saved", !!where);
  var label = !where ? "Add to playlist" : where === "your crate" ? "Saved in your crate" : "Saved in " + where + ". Add to another playlist"; // a visitor has no playlists
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
}

/** Redraw every add button on songs outside your own playlist. */
firetable.ui.markSaved = firetable.utilities.oncePerFrame(function () {
  document.querySelectorAll("#thehistory .histeal, #searchResults .queuetrack, #dBrowse .histeal").forEach(function (btn) {
    var row = btn.closest(".pvbar");
    if (!row || !row.getAttribute("data-cid")) return;
    drawSaveButton(btn, firetable.saved.where(row.getAttribute("data-type") || 1, row.getAttribute("data-cid")));
  });
  var grab = document.getElementById("grab");
  var s = firetable.song;
  if (grab && s && s.cid && s.cid != 0) drawSaveButton(grab, firetable.saved.where(s.type, s.cid));
});

/**
 * "Saved to Friday set", with Undo, after any save.
 * @param {Object} ref - the list it went into
 * @param {string} key - the track's key there
 * @param {{type, cid}} track
 * @param {string} listName
 */
/** The playlist the stage's Grab went to last (1.6), if it's still one of yours. */
firetable.actions.lastGrabList = function () {
  var id = null;
  try { id = localStorage.getItem("ft-lastGrabList"); } catch (e) { /* storage off: always ask */ }
  if (id == null) return null;
  var picker = document.getElementById("listpicker");
  var exists = String(id) === "0" || (!!picker && Array.prototype.some.call(picker.options, function (o) { return o.value === String(id); }));
  return exists ? String(id) : null;
};
firetable.actions.rememberGrabList = function (id) {
  try { localStorage.setItem("ft-lastGrabList", String(id)); } catch (e) { /* storage off */ }
};

/**
 * Add the room's song to a playlist, at the bottom, crediting its DJ (1.6).
 * The toast offers Undo, and Change: undo it and pick another playlist.
 * @param {string} dest - Playlist id
 * @returns {boolean} false when nothing was added (no song, or a list kept to the other source)
 */
firetable.actions.grabTo = function (dest) {
  var s = firetable.song;
  if (!s || s.cid == 0) return false;
  var src = {
    cid: s.cid, type: s.type,
    title: firetable.utilities.decodeEntities(s.artist + " - " + s.title),
    img: (firetable.imgCache && firetable.imgCache[s.cid]) || '',
    url: s.url || ''
  };
  if (firetable.utilities.formatRefusal(dest, src.type)) return false; // the picker says why
  firetable.actions.recordGrab(s.djid, src.type, src.cid);
  var destRef = ftapi.lookup.listRef(dest);
  var destName = firetable.utilities.listName(dest);
  var key = ftapi.actions.addToList(src.type, src.title, src.cid, dest, null, src.img, firetable.utilities.soundCloudPageUrl(src.url));
  firetable.ui.savedToast(destRef, key, src, destName, {
    label: "Change",
    fn: function () {
      destRef.child(key).remove().then(function () { firetable.saved.unmark(src.type, src.cid); }, function () { /* it stays; the picker still opens */ });
      firetable.actions.openGrabPicker(true);
    }
  });
  return true;
};

firetable.ui.savedToast = function (ref, key, track, listName, more) {
  firetable.saved.mark(track.type, track.cid, listName);
  firetable.ui.toast("Saved to " + listName, "success", {
    actions: [{
      label: "Undo",
      fn: function () {
        if (!ref || !key) return;
        ref.child(key).remove().then(function () {
          firetable.saved.unmark(track.type, track.cid);
          firetable.ui.toast("Removed from " + listName);
        }, function () {
          firetable.ui.toast("Couldn't undo that. The song is still in " + listName + ".", "error");
        });
      }
    }].concat(more ? [more] : [])
  });
};

// ─── Grab stats (#47) ────────────────────────────────────────────────────────
// When someone adds a track to their playlist from the stage or from Recent /
// Fresh, the DJ who played it gets credit. It's private: only that DJ can read
// grabs/<their uid>, nobody sees who grabbed what, and nothing is announced in
// the room. Each listener counts once per track (grabs/<dj>/<track>/<uid>).

/** Database-safe key for a track. */
firetable.utilities.grabKey = function (type, cid) {
  return String(type) + '_' + String(cid).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
};

/**
 * Credit a DJ for a grab. Ignores your own tracks and repeat grabs.
 * @param {string} djid - Who played the track
 * @param {number|string} type - 1 YouTube, 2 SoundCloud
 * @param {string} cid - Track id
 */
firetable.actions.recordGrab = function (djid, type, cid) {
  if (!djid || !cid || !ftapi.uid || djid === ftapi.uid) return;
  var ref = ftapi.db().ref('grabs/' + djid + '/' + firetable.utilities.grabKey(type, cid) + '/' + ftapi.uid);
  ref.set(firebase.database.ServerValue.TIMESTAMP).catch(function () { /* already counted, or rules not deployed */ });
};

// Your counts come from the hostbot's sum (grabCount/<your uid>: n grabs over
// t tracks, and the latest one): one small node, instead of downloading every
// grab you've ever had at every sign-in (the database bills every byte it
// sends). Until the hostbot keeps that sum (or while you have none), the site
// follows grabs/<your uid> itself, as before.
firetable.grabs = { ref: null, sumRef: null, sumFn: null, tracks: {}, sum: null, since: 0, toasted: {} };

/** Toast a grab once (it may be seen by both ways of counting). */
firetable.actions.toastGrab = function (track, at) {
  var g = firetable.grabs;
  var id = track + '|' + at;
  if (g.toasted[id] || !(Number(at) > g.since)) return;
  g.toasted[id] = true;
  var song = firetable.song || {};
  var playing = song.djid === ftapi.uid && firetable.utilities.grabKey(song.type, song.cid) === track;
  firetable.ui.toast(playing ? 'Someone added the track you\'re playing to their playlist 🎶' : 'Someone added one of your tracks to their playlist 🎶', 'success');
};

/** Listen to your own grab stats (count in Profile, a quiet toast for new grabs). */
firetable.actions.watchGrabs = function () {
  firetable.actions.unwatchGrabs();
  if (!ftapi.uid) return;
  var g = firetable.grabs;
  g.since = ftapi.now();
  // the old way: every grab, from grabs/<your uid>
  var follow = function () {
    if (g.ref) return;
    g.ref = ftapi.db().ref('grabs/' + ftapi.uid);
    var onTrack = function (snap) {
      var who = snap.val() || {};
      var before = g.tracks[snap.key] || {};
      g.tracks[snap.key] = who;
      firetable.ui.renderGrabStats();
      // one toast for the change, as before
      var fresh = Object.keys(who).filter(function (uid) { return !before[uid] && Number(who[uid]) > g.since; })[0];
      if (fresh) firetable.actions.toastGrab(snap.key, who[fresh]);
    };
    var onGone = function (snap) { delete g.tracks[snap.key]; firetable.ui.renderGrabStats(); };
    g.ref.on('child_added', onTrack, function () { /* rules not deployed yet */ });
    g.ref.on('child_changed', onTrack);
    g.ref.on('child_removed', onGone);
  };
  var stopFollowing = function () {
    if (g.ref) g.ref.off();
    g.ref = null;
    g.tracks = {};
  };
  g.sumRef = ftapi.db().ref('grabCount/' + ftapi.uid);
  g.sumFn = g.sumRef.on('value', function (snap) {
    var s = snap.val();
    if (s && typeof s.n === 'number') {
      g.sum = s;
      stopFollowing();
      if (s.last) firetable.actions.toastGrab(s.last, s.lastAt);
    } else {
      g.sum = null;
      follow();
    }
    firetable.ui.renderGrabStats();
  }, function () {
    // the hostbot's rules don't have grabCount yet: count them here
    g.sum = null;
    follow();
  });
};

firetable.actions.unwatchGrabs = function () {
  var g = firetable.grabs;
  if (g.ref) g.ref.off();
  if (g.sumRef && g.sumFn) g.sumRef.off('value', g.sumFn);
  g.ref = null;
  g.sumRef = g.sumFn = null;
  g.tracks = {};
  g.sum = null;
  firetable.ui.renderGrabStats();
};

/** Profile tab: "Your tracks were added to playlists N times (M tracks)". */
firetable.ui.renderGrabStats = function () {
  var g = firetable.grabs, tracks = g.tracks, keys = Object.keys(tracks);
  var total = g.sum ? g.sum.n : keys.reduce(function (n, k) { return n + Object.keys(tracks[k] || {}).length; }, 0);
  var trackCount = g.sum ? g.sum.t : keys.length;
  var el = document.getElementById('grabStats');
  if (!el) return;
  if (!total) { el.textContent = 'When listeners add a track you played to their playlists, you\'ll see the count here. Only you can see it.'; return; }
  var strong = document.createElement('strong');
  strong.textContent = total.toLocaleString();
  el.replaceChildren(strong, (total === 1 ? ' grab' : ' grabs') +
    ' across ' + trackCount.toLocaleString() + (trackCount === 1 ? ' track' : ' tracks') + '. Only you can see this.');
};

// ─── LinkGrabber (Drag-and-Drop Track Detection) ─────────────────────────────

/**
 * Handles URL drops onto the playlist panel and forwards supported links
 * (YouTube/SoundCloud/Spotify) to queueFromLink(). Listeners are attached directly
 * to #queuebox so dragover preventDefault fires for the whole panel regardless
 * of which child element the cursor is over.
 */
firetable.ui.LinkGrabber = {
  _el: null,
  _capture: true,
  // External-window drags can report an unreliable drop target/point; armed
  // remembers that the user was recently over queuebox so we still accept drop.
  _armed: false,

  setReady: function (active) {
    var el = firetable.ui.LinkGrabber._el;
    if (!el) return;
    firetable.ui.LinkGrabber._armed = !!active;
    el.classList.toggle("drop-ready", !!active);
  },

  normalizeCandidateUrl: function (link) {
    var out = String(link || "").trim();
    out = out.replace(/^["'<>\s]+|["'<>\s]+$/g, "");
    if (!out) return "";

    if (/^\/\//.test(out)) return "https:" + out;
    if (/^https?:\/\//i.test(out)) return out;
    if (/^(www\.|(?:m\.)?youtube\.com\/|youtu\.be\/|soundcloud\.com\/)/i.test(out)) {
      return "https://" + out;
    }
    return out;
  },

  extractFromRawText: function (raw) {
    var found = [], seen = {};
    (raw || []).forEach(function (text) {
      var matches = String(text || "").match(/(?:https?:\/\/|www\.|(?:m\.)?youtube\.com\/|youtu\.be\/|soundcloud\.com\/|spotify:)[^\s"'<>]+/gi) || [];
      matches.forEach(function (link) {
        link = link.replace(/[),.;\]]+$/g, "").trim();
        link = firetable.ui.LinkGrabber.normalizeCandidateUrl(link);
        if (link && !seen[link]) { seen[link] = true; found.push(link); }
      });
    });
    return found;
  },

  extractLinks: function (dt) {
    if (!dt) return [];
    var raw = [];
    var dataByType = function (type) {
      try {
        return dt.getData(type) || "";
      } catch (err) {
        return "";
      }
    };

    var uriList = dataByType("text/uri-list");
    var plain   = dataByType("text/plain");
    var html    = dataByType("text/html");
    var urlType = dataByType("URL");
    var mozUrl  = dataByType("text/x-moz-url");
    var pubUrl  = dataByType("public.url");

    if (uriList) {
      uriList.split(/\r?\n/).forEach(function (row) {
        row = row.trim();
        if (row && row.charAt(0) !== "#") raw.push(row);
      });
    }
    if (plain)   raw.push(plain);
    if (html)    raw.push(html);
    if (urlType) raw.push(urlType);
    if (mozUrl)  raw.push(mozUrl);
    if (pubUrl)  raw.push(pubUrl);

    // Try all advertised types because browsers differ in drag payload keys.
    if (dt.types && dt.types.length) {
      Array.prototype.forEach.call(dt.types, function (type) {
        if (!type) return;
        var lower = String(type).toLowerCase();
        if (lower.indexOf("url") === -1 && lower.indexOf("text") === -1) return;
        var val = dataByType(type);
        if (val) raw.push(val);
      });
    }

    return firetable.ui.LinkGrabber.extractFromRawText(raw);
  },

  extractLinksFromItems: function (dt, done) {
    // Some browsers expose dropped text only through dataTransfer.items.
    var items = dt && dt.items;
    if (!items || !items.length) return done([]);

    var pending = 0;
    var raw = [];
    var finalize = function () {
      if (pending > 0) return;
      done(firetable.ui.LinkGrabber.extractFromRawText(raw));
    };

    Array.prototype.forEach.call(items, function (item) {
      if (!item || item.kind !== "string" || typeof item.getAsString !== "function") return;
      pending += 1;
      item.getAsString(function (value) {
        if (value) raw.push(value);
        pending -= 1;
        finalize();
      });
    });

    finalize();
  },

  // one drop's links together: each song once, a song before its album or playlist
  queueLinks: function (links) {
    firetable.actions.queueFromLinks(links);
  },

  isEventInQueueBox: function (event) {
    var el = firetable.ui.LinkGrabber._el;
    if (!el || !event) return false;

    // Try path + target + pointer hit-test because engines disagree here
    // during cross-window drag/drop.
    if (typeof event.composedPath === "function") {
      var path = event.composedPath();
      if (path && path.indexOf(el) !== -1) return true;
    }

    var target = event.target;
    if (target && (target === el || el.contains(target))) return true;

    var x = event.clientX;
    var y = event.clientY;
    if (typeof x !== "number" || typeof y !== "number") return false;

    var hit = document.elementFromPoint(x, y);
    if (hit && (hit === el || el.contains(hit))) return true;

    var rect = el.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  },

  processDrop: function (event) {
    var links = firetable.ui.LinkGrabber.extractLinks(event.dataTransfer);
    if (links.length) {
      firetable.ui.LinkGrabber.queueLinks(links);
      return;
    }

    firetable.ui.LinkGrabber.extractLinksFromItems(event.dataTransfer, function (itemLinks) {
      if (itemLinks.length) firetable.ui.LinkGrabber.queueLinks(itemLinks);
      firetable.debug && console.log("DRAG+DROP item links:", itemLinks);
    });
  },

  evt_drag_over: function (event) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    firetable.ui.LinkGrabber.setReady(true);
  },

  evt_drag_enter: function () {
    firetable.ui.LinkGrabber.setReady(true);
  },

  evt_drag_leave: function (event) {
    // only remove highlight when leaving the queuebox itself (not a child)
    var el = firetable.ui.LinkGrabber._el;
    if (!el) return;
    if (event.relatedTarget && el.contains(event.relatedTarget)) return;

    var x = event.clientX;
    var y = event.clientY;
    if (typeof x === "number" && typeof y === "number") {
      var rect = el.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return;
    }

    firetable.ui.LinkGrabber.setReady(false);
  },

  evt_drop: function (event) {
    event.preventDefault();
    event.stopPropagation();
    firetable.ui.LinkGrabber.setReady(false);

    firetable.ui.LinkGrabber.processDrop(event);
  },

  evt_doc_drag_over: function (event) {
    // Keep browser from treating URL drop as navigation (new-tab/open-page).
    event.preventDefault();
    var inQueue = firetable.ui.LinkGrabber.isEventInQueueBox(event);
    if (event.dataTransfer) event.dataTransfer.dropEffect = inQueue ? "copy" : "none";
    firetable.ui.LinkGrabber.setReady(inQueue);
  },

  evt_doc_drop: function (event) {
    // Must be blocked globally for same reason as dragover above.
    event.preventDefault();
    event.stopPropagation();
    var inQueue = firetable.ui.LinkGrabber.isEventInQueueBox(event);

    // Some external drags report unreliable drop coordinates/target.
    // `_armed` preserves intent if cursor was just over queuebox.
    if (!inQueue && !firetable.ui.LinkGrabber._armed) {
      firetable.ui.LinkGrabber.setReady(false);
      return;
    }
    firetable.ui.LinkGrabber.evt_drop(event);
  },

  /** Attach listeners directly on #queuebox */
  start: function () {
    var el = document.getElementById("queuebox");
    if (!el) return;
    firetable.ui.LinkGrabber._el = el;
    el.addEventListener("dragover",  firetable.ui.LinkGrabber.evt_drag_over,  firetable.ui.LinkGrabber._capture);
    el.addEventListener("dragenter", firetable.ui.LinkGrabber.evt_drag_enter, firetable.ui.LinkGrabber._capture);
    el.addEventListener("dragleave", firetable.ui.LinkGrabber.evt_drag_leave, firetable.ui.LinkGrabber._capture);
    el.addEventListener("drop",      firetable.ui.LinkGrabber.evt_drop,       firetable.ui.LinkGrabber._capture);
    document.addEventListener("dragover", firetable.ui.LinkGrabber.evt_doc_drag_over, true);
    document.addEventListener("drop", firetable.ui.LinkGrabber.evt_doc_drop, true);
  },

  stop: function () {
    var el = firetable.ui.LinkGrabber._el;
    if (!el) return;
    el.removeEventListener("dragover",  firetable.ui.LinkGrabber.evt_drag_over,  firetable.ui.LinkGrabber._capture);
    el.removeEventListener("dragenter", firetable.ui.LinkGrabber.evt_drag_enter, firetable.ui.LinkGrabber._capture);
    el.removeEventListener("dragleave", firetable.ui.LinkGrabber.evt_drag_leave, firetable.ui.LinkGrabber._capture);
    el.removeEventListener("drop",      firetable.ui.LinkGrabber.evt_drop,       firetable.ui.LinkGrabber._capture);
    document.removeEventListener("dragover", firetable.ui.LinkGrabber.evt_doc_drag_over, true);
    document.removeEventListener("drop", firetable.ui.LinkGrabber.evt_doc_drop, true);
    firetable.ui.LinkGrabber.setReady(false);
    firetable.ui.LinkGrabber._el = null;
  }
};

// (Settings, light mode and density are js/settings.js; which part of Live
// shows is js/nav-state.js.)

// (The tooltips are js/tooltips.js, and a person's card js/user-tip.js.)

/**
 * Phones: when the on-screen keyboard opens it can cover the field being
 * typed in (#163). Android Chrome resizes the page for it (see the viewport
 * meta tag); iOS doesn't, so whenever the visible area shrinks or scrolls
 * while a field has focus, smoothly scroll the field back into view.
 */
firetable.ui.keepFocusedFieldVisible = function () {
  var vv = window.visualViewport;
  var isField = function (el) {
    return el && (el.tagName === "TEXTAREA" || el.tagName === "SELECT" ||
      (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|range|color|file)$/i.test(el.type)) ||
      el.isContentEditable);
  };
  var timer = null;
  var reveal = function () {
    var el = document.activeElement;
    if (!isField(el)) return;
    if (el.closest(".ft-sheet")) return; // sheets keep themselves in view
    var r = el.getBoundingClientRect();
    var top = vv ? vv.offsetTop : 0;
    var bottom = top + (vv ? vv.height : window.innerHeight);
    if (r.top >= top + 8 && r.bottom <= bottom - 8) return; // already visible
    var smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: smooth ? "smooth" : "auto" });
  };
  // Phones, chatting with the keyboard up: the stage and the bottom tabs step
  // aside so the conversation has the screen (body.kb-chat, css/discover.css).
  // The keyboard is up when the chat box has focus and the visible area is well
  // short of the tallest it has been at this width (a turned phone starts again).
  var tallest = 0, wide = 0;
  var keyboard = function () {
    var h = vv ? vv.height : window.innerHeight;
    if (window.innerWidth !== wide) { wide = window.innerWidth; tallest = 0; }
    if (h > tallest) tallest = h;
    var el = document.activeElement;
    document.body.classList.toggle("kb-chat", !!el && el.id === "newchat" && wide < 640 && h < tallest - 120);
  };
  var soon = function () {
    keyboard();
    clearTimeout(timer);
    timer = setTimeout(reveal, 120); // let the keyboard finish opening
  };
  if (vv) {
    vv.addEventListener("resize", soon);
    vv.addEventListener("scroll", soon);
  }
  window.addEventListener("resize", soon);
  document.addEventListener("focusin", function (e) {
    keyboard();
    if (isField(e.target)) setTimeout(reveal, 350); // after the keyboard animation
  });
  // a moment's grace: focus that comes straight back (the send button) doesn't flash the stage in
  document.addEventListener("focusout", function () { setTimeout(keyboard, 150); });
  keyboard();
};

/**
 * Skip links (#nav-skip): the page's first Tab stops, for the keyboard and
 * screen readers. Between the header and the player bar sit the stage, every
 * chat message (two stops each), the people and every playlist row (seven
 * each), so the chat box, the playlist and the player were a long way in.
 * Each button shows only while what it goes to is on screen.
 */
firetable.ui.setupSkipLinks = function () {
  var nav = document.getElementById("nav-skip");
  if (!nav) return;
  var seen = function (el) {
    if (!el || !el.getClientRects().length || el.closest("[inert]")) return false;
    var r = el.getBoundingClientRect();
    return r.right > 0 && r.bottom > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  var first = function (sel) {
    var all = document.querySelectorAll(sel);
    for (var i = 0; i < all.length; i++) if (seen(all[i])) return all[i];
    return null;
  };
  var targets = {
    // Discover's page (Live starts at the stage, straight after the header)
    page: function () { return document.body.classList.contains("ft-discover") ? first("#dBrowse") : null; },
    chat: function () { return first("#newchat"); },
    playlist: function () { return first("#listpicker"); },
    player: function () { return first("#pv-transport button, #dMini .pb-acts button, #pv-art"); }
  };
  var update = function () {
    nav.querySelectorAll("[data-skip]").forEach(function (b) {
      // never hide the one that has focus: it would drop focus back to the top
      if (b !== document.activeElement) b.hidden = !targets[b.getAttribute("data-skip")]();
    });
  };
  nav.addEventListener("click", function (e) {
    var b = e.target.closest("[data-skip]");
    var to = b && targets[b.getAttribute("data-skip")]();
    if (!to) return;
    if (to.tabIndex < 0) to.setAttribute("tabindex", "-1"); // a region, not a control: focus it, never a Tab stop
    to.focus();
    if (to.scrollIntoView) to.scrollIntoView({ block: "nearest" });
    update();
  });
  // before Tab moves focus (so a button that just became useful is there to land on),
  // and whenever the page changes for readers that don't Tab
  document.addEventListener("keydown", function (e) { if (e.key === "Tab") update(); }, true);
  // Discover Home's address is #discover: should anything here ever carry that
  // id, the browser would take it as where Tab starts from (it was Live's Fresh
  // panel, half-way down the page, and the header and these buttons were never
  // reached). With nothing in focus, start from the top again.
  var fromTop = function () {
    if (location.hash !== "#discover" || (document.activeElement && document.activeElement !== document.body)) return;
    nav.setAttribute("tabindex", "-1");
    nav.focus({ preventScroll: true });
    nav.blur();
    nav.removeAttribute("tabindex");
  };
  window.addEventListener("hashchange", function () { fromTop(); setTimeout(update, 300); });
  window.addEventListener("resize", update);
  ["loggedIn", "loggedOut"].forEach(function (ev) { ftapi.events.on(ev, function () { setTimeout(update, 300); }); });
  setTimeout(function () { update(); fromTop(); }, 1000);
};

/** A click on the element with this id runs `fn` (`this` is the element). */
function onClickId(id, fn) {
  var el = document.getElementById(id);
  if (el) el.addEventListener("click", fn);
}

/** Live's tabs: mini-mode (phones), the side panel's (Chat / People at 640px+), and Open in Playlists (#162). */
function bindLiveTabs() {
  document.querySelectorAll("#minimodeoptions .tab").forEach(function (t) {
    t.addEventListener("click", function () { firetable.nav.setMobileTab(this.id); });
  });
  document.querySelectorAll("#sidepanel-tabs .tab").forEach(function (t) {
    t.addEventListener("click", function () {
      if (this.id === "sp-chat") firetable.nav.setSide("chat");
      else if (this.id === "sp-people") firetable.nav.setSide("people");
    });
  });
  // Re-apply nav state when crossing breakpoints, and on Back and Forward
  ["(min-width: 640px)", "(min-width: 1024px)"].forEach(function (q) {
    window.matchMedia(q).addEventListener("change", function () { firetable.nav.apply(); });
  });
  window.addEventListener("popstate", function () {
    firetable.nav.restore();
    firetable.nav.apply();
  });
  onClickId("djlistOpen", function () {
    var pick = document.getElementById("djlistpicker");
    var listID = (pick && pick.value) || "0";
    if (firetable.nav.view !== "playlists" || firetable.nav.mobileSection !== "view") firetable.nav.setView("playlists");
    if (firetable.ui.shownList() !== listID) firetable.ui.pickList(listID);
    else firetable.ui.showQueuePanel();
  });
}

/**
 * Keys (1.18): H Fire ("h0t tracks"), G Grab, M mute, Z snooze, L light mode, T the
 * selected songs to the top, ? the list of keys and commands (#helpBox).
 * Never while typing, with Ctrl, Cmd or Alt held, or over a dialog. F, V,
 * Space, / and Shift+arrows are Discover's (discover.js).
 */
function bindKeys() {
  firetable.ui.openHelp = function () {
    var d = document.getElementById("helpBox");
    if (d && !d.open) d.showModal();
  };
  onClickId("nav-acctHelp", function () {
    var m = document.getElementById("nav-accountMenu");
    if (m && m.matches(":popover-open")) m.hidePopover();
    firetable.ui.openHelp();
  });
  var press = function (id) {
    var el = document.getElementById(id);
    if (!el || el.disabled) return false;
    el.click();
    return true;
  };
  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    var t = e.target;
    if (/^(input|textarea|select)$/i.test(t.tagName || "") || t.isContentEditable) return;
    if (document.querySelector("dialog[open]")) return;
    var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    var queue = document.getElementById("mainqueue");
    if (k === "?") { e.preventDefault(); firetable.ui.openHelp(); }
    else if (k === "h" && press("fire")) e.preventDefault();
    else if (k === "g" && press("grab")) e.preventDefault();
    else if ((k === "m" && press("volstatus")) || (k === "z" && press("snoozeBtn"))) e.preventDefault();
    else if (k === "l") { e.preventDefault(); firetable.ui.toggleLook(); }
    else if (k === "t" && queue && queue.classList.contains("cr-selecting") && press("cr-bulkTop")) e.preventDefault();
  });
  // Enter and Space press a role="button" that isn't a real button
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var el = e.target.closest && e.target.closest('[role="button"][tabindex]:not(button):not(a[href])');
    if (!el) return;
    e.preventDefault();
    el.click();
  });
}

/** The stage's Skip: its popover beside the button, and Skip now. */
function bindSkip() {
  var pop = document.getElementById("skipPopover");
  if (!pop) return;
  pop.addEventListener("toggle", function (e) {
    var btn = document.getElementById("skipTrigger");
    if (!btn) return;
    btn.classList.toggle("on", e.newState === "open");
    if (e.newState !== "open") return;
    pop.style.visibility = "hidden";
    firetable.ui.positionPopover(btn, pop, document.getElementById("skipArrow"));
  });
  pop.addEventListener("click", function (e) {
    if (!e.target.closest(".skipNowAction")) return;
    ftapi.actions.sendBotCommand("!skip");
    if (pop.matches(":popover-open")) pop.hidePopover();
  });
}

/** Open a dialog from its button (.openModal), on one of its tabs when the button says which. */
function openModal(btn) {
  var id = btn.getAttribute("data-modal"), tab = btn.getAttribute("data-tab");
  var dlg = document.getElementById(id);
  if (!dlg) return;
  dlg.showModal();
  if (id === "accountSettingsBox" && firetable.ui.updateUsernamePreview) firetable.ui.updateUsernamePreview();
  if (!tab) return;
  dlg.querySelectorAll(".tab").forEach(function (t) { t.classList.toggle("on", t.getAttribute("data-tab") === tab); });
  dlg.querySelectorAll(".tabPanel").forEach(function (p) { p.classList.remove("active"); });
  var panel = document.getElementById(tab);
  if (panel) panel.classList.add("active");
}

/** Dialogs: their buttons, their tabs, × and a click outside (not on one you must answer). */
function bindModals() {
  var forget = function () { var m = document.getElementById("plMachine"); if (m) m.value = ""; };
  document.querySelectorAll(".openModal").forEach(function (b) {
    b.addEventListener("click", function () { openModal(this); });
  });
  var tabs = document.getElementById("accountSettingsTabs");
  if (tabs) {
    tabs.addEventListener("click", function (e) {
      var t = e.target.closest(".tab");
      if (t && tabs.contains(t)) firetable.ui.openAccount(t.getAttribute("data-tab"));
    });
  }
  document.querySelectorAll(".closeModal").forEach(function (b) {
    b.addEventListener("click", function () {
      var dlg = this.closest("dialog");
      if (dlg) dlg.close();
      forget();
    });
  });
  document.querySelectorAll("dialog").forEach(function (d) {
    d.addEventListener("click", function (e) {
      if (e.target !== this || this.hasAttribute("data-required")) return;
      this.close();
      forget();
    });
  });
}

firetable.ui.setupMiscEvents = function () {
  firetable.ui.keepFocusedFieldVisible();
  firetable.ui.setupSkipLinks();
  firetable.ui.tooltip.bind(); // js/tooltips.js
  bindLiveTabs();

  // ── Grab stats (private to each DJ) ──
  ftapi.events.on('loggedIn', firetable.actions.watchGrabs);
  ftapi.events.on('loggedOut', firetable.actions.unwatchGrabs);

  // ── Grab and the add-to-playlist picker (js/steal-picker.js) ──
  firetable.stealPicker.init();

  bindKeys();
  bindSkip();
  bindModals();
  onClickId("reloadtrack", firetable.actions.reloadtrack);
  onClickId("volstatus", function () { firetable.actions.muteToggle(); });
  // Tap to start audio (autoplay was blocked)
  onClickId("tapToPlay", function () { firetable.media.tapToPlay(); });
  firetable.emojis.bindPicker(); // js/emoji.js
  firetable.ui.setupSettings(); // js/settings.js
  // (Search / Done buttons are bound in playlist.js)
};

// ─── Last.fm Token Check ─────────────────────────────────────────────────────

/**
 * Check for a Last.fm auth token in the URL and exchange it for a session key.
 * Also sets up the scrobble toggle link based on existing session.
 * Called once from firetable.ui.init().
 */
firetable.ui.checkLastfmToken = function () {
  var thingo = localStorage[STORAGE.lastfmSession];
  if (thingo == "false") thingo = false;
  if (thingo) firetable.lastfm.sk = thingo;
  firetable.lastfm.renderToggle();
  firetable.lastfm.start(); // the listening clock: scrobbles what you hear, Live or Discover

  // Back from Last.fm's "allow access" page with a one-time ?token=
  var url = new URL(window.location.href);
  var token = url.searchParams.get('token');
  if (!token) return;
  // Take it out of the address bar (and out of later reloads/bookmarks)
  url.searchParams.delete('token');
  try { history.replaceState(history.state, '', url.href); } catch (e) { /* ignore */ }
  if (!firetable.lastfm.sk) firetable.lastfm.connect(token);
};

// ─── Master UI Initializer ──────────────────────────────────────────────────

/**
 * Main UI initialization — called once after firetable.init() sets up Firebase + APIs.
 * Orchestrates all sub-setup functions and restores persisted settings.
 */
firetable.ui.init = function () {
  // Every form is handled in JS: stop Enter from submitting/reloading the page
  // (replaces inline onsubmit="return false;", which a strict CSP blocks)
  document.addEventListener('submit', function (e) { e.preventDefault(); });

  // Restore settings from localStorage
  firetable.ui.initSettings();

  // Check for Last.fm auth token / setup scrobble link
  firetable.ui.checkLastfmToken();

  // Volume slider + mute button (independent of which player loads first)
  firetable.ui.initVolume();

  // Initialize all event groups
  firetable.ui.setupChatEvents();
  firetable.ui.setupSearchEvents();
  firetable.ui.setupPlaylistEvents();
  firetable.ui.setupBrokenCheck();
  firetable.ui.setupSwaps();
  firetable.ui.setupPlaylistIndex();
  firetable.ui.setupPickName();
  firetable.ui.setupProviderSignIn();
  firetable.ui.setupAuthOpeners();
  firetable.ui.setupAvatarBuilder();
  firetable.ui.setupUserEvents();
  firetable.ui.setupRoomEvents();
  firetable.ui.setupMiscEvents();

  // Restore nav state from URL / localStorage and apply to DOM
  firetable.nav.restore();
  firetable.nav.apply();

  // Start drag-and-drop link detection
  firetable.ui.LinkGrabber.start();

  // Login form bindings
  firetable.ui.loginEventsInit();

  // Remove .content-loading from each panel when its first real item arrives
  [
    { inner: '#mainqueue',    outer: '#queuebox' },
    { inner: '#thehistory',   outer: '#thehistoryWrap' },
  ].forEach(function (pair) {
    var inner = document.querySelector(pair.inner);
    var outer = document.querySelector(pair.outer);
    if (!inner || !outer) return;
    var obs = new MutationObserver(function (mutations) {
      if (mutations.some(function (m) {
        return Array.prototype.some.call(m.addedNodes, function (n) {
          return n.nodeType === 1;
        });
      })) {
        outer.classList.remove('content-loading');
        inner.querySelectorAll('.ft-skeleton').forEach(function (el) { el.remove(); });
        obs.disconnect();
      }
    });
    obs.observe(inner, { childList: true });
  });

  // ── Scrollbar gutters: expose the views' gutter width as --scroll-gutter ──
  // Lets the Playlists header give up the same strip as its list, the stage
  // above the views take the same inset so its edges line up with the
  // Playlists panel (css/looks.css), and Recent and Cards give it up the same
  // way, so all three run the stage's width. The gutter is 0 with overlay scrollbars and varies
  // by OS, browser and zoom, so it is measured, in the frame after a change
  // (measured straight away, it laid the page out again before Live or
  // Discover could show). The four lists share one scrollbar style, so
  // whichever is showing sets it on #mainGrid, which holds the stage and
  // every view: the stage keeps one width across tabs.
  (function () {
    if (typeof ResizeObserver === 'undefined') return;
    // [scroller, element that carries the variable]
    [['queuelist', 'mainGrid'], ['thehistory', 'mainGrid'], ['cardsWrap', 'mainGrid']]
      .forEach(function (ids) {
        var el = document.getElementById(ids[0]);
        var target = document.getElementById(ids[1]);
        if (!el || !target) return;
        var last = -1;
        new ResizeObserver(firetable.utilities.oncePerFrame(function () {
          if (!el.offsetWidth) return; // hidden tab
          var cs = getComputedStyle(el);
          var gutter = Math.max(0, el.offsetWidth - el.clientWidth -
            parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth));
          if (gutter === last) return;
          last = gutter;
          target.style.setProperty('--scroll-gutter', gutter + 'px');
        })).observe(el);
      });
  }());

  // ── Deck placement: move #ondeck to People tab when stage is narrow ──
  (function () {
    var stageEl  = document.getElementById('djStage');
    var deckEl   = document.getElementById('deck');  // stays in stage always
    var peopleEl = document.getElementById('usersbox');
    if (!stageEl || !deckEl || !peopleEl) return;

    var roomEl   = document.getElementById('stage');
    // kept by reference: for visitors the People panel is detached (with #ondeck
    // in it on a narrow stage), where getElementById can't find it to bring it back
    var ondeckRef = document.getElementById('ondeck');
    firetable.ui.ondeckEl = function () { return document.getElementById('ondeck') || ondeckRef; };

    firetable.ui._deckIsNarrow = false;

    firetable.ui.applyDeckPlacement = function () {
      // a phone's narrow stage stands the DJ at its right, beside the song (discover.css)
      if (roomEl) roomEl.classList.toggle('dj-side', firetable.ui._deckIsNarrow);
      var ondeckEl = firetable.ui.ondeckEl();
      if (!ondeckEl) return;
      ondeckRef = ondeckEl;
      if (firetable.ui._deckIsNarrow) {
        peopleEl.prepend(ondeckEl);
        // Measure stageActions' right edge relative to the stage so the active
        // DJ can be CSS-centered in the space to the right of those buttons.
        var actionsEl = document.getElementById('stageActions');
        if (actionsEl) {
          var offset = actionsEl.getBoundingClientRect().right -
                       stageEl.getBoundingClientRect().left;
          stageEl.style.setProperty('--stageactions-right', offset + 'px');
        }
      } else {
        deckEl.parentNode.insertBefore(ondeckEl, deckEl.nextSibling);
        stageEl.style.removeProperty('--stageactions-right');
      }
    };

    new ResizeObserver(function (entries) {
      var narrow = entries[0].contentRect.width < 520;
      if (narrow === firetable.ui._deckIsNarrow) return;
      firetable.ui._deckIsNarrow = narrow;
      firetable.ui.applyDeckPlacement();
    }).observe(stageEl);
  }());
};
