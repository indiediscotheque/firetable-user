/**
 * queue-rows.js — drawing the playlist on screen (#mainqueue).
 *
 * - A row's HTML: cover, preview, name as Title · Artist, its tags (Next,
 *   Broken, Remix), length and its actions
 * - The list in blocks of rows (.pvchunk, see looks.css): the first 30 at
 *   once, the rest a block at a time when the browser is idle; an update to
 *   the list on screen redraws every row at once and keeps the scroll
 * - The playlist picker's count (#210, #226), and Next on the list you DJ from
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), constants.js
 *   (MEDIA_YOUTUBE), helpers.js, queue-filter.js (filterQueue),
 *   track-swaps.js (activeSwap, renderSwapBar), list-pickers.js
 *   (setListCount), dj-switch.js (drawDjSwitch)
 */

firetable.ui = firetable.ui || {};

(function () {
  var esc = function (s) { return firetable.utilities.htmlEscape(s); };
  var FLAGS = {
    2: ["unavailable"], 5: ["unavailable"], 3: ["blocked in the US"], 6: ["not embeddable"], 7: ["age restricted"],
    8: ["broken (manual)"], 9: ["low audio quality", "disc_full"], 10: ["offtheme", "flag"],
    11: ["made with AI", "smart_toy"]
  };

  /** The ⚠ on a flagged track: what it was flagged as, and when (pressing it unflags it). */
  function flagHtml(flagged) {
    if (!flagged) return '<span class="track-warning"></span>';
    var f = FLAGS[flagged.code] || ["broken"];
    var title = esc('Flagged as ' + f[0] + ' on ' + firetable.utilities.format_date(flagged.date) + '. Click to remove flag.');
    return '<button type="button" class="track-warning" title="' + title + '" aria-label="' + title + '"><span class="material-symbols-filled" aria-hidden="true"> ' + (f[1] || 'warning') + ' </span></button>';
  }

  /**
   * Tags, when they matter: Next (the first song of the list you DJ from; shown
   * by CSS while this is that list), Broken, Remix
   */
  function tagsHtml(track, trackName, pos) {
    var html = pos === 1 ? '<span class="q-tag q-next">Next</span>' : '';
    if (track.flagged) {
      var code = track.flagged.code;
      html += '<span class="q-tag q-broken">' + (code === 9 ? 'Low audio' : code === 10 ? 'Off theme' : code === 11 ? 'AI' : 'Broken') + '</span>';
    }
    if (firetable.utilities.isRemixName(trackName)) html += '<span class="q-tag q-remix">Remix</span>';
    return html;
  }

  /** The song's length, however it was saved (seconds, milliseconds or "m:ss"). */
  function trackSeconds(track) {
    return firetable.actions.parseTrackDurationSeconds(track.duration || track.length || track.dur || track.time ||
      track.seconds || track.msecs || track.ms || 0);
  }

  /** The cover: YouTube's thumbnail, the SoundCloud artwork saved with it, or the room's default. */
  function artHtml(track, isYT) {
    var url = isYT ? 'https://i.ytimg.com/vi/' + track.cid + '/mqdefault.jpg'
      : (track.img || (firetable.imgCache && firetable.imgCache[track.cid]) || '');
    if (!url && ftconfigs.defaultAlbumArtUrl) url = ftconfigs.defaultAlbumArtUrl;
    return '<div class="' + (url ? 'q-art' : 'q-art no-art') + '"' + (url ? ' style="background-image:url(' + esc(url) + ')"' : '') + '></div>';
  }

  /**
   * The row's actions, in the order they're on screen, so Tab goes through
   * them that way. First Delete, Add, Open and Bottom, which ⋮ has too: a
   * computer with a mouse shows them on the row under the pointer or holding
   * the keyboard's focus, so the rest of the time the name has their room.
   * Last on every row, and never moved when those four come up: × while the
   * tags are being edited, ⇄ (when there's a swap), Top and ⋮ (css/looks.css,
   * "Playlist rows' actions").
   */
  function actionsHtml(track, isYT, swap) {
    var platform = isYT ? 'YouTube' : 'SoundCloud';
    var icon = function (cls, title, glyph, extra) {
      return '<button type="button" class="material-symbols-outlined row-icon ' + cls + '" title="' + title + '" aria-label="' + title + '"' + (extra || '') + '>' + glyph + '</button>';
    };
    var swapTitle = swap ? esc('Swap for ' + swap.artist + ' - ' + swap.title + ' (' + firetable.utilities.swapWhat(swap) + ')') : '';
    return icon('deletesong', 'Delete track', 'delete') +
      icon('histeal', 'Add to playlist', 'playlist_add') +
      // Same "open the song" icon as the player bar's, whichever site it's on
      '<a class="material-symbols-outlined row-icon tracklink-btn" target="_blank" rel="noopener" href="' + esc(firetable.utilities.trackPageUrl(track)) +
        '" title="Open on ' + platform + '" aria-label="Open on ' + platform + '">open_in_new</a>' +
      icon('bottomsongs', 'Send to bottom', 'vertical_align_bottom') +
      icon('closeeditor', 'Close tags editor', 'close') +
      // A working copy on YouTube Music the bot found (#swap): one tap to swap it in
      (swap ? icon('swapsong', swapTitle, 'swap_horiz', ' aria-haspopup="dialog"') : '') +
      icon('bumpsongs', 'Send to top', 'vertical_align_top') +
      '<button type="button" class="material-symbols-outlined row-icon row-more" title="More" aria-label="More track options" aria-haspopup="menu" aria-expanded="false">more_vert</button>';
  }

  /**
   * One row of the playlist.
   * @param {string} key - the track's key in the list
   * @param {Object} track
   * @param {boolean} isPreview - it's the song previewing now
   * @param {number} [pos] - its place in the play order (shown, and Next on the first)
   * @returns {string}
   */
  function rowHtml(key, track, isPreview, pos) {
    // Names are plain text; decode ones older code saved HTML-escaped
    var trackName = firetable.utilities.decodeEntities(track.name || "Unknown");
    // Shown as Title · Artist; the stored "Artist - Title" (data-tags) is unchanged
    var sep = trackName.indexOf(" - ");
    var showTitle = sep > 0 ? trackName.slice(sep + 3).trim() : trackName;
    var showArtist = sep > 0 ? trackName.slice(0, sep).trim() : "";
    var nameHtml = '<span class="q-name"><span class="q-title">' + esc(showTitle || trackName) + '</span>' +
      (showArtist ? '<span class="q-artist">' + esc(showArtist) + '</span>' : '') + '</span>';
    var secs = trackSeconds(track);
    var isYT = String(track.type) === String(MEDIA_YOUTUBE);
    var swap = firetable.utilities.activeSwap(track);
    var picked = !!(firetable.queueSel && firetable.queueSel[key]);
    return '<div class="pvbar' + (isPreview ? ' previewing' : '') + (swap ? ' has-swap' : '') + (picked ? ' is-picked' : '') + (track.busStop ? ' is-busstop' : '') + '" id="pvbar' + key + '"' +
      ' data-key="' + key + '" data-type="' + track.type + '" data-cid="' + esc(String(track.cid)) + '"' +
      ' data-tags="' + esc(trackName) + '" data-broken="' + (track.flagged ? '1' : '0') + '" data-track-seconds="' + (secs || '') + '">' +
      '<div class="pvbarWrap">' +
      '<input type="checkbox" class="q-check" aria-label="Select ' + esc(showTitle || trackName) + '"' + (picked ? ' checked' : '') + ' />' +
      artHtml(track, isYT) +
      '<button type="button" id="pv' + key + '" class="material-symbols-filled previewicon" aria-label="' + (isPreview ? 'Stop the preview' : 'Preview') + '">' + (isPreview ? '&#xE034;' : '&#xE037;') + '</button>' +
      flagHtml(track.flagged) +
      (pos ? '<span class="q-num" aria-hidden="true">' + pos + '</span>' : '') +
      '<div class="listwords">' + nameHtml + tagsHtml(track, trackName, pos) +
        (secs > 0 ? '<span class="trackDuration">' + firetable.actions.formatTrackDuration(secs) + '</span>' : '') +
        (track.from === "discover" ? '<span class="pl-from" title="Saved from Discover">Discover</span>' : '') + '</div>' +
      actionsHtml(track, isYT, swap) +
      '</div></div>';
  }
  firetable.ui.queueRowHTML = rowHtml;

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
    var picker = document.getElementById("listpicker");
    if (picker) picker.setAttribute("title", label);
    firetable.ui.renderSwapBar(tracks);
  };

  /** Rows per block in the playlist (see .pvchunk in looks.css). */
  firetable.ui.QUEUE_BLOCK = 100;

  /**
   * Wrap queue rows' HTML in one block.
   * @param {string} rowsHtml - Rows from queueRowHTML
   * @param {number} count    - How many rows
   * @returns {string}
   */
  firetable.ui.queueBlockHTML = function (rowsHtml, count) {
    return '<div class="pvchunk" style="--rows:' + count + '">' + rowsHtml + '</div>';
  };

  // ── Row spacing for off-screen blocks (--q-pitch, see .pvchunk in looks.css) ──
  // Measured from the list's first row whenever its size changes (density
  // setting, fonts loading, the tab being shown), in the frame after: read
  // straight away, it made the browser style and lay out the whole list again
  // before the frame that shows it (the list moving between Live and Discover).
  var pitchObserver = null;
  function watchRowPitch(queueEl) {
    if (!pitchObserver) {
      pitchObserver = new ResizeObserver(firetable.utilities.oncePerFrame(function (entries) {
        var row = entries[0].target;
        var h = row.offsetHeight;
        if (!h || !row.isConnected) return;
        var cs = getComputedStyle(row);
        // neighbouring rows' margins collapse into one
        var pitch = h + Math.max(parseFloat(cs.marginTop) || 0, parseFloat(cs.marginBottom) || 0);
        document.getElementById('mainqueue').style.setProperty('--q-pitch', pitch + 'px');
      }));
    }
    pitchObserver.disconnect();
    var first = queueEl.querySelector('.pvbar');
    if (first) pitchObserver.observe(first);
  }

  /**
   * An empty playlist says so and offers the two ways to fill it; a new
   * member's empty library offers to bring their playlists (1.19).
   */
  function emptyHtml(listID) {
    var lists = firetable.allPlaylists || {};
    var fresh = String(listID) === "0" && !Object.keys(lists).some(function (id) { return lists[id] && lists[id].list && Object.keys(lists[id].list).length; });
    return '<div class="q-empty">' +
      '<i class="material-symbols-outlined" aria-hidden="true">' + (fresh ? 'library_music' : 'queue_music') + '</i>' +
      '<h3>' + (fresh ? 'Bring your playlists' : 'This playlist is empty') + '</h3>' +
      '<p>' + (fresh ? 'Import a playlist from YouTube or SoundCloud, or find songs one by one. What you play for the room comes from here.'
        : 'Add songs with Find tracks, or import a playlist from YouTube or SoundCloud.') + '</p>' +
      '<div class="q-emptyActs"><button type="button" class="butt darkbutt q-emptyImport"><i class="material-symbols-outlined" aria-hidden="true">download</i>Import a playlist</button>' +
      '<button type="button" class="butt graybutt q-emptyFind"><i class="material-symbols-outlined" aria-hidden="true">add</i>Find tracks</button></div></div>';
  }

  /** Rows `from`..`to` of the list, in blocks. */
  function blocksHtml(r, from, to) {
    var BLOCK = firetable.ui.QUEUE_BLOCK, html = '', block = '';
    for (var i = from; i < to; i++) {
      var k = r.keys[i];
      block += rowHtml(k, r.data[k], k === firetable.preview, r.posOf[k]);
      if ((i - from + 1) % BLOCK === 0 || i === to - 1) {
        html += firetable.ui.queueBlockHTML(block, ((i - from) % BLOCK) + 1);
        block = '';
      }
    }
    return html;
  }

  /** The rest of a long list, a block at a time when the browser is idle (to keep the first paint fast). */
  function renderRest(r, container, from) {
    var schedule = window.requestIdleCallback
      ? function (fn) { requestIdleCallback(fn, { timeout: 300 }); }
      : function (fn) { setTimeout(fn, 0); };
    var idx = from;
    var next = function () {
      if (r.gen !== firetable._queueRenderGen) return; // superseded
      var end = Math.min(idx + firetable.ui.QUEUE_BLOCK, r.keys.length);
      var tmp = document.createElement('div');
      tmp.innerHTML = blocksHtml(r, idx, end);
      var newRows = Array.prototype.slice.call(tmp.querySelectorAll('.pvbar'));
      container.append.apply(container, Array.prototype.slice.call(tmp.childNodes));
      idx = end;
      // Apply the active filter to just the newly added rows
      if (firetable.actions.queueFilterActive()) firetable.actions.filterQueue(undefined, newRows);
      if (idx < r.keys.length) schedule(next);
    };
    schedule(next);
  }

  /**
   * Is this an update to the playlist already on screen (send to top/bottom,
   * delete, reorder, add) rather than a playlist being opened? Ticks follow:
   * another list's don't carry over, and gone songs drop theirs.
   */
  function noteShown(container, data, listKey) {
    var isUpdate = firetable._queueShownList === listKey && container.querySelector('.pvbar') !== null;
    if (firetable._queueShownList != null && firetable._queueShownList !== listKey && firetable.actions.clearQueueSelection) firetable.actions.clearQueueSelection();
    if (firetable.queueSel) Object.keys(firetable.queueSel).forEach(function (k) { if (!data || !data[k]) delete firetable.queueSel[k]; });
    firetable._queueShownList = listKey;
    return isUpdate;
  }

  /** Draw the playlist on screen, in play order or the view-only sort. */
  firetable.ui.renderQueue = function (okdata, listID) {
    // Each render gets a number; blocks from an older render stop when a
    // newer one starts, so stale rows never get appended to the new list.
    var r = { gen: firetable._queueRenderGen = (firetable._queueRenderGen || 0) + 1, data: okdata, keys: firetable.actions.sortedQueueKeys(okdata), posOf: {} };
    var container = document.getElementById('mainqueue');
    // each row's place in the play order (the number shown), sorted or not
    if (okdata) Object.keys(okdata).forEach(function (k, n) { r.posOf[k] = n + 1; });
    firetable.ui.markDjList();
    var isUpdate = noteShown(container, okdata, String(listID));
    if (!r.keys.length) {
      container.innerHTML = emptyHtml(listID);
      firetable.actions.filterQueue('');
      return;
    }
    // Updates: redraw every row in one pass and keep the scroll position, so
    // the list doesn't collapse to 30 rows and visibly re-grow.
    var first = isUpdate ? r.keys.length : Math.min(30, r.keys.length);
    var scroller = document.getElementById('queuelist');
    var keepScroll = isUpdate && scroller ? scroller.scrollTop : null;
    container.innerHTML = blocksHtml(r, 0, first);
    watchRowPitch(container);
    firetable.actions.filterQueue();
    if (keepScroll !== null) scroller.scrollTop = keepScroll;
    if (r.keys.length > first) renderRest(r, container, first);
  };

  /** Follow the playlist on screen (once, from setupPlaylistEvents). */
  firetable.ui.setupQueueRender = function () {
    ftapi.events.on("playlistChanged", function (okdata, listID) {
      firetable.saved.setOpen(okdata, listID);
      firetable.queue = okdata;
      firetable._queueList = listID;
      firetable.ui.renderListCount(okdata, listID);
      firetable.ui.renderQueue(okdata, listID);
    });
    ftapi.events.on("djListChanged", function () { firetable.ui.markDjList(); });
  };
})();
