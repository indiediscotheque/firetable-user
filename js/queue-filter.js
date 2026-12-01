/**
 * queue-filter.js — showing part of the playlist on screen.
 *
 * - The filter box (#queueFilter): songs whose "Artist - Title" has the words
 * - Show only (#cr-showOnlyMenu): Remixes, Broken, Duplicates and Not played
 *   here yet, behind one button with a count
 * - Not played here yet: whether the room has played a song comes from the
 *   play history (the upload's globalTracks entry has a play date, or the
 *   song it's linked to in globalSongs, shared by every upload of a
 *   recording, has plays). Each song is asked once a session, a few at a
 *   time, and only while the filter is on.
 *
 * Rows are hidden with a class (.ft-filtered), and only rows whose state
 * changes are touched.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), playlist.js
 *   (menuArrows), ui.js (positionPopover), helpers.js (pluralize)
 */

firetable.actions = firetable.actions || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };
  var checked = function (id) { var el = byId(id); return !!(el && el.checked); };
  var filterText = function () { var el = byId("queueFilter"); return (el && el.value) || ""; };
  var SHOW_ONLY = ["queueFilterRemixOnly", "queueFilterBrokenOnly", "cr-dupesOnly", "cr-unplayedOnly"];

  var playedHere = {};   // "type:cid" -> true | false (absent: not known yet)
  var playedAsked = {};  // "type:cid" -> true while it's being asked
  var playedFailed = {}; // "type:cid" -> true when the history couldn't say
  var playedQueue = [];
  var playedBusy = 0;
  var PLAYED_AT_ONCE = 12;

  /** Has the room played this upload, or another upload of the same song? Resolves true or false. */
  function askPlayedHere(type, cid) {
    var db = ftapi.db();
    return db.ref("globalTracks/" + type + cid).once("value").then(function (s) {
      var u = s.val();
      if (u && (u.first_play_date || u.last_play_date)) return true;
      if (!u || !u.song) return false;
      return db.ref("globalSongs/" + u.song + "/plays").once("value").then(function (p) { return Number(p.val()) > 0; });
    });
  }

  /** The open playlist's songs, each once: {"type:cid": track}. */
  function songsShown() {
    var list = firetable.queue || {}, out = {};
    Object.keys(list).forEach(function (key) {
      var t = list[key];
      if (t && t.cid != null) out[t.type + ":" + t.cid] = t;
    });
    return out;
  }

  /** What the open playlist's songs need from the history: [{k, type, cid}] not known or being asked. */
  function unplayedTodo() {
    var songs = songsShown();
    return Object.keys(songs).filter(function (k) {
      return !(k in playedHere) && !playedAsked[k] && !playedFailed[k];
    }).map(function (k) { return { k: k, type: songs[k].type, cid: songs[k].cid }; });
  }

  /** What the bar says: how far the check is, then what it found. */
  function unplayedText() {
    var all = Object.keys(songsShown()), known = 0, unplayed = 0, failed = 0;
    all.forEach(function (k) {
      if (k in playedHere) { known++; if (!playedHere[k]) unplayed++; } else if (playedFailed[k]) failed++;
    });
    var u = firetable.utilities;
    var text;
    if (known + failed < all.length) text = "Checking the room's history… " + known + " of " + u.pluralize(all.length, "song", "songs");
    else if (!all.length) text = "This playlist is empty.";
    else if (!unplayed) text = "The room has played every song here.";
    else text = u.pluralize(unplayed, "song", "songs") + " the room hasn't played yet. Play one for the room.";
    if (failed && known + failed === all.length) text += " (" + failed + " couldn't be checked.)";
    return text;
  }

  /** The bar over the list while Not played here yet is on. */
  function renderUnplayedBar() {
    var on = checked("cr-unplayedOnly");
    var bar = byId("cr-unplayedBar");
    if (bar) bar.hidden = !on;
    if (!on) return;
    var text = byId("cr-unplayedBarText");
    if (text) text.textContent = unplayedText();
  }

  var unplayedFrame = 0;
  /** Filter again once a few answers are in (one pass per frame, not one per song). */
  function unplayedRefresh() {
    if (unplayedFrame) return;
    unplayedFrame = requestAnimationFrame(function () {
      unplayedFrame = 0;
      if (checked("cr-unplayedOnly")) firetable.actions.filterQueue();
    });
  }

  function askOne(job) {
    playedBusy++;
    playedAsked[job.k] = true;
    askPlayedHere(job.type, job.cid).then(function (played) {
      playedHere[job.k] = !!played;
    }, function () {
      playedFailed[job.k] = true;
    }).then(function () {
      delete playedAsked[job.k];
      playedBusy--;
      unplayedRefresh();
      pumpPlayedHere();
    });
  }

  function pumpPlayedHere() {
    while (playedBusy < PLAYED_AT_ONCE && playedQueue.length && checked("cr-unplayedOnly")) {
      var job = playedQueue.shift();
      if (!(job.k in playedHere)) askOne(job);
    }
  }

  /** Ask the history about the open playlist's songs it hasn't answered for yet. */
  firetable.actions.checkPlayedHere = function () {
    var queued = {};
    playedQueue.forEach(function (j) { queued[j.k] = true; });
    unplayedTodo().forEach(function (j) { if (!queued[j.k]) playedQueue.push(j); });
    renderUnplayedBar();
    pumpPlayedHere();
  };

  /** Has the room played this song? true, false, or undefined while it isn't known. */
  firetable.actions.playedHere = function (type, cid) { return playedHere[type + ":" + cid]; };
  /** Note a play the room just made, so the filter doesn't wait for the history. */
  firetable.actions.notePlayedHere = function (type, cid) {
    if (cid == null) return;
    playedHere[type + ":" + cid] = true;
    if (checked("cr-unplayedOnly")) unplayedRefresh();
  };

  /** True when the text filter or any Show only box is in use. */
  firetable.actions.queueFilterActive = function () {
    return !!filterText().trim() || SHOW_ONLY.some(checked);
  };

  /** How many times each song (type and id, as Remove duplicates counts them) is in the list. */
  function copiesIn(container) {
    var copies = {};
    container.querySelectorAll(".pvbar").forEach(function (r) {
      var k = r.getAttribute("data-type") + ":" + r.getAttribute("data-cid");
      copies[k] = (copies[k] || 0) + 1;
    });
    return copies;
  }

  /** Does a row pass the filter? */
  function rowShows(row, f) {
    var tags = row.getAttribute("data-tags") || "";
    var song = row.getAttribute("data-type") + ":" + row.getAttribute("data-cid");
    return (!f.text || tags.toLowerCase().indexOf(f.text) !== -1) &&
      (!f.remix || /\([^)]*\)/.test(tags)) &&
      (!f.broken || row.getAttribute("data-broken") === "1") &&
      (!f.copies || f.copies[song] > 1) &&
      (!f.unplayed || playedHere[song] === false);
  }

  /** Off-screen blocks are sized from their shown rows; a block with none is hidden. */
  function sizeBlocks(rows) {
    var blocks = [];
    rows.forEach(function (r) {
      var b = r.parentNode;
      if (b && b.classList.contains("pvchunk") && blocks.indexOf(b) === -1) blocks.push(b);
    });
    blocks.forEach(function (b) {
      var n = b.querySelectorAll(".pvbar:not(.ft-filtered)").length;
      b.style.setProperty("--rows", n);
      b.classList.toggle("ft-filtered", !n);
    });
  }

  /**
   * Show only the queue rows that match the filter text and checkboxes.
   * Rows are hidden with a class, and only rows whose state changes are
   * touched, so clearing the filter on a list of thousands of tracks is one
   * style pass rather than one per row.
   * @param {string} [val]  - Filter text (empty string shows all; omitted reads #queueFilter)
   * @param {Element[]} [rows] - Only filter these rows (newly rendered ones); defaults to every row
   */
  firetable.actions.filterQueue = function (val, rows) {
    var container = byId("mainqueue");
    if (!container) return;
    var f = {
      text: String(typeof val === "string" ? val : filterText()).toLowerCase().trim(),
      remix: checked("queueFilterRemixOnly"),
      broken: checked("queueFilterBrokenOnly"),
      unplayed: checked("cr-unplayedOnly")
    };
    if (checked("cr-dupesOnly")) f.copies = copiesIn(container);
    // the history is asked about songs it hasn't answered for (new ones too)
    if (f.unplayed && !rows) firetable.actions.checkPlayedHere();
    var list = rows || container.querySelectorAll(".pvbar");
    // Decide every row first, then write, so the browser never recalculates
    // styles between rows.
    var toHide = [], toShow = [];
    Array.prototype.forEach.call(list, function (row) {
      var show = rowShows(row, f), hidden = row.classList.contains("ft-filtered");
      if (show && hidden) toShow.push(row);
      else if (!show && !hidden) toHide.push(row);
    });
    toShow.forEach(function (r) { r.classList.remove("ft-filtered"); });
    toHide.forEach(function (r) { r.classList.add("ft-filtered"); });
    sizeBlocks(toShow.concat(toHide));

    var anyRows = container.querySelector(".pvbar") !== null;
    var anyShown = container.querySelector(".pvbar:not(.ft-filtered)") !== null;
    // while the history is still answering, an empty list isn't "nothing matches" yet
    var checking = f.unplayed && (playedBusy > 0 || playedQueue.length > 0);
    container.classList.toggle("overFiltered", anyRows && !anyShown && !checking);
    if (f.unplayed) renderUnplayedBar();
  };

  /** Show only's button: a count of what's on, and the tooltip names them. */
  function renderShowOnly() {
    var on = SHOW_ONLY.filter(checked);
    var count = byId("cr-showOnlyCount"), btn = byId("cr-showOnly"), tip = byId("tip-cr-showOnly");
    if (count) { count.textContent = on.length || ""; count.hidden = !on.length; }
    if (!btn) return;
    btn.classList.toggle("is-on", !!on.length);
    btn.setAttribute("aria-label", on.length ? "Show only (" + on.length + " on)" : "Show only");
    var names = Array.prototype.map.call(document.querySelectorAll(".cr-showOnlyBox input:checked + span"), function (s) { return s.textContent; });
    if (tip) tip.textContent = on.length ? "Show only: " + names.join(", ") : "Show only";
  }

  /** The filter box: typing, paste, cut, undo and the box's clear (×), one filter pass per frame. */
  function bindFilterBox() {
    var box = byId("queueFilter");
    if (!box) return;
    var frame = 0;
    var later = function () {
      if (frame) return;
      frame = requestAnimationFrame(function () {
        frame = 0;
        firetable.actions.filterQueue(filterText());
      });
    };
    box.addEventListener("input", later);
    box.addEventListener("search", later);
  }

  /** The Show only menu: its boxes, Not played here yet's bar, and the menu beside its button. */
  function bindShowOnly() {
    SHOW_ONLY.forEach(function (id) {
      var box = byId(id);
      if (!box) return;
      box.addEventListener("change", function () {
        if (id === "cr-unplayedOnly" && !this.checked) { playedQueue.length = 0; renderUnplayedBar(); }
        firetable.actions.filterQueue(id === "queueFilterRemixOnly" || id === "queueFilterBrokenOnly" ? filterText() : undefined);
        renderShowOnly();
      });
    });
    var off = byId("cr-unplayedOff"), btn = byId("cr-showOnly"), menu = byId("cr-showOnlyMenu");
    if (off) {
      off.addEventListener("click", function () {
        var box = byId("cr-unplayedOnly");
        box.checked = false;
        box.dispatchEvent(new Event("change", { bubbles: true }));
        if (btn) btn.focus();
      });
    }
    renderShowOnly();
    if (!menu || !btn) return;
    menu.addEventListener("toggle", function (e) {
      var open = e.newState === "open";
      btn.classList.toggle("on", open);
      btn.setAttribute("aria-expanded", String(open));
      if (!open) return;
      menu.style.visibility = "hidden";
      firetable.ui.positionPopover(btn, menu, byId("cr-showOnlyArrow"), "bottom-end").then(function () {
        var first = menu.querySelector("input");
        if (first) first.focus();
      });
    });
    firetable.ui.menuArrows(menu, '[role="menuitem"]:not(:disabled), input');
  }

  /** Bind the filter box and Show only (once, from setupPlaylistEvents). */
  firetable.ui.setupQueueFilter = function () {
    bindFilterBox();
    bindShowOnly();
    // the room playing a song: it's played here now, whatever the history said
    ftapi.events.on("newSong", function (s) { if (s && s.cid) firetable.actions.notePlayedHere(s.type, s.cid); });
  };
})();
