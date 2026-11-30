/**
 * playlist.js — Queue and playlist management.
 *
 * Handles:
 * - Adding tracks to queue (queueTrack)
 * - Reordering by dragging or Alt+arrow keys (updateQueue, firetable.utilities.dragSort)
 * - Shuffle, dedup, bump-to-top, move-to-bottom, delete
 * - Queue filtering (#queueFilter)
 * - Merge lists between playlists
 * - Queue from link (YouTube/SoundCloud URL drag-and-drop)
 * - SoundCloud API access via the site proxy (scSearch, resolveSCLink, scPlaylist)
 * - List CRUD (create, delete, switch)
 * - playlistChanged event handler
 * - Tag editing (editTagsPrompt)
 */

firetable.actions = firetable.actions || {};

// ─── Switch View List ─────────────────────────────────────────────────────────
// Rebind the local queue listener to a different playlist so the queue panel
// shows and edits that playlist, WITHOUT saving to Firebase (does not change
// which playlist the DJ bot draws from).

firetable.actions.switchViewList = function (listID) {
  ftapi.queueRef.off("value", ftapi.queueBind);
  ftapi.queueRef = ftapi.lookup.listRef(listID);
  ftapi.queueBind = ftapi.queueRef.on('value', function (dataSnapshot) {
    var data = dataSnapshot.val();
    if (!data) data = {};
    ftapi.queue = data;
    ftapi.events.emit("playlistChanged", data, listID);
  });
};

// ─── Panel switching ──────────────────────────────────────────────────────────

/** Show the playlist itself (and its filter); hide the "add a track" search. */
firetable.ui.showQueuePanel = function () {
  $("#mainqueuestuff, #filterMachine").css("display", "block");
  $("#searchMachine, #addbox").css("display", "none");
  $("#cancelqsearch").hide();
  $("#qControlButtons").show();
};

/** Show the "add a track" search in place of the playlist. */
firetable.ui.showSearchPanel = function () {
  $("#mainqueuestuff, #filterMachine").css("display", "none");
  $("#searchMachine").css("display", "block");
  $("#addbox").css("display", "flex");
  $("#cancelqsearch").show();
  $("#qControlButtons").hide();
  $("#plmanager").css("display", "none");
};

// ─── Queue Track ─────────────────────────────────────────────────────────────

/**
 * Add a track to the current playlist queue.
 * If a search preview is active, cancels it and resumes the room song.
 *
 * @param {string} cid      - Content ID (YouTube video ID or SoundCloud track ID)
 * @param {string} name     - Track display name "Artist - Title"
 * @param {number} type     - MEDIA_YOUTUBE (1) or MEDIA_SOUNDCLOUD (2)
 * @param {boolean} [tobottom] - If true, don't bump to top of queue
 * @param {{img: string, url: string}} [extra] - Artwork / page URL to save with it
 */
firetable.actions.queueTrack = function (cid, name, type, tobottom, extra) {
  extra = extra || {};
  var info = { type: type, name: name, cid: cid, img: extra.img, url: extra.url };

  // A list kept to one source takes only that source's tracks
  var refusal = firetable.utilities.formatRefusal(firetable.viewListID || firetable.ui.shownList() || "0", type);
  if (refusal) { firetable.ui.toast(refusal, "error"); return; }

  // The song's + turns into a lasting check, and a toast offers Undo
  var listRef = ftapi.queueRef;
  var listName = firetable.utilities.listName(ftapi.selectedListThing);
  if (tobottom) {
    var key = ftapi.actions.addToList(type, name, cid, false, null, extra.img, extra.url);
    firetable.ui.savedToast(listRef, key, info, listName);
  } else {
    // Added and moved to the top in one atomic step
    ftapi.actions.addTrackToTop(listRef, info, firetable.preview, function (changePV) { if (changePV) firetable.preview = changePV; },
      function (err, newKey) { if (!err) firetable.ui.savedToast(listRef, newKey, info, listName); });
  }

  // Cancel any active search preview
  firetable.utilities.cancelSearchPreview();

  // Switch view back to queue
  firetable.ui.showQueuePanel();
};

// ─── Queue Reorder (Sortable) ────────────────────────────────────────────────

/**
 * Called when the user drags a song to a new position in the queue.
 * Reads the new DOM order and pushes it to the server.
 */
firetable.actions.updateQueue = function () {
  var arr = $('#mainqueue .pvbar').map(function () {
    return this.id.slice(5);
  }).get();
  // Rows not on screen yet (long lists render in chunks) keep their order
  // after the dragged ones; reorderList handles that.
  ftapi.actions.reorderList(arr, firetable.preview, function (changePV) {
    if (changePV) firetable.preview = changePV;
  });
};

/** Shuffle the current playlist on the server. */
firetable.actions.shuffleQueue = function () {
  ftapi.actions.shuffleList(firetable.preview, function (changePV) {
    if (changePV) firetable.preview = changePV;
  });
};

/** Remove duplicate tracks from the current playlist. */
firetable.actions.removeDupesFromQueue = function (listID) {
  ftapi.actions.removeDuplicatesFromList(listID, firetable.actions.mergeFinished);
};

/** Show the merge result once the database has confirmed the writes. */
firetable.actions.mergeFinished = function (err) {
  $("#mergeHappening").hide();
  if (err) {
    firetable.ui.toast("Sorry, the merge could not be saved. Please try again.", "error");
    $("#mergeSetup").show();
    return;
  }
  $("#mergeCompleted").show();
};

/**
 * Move a track to the top of the queue.
 * @param {string} songid - Track key in the playlist
 */
firetable.actions.bumpSongInQueue = function (songid, cid) {
  ftapi.actions.moveTrackToTop(songid, ftapi.queueRef, firetable.preview, function (changePV) {
    if (changePV) firetable.preview = changePV;
  }, cid);
};

/**
 * Delete a track from the current playlist.
 * @param {string} id - Track key
 */
firetable.actions.deleteSong = function (id) {
  ftapi.actions.deleteTrack(id);
};

/**
 * Delete a track and run a queue search using the track's tags.
 * @param {string} id        - Track key
 * @param {string} tags      - Track tags (Artist - Song ...)
 * @param {number|string} type - MEDIA_YOUTUBE or MEDIA_SOUNDCLOUD
 */
firetable.actions.deleteSongAndSearch = function (id, tags, type) {
  firetable.actions.deleteSong(id);
  var query = String(tags || "").trim();
  if (!query) return;

  // Switch to Add to Playlist/search view before filling and submitting.
  firetable.ui.showSearchPanel();

  if (String(type) === String(MEDIA_SOUNDCLOUD)) {
    $("#scsearchSelect").trigger("click");
  } else {
    $("#ytsearchSelect").trigger("click");
  }

  $("#qsearch").focus().val(query);
  var enterEvent = $.Event("keyup");
  enterEvent.which = 13;
  enterEvent.keyCode = 13;
  $("#qsearch").trigger(enterEvent);
};

/**
 * Show the delete-track confirmation popover.
 * @param {string} songid   - Track key
 * @param {string} tags     - Track tags
 * @param {number|string} type - MEDIA_YOUTUBE or MEDIA_SOUNDCLOUD
 * @param {HTMLElement} anchorEl - Element to anchor the popover to
 */
firetable.actions.deleteSongPrompt = function (songid, tags, type, anchorEl) {
  var popoverEl = document.getElementById('deleteSongPopover');
  if (!popoverEl) {
    firetable.actions.deleteSong(songid);
    return;
  }

  if (popoverEl.matches(':popover-open')) popoverEl.hidePopover();
  $('.pvbar.deleting').removeClass('deleting');

  var $pvbar = $('.pvbar[data-key="' + songid + '"]').first();
  $pvbar.addClass('deleting');
  firetable.deletingPvbar = $pvbar;

  var $popover = $(popoverEl);
  $popover.data('songid', songid);
  $popover.data('tags', tags || '');
  $popover.data('type', type);

  popoverEl.style.visibility = 'hidden';
  popoverEl.showPopover();
  firetable.ui.positionPopover(anchorEl || $pvbar.find('.deletesong')[0], popoverEl, document.getElementById('deleteSongArrow'), 'bottom').then(function () {
    var primaryBtn = popoverEl.querySelector('.deleteSongConfirm');
    if (primaryBtn) primaryBtn.focus();
  });
};

/**
 * Show the shuffle confirmation popover.
 * @param {HTMLElement} anchorEl - Element to anchor the popover to
 */
firetable.actions.shuffleQueuePrompt = function (anchorEl) {
  var popoverEl = document.getElementById('shuffleQueuePopover');
  if (!popoverEl) {
    firetable.actions.shuffleQueue();
    return;
  }

  if (popoverEl.matches(':popover-open')) {
    popoverEl.hidePopover();
    return;
  }

  $('#shuffleQueue').addClass('on');
  popoverEl.style.visibility = 'hidden';
  popoverEl.showPopover();
  firetable.ui.positionPopover(anchorEl || document.getElementById('shuffleQueue'), popoverEl, document.getElementById('shuffleQueueArrow'), 'bottom').then(function () {
    var primaryBtn = popoverEl.querySelector('.shuffleQueueConfirm');
    if (primaryBtn) primaryBtn.focus();
  });
};

/**
 * Parse a queue track duration into seconds.
 * Accepts numeric seconds/ms or strings like "3:45" and "1:02:03".
 * @param {number|string} rawDuration - raw duration value from queue payload
 * @returns {number} whole seconds (0 when unknown)
 */
firetable.actions.parseTrackDurationSeconds = function (rawDuration) {
  if (rawDuration === null || typeof rawDuration === "undefined") return 0;

  if (typeof rawDuration === "number" && isFinite(rawDuration)) {
    if (rawDuration <= 0) return 0;
    // Large values are likely milliseconds.
    if (rawDuration > 10000) return Math.max(0, Math.round(rawDuration / 1000));
    return Math.round(rawDuration);
  }

  var str = String(rawDuration).trim();
  if (!str) return 0;

  if (/^\d+$/.test(str)) {
    return firetable.actions.parseTrackDurationSeconds(Number(str));
  }

  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(str)) {
    var bits = str.split(':').map(function (part) { return Number(part); });
    if (bits.length === 2) return (bits[0] * 60) + bits[1];
    return (bits[0] * 3600) + (bits[1] * 60) + bits[2];
  }

  return 0;
};

/**
 * Format seconds into m:ss or h:mm:ss.
 * @param {number} seconds - integer seconds
 * @returns {string} formatted duration text
 */
firetable.actions.formatTrackDuration = function (seconds) {
  var total = Math.max(0, Math.floor(Number(seconds) || 0));
  var hrs = Math.floor(total / 3600);
  var mins = Math.floor((total % 3600) / 60);
  var secs = total % 60;

  if (hrs > 0) {
    return hrs + ":" + String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
  }
  return mins + ":" + String(secs).padStart(2, "0");
};


/** True when the text filter or either filter checkbox is in use. */
/**
 * The playlist's keys in the order to show them: play order, or by artist or
 * title while Sort (#cr-sort) is on. View only; ties keep their play order.
 * @param {Object} list - The playlist's tracks by key
 * @returns {string[]}
 */
firetable.actions.sortedQueueKeys = function (list) {
  var keys = list ? Object.keys(list) : [];
  var by = firetable.queueSort;
  if (!keys.length || (by !== "artist" && by !== "title")) return keys;
  var collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
  var part = function (k) {
    var name = firetable.utilities.decodeEntities(String(list[k].name || "")).trim();
    var sep = name.indexOf(" - ");
    var artist = sep > 0 ? name.slice(0, sep) : name;
    var title = sep > 0 ? name.slice(sep + 3) : "";
    // "The Cure" sorts under C
    artist = artist.replace(/^the\s+/i, "");
    return by === "artist" ? [artist, title] : [title || artist, artist];
  };
  var cache = {};
  keys.forEach(function (k, i) { cache[k] = { p: part(k), i: i }; });
  return keys.slice().sort(function (a, b) {
    var x = cache[a], y = cache[b];
    return collator.compare(x.p[0], y.p[0]) || collator.compare(x.p[1], y.p[1]) || x.i - y.i;
  });
};

firetable.actions.queueFilterActive = function () {
  return !!(String($("#queueFilter").val() || "").trim() ||
    $("#queueFilterRemixOnly").is(":checked") ||
    $("#queueFilterBrokenOnly").is(":checked") ||
    $("#cr-dupesOnly").is(":checked") ||
    $("#cr-unplayedOnly").is(":checked"));
};

// ─── Not played here yet (Show only) ────────────────────────────────────────
// Whether the room has played a song comes from the play history: the
// upload's globalTracks entry has a play date, or the song it's linked to
// (globalSongs, shared by every upload of a recording) has plays. Each song
// is asked once a session, a few at a time, and only while the filter is on.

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

/** What the open playlist's songs need from the history: [{k, type, cid}] not known or being asked. */
function unplayedTodo() {
  var list = firetable.queue || {};
  var seen = {}, todo = [];
  Object.keys(list).forEach(function (key) {
    var t = list[key];
    if (!t || t.cid == null) return;
    var k = t.type + ":" + t.cid;
    if (seen[k] || k in playedHere || playedAsked[k] || playedFailed[k]) return;
    seen[k] = true;
    todo.push({ k: k, type: t.type, cid: t.cid });
  });
  return todo;
}

/** The bar over the list while Not played here yet is on: how far the check is, then what it found. */
function renderUnplayedBar() {
  var on = $("#cr-unplayedOnly").is(":checked");
  $("#cr-unplayedBar").prop("hidden", !on);
  if (!on) return;
  var list = firetable.queue || {};
  var keys = {};
  Object.keys(list).forEach(function (key) { var t = list[key]; if (t && t.cid != null) keys[t.type + ":" + t.cid] = true; });
  var all = Object.keys(keys), known = 0, unplayed = 0, failed = 0;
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
  $("#cr-unplayedBarText").text(text);
}

var unplayedFrame = 0;
/** Filter again once a few answers are in (one pass per frame, not one per song). */
function unplayedRefresh() {
  if (unplayedFrame) return;
  unplayedFrame = requestAnimationFrame(function () {
    unplayedFrame = 0;
    if (!$("#cr-unplayedOnly").is(":checked")) return;
    firetable.actions.filterQueue();
  });
}

function pumpPlayedHere() {
  while (playedBusy < PLAYED_AT_ONCE && playedQueue.length && $("#cr-unplayedOnly").is(":checked")) {
    var job = playedQueue.shift();
    if (job.k in playedHere) continue;
    playedBusy++;
    playedAsked[job.k] = true;
    (function (job) {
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
    })(job);
  }
}

