/**
 * discover-retag.js — a mod fixing a Discover song's tags.
 *
 * The site's tag editor, as on Recent: saving fixes the upload's tags for
 * the room (globalTracks, and the tag log the hostbot spreads to every copy
 * and to Discover's published charts and lists). The room's own song goes
 * through !fixtags, so the stage shows it too. What's on screen in Discover
 * takes the new tags at once.
 *
 * discover.js loads it the first time a mod opens the editor (js/lazy.js)
 * and makes the one there is with firetable.discoverRetag(deps): its state
 * (D, libData, lists, P, details; sheetTrack and menuTrack as functions, as
 * they change) and helpers (canRetag, discoverActive, mediaSession,
 * renderBrowse, renderSide, renderBar, renderFull, openSheet). It returns
 * {edit(track, anchor)}.
 */
firetable.discoverRetag = (function () {
  "use strict";
  var deps = null; // discover.js's state and helpers (there's one editor a page)

  function edit(t, anchor) {
    if (!deps.canRetag(t)) return;
    var type = Number(t.type || 1), cid = String(t.cid);
    var before = (t.a ? t.a + " - " : "") + (t.t || "");
    document.querySelectorAll(".pvbar.editing").forEach(function (row) { row.classList.remove("editing"); });
    firetable.editingPvbar = null;
    firetable.tagEditNowPlaying = null;
    firetable.ui.openTagEditor(anchor, before, "bottom");
    firetable.tagEditTarget = {
      save: function (tag) {
        if (tag === before) return;
        var s = firetable.song;
        var playing = s && String(s.cid) === cid && Number(s.type || 1) === type;
        var shown = function () { retagged(type, cid, tag); };
        if (playing) {
          ftapi.actions.sendBotCommand("!fixtags " + tag);
          firetable.ui.toast("Tags sent: " + tag, "success");
          return shown();
        }
        ftapi.actions.editTag(type, cid, tag, null, "discover", function (err) {
          if (err) return firetable.ui.toast("Couldn't save those tags. Please try again.", "error");
          firetable.ui.toast("Tags saved: " + tag, "success");
          shown();
        });
      }
    };
  }
  /** The song's rows everywhere Discover keeps them, as the hostbot's retag does. */
  function eachSongRow(value, type, cid, fn, seen) {
    if (!value || typeof value !== "object") return;
    if (seen.has(value)) return;
    seen.add(value);
    if (value.cid != null && String(value.cid) === cid && Number(value.type || 1) === type && (typeof value.a === "string" || typeof value.t === "string")) return fn(value);
    Object.keys(value).forEach(function (k) { eachSongRow(value[k], type, cid, fn, seen); });
  }
  function retagged(type, cid, tag) {
    var sep = tag.indexOf(" - ");
    var a = sep === -1 ? tag : tag.slice(0, sep), ti = sep === -1 ? "" : tag.slice(sep + 3);
    var seen = new Set();
    [deps.D.data, deps.libData, deps.lists, deps.P.track, deps.sheetTrack(), deps.menuTrack()].forEach(function (v) {
      eachSongRow(v, type, cid, function (row) { row.a = a; row.t = ti; }, seen);
    });
    delete deps.details[type + "_" + cid]; // its history may now be another song's
    var P = deps.P;
    if (P.track && String(P.track.cid) === cid && Number(P.track.type || 1) === type && deps.discoverActive()) deps.mediaSession(P.track);
    if (deps.D.mode === "discover") deps.renderBrowse();
    deps.renderSide();
    deps.renderBar();
    deps.renderFull(true);
    var dlg = document.getElementById("dSheetBox");
    var sheet = deps.sheetTrack();
    if (dlg && dlg.open && sheet && String(sheet.cid) === cid && Number(sheet.type || 1) === type) deps.openSheet(sheet);
  }

  return function (d) {
    deps = d;
    return { edit: edit };
  };
})();
