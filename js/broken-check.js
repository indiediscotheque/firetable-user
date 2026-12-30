/**
 * broken-check.js — the broken-track check (#92): which songs in a playlist
 * can't play here any more, flagged where everyone sees them.
 *
 * Run from a playlist's ⋮ (Check for broken tracks), from a row's ⋮ in All
 * Playlists, and quietly in the background when a list is opened, at most
 * once a week. Every call returns a Promise.
 *
 * Depends on: state.js (firetable), constants.js (STORAGE), soundcloud-api.js
 *   (scProxy, scLegacy, getJSON), firetable.js (ftapi)
 */

// ─── Broken-track check (#92) ────────────────────────────────────────────────
// Looks up every track in a playlist and flags the ones that can't play here:
// YouTube videos that are gone, private, not embeddable, age-restricted,
// blocked in the US or premieres that haven't started, and SoundCloud tracks
// that are gone, blocked or only a 30-second preview. The hostbot checks each
// track with the same rules (and codes) before it plays (lib/checks.js). Tracks
// that were flagged automatically but play fine again get their flag cleared.
// Manual flags (broken / low quality / off-theme) are never touched, nor is the
// bot's "made with AI" (11): only the bot can ask YouTube for that label.
//
// Cost: one YouTube API call (1 quota unit) per 50 tracks, one SoundCloud
// proxy call per 50 tracks. Each list is also re-checked quietly in the
// background when you open it, at most once a week.

/** Flag codes the checker may set or clear. */
var AUTO_FLAG_CODES = [1, 2, 3, 4, 5, 6, 7];
var BROKEN_RECHECK_MS = 7 * 24 * 3600 * 1000;