/** Ask the history about the open playlist's songs it hasn't answered for yet. */
firetable.actions.checkPlayedHere = function () {
  var todo = unplayedTodo();
  var queued = {};
  playedQueue.forEach(function (j) { queued[j.k] = true; });
  todo.forEach(function (j) { if (!queued[j.k]) playedQueue.push(j); });
  renderUnplayedBar();
  pumpPlayedHere();
};

/** Has the room played this song? true, false, or undefined while it isn't known. */
firetable.actions.playedHere = function (type, cid) { return playedHere[type + ":" + cid]; };
/** Note a play the room just made, so the filter doesn't wait for the history. */
firetable.actions.notePlayedHere = function (type, cid) {
  if (cid == null) return;
  playedHere[type + ":" + cid] = true;
  if ($("#cr-unplayedOnly").is(":checked")) unplayedRefresh();
};

/**
 * Show only the queue rows that match the filter text and checkboxes.
 * Rows are hidden with a class, and only rows whose state changes are
 * touched, so clearing the filter on a list of thousands of tracks is one
 * style pass rather than one per row.
 * @param {string} [val]  - Filter text (empty string shows all; omitted reads #queueFilter)
 * @param {Element[]} [rows] - Only filter these rows (newly rendered ones); defaults to every row
 */
firetable.actions.filterQueue = function (val, rows) {
  var textFilter = String(typeof val === "string" ? val : $("#queueFilter").val() || "").toLowerCase().trim();
  var remixOnly = $("#queueFilterRemixOnly").is(":checked");
  var brokenOnly = $("#queueFilterBrokenOnly").is(":checked");
  var dupesOnly = $("#cr-dupesOnly").is(":checked");
  var unplayedOnly = $("#cr-unplayedOnly").is(":checked");
  var container = document.getElementById("mainqueue");
  if (!container) return;
  // the history is asked about songs it hasn't answered for (new ones too)
  if (unplayedOnly && !rows) firetable.actions.checkPlayedHere();
  var list = rows || container.querySelectorAll(".pvbar");
  // songs in the list more than once (the same type and id, as Remove duplicates counts them)
  var copies = {};
  if (dupesOnly) {
    var every = container.querySelectorAll(".pvbar");
    for (var d = 0; d < every.length; d++) {
      var k = every[d].getAttribute("data-type") + ":" + every[d].getAttribute("data-cid");
      copies[k] = (copies[k] || 0) + 1;
    }
  }

  // Decide every row first, then write, so the browser never recalculates
  // styles between rows.
  var toHide = [], toShow = [];
  for (var i = 0; i < list.length; i++) {
    var row = list[i];
    var tags = row.getAttribute("data-tags") || "";
    var show = (!textFilter || tags.toLowerCase().indexOf(textFilter) !== -1) &&
      (!remixOnly || /\([^)]*\)/.test(tags)) &&
      (!brokenOnly || row.getAttribute("data-broken") === "1") &&
      (!dupesOnly || copies[row.getAttribute("data-type") + ":" + row.getAttribute("data-cid")] > 1) &&
      (!unplayedOnly || playedHere[row.getAttribute("data-type") + ":" + row.getAttribute("data-cid")] === false);
    var hidden = row.classList.contains("ft-filtered");
    if (show && hidden) toShow.push(row);
    else if (!show && !hidden) toHide.push(row);
  }
  for (i = 0; i < toShow.length; i++) toShow[i].classList.remove("ft-filtered");
  for (i = 0; i < toHide.length; i++) toHide[i].classList.add("ft-filtered");

  // Off-screen blocks are sized from their shown rows; a block with none is hidden
  var blocks = [];
  toShow.concat(toHide).forEach(function (r) {
    var b = r.parentNode;
    if (b && b.classList.contains("pvchunk") && !b._ftCount) { b._ftCount = true; blocks.push(b); }
  });
  blocks.forEach(function (b) {
    b._ftCount = false;
    var n = b.querySelectorAll(".pvbar:not(.ft-filtered)").length;
    b.style.setProperty("--rows", n);
    b.classList.toggle("ft-filtered", !n);
  });

  var anyRows = container.querySelector(".pvbar") !== null;
  var anyShown = container.querySelector(".pvbar:not(.ft-filtered)") !== null;
  // while the history is still answering, an empty list isn't "nothing matches" yet
  var checking = unplayedOnly && (playedBusy > 0 || playedQueue.length > 0);
  container.classList.toggle("overFiltered", anyRows && !anyShown && !checking);
  if (unplayedOnly) renderUnplayedBar();
};

// ─── Merge / Copy Lists ──────────────────────────────────────────────────────

/**
 * Merge (copy) tracks from one playlist into another.
 * If source === dest, deduplicates instead.
 * If dest === -1, creates a new playlist copy.
 * @param {string} source     - Source list ID
 * @param {string} dest       - Destination list ID (or -1 for new)
 * @param {string} sourceName - Display name of the source list
 */
firetable.actions.mergeLists = function (source, dest, sourceName) {
  if (source === dest) {
    firetable.actions.removeDupesFromQueue(source);
    return;
  }
  if (dest == -1) {
    var newname = firetable.utilities.format_date(Date.now()) + " Copy of " + sourceName;
    dest = ftapi.actions.createList(newname);
    firetable.utilities.addPlaylistToPickers(dest, newname);
  }
  ftapi.actions.mergeLists(source, dest, firetable.actions.mergeFinished);
};

// ─── Queue From Link (Drag & Drop URLs) ─────────────────────────────────────

/**
 * Parse a YouTube or SoundCloud URL and add the track to the queue.
 * Called by the LinkGrabber when a URL is dragged onto the queue area.
 * @param {string} link - Full URL
 */
firetable.actions.extractYoutubeVideoId = function (link) {
  var url = String(link || "").trim();
  if (!url) return "";

  try {
    var parsed = new URL(url, window.location.href);
    var host = String(parsed.hostname || "").toLowerCase();

    if (host.indexOf("youtu.be") !== -1) {
      return parsed.pathname.replace(/^\/+/, "").split("/")[0];
    }

    if (host.indexOf("youtube.com") !== -1 || host.indexOf("youtube-nocookie.com") !== -1) {
      var vParam = parsed.searchParams.get("v");
      if (vParam) return vParam;

      var parts = parsed.pathname.split("/").filter(Boolean);
      if (parts[0] === "shorts" && parts[1]) return parts[1];
      if (parts[0] === "embed" && parts[1]) return parts[1];
      if (parts[0] === "watch" && parts[1]) return parts[1];
    }
  } catch (err) {
    firetable.debug && console.log("youtube id parse failed:", err);
  }

  var fallback = url.match(/(?:v=|youtu\.be\/|\/shorts\/|\/embed\/)([A-Za-z0-9_-]{11})/i);
  return fallback ? fallback[1] : "";
};

/**
 * Normalize dropped URLs from browser drag payloads.
 * Needed because some drags omit protocol (e.g. "www.youtube.com/..." or "//...").
 */
