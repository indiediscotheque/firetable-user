/**
 * list-pickers.js — your playlists' track counts, and the playlist pickers.
 *
 * Every playlist <select> (which list is shown, #listpicker; what you DJ
 * from, #djlistpicker; the add-to-playlist picker, #stealpicker; Merge's)
 * is filled through firetable.ui.fillPlaylistSelect, in your order
 * (firetable.utilities.sortedLists, playlists.js). Each option reads
 * "★ Friday set · 8 songs, 1 broken": a star on the default, and the count
 * once it's known. Counts are kept per list (firetable.listCounts), counted
 * in the background a few lists at a time, and saved on this device so they
 * show right away next visit.
 *
 * Depends on: state.js (firetable), helpers.js (pluralize), playlists.js
 *   (sortedLists, isDefaultList, listStats), firetable.js (ftapi)
 */

/** Known track counts per list id: { n, broken }. Filled as lists load. */
firetable.listCounts = firetable.listCounts || {};

/**
 * Option text for a list: a star marks the default, and once it's known the
 * count follows the name in words, "★ Friday set · 8 songs, 1 broken" (it
 * was "(8, 1 ⚠)"). The list's name alone is the option's data-name.
 */
firetable.utilities.listLabel = function (listID, name) {
  var c = firetable.listCounts[String(listID)];
  var count = c ? " · " + firetable.utilities.pluralize(c.n, "song", "songs") + (c.broken ? ", " + c.broken.toLocaleString("en-US") + " broken" : "") : "";
  return (firetable.utilities.isDefaultList(listID) ? "★ " : "") + name + count;
};

/**
 * Store a list's track count and update its text in every picker.
 * @param {string} listID
 * @param {{n:number, broken:number}} stats
 */
firetable.ui.setListCount = function (listID, stats) {
  listID = String(listID);
  var prev = firetable.listCounts[listID];
  if (prev && prev.n === stats.n && prev.broken === stats.broken) return;
  firetable.listCounts[listID] = { n: stats.n, broken: stats.broken };
  firetable.ui.relabelList(listID);
  firetable.actions.saveListCounts();
};

/** Remember the counts on this device so they show right away next visit. */
firetable.actions.saveListCounts = function () {
  clearTimeout(firetable.actions.saveListCounts.timer);
  firetable.actions.saveListCounts.timer = setTimeout(function () {
    if (!ftapi.uid) return;
    try { localStorage.setItem(STORAGE.listCounts + ftapi.uid, JSON.stringify(firetable.listCounts)); } catch (e) { /* storage full or blocked */ }
  }, 500);
};

/** Show the counts saved last visit until fresh ones arrive. */
firetable.actions.restoreListCounts = function () {
  firetable.listCounts = {};
  if (!ftapi.uid) return;
  try {
    var saved = JSON.parse(localStorage.getItem(STORAGE.listCounts + ftapi.uid) || "{}");
    Object.keys(saved || {}).forEach(function (id) {
      var c = saved[id];
      if (c && typeof c.n === "number") firetable.listCounts[id] = { n: c.n, broken: Number(c.broken) || 0 };
    });
  } catch (e) { /* unreadable: start empty */ }
};

/**
 * Count every list's tracks (and flagged ones) in the background and put the
 * numbers in the pickers. A few lists at a time; never downloads whole lists.
 * @param {Object} allPlaylists - {listID: {name}}
 * @param {{flaggedOnly: boolean}} [opts] - flaggedOnly: lists already counted
 *   get only their flagged counts again (just the flagged tracks download;
 *   counting a list's length downloads every track's key)
 */
firetable.actions.loadListCounts = function (allPlaylists, opts) {
  var flaggedOnly = !!(opts && opts.flaggedOnly);
  var uid = ftapi.uid;
  var ids = ["0"].concat(Object.keys(allPlaylists || {}));
  // forget lists that are gone
  Object.keys(firetable.listCounts).forEach(function (id) {
    if (ids.indexOf(id) === -1) delete firetable.listCounts[id];
  });
  firetable.listCountsLoaded = Date.now();
  var next = 0;
  var worker = function () {
    if (next >= ids.length || ftapi.uid !== uid) return Promise.resolve();
    var id = ids[next++];
    var known = firetable.listCounts[id];
    var counted = flaggedOnly && known && typeof known.n === "number"
      ? ftapi.lookup.listFlagged(id).then(function (f) { return { n: known.n, broken: f.broken, swaps: f.swaps }; })
      : ftapi.lookup.listCount(id);
    return counted.then(function (s) {
      // the list you're viewing is counted live; don't overwrite it
      if (ftapi.uid === uid && id !== firetable.liveCountID) firetable.ui.setListCount(id, s);
    }, function (err) {
      console.warn("[firetable] couldn't count the tracks in list " + id + ":", err && err.message);
    }).then(worker);
  };
  var workers = [];
  for (var i = 0; i < Math.min(4, ids.length); i++) workers.push(worker());
  return Promise.all(workers).then(function () { firetable.actions.saveListCounts(); });
};

