/**
 * playlist.js — Queue and playlist management.
 *
 * Handles:
 * - Adding tracks to queue (queueTrack)
 * - Reordering by dragging or Alt+arrow keys (updateQueue, firetable.utilities.dragSort)
 * - Shuffle, dedup, bump-to-top, move-to-bottom, delete
 * - Queue filtering (#queueFilter)
 * - Merge lists between playlists
 * - Queue from link (YouTube/SoundCloud URL drag-and-drop; a playlist's link, Spotify's too, opens Import: js/import-drop.js)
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

/** Set elements' inline display, by id ("" gives it back to the stylesheet). */
function displayAs(map) {
  Object.keys(map).forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.style.display = map[id];
  });
}

/** Show the playlist itself (and its filter); hide the "add a track" search. */
firetable.ui.showQueuePanel = function () {
  displayAs({ mainqueuestuff: "block", filterMachine: "block", searchMachine: "none", addbox: "none", cancelqsearch: "none", qControlButtons: "" });
};

/** Show the "add a track" search in place of the playlist. */
firetable.ui.showSearchPanel = function () {
  // Done (#cancelqsearch) is hidden by the stylesheet: shown, it's the button it is
  displayAs({ mainqueuestuff: "none", filterMachine: "none", searchMachine: "block", addbox: "flex", cancelqsearch: "inline-block", qControlButtons: "none", plmanager: "none" });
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
  var arr = Array.prototype.map.call(document.querySelectorAll('#mainqueue .pvbar'), function (row) {
    return row.id.slice(5);
  });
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
  displayAs({ mergeHappening: "none" });
  if (err) {
    firetable.ui.toast("Sorry, the merge could not be saved. Please try again.", "error");
    displayAs({ mergeSetup: "" });
    return;
  }
  displayAs({ mergeCompleted: "block" });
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

  var source = document.getElementById(String(type) === String(MEDIA_SOUNDCLOUD) ? "scsearchSelect" : "ytsearchSelect");
  if (source) source.click();

  var box = document.getElementById("qsearch");
  if (box) {
    box.focus();
    box.value = query;
  }
  firetable.actions.searchTracks(query);
};

// (The delete and shuffle confirmations are js/queue-actions.js.)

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

// (The filter, Show only and Not played here yet are js/queue-filter.js.)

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
    var url = "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + youtubeId);
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, 5000);
    fetch(url, { signal: stop.signal }).then(function (r) {
      if (!r.ok) throw new Error("oembed " + r.status);
      return r.json();
    }).then(function (res) {
      if (settled) return;
      settled = true;
      queueFromTitle(youtubeId, res && res.title, res && res.author_name);
    }, function () {
      queueFallback(reason + " + oembed error");
    }).finally(function () { clearTimeout(timer); });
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

/**
 * One drop's links, taken together: a drag often carries one thing several
 * ways (a song's address, its spotify: URI, its album's and artist's links in
 * the HTML), so each song goes in once, and a drop with a song in it adds
 * that song rather than opening its album or playlist. A playlist's link
 * (YouTube, SoundCloud, Spotify) or a Spotify album's opens Import at its
 * songs; a Spotify song is found by the room's bot (js/import-drop.js, loaded
 * the first time such a link is dropped, decides).
 * @param {Array<string>} links
 */
firetable.actions.queueFromLinks = function (links) {
  var A = firetable.actions, seen = {};
  links = (links || []).map(A.normalizeQueueLink).filter(function (l) {
    var key = l && (A.extractYoutubeVideoId(l) || l);
    if (!key || seen[key]) return false;
    seen[key] = true;
    return true;
  });
  var asSong = function (l) { A.queueFromLink(l, true); };
  if (!links.some(function (l) { return /spotify[.:]|[?&]list=|\/sets\/|on\.soundcloud\.com\//i.test(l); })) return links.forEach(asSong);
  ftLazy.own("import-drop-js", "js/import-drop.js").then(function () {
    firetable.importer.dropLinks(links, asSong);
  }, function () {
    firetable.ui.toast("Couldn't open Import. Drop it again.", "error");
  });
};

/**
 * A dropped link: a song goes in (at the top); see queueFromLinks.
 * @param {string} link
 * @param {boolean} [song] - it's a song's: don't look for a playlist
 */
firetable.actions.queueFromLink = function (link, song) {
  if (!song) return firetable.actions.queueFromLinks([link]);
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

// SoundCloud's API (through this site's proxy): js/soundcloud-api.js

// Playlist import: js/import.js (firetable.importer, firetable.actions.importList)

// (Tags are js/tag-editor.js.)

// ─── Playlist Event Binding ──────────────────────────────────────────────────

/**
 * Move between a menu's items with the arrow keys, Home and End.
 * @param {Element} menu
 * @param {string} itemsSel - its items (the ones that can take focus)
 */
firetable.ui.menuArrows = function (menu, itemsSel) {
  if (!menu) return;
  menu.addEventListener('keydown', function (e) {
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(e.key) === -1) return;
    var items = Array.prototype.slice.call(menu.querySelectorAll(itemsSel));
    if (!items.length) return;
    e.preventDefault();
    var i = items.indexOf(document.activeElement);
    i = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
    items[(i + items.length) % items.length].focus();
  });
};

/**
 * Set up Your playlists: the list itself (js/queue-rows.js), its rows'
 * buttons (js/queue-actions.js), Sort and Select several
 * (js/queue-select.js), the filter (js/queue-filter.js), the list's own
 * tools (js/list-tools.js) and the tag editor (js/tag-editor.js).
 * Called once from firetable.ui.init().
 */
firetable.ui.setupPlaylistEvents = function () {
  firetable.ui.setupQueueActions();
  firetable.ui.setupQueueRender();
  firetable.ui.setupQueueSelect();
  firetable.ui.setupQueueFilter();
  firetable.ui.setupListTools();
  firetable.ui.setupTagEditor();
};

// The broken-track check: js/broken-check.js

/** The playlist on screen (may differ from the one the DJ plays from). */
firetable.viewListID = "0";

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