firetable.actions.normalizeQueueLink = function (link) {
  var out = String(link || "").trim();
  out = out.replace(/^["'<>\s]+|["'<>\s]+$/g, "");
  if (/^\/\//.test(out)) out = "https:" + out;
  if (!/^https?:\/\//i.test(out) && /^(www\.|(?:m\.)?youtube\.com\/|youtu\.be\/|soundcloud\.com\/)/i.test(out)) {
    out = "https://" + out;
  }
  return out;
};

/**
 * Queue YouTube by id with layered metadata fallbacks.
 * Why: the YouTube Data API can be unavailable or hang in some sessions; oEmbed keeps
 * artist/title labels working, and final ID fallback avoids silent no-op.
 */
firetable.actions.queueYoutubeWithFallback = function (youtubeId) {
  var settled = false;

  var queueFromTitle = function (id, rawTitle, rawArtist, description) {
    firetable.actions.queueTrack(id, firetable.utilities.youtubeTrackName(rawTitle || ("YouTube - " + id), rawArtist, description), MEDIA_YOUTUBE);
  };

  var queueFallback = function (reason) {
    if (settled) return;
    settled = true;
    firetable.debug && console.log("queueFromLink yt fallback:", reason);
    firetable.actions.queueTrack(youtubeId, "YouTube - " + youtubeId, MEDIA_YOUTUBE);
  };

  var queueFromOEmbed = function (reason) {
    $.ajax({
      url: "https://www.youtube.com/oembed",
      type: "GET",
      dataType: "json",
      data: { url: "https://www.youtube.com/watch?v=" + youtubeId, format: "json" },
      timeout: 5000,
      success: function (res) {
        if (settled) return;
        settled = true;
        queueFromTitle(youtubeId, res && res.title, res && res.author_name);
      },
      error: function () {
        queueFallback(reason + " + oembed error");
      }
    });
  };

  var queueFromResponse = function (response) {
    if (settled) return;
    var items = response && (response.items || (response.result && response.result.items));
    if (items && items.length) {
      settled = true;
      var item = items[0];
      queueFromTitle(item.id || youtubeId, item.snippet.title, item.snippet.channelTitle, item.snippet.description);
      return;
    }
    queueFromOEmbed("no items");
  };

  // If YouTube API hangs, still queue via oEmbed/title fallback.
  setTimeout(function () {
    queueFromOEmbed("metadata timeout");
  }, 4000);

  if (typeof ytAPI === "function") {
    ytAPI("videos", { id: youtubeId, part: "snippet", maxResults: 1 }, queueFromResponse);
    return;
  }

  queueFromOEmbed("no youtube api available");
};

firetable.actions.queueFromLink = function (link) {
  var incomingLink = firetable.actions.normalizeQueueLink(link);
  if (!incomingLink) return;

  var youtubeId = firetable.actions.extractYoutubeVideoId(incomingLink);
  if (youtubeId) {
    firetable.debug && console.log("yt");
    firetable.actions.queueYoutubeWithFallback(youtubeId);
  } else if (incomingLink.match(/soundcloud.com/i)) {
    firetable.debug && console.log("sc");
    firetable.actions.resolveSCLink(incomingLink, function (item) {
      if (item && item.kind === "track") {
        var parsed = firetable.utilities.parseArtistTitle(item.title, item.user.username);
        firetable.actions.queueTrack(item.id, parsed.artist + " - " + parsed.title, MEDIA_SOUNDCLOUD, false,
          firetable.utilities.soundCloudExtras(item));
      } else {
        firetable.actions.localChatResponse("That SoundCloud link isn't a track. Use Import to add a whole playlist.");
      }
    }, function (err) {
      firetable.actions.localChatResponse("Couldn't add that SoundCloud link: " + err.message);
    });
  }
};

// ─── SoundCloud API ──────────────────────────────────────────────────────────
//
// SoundCloud only answers OAuth-signed requests, so the browser can't call its
// API directly (the old SC.get() SDK calls now fail with 401). Everything goes
// through this site's own proxy (api/soundcloud.php) when it's set up. Link
// lookups and playlist imports fall back to the legacy thompsn.com proxy,
// which can't do keyword search.

/** True once the site proxy turns out to be missing or unconfigured. */
firetable.scProxyDown = false;

/** Build a rejected jQuery promise carrying {status, message, unavailable}. */
firetable.utilities.scReject = function (status, message, unavailable) {
  return $.Deferred().reject({ status: status, message: message, unavailable: !!unavailable }).promise();
};

/** Call api/soundcloud.php. Resolves with its JSON, rejects with an error object. */
firetable.actions.scProxy = function (params) {
  if (firetable.scProxyDown) return firetable.utilities.scReject(501, "SoundCloud proxy unavailable", true);
  return $.ajax({ url: SC_API_PROXY_URL, data: params, type: "GET", dataType: "json", timeout: 20000 })
    .then(null, function (xhr) {
      var apiMsg = xhr.responseJSON && xhr.responseJSON.error;
      // 404 / 405 / 501 / non-JSON (no PHP on this host) mean the proxy isn't
      // usable: stop trying it this session and fall back where possible.
      var down = xhr.status === 404 || xhr.status === 405 || xhr.status === 501 ||
        (!apiMsg && xhr.status !== 0 && xhr.status !== 429);
      if (down) {
        firetable.scProxyDown = true;
        console.warn("SoundCloud proxy (" + SC_API_PROXY_URL + ") unavailable:", apiMsg || (xhr.status + " " + xhr.statusText),
          "- see api/soundcloud-config.php.example to enable keyword search.");
      }
      return firetable.utilities.scReject(xhr.status, apiMsg || "Couldn't reach SoundCloud.", down || xhr.status === 0);
    });
};

/** GET the legacy proxy; it wraps results as {response: item} and returns {} when nothing matches. */
firetable.actions.scLegacy = function (url) {
  return $.ajax({ url: url, type: "GET", dataType: "json", timeout: 20000 }).then(
    function (res) {
      var item = res && res.response;
      return (item && item.id) ? item : firetable.utilities.scReject(404, "Not found on SoundCloud (it may be private or deleted).");
    },
    function (xhr) {
      return firetable.utilities.scReject(xhr.status, "Couldn't reach SoundCloud.");
    }
  );
};

/** Does this text look like a SoundCloud link? (soundcloud.com, www., m., on.) */
firetable.utilities.isSCLink = function (txt) {
  return /^\s*(?:https?:\/\/)?(?:(?:www|m|on)\.)?soundcloud\.com\/\S+/i.test(String(txt || ""));
};

/**
 * Keyword search.
 * @param {string} type - 'tracks' or 'playlists'
 * @param {string} q    - Search text
 * @returns {Promise<Array>} Matching tracks/playlists
 */
firetable.actions.scSearch = function (type, q) {
  return firetable.actions.scProxy({ action: "search", type: type, q: q, limit: SEARCH_MAX_RESULTS })
    .then(function (res) { return (res && res.collection) || []; }, function (err) {
      if (err.unavailable) {
        err.message = "SoundCloud keyword search isn't available right now. Paste a soundcloud.com link instead.";
      }
      return $.Deferred().reject(err);
    });
};

/**
 * Resolve a SoundCloud URL to track/playlist/user metadata.
 * @param {string}   link       - SoundCloud URL
 * @param {Function} [callback] - Called with the resolved item
 * @param {Function} [onError]  - Called with {status, message} on failure
 * @returns {Promise<Object>}
 */
firetable.actions.resolveSCLink = function (link, callback, onError) {
  var url = String(link || "").trim();
  var legacy = function () {
    var m = url.match(/^(?:https?:\/\/)?(?:(?:www|m)\.)?soundcloud\.com\/([^?#\s]+)/i);
    if (!m) {
      return firetable.utilities.scReject(400, "Short on.soundcloud.com links can't be looked up right now. Open the link and paste the full soundcloud.com address.");
    }
    // The legacy resolver takes the path as ?q=…, slashes intact.
    var path = m[1].replace(/\/+$/, "").split("/").map(function (seg) {
      try { seg = decodeURIComponent(seg); } catch (e) { /* keep as typed */ }
      return encodeURIComponent(seg);
    }).join("/");
    return firetable.actions.scLegacy(SC_RESOLVE_URL + "?q=" + path);
  };
  var p = firetable.actions.scProxy({ action: "resolve", url: url })
    .then(function (res) { return res.item; }, function (err) {
      return err.unavailable ? legacy() : $.Deferred().reject(err);
    });
  p.then(function (item) { if (callback) callback(item); }, function (err) {
    console.warn("SoundCloud resolve failed:", err.message);
    if (onError) onError(err);
  });
  return p;
};

/**
 * Fetch a playlist with its tracks (for import).
 * @param {string|number} id
 * @returns {Promise<Object>} Playlist with a .tracks array
 */
firetable.actions.scPlaylist = function (id) {
  return firetable.actions.scProxy({ action: "playlist", id: id })
    .then(function (res) { return res.item; }, function (err) {
      return err.unavailable
        ? firetable.actions.scLegacy(SC_PROXY_URL + "?type=playlists&q=" + encodeURIComponent(id))
        : $.Deferred().reject(err);
    });
};

// Playlist import: js/import.js (firetable.importer, firetable.actions.importList)

// ─── Tag Editing ─────────────────────────────────────────────────────────────

/**
 * Rename a track in the playlist on show, with Undo.
 * @param {jQuery} $p - its row in #mainqueue
 * @param {string} name - "Artist - Title"
 */
firetable.actions.renameQueueTrack = function ($p, name) {
  var key = $p.attr('data-key');
  var cid = $p.attr('data-cid');
  ftapi.actions.renameTrack(key, name, cid).then(function (old) {
    if (old === null) {
      firetable.ui.toast("That track has moved or gone. Nothing changed.", "error");
      return;
    }
    firetable.ui.toast("Renamed: " + name, "success", { action: { label: "Undo", fn: function () {
      ftapi.actions.renameTrack(key, old, cid);
    } } });
  }, function () {});
};

/** "Title - Artist" (how many uploads are named) → "Artist - Title", on a playlist row. */
firetable.actions.swapTrackTags = function ($p) {
  var tag = String($p.attr('data-tags') || '');
  var sep = tag.indexOf(' - ');
  if (sep < 1) return;
  firetable.actions.renameQueueTrack($p, tag.slice(sep + 3).trim() + ' - ' + tag.slice(0, sep).trim());
};

/**
 * Show the tag editor prompt on a history item.
 * @param {string} songid - data-key of the history item
 * @param {string} tag    - Current "Artist - Title" string
 */
firetable.actions.editTagsPrompt = function (songid, tag, anchorEl) {
  var popoverEl = document.getElementById('tagEditorPopover');
  if (popoverEl.matches(':popover-open')) popoverEl.hidePopover();
  firetable.tagEditNowPlaying = null;
  firetable.tagEditTarget = null;
  $('.pvbar.editing').removeClass('editing');
  // anchorEl's own row first: the same track can be in Recent more than once
  var $pvbar = anchorEl ? $(anchorEl).closest('.pvbar') : $();
  if (!$pvbar.length) $pvbar = $('.pvbar[data-key="' + songid + '"]').first();
  $pvbar.addClass('editing');
  firetable.editingPvbar = $pvbar;
  firetable.ui.openTagEditor(anchorEl || $pvbar.find('.edittags')[0], tag, 'bottom');
  firetable.debug && console.log('edit tags song id:', songid);
};

// ─── Queue item HTML builder ─────────────────────────────────────────────────

function buildQueueItemHTML(key, track, isPreview, pos) {
  // Names are plain text; decode ones older code saved HTML-escaped
  var trackName = firetable.utilities.decodeEntities(track.name || "Unknown");
  var safeTrackName = firetable.utilities.htmlEscape(trackName);
  // Shown as Title · Artist; the stored "Artist - Title" (data-tags) is unchanged
  var sep = trackName.indexOf(" - ");
  var showTitle = sep > 0 ? trackName.slice(sep + 3).trim() : trackName;
  var showArtist = sep > 0 ? trackName.slice(0, sep).trim() : "";
  var nameHtml = '<span class="q-name"><span class="q-title">' + firetable.utilities.htmlEscape(showTitle || trackName) + '</span>' +
    (showArtist ? '<span class="q-artist">' + firetable.utilities.htmlEscape(showArtist) + '</span>' : '') + '</span>';

  var trackSeconds = firetable.actions.parseTrackDurationSeconds(
    track.duration || track.length || track.dur || track.time ||
    track.seconds || track.msecs || track.ms || 0
  );
  var durationHtml = trackSeconds > 0
    ? '<span class="trackDuration">' + firetable.actions.formatTrackDuration(trackSeconds) + '</span>'
    : '';

  var isYT = String(track.type) === String(MEDIA_YOUTUBE);
  var artUrl = isYT
    ? 'https://i.ytimg.com/vi/' + track.cid + '/mqdefault.jpg'
    : (track.img || (firetable.imgCache && firetable.imgCache[track.cid]) || '');
  if (!artUrl && ftconfigs.defaultAlbumArtUrl) artUrl = ftconfigs.defaultAlbumArtUrl;
  var artStyle = artUrl ? ' style="background-image:url(' + firetable.utilities.htmlEscape(artUrl) + ')"' : '';
  var artClass = artUrl ? 'q-art' : 'q-art no-art';

  var trackUrl = firetable.utilities.htmlEscape(firetable.utilities.trackPageUrl(track));
  var platform = isYT ? 'YouTube' : 'SoundCloud';

  var flagHtml = '';
  if (track.flagged) {
    var flagLabel = 'broken', flagIcon = 'warning';
    if      (track.flagged.code === 2 || track.flagged.code === 5) { flagLabel = 'unavailable'; }
    else if (track.flagged.code === 3)  { flagLabel = 'blocked in the US'; }
    else if (track.flagged.code === 6)  { flagLabel = 'not embeddable'; }
    else if (track.flagged.code === 7)  { flagLabel = 'age restricted'; }
    else if (track.flagged.code === 8)  { flagLabel = 'broken (manual)'; }
    else if (track.flagged.code === 9)  { flagLabel = 'low audio quality'; flagIcon = 'disc_full'; }
    else if (track.flagged.code === 10) { flagLabel = 'offtheme'; flagIcon = 'flag'; }
    var flagTitle = firetable.utilities.htmlEscape(
      'Flagged as ' + flagLabel + ' on ' + firetable.utilities.format_date(track.flagged.date) + '. Click to remove flag.'
    );
    flagHtml = '<button type="button" class="track-warning" title="' + flagTitle + '" aria-label="' + flagTitle + '"><span class="material-symbols-filled" aria-hidden="true"> ' + flagIcon + ' </span></button>';
  }

  // Tags, when they matter: Next (the first song of the list you DJ from; shown
  // by CSS while this is that list), Broken, Remix
  var tagHtml = '';
  if (pos === 1) tagHtml += '<span class="q-tag q-next">Next</span>';
  if (track.flagged) {
    var code = track.flagged.code;
    tagHtml += '<span class="q-tag q-broken">' + (code === 9 ? 'Low audio' : code === 10 ? 'Off theme' : 'Broken') + '</span>';
  }
  if (firetable.utilities.isRemixName(trackName)) tagHtml += '<span class="q-tag q-remix">Remix</span>';

  // A working copy on YouTube Music the bot found (#swap): one tap to swap it in
  var swap = firetable.utilities.activeSwap(track);
  var swapHtml = '';
  if (swap) {
    var swapTitle = firetable.utilities.htmlEscape('Swap for ' + swap.artist + ' - ' + swap.title + ' (' + firetable.utilities.swapWhat(swap) + ')');
    swapHtml = '<button type="button" class="material-symbols-outlined row-icon swapsong" title="' + swapTitle + '" aria-label="' + swapTitle + '" aria-haspopup="dialog">swap_horiz</button>';
  }

  var picked = !!(firetable.queueSel && firetable.queueSel[key]);
  return (
    '<div class="pvbar' + (isPreview ? ' previewing' : '') + (swap ? ' has-swap' : '') + (picked ? ' is-picked' : '') + (track.busStop ? ' is-busstop' : '') + '" id="pvbar' + key + '"' +
    ' data-key="' + key + '" data-type="' + track.type + '"' +
    ' data-cid="' + firetable.utilities.htmlEscape(String(track.cid)) + '"' +
    ' data-tags="' + safeTrackName + '" data-broken="' + (track.flagged ? '1' : '0') + '"' +
    ' data-track-seconds="' + (trackSeconds || '') + '">' +
    '<div class="pvbarWrap">' +
    '<input type="checkbox" class="q-check" aria-label="Select ' + firetable.utilities.htmlEscape(showTitle || trackName) + '"' + (picked ? ' checked' : '') + ' />' +
    '<div class="' + artClass + '"' + artStyle + '></div>' +
    '<button type="button" id="pv' + key + '" class="material-symbols-filled previewicon" aria-label="' + (isPreview ? 'Stop the preview' : 'Preview') + '">' + (isPreview ? '&#xE034;' : '&#xE037;') + '</button>' +
    (track.flagged ? flagHtml : '<span class="track-warning"></span>') +
    (pos ? '<span class="q-num" aria-hidden="true">' + pos + '</span>' : '') +
    '<div class="listwords">' + nameHtml + tagHtml + durationHtml + (track.from === "discover" ? '<span class="pl-from" title="Saved from Discover">Discover</span>' : '') + '</div>' +
    // The row's actions, in the order they're on screen, so Tab goes through
    // them that way. First Delete, Add, Open and Bottom, which ⋮ has too: a
    // computer with a mouse shows them on the row under the pointer or
    // holding the keyboard's focus, so the rest of the time the name has
    // their room. Last on every row, and never moved when those four come
    // up: × while the tags are being edited, ⇄ (when there's a swap), Top
    // and ⋮ (css/looks.css, "Playlist rows' actions").
    '<button type="button" class="material-symbols-outlined row-icon deletesong" title="Delete track" aria-label="Delete track">delete</button>' +
    '<button type="button" class="material-symbols-outlined row-icon histeal" title="Add to playlist" aria-label="Add to playlist">playlist_add</button>' +
    // Same "open the song" icon as the player bar's, whichever site it's on
    '<a class="material-symbols-outlined row-icon tracklink-btn" target="_blank" rel="noopener" href="' + trackUrl + '" title="Open on ' + platform + '" aria-label="Open on ' + platform + '">open_in_new</a>' +
    '<button type="button" class="material-symbols-outlined row-icon bottomsongs" title="Send to bottom" aria-label="Send to bottom">vertical_align_bottom</button>' +
    '<button type="button" class="material-symbols-outlined row-icon closeeditor" title="Close tags editor" aria-label="Close tags editor">close</button>' +
    swapHtml +
    '<button type="button" class="material-symbols-outlined row-icon bumpsongs" title="Send to top" aria-label="Send to top">vertical_align_top</button>' +
    '<button type="button" class="material-symbols-outlined row-icon row-more" title="More" aria-label="More track options" aria-haspopup="menu" aria-expanded="false">more_vert</button>' +
    '</div></div>'
  );
}

// ─── Playlist Event Binding ──────────────────────────────────────────────────

/**
 * Set up the playlistChanged event handler and queue-related UI bindings.
 * Called once from firetable.ui.init().
 */
/**
 * Mark the playlist on screen when it's the one you DJ from, so its first
 * song shows Next (#mainqueue.is-djlist).
 */
firetable.ui.markDjList = function () {
  var me = window.ftapi && ftapi.users && ftapi.users[ftapi.uid];
  var dj = String((window.ftapi && ftapi.selectedListThing) || (me && me.selectedList) || "0");
  var shown = String(firetable._queueList != null ? firetable._queueList : (document.getElementById("listpicker").value || "0"));
  document.getElementById("mainqueue").classList.toggle("is-djlist", dj === shown);
  // ...and the crate's DJ switch beside its picker says so (js/dj-switch.js)
  firetable.ui.drawDjSwitch(dj === shown);
};

/** Track count (and flagged count) in the playlist picker, after the name (#210, #226). */
firetable.ui.renderListCount = function (tracks, listID) {
  if (listID == null) listID = firetable.viewListID || firetable.ui.shownList() || "0";
  var s = firetable.utilities.listStats(tracks, listID);
  firetable.liveCountID = String(listID);
  firetable.ui.setListCount(listID, s);
  var label = s.n.toLocaleString() + (s.n === 1 ? " track" : " tracks") + (s.broken ? ", " + s.broken.toLocaleString() + " flagged" : "") +
    (s.swaps ? ", " + s.swaps.toLocaleString() + (s.swaps === 1 ? " swap" : " swaps") + " ready" : "");
  $("#listpicker").attr("title", label);
  firetable.ui.renderSwapBar(tracks);
};

/** Rows per block in the playlist (see .pvchunk in looks.css). */
firetable.ui.QUEUE_BLOCK = 100;

/**
 * Wrap queue rows' HTML in one block.
 * @param {string} rowsHtml - Rows from buildQueueItemHTML
 * @param {number} count    - How many rows
 * @returns {string}
 */
firetable.ui.queueBlockHTML = function (rowsHtml, count) {
  return '<div class="pvchunk" style="--rows:' + count + '">' + rowsHtml + '</div>';
};

firetable.ui.setupPlaylistEvents = function () {

  // ── Drag to reorder (mouse, touch: hold a row, keyboard: Alt+↑/↓) ──
  // Rows sit in blocks (.pvchunk), and a row can be dropped into any block.
  firetable.utilities.dragSort(document.getElementById('mainqueue'), {
    items: '.pvbar',
    cancel: 'button, a, input, textarea, select, label, [contenteditable], .edittags',
    keys: true,
    // off while the list is sorted for viewing: a drop there has no play-order meaning
    disabled: function () {
      return (firetable.queueSort && firetable.queueSort !== "order") || $('#mainqueue').hasClass('cr-selecting');
    },
    onStart: function (row) {
      var block = row.closest('.pvchunk');
      if (block) block.classList.add('sort-src');
    },
    onEnd: function () {
      $('#mainqueue > .pvchunk.sort-src').removeClass('sort-src');
    },
    onUpdate: function () {
      firetable.debug && console.log("UPDATE");
      firetable.actions.updateQueue();
    }
  });

  // ── Delegated event handlers — set up once, work for all current and future items ──
  $('#mainqueue')
    .on('click', '.previewicon', function () {
      var $p = $(this).closest('.pvbar');
      firetable.actions.pview($p.attr('data-key'), false, $p.attr('data-type'));
    })
    .on('click', '.bumpsongs', function () {
      var $p = $(this).closest('.pvbar');
      firetable.actions.bumpSongInQueue($p.attr('data-key'), $p.attr('data-cid'));
    })
    .on('click', '.bottomsongs', function () {
      var $p = $(this).closest('.pvbar');
      var oldID = $p.attr('data-key');
      ftapi.actions.moveTrackToBottom(oldID, function (newID) {
        if (firetable.preview && firetable.preview === oldID) {
          firetable.preview = newID;
          firetable.ui.previewIcon('pv' + newID, true);
        }
      }, $p.attr('data-cid'));
    })
    .on('click', '.track-warning', function () {
      var $p = $(this).closest('.pvbar');
      ftapi.actions.unflagTrack($p.attr('data-key'));
      $p.attr('data-broken', '0');
      $(this).replaceWith('<span class="track-warning"></span>');
    })
    .on('click', '.deletesong', function () {
      var popoverEl = document.getElementById('deleteSongPopover');
      var $p = $(this).closest('.pvbar');
      if (popoverEl && popoverEl.matches(':popover-open') && firetable.deletingPvbar && firetable.deletingPvbar.is($p)) {
        popoverEl.hidePopover();
        return;
      }
      firetable.actions.deleteSongPrompt($p.attr('data-key'), $p.attr('data-tags') || $p.find('.listwords').text(), $p.attr('data-type'), this);
    })
    .on('click', '.edittags', function () {
      var popoverEl = document.getElementById('tagEditorPopover');
      var $p = $(this).closest('.pvbar');
      if (popoverEl.matches(':popover-open') && firetable.editingPvbar && firetable.editingPvbar.is($p)) {
        popoverEl.hidePopover();
      } else {
        firetable.actions.editTagsPrompt($p.attr('data-key'), $p.attr('data-tags') || $p.find('.listwords').text(), this);
      }
    })
    .on('click', '.closeeditor', function () {
      document.getElementById('tagEditorPopover').hidePopover();
    })
    .on('click', '.histeal', function () {
      firetable.actions.openStealPicker(this, queueRowTarget($(this).closest('.pvbar')));
    })
    .on('click', '.swapsong', function () {
      var $p = $(this).closest('.pvbar');
      firetable.actions.swapPrompt($p.attr('data-key'), this);
    })
    .on('click', '.row-more', function () {
      openTrackMenu(this);
    });

  /** Track info used by the "add to playlist" picker for a playlist row. */
  function queueRowTarget($p) {
    var track = (firetable.queue && firetable.queue[$p.attr('data-key')]) || {};
    return {
      cid: $p.attr('data-cid'),
      type: $p.attr('data-type'),
      title: $p.attr('data-tags') || $p.find('.listwords').text(),
      img: track.img || '',
      url: track.url || ''
    };
  }

  // ── Each row's ⋮ menu (Send to bottom, Add to playlist, Open, Delete and the rest) ──
  var trackMenuEl = document.getElementById('trackMenuPopover');
  // its items come from the one song menu (firetable.songMenu, 2.8)
  trackMenuEl.querySelector('.ft-menu').innerHTML = firetable.songMenu.html(
    ['sheet', 'add', 'open', 'copy', 'tags', 'swaptags', 'swap', 'bottom', 'delsearch', 'delete']);

  function openTrackMenu(btn) {
    var $p = $(btn).closest('.pvbar');
    if (trackMenuEl.matches(':popover-open')) {
      var sameRow = firetable.trackMenuRow && firetable.trackMenuRow.is($p);
      trackMenuEl.hidePopover();
      if (sameRow) return;
    }
    firetable.trackMenuRow = $p;
    firetable.trackMenuBtn = btn;
    var $link = $p.find('.tracklink-btn');
    var $menu = $(trackMenuEl);
    $menu.find('[data-act="open"]').attr('href', $link.attr('href') || '#');
    $menu.find('.ft-menu-open-label').text($link.attr('title') || 'Open track');
    $menu.find('[data-act="swap"]').prop('hidden', !$p.hasClass('has-swap'));
    $menu.find('[data-act="swaptags"]').prop('hidden', String($p.attr('data-tags') || '').indexOf(' - ') < 1);
    $menu.find('[data-act="copy"]').prop('hidden', !/^https?:/.test($link.attr('href') || ''));
    $(btn).addClass('on').attr('aria-expanded', 'true');
    trackMenuEl.style.visibility = 'hidden';
    trackMenuEl.showPopover();
    firetable.ui.positionPopover(btn, trackMenuEl, document.getElementById('trackMenuArrow'), 'bottom-end').then(function () {
      var first = trackMenuEl.querySelector('[role="menuitem"]');
      if (first) first.focus();
    });
  }

  trackMenuEl.addEventListener('toggle', function (e) {
    if (e.newState === 'closed' && firetable.trackMenuBtn) {
      $(firetable.trackMenuBtn).removeClass('on').attr('aria-expanded', 'false');
    }
  });

  $(trackMenuEl)
    .on('click', '[data-act]', function (e) {
      var act = $(this).attr('data-act');
      var $p = firetable.trackMenuRow;
      var btn = firetable.trackMenuBtn;
      trackMenuEl.hidePopover();
      if (!$p || !$p.length) return;
      if (act === 'open') return; // the link opens the track itself
      e.preventDefault();
      if (act === 'bottom') {
        $p.find('.bottomsongs').trigger('click');
      } else if (act === 'add') {
        firetable.actions.openStealPicker(btn, queueRowTarget($p));
      } else if (act === 'delete') {
        firetable.actions.deleteSongPrompt($p.attr('data-key'), $p.attr('data-tags') || $p.find('.listwords').text(), $p.attr('data-type'), btn);
      } else if (act === 'swap') {
        firetable.actions.swapPrompt($p.attr('data-key'), btn);
      } else if (act === 'tags') {
        firetable.actions.editTagsPrompt($p.attr('data-key'), $p.attr('data-tags') || $p.find('.listwords').text(), btn);
      } else if (act === 'swaptags') {
        firetable.actions.swapTrackTags($p);
      } else if (act === 'copy') {
        firetable.songMenu.copyLink($p.find('.tracklink-btn').attr('href'));
      } else if (act === 'sheet') {
        var tr = queueRowTarget($p);
        firetable.songMenu.sheet(tr.cid, tr.type, tr.title, tr.url, tr.img);
      } else if (act === 'delsearch') {
        firetable.actions.deleteSongAndSearch($p.attr('data-key'), $p.attr('data-tags') || '', $p.attr('data-type'));
      }
    })
    .on('keydown', function (e) {
      var $items = $(trackMenuEl).find('[role="menuitem"]:not([hidden])');
      var idx = $items.index($items.filter(':focus'));
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        $items.eq((idx + 1) % $items.length).focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        $items.eq((idx - 1 + $items.length) % $items.length).focus();
      }
    });

  // ── Row spacing for off-screen blocks (--q-pitch, see .pvchunk in looks.css) ──
  // Measured from the list's first row whenever its size changes (density
  // setting, fonts loading, the tab being shown), in the frame after: read
  // straight away, it made the browser style and lay out the whole list again
  // before the frame that shows it (the list moving between Live and Discover).
  var queueEl = document.getElementById('mainqueue');
  var pitchObserver = typeof ResizeObserver !== 'undefined' && new ResizeObserver(firetable.utilities.oncePerFrame(function (entries) {
    var row = entries[0].target;
    var h = row.offsetHeight;
    if (!h || !row.isConnected) return;
    var cs = getComputedStyle(row);
    // neighbouring rows' margins collapse into one
    var pitch = h + Math.max(parseFloat(cs.marginTop) || 0, parseFloat(cs.marginBottom) || 0);
    queueEl.style.setProperty('--q-pitch', pitch + 'px');
  }));
  function watchRowPitch() {
    if (!pitchObserver) return;
    pitchObserver.disconnect();
    var first = queueEl.querySelector('.pvbar');
    if (first) pitchObserver.observe(first);
  }

  // ── Playlist changed: re-render the queue ──
  ftapi.events.on("playlistChanged", function (okdata, listID) {
    firetable.saved.setOpen(okdata, listID);
    firetable.queue = okdata;
    firetable._queueList = listID;
    firetable.ui.renderListCount(okdata, listID);
    renderQueue(okdata, listID);
  });

  ftapi.events.on("djListChanged", function () { firetable.ui.markDjList(); });
  // the room playing a song: it's played here now, whatever the history said
  ftapi.events.on("newSong", function (s) { if (s && s.cid) firetable.actions.notePlayedHere(s.type, s.cid); });

  /** Draw the playlist on screen, in play order or the view-only sort. */
  function renderQueue(okdata, listID) {
    // Each render gets a number; chunks from an older render stop when a
    // newer one starts, so stale rows never get appended to the new list.
    var renderGen = firetable._queueRenderGen = (firetable._queueRenderGen || 0) + 1;

    var container = document.getElementById('mainqueue');
    var keys = firetable.actions.sortedQueueKeys(okdata);
    // each row's place in the play order (the number shown), sorted or not
    var posOf = {};
    if (okdata) Object.keys(okdata).forEach(function (k, n) { posOf[k] = n + 1; });
    firetable.ui.markDjList();

    // Is this an update to the playlist already on screen (send to top/bottom,
    // delete, reorder, add) rather than a playlist being opened?
    var listKey = String(listID);
    var isUpdate = firetable._queueShownList === listKey &&
      container.querySelector('.pvbar') !== null;
    // another list: what was ticked in the last one doesn't carry over
    if (firetable._queueShownList != null && firetable._queueShownList !== listKey && firetable.actions.clearQueueSelection) firetable.actions.clearQueueSelection();
    // drop ticks for songs no longer in the list
    if (firetable.queueSel) Object.keys(firetable.queueSel).forEach(function (k) { if (!okdata || !okdata[k]) delete firetable.queueSel[k]; });
    firetable._queueShownList = listKey;

    if (!keys.length) {
      // an empty playlist says so and offers the two ways to fill it; a new
      // member's empty library offers to bring their playlists (1.19)
      var lists = firetable.allPlaylists || {};
      var newLibrary = String(listID) === "0" && !Object.keys(lists).some(function (id) { return lists[id] && lists[id].list && Object.keys(lists[id].list).length; });
      container.innerHTML = '<div class="q-empty">' +
        '<i class="material-symbols-outlined" aria-hidden="true">' + (newLibrary ? 'library_music' : 'queue_music') + '</i>' +
        '<h3>' + (newLibrary ? 'Bring your playlists' : 'This playlist is empty') + '</h3>' +
        '<p>' + (newLibrary ? 'Import a playlist from YouTube or SoundCloud, or find songs one by one. What you play for the room comes from here.'
          : 'Add songs with Find tracks, or import a playlist from YouTube or SoundCloud.') + '</p>' +
        '<div class="q-emptyActs"><button type="button" class="butt darkbutt q-emptyImport"><i class="material-symbols-outlined" aria-hidden="true">download</i>Import a playlist</button>' +
        '<button type="button" class="butt graybutt q-emptyFind"><i class="material-symbols-outlined" aria-hidden="true">add</i>Find tracks</button></div></div>';
      firetable.actions.filterQueue('');
      return;
    }

    // Updates: redraw every row in one pass and keep the scroll position, so
    // the list doesn't collapse to 30 rows and visibly re-grow.
    var FIRST = isUpdate ? keys.length : Math.min(30, keys.length);
    var scroller = document.getElementById('queuelist');
    var keepScroll = isUpdate && scroller ? scroller.scrollTop : null;
    var BLOCK = firetable.ui.QUEUE_BLOCK;
    var html = '', block = '';
    for (var i = 0; i < FIRST; i++) {
      var k = keys[i];
      block += buildQueueItemHTML(k, okdata[k], k === firetable.preview, posOf[k]);
      if ((i + 1) % BLOCK === 0 || i === FIRST - 1) {
        html += firetable.ui.queueBlockHTML(block, (i % BLOCK) + 1);
        block = '';
      }
    }
    container.innerHTML = html;
    watchRowPitch();

    firetable.actions.filterQueue($('#queueFilter').val() || '');

    if (keepScroll !== null) scroller.scrollTop = keepScroll;

    if (keys.length <= FIRST) return;

    // Render remaining items in idle-time batches (one block each) to keep
    // the first paint fast
    var CHUNK = BLOCK;
    var idx = FIRST;
    var schedule = window.requestIdleCallback
      ? function (fn) { requestIdleCallback(fn, { timeout: 300 }); }
      : function (fn) { setTimeout(fn, 0); };

    function renderNextChunk() {
      if (renderGen !== firetable._queueRenderGen) return; // superseded
      var end = Math.min(idx + CHUNK, keys.length);
      var frag = document.createDocumentFragment();
      var tmp = document.createElement('div');
      var chunkHtml = '';
      for (var j = idx; j < end; j++) {
        var ck = keys[j];
        chunkHtml += buildQueueItemHTML(ck, okdata[ck], ck === firetable.preview, posOf[ck]);
      }
      tmp.innerHTML = firetable.ui.queueBlockHTML(chunkHtml, end - idx);
      var newRows = Array.prototype.slice.call(tmp.firstChild.children);
      while (tmp.firstChild) frag.appendChild(tmp.firstChild);
      container.appendChild(frag);
      idx = end;
      // Apply the active filter to just the newly added rows
      if (firetable.actions.queueFilterActive()) {
        firetable.actions.filterQueue($('#queueFilter').val() || '', newRows);
      }
      if (idx < keys.length) schedule(renderNextChunk);
    }

    schedule(renderNextChunk);
  }

  // ── Sort (#cr-sort): view only. The list is shown by artist or title; the
  // play order isn't touched, and dragging is off until it's back. ──
  var sortMenu = document.getElementById("cr-sortMenu");
  var sortBtn = document.getElementById("cr-sort");
  var SORT_NAMES = { order: "Your order", artist: "Artist", title: "Title" };
  function setSort(by) {
    by = SORT_NAMES[by] ? by : "order";
    var changed = by !== firetable.queueSort;
    firetable.queueSort = by;
    var sorted = by !== "order";
    $('input[name="cr-sortBy"][value="' + by + '"]').prop("checked", true);
    $("#mainqueue").toggleClass("cr-sorted", sorted);
    $("#cr-sortBar").prop("hidden", !sorted);
    $("#cr-sortBarText").text(sorted ? "Showing by " + SORT_NAMES[by].toLowerCase() + ". Your play order hasn't changed." : "");
    if (sortBtn) {
      sortBtn.classList.toggle("is-on", sorted);
      sortBtn.setAttribute("aria-label", "Sort: " + SORT_NAMES[by]);
    }
    $("#tip-cr-sort").text(sorted ? "Sort: " + SORT_NAMES[by] : "Sort");
    if (changed && firetable.queue) {
      firetable._queueShownList = null; // draw it fresh, from the top
      var scroller = document.getElementById("queuelist");
      if (scroller) scroller.scrollTop = 0;
      renderQueue(firetable.queue, firetable._queueList);
    }
  }
  firetable.actions.setQueueSort = setSort;
  $(document).on("change", 'input[name="cr-sortBy"]', function () {
    setSort(this.value);
    if (sortMenu && sortMenu.matches(":popover-open")) sortMenu.hidePopover();
  });
  $("#cr-sortBack").on("click", function () {
    setSort("order");
    if (sortBtn) sortBtn.focus();
  });
  if (sortMenu && sortBtn) {
    sortMenu.addEventListener("toggle", function (e) {
      var open = e.newState === "open";
      sortBtn.classList.toggle("on", open);
      sortBtn.setAttribute("aria-expanded", String(open));
      if (!open) return;
      sortMenu.style.visibility = "hidden";
      firetable.ui.positionPopover(sortBtn, sortMenu, document.getElementById("cr-sortArrow"), "bottom-end").then(function () {
        var on = sortMenu.querySelector("input:checked") || sortMenu.querySelector("input");
        if (on) on.focus();
      });
    });
  }
  setSort("order");

  // ── Select several (#cr-select): tick songs, then Top, Bottom, Copy to… or
  // Delete them together (#cr-bulk). Dragging is off meanwhile. ──
  var bulk = document.getElementById("cr-bulk");
  var selBtn = document.getElementById("cr-select");
  var lastPicked = null;
  /** The ticked songs' keys, in play order. */
  function pickedKeys() {
    var sel = firetable.queueSel || {};
    return Object.keys(firetable.queue || {}).filter(function (k) { return sel[k]; });
  }
  function resetDelete() {
    $("#cr-bulkDelete").removeClass("confirming").find("span").text("Delete");
  }
  function renderBulk() {
    var n = pickedKeys().length;
    var shown = $("#mainqueue .pvbar:not(.ft-filtered)").length;
    $("#cr-bulkCount").text(n + " selected");
    $("#cr-bulkAll").prop("checked", n > 0 && n >= shown).prop("indeterminate", n > 0 && n < shown);
    $("#cr-bulkTop, #cr-bulkBottom, #cr-bulkCopy, #cr-bulkDelete").prop("disabled", !n);
    resetDelete();
  }
  function setPicked(row, on) {
    var key = row.getAttribute("data-key");
    firetable.queueSel = firetable.queueSel || {};
    if (on) firetable.queueSel[key] = true; else delete firetable.queueSel[key];
    row.classList.toggle("is-picked", on);
    var box = row.querySelector(".q-check");
    if (box) box.checked = on;
  }
  function setSelecting(on) {
    $("#mainqueue").toggleClass("cr-selecting", on);
    if (bulk) bulk.hidden = !on;
    if (selBtn) {
      selBtn.classList.toggle("is-on", on);
      selBtn.setAttribute("aria-pressed", String(on));
    }
    if (!on) {
      firetable.queueSel = {};
      $("#mainqueue .pvbar.is-picked").removeClass("is-picked").find(".q-check").prop("checked", false);
    }
    lastPicked = null;
    renderBulk();
  }
  firetable.actions.clearQueueSelection = function () { setSelecting(false); };
  firetable.actions.setQueueSelecting = setSelecting;
  $(selBtn).on("click", function () { setSelecting(!$("#mainqueue").hasClass("cr-selecting")); });
  $("#cr-bulkDone").on("click", function () {
    setSelecting(false);
    if (selBtn) selBtn.focus();
  });
  // a tick, or a tap on the row anywhere but a button; Shift takes the rows between
  $("#mainqueue").on("click", ".pvbar", function (e) {
    if (!$("#mainqueue").hasClass("cr-selecting")) return;
    var onBox = $(e.target).is(".q-check");
    if (!onBox && $(e.target).closest("button, a, input, label").length) return;
    var row = this;
    var on = onBox ? e.target.checked : !row.classList.contains("is-picked");
    if (e.shiftKey && lastPicked && lastPicked.isConnected) {
      var rows = $("#mainqueue .pvbar:not(.ft-filtered)").get();
      var a = rows.indexOf(lastPicked), b = rows.indexOf(row);
      if (a > -1 && b > -1) rows.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(function (r) { setPicked(r, on); });
    }
    setPicked(row, on);
    lastPicked = row;
    renderBulk();
  });
  $("#cr-bulkAll").on("change", function () {
    var on = this.checked;
    $("#mainqueue .pvbar:not(.ft-filtered)").each(function () { setPicked(this, on); });
    renderBulk();
  });
  function bulkMove(where) {
    var keys = pickedKeys();
    if (!keys.length) return;
    ftapi.actions.moveTracks(keys, where, firetable.preview, function (changePV) {
      if (changePV) firetable.preview = changePV;
    }, function (err, moves) {
      if (err || !moves) return;
      // the same songs stay ticked, under their new keys
      var next = {};
      keys.forEach(function (k) { if (moves[k]) next[moves[k]] = true; });
      firetable.queueSel = next;
      $("#mainqueue .pvbar").each(function () {
        var on = !!next[this.getAttribute("data-key")];
        this.classList.toggle("is-picked", on);
        var box = this.querySelector(".q-check");
        if (box) box.checked = on;
      });
      renderBulk(); // no toast: the rows move in view, and a toast would cover this bar
    });
  }
  $("#cr-bulkTop").on("click", function () { bulkMove("top"); });
  $("#cr-bulkBottom").on("click", function () { bulkMove("bottom"); });
  $("#cr-bulkCopy").on("click", function () {
    var list = firetable.queue || {};
    var many = pickedKeys().map(function (k) {
      var t = list[k];
      return { cid: t.cid, type: t.type, title: firetable.utilities.decodeEntities(t.name || ""), img: t.img || "", url: t.url || "" };
    });
    if (many.length) firetable.actions.openStealPicker(this, { many: many }, "top");
  });
  $("#cr-bulkDelete").on("click", function () {
    var $b = $(this);
    var keys = pickedKeys();
    if (!keys.length) return;
    if (!$b.hasClass("confirming")) {
      $b.addClass("confirming").find("span").text("Delete " + keys.length + (keys.length === 1 ? " song?" : " songs?"));
      return;
    }
    resetDelete();
    var ref = ftapi.queueRef;
    ftapi.actions.removeTracks(keys).then(function (gone) {
      firetable.queueSel = {};
      renderBulk();
      if (!gone.length) return;
      firetable.ui.toast("Deleted " + gone.length + (gone.length === 1 ? " song." : " songs."), "success", { action: { label: "Undo", fn: function () {
        ftapi.actions.restoreTracks(ref, gone, function (err) {
          if (err) firetable.ui.toast("Couldn't put them back. Try again in a moment.", "error");
        });
      } } });
    }, function (err) {
      console.error("[firetable] deleting songs failed:", err);
      firetable.ui.toast("Couldn't delete those songs. Try again in a moment.", "error");
    });
  });
  $(bulk).on("click", "button:not(#cr-bulkDelete)", resetDelete);
  $(document).on("keydown", function (e) {
    if (e.key !== "Escape" || !$("#mainqueue").hasClass("cr-selecting")) return;
    if (document.querySelector(":popover-open, dialog[open]")) return;
    var t = e.target;
    if (!(t === document.body || (t.closest && t.closest("#queuelist, #queueControls, #cr-bulk")))) return;
    setSelecting(false);
  });
  setSelecting(false);

  // ── Queue filter input ──
  // "input" covers typing, paste, cut, undo and the search box's clear (X)
  // button. Bursts of input are folded into one filter pass per frame.
  var queueFilterFrame = 0;
  $("#queueFilter").on("input search", function () {
    if (queueFilterFrame) return;
    queueFilterFrame = requestAnimationFrame(function () {
      queueFilterFrame = 0;
      firetable.actions.filterQueue($("#queueFilter").val() || "");
    });
  });
  $("#queueFilterRemixOnly").on("change", function () {
    firetable.actions.filterQueue($("#queueFilter").val() || "");
  });
  $("#queueFilterBrokenOnly").on("change", function () {
    firetable.actions.filterQueue($("#queueFilter").val() || "");
  });

  // ── Shuffle button ──
  $("#shuffleQueue").off('click.shuffleQueueConfirm').on('click.shuffleQueueConfirm', function () {
    firetable.actions.shuffleQueuePrompt(this);
  });

  // ── Add-to-queue toggle ──
  $("#addToQueueBttn").on("click", firetable.ui.showSearchPanel);

  // ── Cancel search / back to queue ──
  $("#cancelqsearch").on("click", function () {
    firetable.ui.showQueuePanel();
    firetable.utilities.cancelSearchPreview();
  });

  // ── Create new playlist ──
  $("#plmaker").on("keyup", function (e) {
    if (e.key === 'Escape') {
      $(this).val('');
      exitCreateMode();
      return;
    }
    if (e.which !== 13) return;
    var val = $(this).val();
    if (val) {
      var listid = ftapi.actions.createList(val);
      firetable.utilities.addPlaylistToPickers(listid, val);
      firetable.ui.pickList(listid);
      firetable.actions.djFrom(listid); // a new list is the one you DJ from, as it always was, and the toast says so now
      $(this).val('');
      exitCreateMode();
    }
  });

  function enterCreateMode() {
    $("#listpicker").hide();
    $("#plmanager").css("display", "flex");
    $("#queueControls").addClass("cr-creating"); // the toolbar gives way to Cancel (CSS)
    $("#plAddLauncher").next(".ft-tip").text("Cancel Create Playlist");
    $("#plAddLauncher i").text("close");
    $("#mainqueuestuff, #filterMachine").css("display", "none");
    $("#plmaker").focus();
  }

  function exitCreateMode() {
    $("#plmanager").css("display", "none");
    $("#listpicker").show();
    $("#queueControls").removeClass("cr-creating");
    $("#plAddLauncher").next(".ft-tip").text("New / Import playlist");
    $("#plAddLauncher i").text("add");
    $("#mainqueuestuff, #filterMachine").css("display", "block");
  }

  // ── Delete playlist ──
  $("#pldeleteButton").on("click", function () {
    var val = $("#listpicker").val();
    if (!val || val === "0") return;
    firetable.debug && console.log('playlist delete:', val);
    firetable.actions.deleteLists([val]);
    document.getElementById("deletePromptBox").close();
    $("#deleteConfirmInput").val('');
    $("#pldeleteButton").prop('disabled', true);
  });

  // ── Delete confirm input live check ──
  $("#deleteConfirmInput").on("input", function () {
    var target = $("#deleteConfirmTarget").text();
    $("#pldeleteButton").prop('disabled', $(this).val() !== target);
  });

  // ── Delete launcher ──
  /** Delete this playlist (its button, and the playlist's ⋮): you type the list's name to confirm. */
  function openDeletePrompt() {
    var pick = document.getElementById("listpicker");
    if (!pick.value || pick.value === "0") return; // nothing to delete
    // its name alone (the option's data-name): the option's words add its count
    document.getElementById("deleteConfirmTarget").textContent = pick.options[pick.selectedIndex].getAttribute("data-name");
    document.getElementById("deleteConfirmInput").value = "";
    document.getElementById("pldeleteButton").disabled = true;
    document.getElementById("deletePromptBox").showModal();
  }
  var delLauncher = document.getElementById("plDeleteLauncher");
  if (delLauncher) delLauncher.addEventListener("click", openDeletePrompt);

  // ── Add-new popover toggle ──
  function openPlAddMenu() {
    var $pop = $("#plAddPopover");
    var btn = $("#plAddLauncher");
    $pop.addClass('show');
    btn.attr('aria-expanded', 'true');
    var btnOffset = btn.offset();
    $pop.css({
      top: btnOffset.top + btn.outerHeight() + 4,
      left: btnOffset.left + btn.outerWidth() - $pop.outerWidth()
    });
    $pop.find('[role=menuitem]').first().focus();
  }

  function closePlAddMenu(returnFocus) {
    $("#plAddPopover").removeClass('show');
    $("#plAddLauncher").attr('aria-expanded', 'false');
    if (returnFocus) $("#plAddLauncher").focus();
  }

  $("#plAddLauncher").on("click", function (e) {
    e.stopPropagation();
    // If we're in create mode, this button acts as cancel
    if ($("#plmanager").is(":visible")) {
      $("#plmaker").val('');
      exitCreateMode();
      return;
    }
    var $pop = $("#plAddPopover");
    if ($pop.hasClass('show')) {
      closePlAddMenu(true);
      return;
    }
    // Show first so outerWidth() is measurable, then position
    openPlAddMenu();
  });

  $("#plAddPopover").on("keydown", function (e) {
    var $items = $(this).find('[role=menuitem]');
    var $focused = $items.filter(':focus');
    var idx = $items.index($focused);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      $items.eq((idx + 1) % $items.length).focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      $items.eq((idx - 1 + $items.length) % $items.length).focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      $items.first().focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      $items.last().focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePlAddMenu(true);
    } else if (e.key === 'Tab') {
      closePlAddMenu(false);
    }
  });

  $(document).on("click.plAddPopover", function () {
    closePlAddMenu(false);
  });

  $("#plAddPopover").on("click", function (e) {
    e.stopPropagation();
  });

  // ── Popover: Create Playlist ──
  $("#plAddCreate").on("click", function () {
    closePlAddMenu(false);
    enterCreateMode();
  });

  // ── An empty playlist's two ways to fill it ──
  $("#mainqueue").on("click", ".q-emptyImport", function () { firetable.importer.open(); })
    .on("click", ".q-emptyFind", function () { $("#addToQueueBttn").trigger("click"); });

  // ── Popover: Import Playlist ──
  $("#plAddImport").on("click", function () {
    closePlAddMenu(false);
    firetable.importer.open();
  });

  // ── Merge lists UI ──
  function closeMergeContain() {
    $("#mergeSetup").show();
    $("#mergeCompleted").hide();
    $("#mergeHappening").hide();
    $("#mergeContain").hide();
    $("#mergeLists, #cr-listBtn").removeClass('on');
  }

  $("#mergeLists").on("click", function () { toggleMerge(this); });
  function toggleMerge(anchorEl) {
    var $this = $(anchorEl);
    var isHidden = $("#mergeContain").is(":hidden");
    if (isHidden) {
      ftapi.lookup.listNames(function (allPlaylists) {
        firetable.ui.fillPlaylistSelect(document.getElementById("mergepicker"), allPlaylists);
        firetable.ui.fillPlaylistSelect(document.getElementById("mergepicker2"), allPlaylists, [{ value: "-1", text: "Create New Copy" }]);
        // Default the source to the playlist on screen, not the one the DJ plays from
        var $src = $("#mergepicker");
        var viewing = String(firetable.viewListID || firetable.ui.shownList() || "");
        var djList = ftapi.users[ftapi.uid] && ftapi.users[ftapi.uid].selectedList;
        var source = [viewing, djList].filter(function (id) {
          return id != null && id !== "" && $src.find("option").filter(function () { return this.value === String(id); }).length;
        })[0];
        if (source != null) $src.val(String(source)).change();
        $("#mergepicker2").val(-1).change();
        $("#mergeContain").show();
        $this.addClass('on');
        // Point the arrow at the merge button wherever it sits in the toolbar
        var box = document.getElementById('mergeContain').getBoundingClientRect();
        var btn = $this[0].getBoundingClientRect();
        var arrow = document.getElementById('mergeArrow');
        var half = parseFloat(getComputedStyle(arrow).borderLeftWidth) || 16;
        arrow.style.right = Math.max(0, box.right - (btn.left + btn.width / 2) - half) + 'px';
      });
    } else {
      closeMergeContain();
    }
  }
  $("#startMerge").on("click", function () {
    var source = $("#mergepicker").val();
    var sourceName = $("#mergepicker option:selected").attr("data-name");
    var dest = $("#mergepicker2").val();
    $("#mergeSetup").hide();
    $("#mergeHappening").show();
    firetable.debug && console.log(sourceName + " -> " + $("#mergepicker2 option:selected").text());
    firetable.actions.mergeLists(source, dest, sourceName);
  });
  $("#mergeOK").on("click", function () {
    closeMergeContain();
  });

  // Dismiss merge popover when clicking outside of it.
  $(document)
    .off('click.mergeContainDismiss')
    .on('click.mergeContainDismiss', function (e) {
      if ($("#mergeContain").is(':hidden')) return;
      if ($(e.target).closest('#mergeContain, #mergeLists, #cr-listMenu').length) return;
      closeMergeContain();
    })
    .off('keydown.mergeContainDismiss')
    .on('keydown.mergeContainDismiss', function (e) {
      if (e.key === 'Escape' && !$("#mergeContain").is(':hidden')) {
        closeMergeContain();
      }
    });

  // ── The playlist's ⋮ menu (#cr-listMenu): everything about the list on screen ──
  // One button in place of six; each item does exactly what its old button did.
  var listMenu = document.getElementById("cr-listMenu");
  var listBtn = document.getElementById("cr-listBtn");
  var menuKeys = function (menuEl) {
    $(menuEl).on("keydown", function (e) {
      var $items = $(menuEl).find('[role="menuitem"]:not(:disabled), input');
      var idx = $items.index($items.filter(":focus"));
      if (e.key === "ArrowDown") { e.preventDefault(); $items.eq((idx + 1) % $items.length).focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); $items.eq((idx - 1 + $items.length) % $items.length).focus(); }
      else if (e.key === "Home") { e.preventDefault(); $items.first().focus(); }
      else if (e.key === "End") { e.preventDefault(); $items.last().focus(); }
    });
  };
  if (listMenu && listBtn) {
    listMenu.addEventListener("toggle", function (e) {
      var open = e.newState === "open";
      listBtn.classList.toggle("on", open);
      listBtn.setAttribute("aria-expanded", String(open));
      if (!open) return;
      var val = $("#listpicker").val();
      var builtIn = !val || val === "0";
      $(listMenu).find('[data-act="delete"]').prop("disabled", builtIn).attr("title", builtIn ? "This list can't be deleted" : null);
      listMenu.style.visibility = "hidden";
      firetable.ui.positionPopover(listBtn, listMenu, document.getElementById("cr-listMenuArrow"), "bottom-end").then(function () {
        var first = listMenu.querySelector('[role="menuitem"]:not(:disabled)');
        if (first) first.focus();
      });
    });
    menuKeys(listMenu);
    $(listMenu).on("click", "[data-act]", function () {
      var act = this.getAttribute("data-act");
      listMenu.hidePopover();
      var id = $("#listpicker").val();
      if (act === "all") return firetable.actions.openPlaylistIndex();
      if (act === "new") return enterCreateMode();
      if (act === "import") return firetable.importer.open();
      if (act === "shuffle") return firetable.actions.shuffleQueuePrompt(listBtn);
      if (act === "merge") return toggleMerge(listBtn);
      if (act === "delete") return openDeletePrompt();
      if (act === "rename") return firetable.actions.openRenameList(id);
      if (act === "dupes") {
        return ftapi.actions.removeDuplicatesFromList(id, function (err, removed) {
          if (err) return firetable.ui.toast("Couldn't remove the duplicates. Try again in a moment.", "error");
          firetable.ui.toast(removed ? "Removed " + firetable.utilities.pluralize(removed, "duplicate", "duplicates") : "No duplicates in this playlist", "success");
        });
      }
      if (act === "export") return firetable.actions.exportList(id, $("#listpicker option:selected").attr("data-name"));
      if (act === "check") {
        firetable.ui.toast("Checking " + ($("#listpicker option:selected").attr("data-name") || "the playlist") + " for broken tracks…", "notice");
        firetable.actions.checkBrokenTracks(id).then(function (r) {
          firetable.ui.toast(firetable.utilities.brokenSummary(r), "success");
        }, function (err) {
          firetable.ui.toast((err && err.message) || "The check didn't finish.", "error");
        });
      }
    });
  }

  // ── Show only (#cr-showOnlyMenu): Remixes, Broken, Duplicates and Not played here yet, behind one button with a count ──
  var showMenu = document.getElementById("cr-showOnlyMenu");
  var showBtn = document.getElementById("cr-showOnly");
  var renderShowOnly = function () {
    var n = ["#queueFilterRemixOnly", "#queueFilterBrokenOnly", "#cr-dupesOnly", "#cr-unplayedOnly"].filter(function (q) { return $(q).is(":checked"); }).length;
    $("#cr-showOnlyCount").text(n || "").prop("hidden", !n);
    if (!showBtn) return;
    showBtn.classList.toggle("is-on", !!n);
    showBtn.setAttribute("aria-label", n ? "Show only (" + n + " on)" : "Show only");
    $("#tip-cr-showOnly").text(n ? "Show only: " + $(".cr-showOnlyBox input:checked + span").map(function () { return this.textContent; }).get().join(", ") : "Show only");
  };
  $("#queueFilterRemixOnly, #queueFilterBrokenOnly, #cr-dupesOnly, #cr-unplayedOnly").on("change", renderShowOnly);
  $("#cr-dupesOnly").on("change", function () { firetable.actions.filterQueue(); });
  $("#cr-unplayedOnly").on("change", function () {
    if (!this.checked) { playedQueue.length = 0; renderUnplayedBar(); }
    firetable.actions.filterQueue();
  });
  $("#cr-unplayedOff").on("click", function () {
    $("#cr-unplayedOnly").prop("checked", false).trigger("change");
    if (showBtn) showBtn.focus();
  });
  renderShowOnly();
  if (showMenu && showBtn) {
    showMenu.addEventListener("toggle", function (e) {
      var open = e.newState === "open";
      showBtn.classList.toggle("on", open);
      showBtn.setAttribute("aria-expanded", String(open));
      if (!open) return;
      showMenu.style.visibility = "hidden";
      firetable.ui.positionPopover(showBtn, showMenu, document.getElementById("cr-showOnlyArrow"), "bottom-end").then(function () {
        var first = showMenu.querySelector("input");
        if (first) first.focus();
      });
    });
    menuKeys(showMenu);
  }

  // ── Tag editing: Save (or Enter / the keyboard's Done key) in the editor ──
  /** Tag from the editor, or null (with a hint) when it isn't "Artist - Song Title". */
  function readTag(input) {
    var tag = String(input.value || "").replace(/\s+/g, " ").trim();
    var sep = tag.indexOf(" - ");
    var ok = sep > 0 && tag.slice(sep + 3).trim().length > 0;
    input.toggleAttribute("aria-invalid", !ok);
    if (!ok) {
      firetable.ui.toast("Check yr tags: use Artist - Song Title.", "error");
      input.focus();
      return null;
    }
    return tag;
  }

  $(document).on("submit", "#tagEditorForm", function (e) {
    e.preventDefault();
    var popoverEl = document.getElementById('tagEditorPopover');
    var input = this.querySelector(".tagMachine");
    var tag = readTag(input);
    if (!tag) return;
    // a song from elsewhere (Discover): its opener saves it
    var target = firetable.tagEditTarget;
    if (target) {
      popoverEl.hidePopover();
      target.save(tag);
      return;
    }
    var np = firetable.tagEditNowPlaying;
    if (np) {
      if (firetable.song && String(firetable.song.cid) === String(np.cid)) {
        ftapi.actions.sendBotCommand("!fixtags " + tag);
        firetable.ui.toast("Tags sent: " + tag, "success");
      } else {
        firetable.ui.toast("That song has ended. Fix it from Recent instead.", "error");
      }
      popoverEl.hidePopover();
      return;
    }
    var $pvbar = firetable.editingPvbar;
    if (!$pvbar || !$pvbar.length) { popoverEl.hidePopover(); return; }
    // a track in your playlist: its name, before it's played (the hostbot
    // plays it under that name, and its first play here saves those tags)
    if ($pvbar.closest('#mainqueue').length) {
      if (tag !== $pvbar.attr('data-tags')) firetable.actions.renameQueueTrack($pvbar, tag);
      popoverEl.hidePopover();
      return;
    }
    if (tag !== $pvbar.attr('data-tag')) {
      ftapi.actions.editTag(
        $pvbar.attr('data-type'),
        $pvbar.attr('data-cid'),
        tag,
        $pvbar.attr('data-histid'),
        $pvbar.attr('data-list'),
        function (error) {
          if (error) firetable.ui.toast("Couldn't save those tags. Please try again.", "error");
        }
      );
      $pvbar.attr('data-tag', tag);
    }
    popoverEl.hidePopover();
  });

  $(document)
    .on("input", "#tagEditorForm .tagMachine", function () {
      this.removeAttribute("aria-invalid");
    })
    .on("click", "#tagEditorForm .tagCancel", function () {
      document.getElementById('tagEditorPopover').hidePopover();
    })
    // "Song Title - Artist" (how many uploads are named) → "Artist - Song Title"
    .on("click", "#tagEditorForm .tagSwap", function () {
      var input = document.getElementById("tagMachine");
      var tag = String(input.value || "");
      var sep = tag.indexOf(" - ");
      if (sep > 0) input.value = tag.slice(sep + 3).trim() + " - " + tag.slice(0, sep).trim();
      input.removeAttribute("aria-invalid");
      input.focus();
    })
    // "the cure - friday i'm in love" → "The Cure - Friday I'm in Love" (AP)
    .on("click", "#tagEditorForm .tagCase", function () {
      var input = document.getElementById("tagMachine");
      input.value = firetable.utilities.apTitleCase(input.value);
      input.removeAttribute("aria-invalid");
      input.focus();
    });

  // ── Tag editor popover cleanup on auto-dismiss ──
  document.getElementById('tagEditorPopover').addEventListener('toggle', function (e) {
    if (e.newState === 'closed') firetable.tagEditNowPlaying = firetable.tagEditTarget = null;
    if (e.newState === 'closed' && firetable.editingPvbar) {
      firetable.editingPvbar.removeClass('editing');
      firetable.editingPvbar = null;
    }
  });

  // ── Delete confirmation popover actions ──
  $(document)
    .off('click.deleteSongConfirm')
    .on('click.deleteSongConfirm', '#deleteSongPopover .deleteSongConfirm', function () {
      var popoverEl = document.getElementById('deleteSongPopover');
      var $popover = $(popoverEl);
      firetable.actions.deleteSong($popover.data('songid'));
      popoverEl.hidePopover();
    })
    .off('click.deleteSongConfirmSearch')
    .on('click.deleteSongConfirmSearch', '#deleteSongPopover .deleteSongAndSearch', function () {
      var popoverEl = document.getElementById('deleteSongPopover');
      var $popover = $(popoverEl);
      firetable.actions.deleteSongAndSearch(
        $popover.data('songid'),
        $popover.data('tags'),
        $popover.data('type')
      );
      popoverEl.hidePopover();
    })
    .off('click.deleteSongConfirmCancel')
    .on('click.deleteSongConfirmCancel', '#deleteSongPopover .deleteSongCancel', function () {
      var popoverEl = document.getElementById('deleteSongPopover');
      popoverEl.hidePopover();
    })
    .off('keydown.deleteSongConfirmKeys')
    .on('keydown.deleteSongConfirmKeys', '#deleteSongPopover', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.hidePopover();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        $(this).find('.deleteSongConfirm').trigger('click');
      }
    })
    .off('click.shuffleQueueConfirm')
    .on('click.shuffleQueueConfirm', '#shuffleQueuePopover .shuffleQueueConfirm', function () {
      var popoverEl = document.getElementById('shuffleQueuePopover');
      firetable.actions.shuffleQueue();
      popoverEl.hidePopover();
    })
    .off('click.shuffleQueueCancel')
    .on('click.shuffleQueueCancel', '#shuffleQueuePopover .shuffleQueueCancel', function () {
      var popoverEl = document.getElementById('shuffleQueuePopover');
      popoverEl.hidePopover();
    })
    .off('keydown.shuffleQueueKeys')
    .on('keydown.shuffleQueueKeys', '#shuffleQueuePopover', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.hidePopover();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        $(this).find('.shuffleQueueConfirm').trigger('click');
      }
    });

  document.getElementById('deleteSongPopover').addEventListener('toggle', function (e) {
    if (e.newState === 'closed' && firetable.deletingPvbar) {
      firetable.deletingPvbar.removeClass('deleting');
      firetable.deletingPvbar = null;
    }
  });

  document.getElementById('shuffleQueuePopover').addEventListener('toggle', function (e) {
    if (e.newState === 'closed') {
      $('#shuffleQueue').removeClass('on');
    }
  });
};

