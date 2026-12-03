/**
 * playlists.js — playlist preferences, formats and order (#118, #117).
 *
 * - firetable.plPrefs: your playlist preferences, kept in playlistPrefs/<uid>
 *     defaultList  which list is your default (★): it opens first
 *     defaultName  a name for the built-in list (queues/<uid>), "Default Playlist" if unset
 *     order        {listID: n} your own order for the lists
 *     format       {listID: "ytm"|"video"|"sc"} what a list is kept to: YouTube
 *                  Music, YouTube videos or SoundCloud. Unset: any source. The
 *                  bot's nightly swap suggestions are YouTube Music audio
 *                  tracks, the artist's videos for lists set to videos, and
 *                  none for SoundCloud lists (firetable-hostbot lib/swaps.js);
 *                  a SoundCloud list takes SoundCloud tracks only, and the
 *                  others YouTube tracks only.
 * - firetable.utilities.sortedLists(): every list in your order (the pickers,
 *   js/list-pickers.js, fill from it)
 * - renameList / deleteLists, which the All Playlists dialog
 *   (js/playlist-index.js) and the playlist's ⋮ menu use.
 */

firetable.plPrefs = { defaultList: "0", defaultName: "", order: {}, format: {} };

// ─── Preferences ─────────────────────────────────────────────────────────────

/** Load your playlist preferences. Always resolves (defaults if unreadable). */
firetable.actions.loadPlaylistPrefs = function () {
  if (!ftapi.uid) return Promise.resolve(firetable.plPrefs);
  return ftapi.db().ref("playlistPrefs/" + ftapi.uid).once("value").then(function (snap) {
    var v = snap.val() || {};
    firetable.plPrefs = {
      defaultList: typeof v.defaultList === "string" ? v.defaultList : "0",
      defaultName: typeof v.defaultName === "string" ? v.defaultName : "",
      order: v.order || {},
      format: v.format && typeof v.format === "object" ? v.format : {}
    };
    return firetable.plPrefs;
  }, function () { return firetable.plPrefs; });
};

/** Save part of your preferences (merged). */
firetable.actions.savePlaylistPrefs = function (changes) {
  Object.keys(changes).forEach(function (k) {
    if (k.indexOf("order/") === 0) firetable.plPrefs.order[k.slice(6)] = changes[k];
    else if (k.indexOf("format/") === 0) {
      if (changes[k] === null) delete firetable.plPrefs.format[k.slice(7)];
      else firetable.plPrefs.format[k.slice(7)] = changes[k];
    }
    else firetable.plPrefs[k] = changes[k] === null ? (k === "defaultList" ? "0" : "") : changes[k];
  });
  return ftapi.db().ref("playlistPrefs/" + ftapi.uid).update(changes).catch(function (e) {
    console.warn("Couldn't save playlist preferences:", e && e.message);
  });
};

/** The built-in list's name. */
firetable.utilities.defaultListName = function () {
  return firetable.plPrefs.defaultName || "Default Playlist";
};

// ─── Formats ─────────────────────────────────────────────────────────────────

/** What a list can be kept to, and what each means for its tracks and swaps. */
firetable.utilities.LIST_FORMATS = {
  ytm: { name: "YouTube Music", help: "YouTube tracks only. Broken tracks get YouTube Music audio tracks as swaps." },
  video: { name: "YouTube videos", help: "YouTube tracks only. Broken tracks get the artist's own videos as swaps, never audio tracks." },
  sc: { name: "SoundCloud", help: "SoundCloud tracks only. No swaps for broken tracks." }
};

/** Does the list on screen take videos (its swaps are music videos, not audio tracks)? */
firetable.utilities.viewingVideoList = function () {
  return firetable.utilities.listFormat(firetable.viewListID || firetable.ui.shownList() || "0") === "video";
};

/** A list's format: "ytm", "video" or "sc", or "" when it takes any source. */
firetable.utilities.listFormat = function (listID) {
  var f = (firetable.plPrefs.format || {})[String(listID == null ? "0" : listID)];
  return firetable.utilities.LIST_FORMATS[f] ? f : "";
};

/**
 * Why a track can't go in a list, or "" when it can: a SoundCloud list takes
 * SoundCloud tracks only; one kept to YouTube Music or videos, YouTube only.
 * @param {string} listID
 * @param {number} type - MEDIA_YOUTUBE or MEDIA_SOUNDCLOUD
 */
firetable.utilities.formatRefusal = function (listID, type) {
  var f = firetable.utilities.listFormat(listID);
  if (!f) return "";
  var sc = Number(type) === MEDIA_SOUNDCLOUD;
  if (f === "sc" && !sc) return "\u201c" + firetable.utilities.listName(listID) + "\u201d is kept to SoundCloud tracks.";
  if (f !== "sc" && sc) return "\u201c" + firetable.utilities.listName(listID) + "\u201d is kept to YouTube tracks.";
  return "";
};

/** Is this your default list? */
firetable.utilities.isDefaultList = function (listID) {
  return String(listID) === String(firetable.plPrefs.defaultList || "0");
};

/**
 * Every list (the built-in one included) in your order. Until you reorder
 * them, the default comes first and the rest oldest first; lists you haven't
 * placed yet (new ones) go at the end.
 * @param {Object} allPlaylists - playlists/<uid> value
 * @returns {Array<{id:string, name:string, list:Object}>}
 */