// Recount when you come back to the tab after a while: the bot flags tracks
// while you're away. Playing from a list moves a track, it doesn't add or take
// one away, so only the flagged counts are fetched again (lists new since the
// last count are counted in full); the page's next load counts everything.
document.addEventListener("visibilitychange", function () {
  if (document.visibilityState !== "visible" || !ftapi.uid || !firetable.listCountsLoaded) return;
  if (Date.now() - firetable.listCountsLoaded < 15 * 60 * 1000) return;
  firetable.listCountsLoaded = Date.now();
  ftapi.lookup.listNames(function (all) { firetable.actions.loadListCounts(all, { flaggedOnly: true }); });
});

/**
 * Fill a playlist <select>, keeping what it had chosen when that's still there.
 * @param {?HTMLSelectElement} sel - nothing happens without one
 * @param {Object} allPlaylists
 * @param {Array<{value:string, text:string}>} [lead] - options to put first
 * @param {string} [idPrefix] - id for each option (id + listID)
 */
firetable.ui.fillPlaylistSelect = function (sel, allPlaylists, lead, idPrefix) {
  if (!sel) return;
  var keep = sel.selectedIndex >= 0 ? sel.value : null;
  var option = function (value, text) {
    var o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    return o;
  };
  var options = (lead || []).map(function (o) { return option(o.value, o.text); });
  firetable.utilities.sortedLists(allPlaylists).forEach(function (l) {
    // counted from the tracks only when they were given (names alone leave the known count)
    var given = allPlaylists && allPlaylists[l.id] && allPlaylists[l.id].list;
    if (given && !l.builtIn) firetable.listCounts[String(l.id)] = firetable.utilities.listStats(given, l.id);
    var o = option(l.id, firetable.utilities.listLabel(l.id, l.name));
    if (l.name != null) o.setAttribute("data-name", l.name);
    if (idPrefix && l.id !== "0") o.id = idPrefix + l.id;
    options.push(o);
  });
  sel.replaceChildren.apply(sel, options);
  if (keep != null && options.some(function (o) { return o.value === keep; })) sel.value = keep;
};

/** Fill the "view" and "DJ from" pickers. */
firetable.ui.fillPlaylistPickers = function (allPlaylists) {
  firetable.allPlaylists = allPlaylists || {};
  firetable.ui.fillPlaylistSelect(document.getElementById("listpicker"), allPlaylists, null, "pdopt");
  firetable.ui.fillPlaylistSelect(document.getElementById("djlistpicker"), allPlaylists);
};

/** Update a list's name (and star, and count) in every picker without reloading them. */
firetable.ui.relabelList = function (listID, name) {
  document.querySelectorAll(":is(#listpicker, #djlistpicker, #stealpicker, #mergepicker, #mergepicker2) option").forEach(function (o) {
    if (o.value !== String(listID)) return;
    if (name != null) o.setAttribute("data-name", name);
    var label = o.getAttribute("data-name");
    if (label != null) o.textContent = firetable.utilities.listLabel(listID, label);
  });
};

/** The list shown in Your playlists (#listpicker's value; "" before the pickers are there). */
firetable.ui.shownList = function () {
  var picker = document.getElementById("listpicker");
  return picker ? picker.value : "";
};

/**
 * Show a list in Your playlists: choose it in #listpicker, and tell the
 * picker's listeners (users.js loads the list on change).
 * @param {string} listID
 */
firetable.ui.pickList = function (listID) {
  var picker = document.getElementById("listpicker");
  if (!picker) return;
  picker.value = listID;
  picker.dispatchEvent(new Event("change", { bubbles: true }));
};