// ─── Broken-track check (#92) ────────────────────────────────────────────────
// Looks up every track in a playlist and flags the ones that can't play here:
// YouTube videos that are gone, private, not embeddable, age-restricted,
// blocked in the US or premieres that haven't started, and SoundCloud tracks
// that are gone, blocked or only a 30-second preview. The hostbot checks each
// track with the same rules (and codes) before it plays (lib/checks.js). Tracks
// that were flagged automatically but play fine again get their flag cleared.
// Manual flags (broken / low quality / off-theme) are never touched.
//
// Cost: one YouTube API call (1 quota unit) per 50 tracks, one SoundCloud
// proxy call per 50 tracks. Each list is also re-checked quietly in the
// background when you open it, at most once a week.

/** Flag codes the checker may set or clear. */
var AUTO_FLAG_CODES = [1, 2, 3, 4, 5, 6, 7];
var BROKEN_RECHECK_MS = 7 * 24 * 3600 * 1000;

firetable.brokenCheck = { running: false };
/** The playlist on screen (may differ from the one the DJ plays from). */
firetable.viewListID = "0";

/** Is there a usable YouTube API key? */
firetable.utilities.hasYouTubeKey = function () {
  var k = typeof ftconfigs !== "undefined" && ftconfigs.youtubeKey;
  return !!k && !/^(x+|no-yt-key)$/i.test(k);
};