firetable.utilities.sortedLists = function (allPlaylists) {
  var lists = [{ id: "0", name: firetable.utilities.defaultListName(), list: null, builtIn: true }];
  Object.keys(allPlaylists || {}).forEach(function (id) {
    var pl = allPlaylists[id];
    if (pl && typeof pl === "object") lists.push({ id: id, name: firetable.utilities.decodeEntities(String(pl.name || "Untitled")), list: pl.list || {} });
  });
  var order = firetable.plPrefs.order || {};
  var pos = function (l, i) { return typeof order[l.id] === "number" ? order[l.id] : 100000 + i; };
  lists.forEach(function (l, i) { l.pos = pos(l, i); });
  var customOrder = Object.keys(order).length > 0;
  lists.sort(function (a, b) {
    if (!customOrder) {
      var da = firetable.utilities.isDefaultList(a.id), db = firetable.utilities.isDefaultList(b.id);
      if (da !== db) return da ? -1 : 1;
    }
    return a.pos - b.pos;
  });
  return lists;
};

// (Track counts and the playlist pickers are js/list-pickers.js.)

// ─── Lists ───────────────────────────────────────────────────────────────────
// (The All Playlists dialog itself is js/playlist-index.js.)

/** Track count, how many are flagged, and how many of those have a swap ready. */
firetable.utilities.listStats = function (tracks, listID) {
  var n = 0, broken = 0, swaps = 0;
  Object.keys(tracks || {}).forEach(function (k) {
    if (!tracks[k]) return;
    n++;
    if (tracks[k].flagged) broken++;
    if (firetable.utilities.activeSwap(tracks[k], listID)) swaps++;
  });
  return { n: n, broken: broken, swaps: swaps };
};

/** Rename a list (the built-in one's name lives in your preferences). */
firetable.actions.renameList = function (listID, name) {
  name = String(name || "").trim().slice(0, 80);
  if (String(listID) === "0") {
    var builtInName = name === "Default Playlist" ? "" : name;
    if (builtInName === firetable.plPrefs.defaultName) return Promise.resolve();
    return firetable.actions.savePlaylistPrefs({ defaultName: builtInName || null }).then(function () {
      firetable.ui.relabelList("0", firetable.utilities.defaultListName());
    });
  }
  if (!name) return Promise.resolve();
  var pl = firetable.allPlaylists && firetable.allPlaylists[listID];
  if (pl && firetable.utilities.decodeEntities(String(pl.name)) === name) return Promise.resolve();
  if (pl) pl.name = name;
  return ftapi.db().ref("playlists/" + ftapi.uid + "/" + listID + "/name").set(name).then(function () {
    firetable.ui.relabelList(listID, name);
  });
};

/** Delete several lists, moving the DJ list / view / default off them first. */
firetable.actions.deleteLists = function (ids) {
  ids = ids.filter(function (id) { return id && id !== "0"; });
  if (!ids.length) return;
  var gone = function (id) { return ids.indexOf(String(id)) !== -1; };
  if (gone(firetable.plPrefs.defaultList)) firetable.actions.savePlaylistPrefs({ defaultList: null });
  var fallback = firetable.plPrefs.defaultList || "0";
  var djList = (ftapi.users[ftapi.uid] && ftapi.users[ftapi.uid].selectedList) || ftapi.selectedListThing;
  if (gone(djList)) {
    ftapi.actions.switchDjList(fallback);
    var djPicker = document.getElementById("djlistpicker");
    if (djPicker) djPicker.value = fallback;
  }
  var listUpdates = {}, orderUpdates = {}, shareUpdates = {};
  ids.forEach(function (id) {
    listUpdates[id] = null;
    shareUpdates[id] = null; // a shared one's link stops working too
    orderUpdates["order/" + id] = null;
    orderUpdates["format/" + id] = null;
    if (firetable.allPlaylists) delete firetable.allPlaylists[id];
    delete firetable.plPrefs.order[id];
    if (firetable.plPrefs.format) delete firetable.plPrefs.format[id];
  });
  ftapi.db().ref("playlists/" + ftapi.uid).update(listUpdates).catch(ftapi.saveFailed("that change to your playlists"));
  ftapi.db().ref("playlistPrefs/" + ftapi.uid).update(orderUpdates).catch(function () { /* rules not deployed yet */ });
  ftapi.db().ref("sharedLists/" + ftapi.uid).update(shareUpdates).catch(function () { /* rules not deployed yet */ });
  var viewing = firetable.ui.shownList();
  firetable.ui.fillPlaylistPickers(firetable.allPlaylists);
  if (gone(viewing)) firetable.ui.pickList(fallback);
};

// ─── All Playlists (js/playlist-index.js, loaded the first time it opens) ────

/** Open All Playlists, loading it first the first time. */
firetable.actions.openPlaylistIndex = function () {
  return ftLazy.own("plindex-js", "js/playlist-index.js").then(function () {
    firetable.plIndex.open();
  }, function () {
    firetable.ui.toast("Couldn't load All Playlists. Check your connection and try again.", "error");
  });
};

firetable.ui.setupPlaylistIndex = function () {
  var btn = document.getElementById("plIndexBtn");
  if (btn) btn.addEventListener("click", function () { firetable.actions.openPlaylistIndex(); });
  // signed out: your preferences and counts go (the dialog closes itself, js/playlist-index.js)
  ftapi.events.on("loggedOut", function () {
    firetable.plPrefs = { defaultList: "0", defaultName: "", order: {}, format: {} };
    firetable.listCounts = {};
    firetable.listCountsLoaded = 0;
    firetable.liveCountID = null;
  });
};