firetable.brokenCheck = { running: false };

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
  return firetable.utilities.getJSON("https://www.googleapis.com/youtube/v3/videos", {
    part: "status,contentDetails,snippet",
    id: ids.join(","),
    maxResults: 50,
    fields: "items(id,status(embeddable,privacyStatus,uploadStatus),contentDetails(regionRestriction,contentRating/ytRating),snippet/liveBroadcastContent)",
    key: ftconfigs.youtubeKey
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
    if (!err || !err.unavailable) throw err;
    // No site proxy: ask the legacy one, one track at a time
    var out = {};
    return ids.reduce(function (p, id) {
      return p.then(function () {
        return firetable.actions.scLegacy(SC_PROXY_URL + "?type=tracks&q=" + encodeURIComponent(id)).then(
          function (t) { out[id] = t; },
          function (e) { if (e && e.status === 404) out[id] = null; } // network trouble: unknown, skip
        ).then(function () { return firetable.utilities.wait(250); });
      });
    }, Promise.resolve()).then(function () { return out; });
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
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
};

/**
 * One check's working state: the list's tracks by source (cid -> their
 * keys), the flag changes to save, and the tally so far.
 */
function brokenRun(tracks, result, onProgress) {
  var run = { tracks: tracks, yt: {}, sc: {}, updates: {}, now: ftapi.now(), result: result };
  run.progress = function () { if (onProgress) onProgress(result.checked + result.skipped, result.total); };
  Object.keys(tracks).forEach(function (key) {
    var t = tracks[key];
    if (!t || !t.cid) return;
    var bucket = String(t.type) === "2" ? run.sc : run.yt;
    (bucket[t.cid] = bucket[t.cid] || []).push(key);
    result.total++;
  });
  run.progress();
  return run;
}

/**
 * What the check found for some songs: flag the ones that can't play (or
 * change an automatic flag's reason), and clear automatic flags on ones that
 * play again. Manual flags stay.
 */
function brokenApply(run, bucket, statuses, problemFor) {
  var result = run.result;
  Object.keys(statuses).forEach(function (cid) {
    var code = problemFor(statuses[cid]);
    (bucket[cid] || []).forEach(function (key) {
      var flag = run.tracks[key].flagged;
      var auto = !flag || AUTO_FLAG_CODES.indexOf(flag.code) !== -1;
      result.checked++;
      if (code) {
        result.broken++;
        if (!flag) { run.updates[key + "/flagged"] = { date: run.now, code: code }; result.newlyBroken++; }
        else if (auto && flag.code !== code) run.updates[key + "/flagged"] = { date: run.now, code: code };
      } else if (flag && auto) {
        run.updates[key + "/flagged"] = null;
        if (run.tracks[key].swap) run.updates[key + "/swap"] = null;
        result.fixed++;
      }
    });
  });
}

/** A bucket's ids, 50 at a time (one request each). */
function brokenChunks(obj) {
  var ids = Object.keys(obj), out = [];
  for (var i = 0; i < ids.length; i += 50) out.push(ids.slice(i, i + 50));
  return out;
}

/** Songs that couldn't be checked: counted, not guessed at. */
function brokenSkip(run, bucket, ids) {
  ids.forEach(function (cid) { run.result.skipped += (bucket[cid] || []).length; });
  run.progress();
}

/** YouTube's songs, 50 at a time with a pause between; after a failure the rest are skipped. */
function brokenYouTube(run, step) {
  var yt = run.yt, result = run.result, chunks = brokenChunks(yt);
  if (!firetable.utilities.hasYouTubeKey()) {
    chunks.forEach(function (ids) { brokenSkip(run, yt, ids); });
    if (chunks.length) result.error = "YouTube checks need an API key.";
    return step;
  }
  chunks.forEach(function (ids, n) {
    step = step.then(function () {
      if (n) return firetable.utilities.wait(150);
    }).then(function () {
      if (result.ytDown) return brokenSkip(run, yt, ids);
      return firetable.actions.ytVideoStatus(ids).then(function (items) {
        var statuses = {};
        ids.forEach(function (id) { statuses[id] = items[id] || null; });
        brokenApply(run, yt, statuses, firetable.utilities.youTubeProblem);
        run.progress();
      }, function (fail) {
        // Quota, bad key, offline: don't guess, stop asking YouTube
        result.ytDown = true;
        result.error = "YouTube didn't answer (" + ((fail && fail.status) || "offline") + "), so some tracks weren't checked.";
        brokenSkip(run, yt, ids);
      });
    });
  });
  return step;
}

/** SoundCloud's songs, 50 at a time; after a failure the rest are skipped. */
function brokenSoundCloud(run, step) {
  var sc = run.sc, result = run.result;
  brokenChunks(sc).forEach(function (ids) {
    step = step.then(function () {
      if (result.scDown) return brokenSkip(run, sc, ids);
      return firetable.actions.scTrackStatus(ids).then(function (statuses) {
        brokenApply(run, sc, statuses, firetable.utilities.soundCloudProblem);
        brokenSkip(run, sc, ids.filter(function (id) { return !(id in statuses); }));
        run.progress();
      }, function () {
        result.scDown = true;
        result.error = "SoundCloud didn't answer, so some tracks weren't checked.";
        brokenSkip(run, sc, ids);
      });
    });
  });
  return step;
}

/** Save the flag changes, only for songs still in the list. */
function brokenSave(ref, updates) {
  return Promise.resolve(ref.once("value")).then(function (s2) {
    var live = s2.val() || {};
    Object.keys(updates).forEach(function (path) { if (!live[path.split("/")[0]]) delete updates[path]; });
    return Object.keys(updates).length ? ref.update(updates) : null;
  });
}

/**
 * Check a playlist and update its flags.
 * @param {string} listID - "0" for the default list
 * @param {{quiet?:boolean, onProgress?:function(number, number)}} [opts]
 * @returns {Promise<{checked:number, total:number, broken:number, newlyBroken:number, fixed:number, skipped:number, error?:string}>}
 */
firetable.actions.checkBrokenTracks = function (listID, opts) {
  opts = opts || {};
  var bc = firetable.brokenCheck;
  if (bc.running) return Promise.reject({ message: "A check is already running." });
  bc.running = true;
  var ref = ftapi.lookup.listRef(listID);
  var result = { checked: 0, total: 0, broken: 0, newlyBroken: 0, fixed: 0, skipped: 0 };
  return Promise.resolve(ref.once("value")).then(function (snap) {
    var run = brokenRun(snap.val() || {}, result, opts.onProgress);
    return brokenSoundCloud(run, brokenYouTube(run, Promise.resolve())).then(function () {
      return brokenSave(ref, run.updates);
    });
  }).then(function () {
    try { localStorage[firetable.utilities.brokenCheckKey(listID)] = String(Date.now()); } catch (e) { /* private mode */ }
    bc.running = false;
    return result;
  }, function (err) {
    bc.running = false;
    throw err;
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