/** Why a YouTube video can't play here (a flag code), or 0 when it's fine. */
firetable.utilities.youTubeProblem = function (item) {
  if (!item) return 2;
  var st = item.status || {}, cd = item.contentDetails || {}, sn = item.snippet || {};
  if (st.privacyStatus === "private" || /^(deleted|failed|rejected)$/.test(st.uploadStatus || "")) return 2;
  if (st.embeddable === false) return 6;
  var rr = cd.regionRestriction;
  if (rr && ((rr.allowed && rr.allowed.indexOf("US") === -1) || (rr.blocked && rr.blocked.indexOf("US") !== -1))) return 3;
  if (cd.contentRating && cd.contentRating.ytRating === "ytAgeRestricted") return 7;
  if (sn.liveBroadcastContent === "upcoming") return 5; // a premiere that hasn't started
  return 0;
};

/** YouTube videos.list for up to 50 ids. Resolves {id: item}; rejects on API errors. */
firetable.actions.ytVideoStatus = function (ids) {
  return $.ajax({
    url: "https://www.googleapis.com/youtube/v3/videos",
    data: {
      part: "status,contentDetails,snippet",
      id: ids.join(","),
      maxResults: 50,
      fields: "items(id,status(embeddable,privacyStatus,uploadStatus),contentDetails(regionRestriction,contentRating/ytRating),snippet/liveBroadcastContent)",
      key: ftconfigs.youtubeKey
    },
    dataType: "json",
    timeout: 20000
  }).then(function (res) {
    var out = {};
    (res && res.items || []).forEach(function (it) { out[it.id] = it; });
    return out;
  });
};

/**
 * SoundCloud status for up to 50 track ids. Resolves {id: track|null}; null
 * means SoundCloud says it's gone. Ids it couldn't check are left out.
 */
firetable.actions.scTrackStatus = function (ids) {
  return firetable.actions.scProxy({ action: "tracks", ids: ids.join(",") }).then(function (res) {
    var found = {}, out = {};
    (res && res.collection || []).forEach(function (t) { if (t && t.id) found[t.id] = t; });
    ids.forEach(function (id) { out[id] = found[id] || null; });
    return out;
  }, function (err) {
    if (!err || !err.unavailable) return $.Deferred().reject(err).promise();
    // No site proxy: ask the legacy one, one track at a time
    var out = {};
    return ids.reduce(function (p, id) {
      return p.then(function () {
        return firetable.actions.scLegacy(SC_PROXY_URL + "?type=tracks&q=" + encodeURIComponent(id)).then(
          function (t) { out[id] = t; },
          function (e) { if (e && e.status === 404) out[id] = null; } // network trouble: unknown, skip
        ).then(function () { return firetable.utilities.wait(250); });
      });
    }, $.Deferred().resolve().promise()).then(function () { return out; });
  });
};

/** Why a SoundCloud track can't play here, or 0. Promo snippets (30-second previews) never play. */
firetable.utilities.soundCloudProblem = function (t) {
  if (!t) return 5;
  if (t.access === "blocked" || t.policy === "BLOCK" || t.streamable === false || t.sharing === "private") return 5;
  if (t.access === "preview" || t.policy === "SNIP") return 5;
  if (Number(t.full_duration) > Number(t.duration) + 1000) return 5;
  return 0;
};

/** Promise that resolves after ms. */
firetable.utilities.wait = function (ms) {
  return $.Deferred(function (d) { setTimeout(d.resolve, ms); }).promise();
};

/**
 * Check a playlist and update its flags.
 * @param {string} listID - "0" for the default list
 * @param {{quiet?:boolean, onProgress?:function(number, number)}} [opts]
 * @returns {Promise<{checked:number, total:number, broken:number, newlyBroken:number, fixed:number, skipped:number, error?:string}>}
 */
firetable.actions.checkBrokenTracks = function (listID, opts) {
  opts = opts || {};
  var bc = firetable.brokenCheck;
  if (bc.running) return $.Deferred().reject({ message: "A check is already running." }).promise();
  bc.running = true;
  var ref = ftapi.lookup.listRef(listID);
  var result = { checked: 0, total: 0, broken: 0, newlyBroken: 0, fixed: 0, skipped: 0 };
  var progress = function () { if (opts.onProgress) opts.onProgress(result.checked + result.skipped, result.total); };

  return $.when(ref.once("value")).then(function (snap) {
    var tracks = snap.val() || {};
    var yt = {}, sc = {}; // cid -> [keys]
    Object.keys(tracks).forEach(function (key) {
      var t = tracks[key];
      if (!t || !t.cid) return;
      var bucket = String(t.type) === "2" ? sc : yt;
      (bucket[t.cid] = bucket[t.cid] || []).push(key);
      result.total++;
    });
    progress();
    var updates = {};
    var now = ftapi.now();
    var apply = function (bucket, statuses, problemFor) {
      Object.keys(statuses).forEach(function (cid) {
        var code = problemFor(statuses[cid]);
        (bucket[cid] || []).forEach(function (key) {
          var flag = tracks[key].flagged;
          var auto = !flag || AUTO_FLAG_CODES.indexOf(flag.code) !== -1;
          result.checked++;
          if (code) {
            result.broken++;
            if (!flag) { updates[key + "/flagged"] = { date: now, code: code }; result.newlyBroken++; }
            else if (auto && flag.code !== code) updates[key + "/flagged"] = { date: now, code: code };
          } else if (flag && auto) {
            updates[key + "/flagged"] = null;
            if (tracks[key].swap) updates[key + "/swap"] = null;
            result.fixed++;
          }
        });
      });
    };
    var chunks = function (obj) {
      var ids = Object.keys(obj), out = [];
      for (var i = 0; i < ids.length; i += 50) out.push(ids.slice(i, i + 50));
      return out;
    };
    var skip = function (bucket, ids) {
      ids.forEach(function (cid) { result.skipped += (bucket[cid] || []).length; });
      progress();
    };
    var step = $.Deferred().resolve().promise();
    var ytChunks = chunks(yt);
    if (!firetable.utilities.hasYouTubeKey()) {
      ytChunks.forEach(function (ids) { skip(yt, ids); });
      if (ytChunks.length) result.error = "YouTube checks need an API key.";
    } else {
      ytChunks.forEach(function (ids, n) {
        step = step.then(function () {
          if (n) return firetable.utilities.wait(150);
        }).then(function () {
          if (result.ytDown) return skip(yt, ids);
          return firetable.actions.ytVideoStatus(ids).then(function (items) {
            var statuses = {};
            ids.forEach(function (id) { statuses[id] = items[id] || null; });
            apply(yt, statuses, firetable.utilities.youTubeProblem);
            progress();
          }, function (xhr) {
            // Quota, bad key, offline: don't guess, stop asking YouTube
            result.ytDown = true;
            result.error = "YouTube didn't answer (" + ((xhr && xhr.status) || "offline") + "), so some tracks weren't checked.";
            skip(yt, ids);
          });
        });
      });
    }
    chunks(sc).forEach(function (ids) {
      step = step.then(function () {
        if (result.scDown) return skip(sc, ids);
        return firetable.actions.scTrackStatus(ids).then(function (statuses) {
          apply(sc, statuses, firetable.utilities.soundCloudProblem);
          skip(sc, ids.filter(function (id) { return !(id in statuses); }));
          progress();
        }, function () {
          result.scDown = true;
          result.error = "SoundCloud didn't answer, so some tracks weren't checked.";
          skip(sc, ids);
        });
      });
    });
    return step.then(function () {
      // Only touch tracks that are still in the list
      return ref.once("value").then(function (s2) {
        var live = s2.val() || {};
        Object.keys(updates).forEach(function (path) { if (!live[path.split("/")[0]]) delete updates[path]; });
        return Object.keys(updates).length ? ref.update(updates) : null;
      });
    });
  }).then(function () {
    try { localStorage[firetable.utilities.brokenCheckKey(listID)] = String(Date.now()); } catch (e) { /* private mode */ }
    bc.running = false;
    return result;
  }, function (err) {
    bc.running = false;
    return $.Deferred().reject(err).promise();
  });
};

firetable.utilities.brokenCheckKey = function (listID) {
  return STORAGE.brokenCheck + ":" + ftapi.uid + ":" + (listID || "0");
};

/** One line summing up a check. */
firetable.utilities.brokenSummary = function (r) {
  var parts = [];
  if (!r.checked && r.skipped) return r.error || "Couldn't check this playlist right now.";
  parts.push(r.broken ? (r.broken + (r.broken === 1 ? " track can't play" : " tracks can't play") + " and " + (r.broken === 1 ? "is" : "are") + " flagged ⚠") : "Every track checked out fine.");
  if (r.fixed) parts.push(r.fixed + " old " + (r.fixed === 1 ? "flag" : "flags") + " cleared.");
  if (r.skipped) parts.push(r.skipped + (r.skipped === 1 ? " track" : " tracks") + " couldn't be checked.");
  return parts.join(" ");
};

/** Quietly re-check a list you open if it hasn't been checked for a week. */
firetable.actions.autoCheckBroken = function (listID) {
  if (!ftapi.uid || firetable.brokenCheck.running || !firetable.utilities.hasYouTubeKey()) return;
  var last = 0;
  try { last = Number(localStorage[firetable.utilities.brokenCheckKey(listID)]) || 0; } catch (e) { return; }
  if (Date.now() - last < BROKEN_RECHECK_MS) return;
  firetable.actions.checkBrokenTracks(listID, { quiet: true }).then(function (r) {
    if (r.newlyBroken) {
      firetable.ui.toast(r.newlyBroken + (r.newlyBroken === 1 ? " track" : " tracks") + " in this playlist can't play anymore and " + (r.newlyBroken === 1 ? "was" : "were") + " flagged ⚠", "error");
    }
  }, function () { /* try again next time */ });
};

firetable.ui.setupBrokenCheck = function () {
  // Background re-check when a list is opened (not on every edit)
  var lastList = null;
  ftapi.events.on("playlistChanged", function (data, listID) {
    var id = String(listID == null ? "0" : listID);
    firetable.viewListID = id;
    if (id === lastList) return;
    lastList = id;
    setTimeout(function () { if (firetable.viewListID === id) firetable.actions.autoCheckBroken(id); }, 4000);
  });
  ftapi.events.on("loggedOut", function () { lastList = null; firetable.viewListID = "0"; });
};


// ─── Swap suggestions (#swap) ────────────────────────────────────────────────
// Every night the hostbot looks for the flagged tracks in everyone's lists on
// YouTube Music, among its audio tracks only (never music videos or "Official
// Audio" uploads), checks the match plays here, and saves it with the track as
// `swap`. Here that shows as a ⇄ button on the track (swap it, preview it, or
// "not this one") and a bar over the list with "Swap all". Swapping keeps the
// track's place and tags; Undo puts it back.

/** What a suggestion is: "audio" (a YouTube Music audio track), "video" or "soundcloud". */
firetable.utilities.swapKind = function (sw) {
  return sw && (sw.kind === "video" || sw.kind === "soundcloud") ? sw.kind : "audio";
};

/**
 * Does a suggestion fit the list's format? A list kept to SoundCloud takes
 * SoundCloud tracks; one kept to videos the artist's videos; any other list
 * YouTube Music audio tracks. The bot saves which a suggestion is (`kind`);
 * one saved before that is taken as an audio track (all of them were) until
 * the bot checks it. A suggestion for a track that only didn't fit the list's
 * format (`why: "format"`) needs the list to still have a format.
 * @param {Object} sw - the track's swap
 * @param {string} [listID] - the list it's in (default: the list on screen)
 */
firetable.utilities.swapFits = function (sw, listID) {
  if (!sw) return false;
  var f = firetable.utilities.listFormat(listID == null ? (firetable.viewListID || "0") : listID);
  if (sw.why === "format" && !f) return false;
  var want = f === "sc" ? "soundcloud" : f === "video" ? "video" : "audio";
  return firetable.utilities.swapKind(sw) === want;
};

/**
 * The bot's suggestion for a track, if there's one to offer in that list
 * (default: the list on screen): for a broken (flagged) track, or one that
 * plays but doesn't fit the list's format (a video in a YouTube Music list,
 * a promoter's upload where the artist's official video exists, a YouTube
 * track in a SoundCloud list, ...).
 */
firetable.utilities.activeSwap = function (track, listID) {
  var sw = track && track.swap;
  if (!sw || !sw.cid || sw.dismissed || !(track.flagged || sw.why === "format")) return null;
  return firetable.utilities.swapFits(sw, listID) ? sw : null;
};

/** What a suggestion is called, for buttons and toasts. */
firetable.utilities.swapWhat = function (sw) {
  var k = firetable.utilities.swapKind(sw);
  return k === "video" ? "the artist's video" : k === "soundcloud" ? "the SoundCloud upload" : "the YouTube Music audio track";
};

/** Keys of the tracks in a list with a swap to offer, in list order. */
firetable.utilities.swapKeys = function (tracks, listID) {
  return Object.keys(tracks || {}).filter(function (k) { return firetable.utilities.activeSwap(tracks[k], listID); });
};

/**
 * Clear the suggestions in a list that don't fit its format (after the
 * format changes): the flagged tracks only, each its own small write that
 * leaves a track changed meanwhile alone. The bot finds ones that fit.
 * @returns {Promise<number>} how many were cleared
 */
firetable.actions.clearMisfitSwaps = function (listID) {
  if (!ftapi.uid) return Promise.resolve(0);
  var ref = ftapi.lookup.listRef(listID);
  // the whole list: suggestions for tracks that only didn't fit the format sit on unflagged tracks too
  return ref.once("value").then(function (snap) {
    var keys = [];
    snap.forEach(function (c) {
      var sw = c.val() && c.val().swap;
      if (sw && sw.cid && !sw.dismissed && !firetable.utilities.swapFits(sw, listID)) keys.push(c.key);
    });
    return Promise.all(keys.map(function (k) {
      return ref.child(k + "/swap").transaction(function (cur) {
        if (cur === null) return null;
        if (!cur.cid || cur.dismissed || firetable.utilities.swapFits(cur, listID)) return; // changed meanwhile
        return null;
      }).then(function (r) { return r.committed ? 1 : 0; }, function () { return 0; });
    })).then(function (done) { return done.reduce(function (a, b) { return a + b; }, 0); });
  });
};

/** "Artist - Title" of a suggestion, and its album and length. */
firetable.utilities.swapLabel = function (sw) {
  return { name: (sw.artist || "Unknown") + " - " + (sw.title || "Untitled"),
    meta: [sw.album, sw.dur ? firetable.actions.formatTrackDuration(sw.dur) : "", sw.explicit ? "Explicit" : ""].filter(Boolean).join(" · ") };
};

/** The bar over the list: how many swaps are ready, with "Swap all". */
firetable.ui.renderSwapBar = function (tracks) {
  var n = firetable.utilities.swapKeys(tracks).length;
  var $bar = $("#swapBar");
  if (!$bar.length) return;
  $bar.prop("hidden", !n);
  if (!n) return;
  var f = firetable.utilities.listFormat(firetable.viewListID || "0");
  var where = f === "video" ? "the artist's video on YouTube" : f === "sc" ? "a copy on SoundCloud" : "a working copy on YouTube Music";
  var keys = firetable.utilities.swapKeys(tracks);
  var broken = keys.filter(function (k) { return tracks[k].flagged; }).length;
  // broken tracks, and tracks that play but don't fit the list's format
  var who = broken === n ? (n === 1 ? "1 broken track has " : n.toLocaleString() + " broken tracks have ")
    : !broken ? (n === 1 ? "1 track not in this list's format has " : n.toLocaleString() + " tracks not in this list's format have ")
    : n.toLocaleString() + " tracks (broken, or not in this list's format) have ";
  $("#swapBarText").text(who + where + ".");
  $("#swapAllBtn").text(n === 1 ? "Swap it" : "Swap all " + n.toLocaleString()).prop("disabled", false);
};

/** Show the swap card for a track. */
firetable.actions.swapPrompt = function (key, anchorEl) {
  var popoverEl = document.getElementById("swapPopover");
  var track = firetable.queue && firetable.queue[key];
  var sw = firetable.utilities.activeSwap(track);
  if (!popoverEl || !sw) return;
  if (popoverEl.matches(":popover-open")) {
    var same = firetable.swapping && firetable.swapping.key === key;
    popoverEl.hidePopover();
    if (same) return;
  }
  var kind = firetable.utilities.swapKind(sw);
  var sc = kind === "soundcloud";
  firetable.swapping = { key: key, cid: String(track.cid), swapCid: sw.cid, name: track.name, sc: sc };
  var label = firetable.utilities.swapLabel(sw);
  var $p = $(popoverEl);
  var art = sc ? (/^https:\/\//.test(sw.img || "") ? sw.img : "") : "https://i.ytimg.com/vi/" + encodeURIComponent(sw.cid) + "/mqdefault.jpg";
  $p.find(".swapArt").css("background-image", art ? "url(" + art + ")" : "none");
  $p.find(".swapName").text(label.name);
  // what the list is kept to decides what's suggested: the artist's video,
  // a SoundCloud upload, or (any other list) the YouTube Music audio track
  var video = kind === "video";
  var fixes = sw.why === "format" && !track.flagged;
  $p.find(".swapHead").text((fixes ? (video ? "Official video on YouTube" : "Fits this list") : "Working copy") + " on " + (sc ? "SoundCloud" : video ? "YouTube" : "YouTube Music"));
  $p.find(".swapKind").html('<i class="material-symbols-outlined" aria-hidden="true">' + (sc ? "cloud" : video ? "live_tv" : "graphic_eq") + "</i> " +
    (sc ? "SoundCloud upload" : video ? "The artist's video" : "Audio track, not a video"));
  $p.find(".swapMeta").text(label.meta || (sc ? "SoundCloud" : video ? "YouTube" : "YouTube Music"));
  $p.find(".swapWas").text("Replaces: " + firetable.utilities.decodeEntities(track.name || "") + (fixes ? " (it plays, but isn't what this list is kept to)" : "") + ". Your tags stay as they are.");
  var open = sc ? (/^https:\/\/soundcloud\.com\//.test(sw.url || "") ? sw.url : "https://soundcloud.com/")
    : (video ? "https://www.youtube.com/watch?v=" : "https://music.youtube.com/watch?v=") + encodeURIComponent(sw.cid);
  $p.find(".swapOpen").attr("href", open);
  firetable.ui.swapPreviewLabel();
  $(".pvbar.swapping").removeClass("swapping");
  $('.pvbar[data-key="' + key + '"]').addClass("swapping");
  popoverEl.style.visibility = "hidden";
  popoverEl.showPopover();
  firetable.ui.positionPopover(anchorEl, popoverEl, document.getElementById("swapArrow"), "bottom-end").then(function () {
    var primary = popoverEl.querySelector(".swapConfirm");
    if (primary) primary.focus();
  });
};

/** The preview key and source of the suggestion on screen. */
var swapPreviewOf = function (s) {
  return { key: (s.sc ? "sccid" : "ytcid") + s.swapCid, type: s.sc ? MEDIA_SOUNDCLOUD : MEDIA_YOUTUBE };
};

firetable.ui.swapPreviewLabel = function () {
  var s = firetable.swapping;
  var on = !!(s && firetable.preview === swapPreviewOf(s).key);
  $("#swapPopover .swapPreview").attr("aria-pressed", on ? "true" : "false")
    .html('<i class="material-symbols-outlined" aria-hidden="true">' + (on ? "stop" : "play_arrow") + "</i> " + (on ? "Stop" : "Preview"));
};

/** Swap one track; a toast offers Undo. */
firetable.actions.swapOne = function (key, cid) {
  var ref = ftapi.queueRef;
  var sw = firetable.utilities.activeSwap(firetable.queue && firetable.queue[key]);
  if (!ref || !sw) return;
  ftapi.actions.swapTrack(ref, key, cid).then(function (before) {
    if (!before) { firetable.ui.toast("That track changed meanwhile, so nothing was swapped.", "error"); return; }
    firetable.ui.toast("Swapped in " + firetable.utilities.swapWhat(sw) + ".", "success", {
      duration: 8000,
      action: { label: "Undo", fn: function () { ftapi.actions.unswapTrack(ref, key, before, sw.cid); } }
    });
  }, function (err) {
    firetable.ui.toast("Couldn't swap that track (" + ((err && err.message) || "error") + ").", "error");
  });
};

/** Swap every track in the list on screen that has a suggestion. */
firetable.actions.swapAll = function () {
  var ref = ftapi.queueRef;
  var tracks = firetable.queue || {};
  var keys = firetable.utilities.swapKeys(tracks);
  if (!ref || !keys.length) return;
  $("#swapAllBtn").prop("disabled", true).text("Swapping…");
  var done = [];
  // one track at a time: each is its own small write, safe if the list changes meanwhile
  keys.reduce(function (p, key) {
    return p.then(function () {
      var cid = String(tracks[key].cid), swapCid = tracks[key].swap.cid;
      return ftapi.actions.swapTrack(ref, key, cid).then(function (before) {
        if (before) done.push({ key: key, before: before, swapCid: swapCid });
      }, function () { /* skip this one */ });
    });
  }, Promise.resolve()).then(function () {
    var n = done.length, missed = keys.length - n;
    firetable.ui.renderSwapBar(firetable.queue);
    if (!n) { firetable.ui.toast("Nothing was swapped; the list changed meanwhile.", "error"); return; }
    var lf = firetable.utilities.listFormat(firetable.viewListID || "0");
    firetable.ui.toast("Swapped " + n + (n === 1 ? " track" : " tracks") + (lf === "video" ? " for the artists' videos." : lf === "sc" ? " for SoundCloud uploads." : " for YouTube Music audio.") +
      (missed ? " " + missed + " changed meanwhile and " + (missed === 1 ? "was" : "were") + " left alone." : ""), "success", {
      duration: 10000,
      action: { label: "Undo", fn: function () {
        done.reduce(function (p, d) {
          return p.then(function () { return ftapi.actions.unswapTrack(ref, d.key, d.before, d.swapCid); });
        }, Promise.resolve());
      } }
    });
  });
};

firetable.ui.setupSwaps = function () {
  var popoverEl = document.getElementById("swapPopover");
  if (!popoverEl) return;
  var stopPreview = function () {
    var s = firetable.swapping;
    if (s && firetable.preview === swapPreviewOf(s).key) firetable.actions.pview(swapPreviewOf(s).key, true, swapPreviewOf(s).type);
  };
  $(popoverEl)
    .on("click", ".swapConfirm", function () {
      var s = firetable.swapping;
      stopPreview();
      popoverEl.hidePopover();
      if (s) firetable.actions.swapOne(s.key, s.cid);
    })
    .on("click", ".swapPreview", function () {
      var s = firetable.swapping;
      if (!s) return;
      firetable.actions.pview(swapPreviewOf(s).key, true, swapPreviewOf(s).type);
      firetable.ui.swapPreviewLabel();
    })
    .on("click", ".swapDismiss", function () {
      var s = firetable.swapping;
      stopPreview();
      popoverEl.hidePopover();
      if (s && ftapi.queueRef) {
        ftapi.actions.dismissSwap(ftapi.queueRef, s.key, s.cid).then(function () {
          firetable.ui.toast("Got it. That match won't be suggested again for this track.", "notice");
        });
      }
    })
    .on("click", ".swapCancel", function () {
      popoverEl.hidePopover();
    });
  popoverEl.addEventListener("toggle", function (e) {
    if (e.newState !== "closed") return;
    $(".pvbar.swapping").removeClass("swapping");
    stopPreview();
  });

  $("#swapAllBtn").on("click", function () {
    var $b = $(this);
    var n = firetable.utilities.swapKeys(firetable.queue).length;
    if (n > 1 && !$b.hasClass("confirming")) {
      // second click swaps: a big change to a list deserves a second look
      $b.addClass("confirming").text("Yes, swap " + n.toLocaleString());
      setTimeout(function () { if ($b.hasClass("confirming")) { $b.removeClass("confirming"); firetable.ui.renderSwapBar(firetable.queue); } }, 5000);
      return;
    }
    $b.removeClass("confirming");
    firetable.actions.swapAll();
  });
  $("#swapShowBtn").on("click", function () {
    var $f = $("#queueFilterBrokenOnly");
    $f.prop("checked", !$f.is(":checked")).trigger("change");
    $(this).text($f.is(":checked") ? "Show all" : "Show them");
  });
  $("#queueFilterBrokenOnly").on("change", function () {
    $("#swapShowBtn").text(this.checked ? "Show all" : "Show them");
  });
};

// ─── Rename and Export, from the playlist's ⋮ menu (redesign step 1.16) ──────

/** The list's own name, as its owner typed it. */
function crListName(listID) {
  if (String(listID) === "0") return firetable.utilities.defaultListName();
  var pl = firetable.allPlaylists && firetable.allPlaylists[listID];
  return pl ? firetable.utilities.decodeEntities(String(pl.name || "")) : "";
}

/** Rename the list on screen: a small dialog with its name, saved by renameList. */
firetable.actions.openRenameList = function (listID) {
  var box = document.getElementById("cr-renameBox");
  var input = document.getElementById("cr-renameInput");
  if (!box || !input) return;
  box.setAttribute("data-list", String(listID));
  input.value = crListName(listID);
  box.showModal();
  input.focus();
  input.select();
};

/**
 * Download a playlist as plain text, one "Artist - Title" line per song in its
 * play order (the list's own order in the database). Nothing leaves the
 * browser; the file is made here.
 */
firetable.actions.exportList = function (listID, label) {
  return ftapi.lookup.listRef(listID).once("value").then(function (snap) {
    var lines = [];
    snap.forEach(function (child) {
      var t = child.val();
      if (t && t.name) lines.push(firetable.utilities.decodeEntities(String(t.name)));
    });
    if (!lines.length) { firetable.ui.toast("This playlist has no songs to export.", "notice"); return; }
    var name = (crListName(listID) || String(label || "playlist")).replace(/[\\/:*?"<>|]+/g, " ").trim() || "playlist";
    var url = URL.createObjectURL(new Blob([lines.join("\n") + "\n"], { type: "text/plain;charset=utf-8" }));
    var a = document.createElement("a");
    a.href = url;
    a.download = name + ".txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    firetable.ui.toast("Exported " + firetable.utilities.pluralize(lines.length, "song", "songs") + " as " + name + ".txt", "success");
  }, function () {
    firetable.ui.toast("Couldn't read the playlist to export it. Try again in a moment.", "error");
  });
};

$(function () {
  $("#cr-renameForm").on("submit", function (e) {
    e.preventDefault();
    var box = document.getElementById("cr-renameBox");
    var id = box.getAttribute("data-list");
    var name = $("#cr-renameInput").val().trim();
    if (!name) { $("#cr-renameInput").focus(); return; }
    box.close();
    Promise.resolve(firetable.actions.renameList(id, name)).then(function () {
      firetable.ui.toast("Renamed to " + name, "success");
    }, function () {
      firetable.ui.toast("Couldn't rename the playlist. Try again in a moment.", "error");
    });
  });
});
