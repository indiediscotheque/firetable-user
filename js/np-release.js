/**
 * np-release.js — the song's original release on the stage, under its artist
 * (js/room.js calls it with each song's facts, tagUpdate). Like Intergalactic
 * FM's now playing: where the artist is from, the album, the label and its
 * catalog number, the year (firetable-hostbot, README "every song's release").
 * The full-screen player has the same line (js/discover-full.js), for any
 * song it plays, looked up here (forSong) from the bot's public releaseInfo.
 */
firetable.npRelease = (function () {
  "use strict";
  var TIERS = ["full", "noCat", "noAlbum", "yearFirst"];
  var lines = new Map(); // each line drawn: its element → its release
  var FIELDS = ["y", "alb", "l", "cat", "cc"];

  function country(cc) {
    try { return window.Intl && Intl.DisplayNames ? new Intl.DisplayNames(["en"], { type: "region" }).of(cc) : cc; } catch (e) { return cc; }
  }

  /** The line's parts for one way of fitting it: everything, then less (the year is never what's cut). */
  function build(el, rel, tier) {
    el.textContent = "";
    var add = function (tag, cls, text, hide) {
      var s = document.createElement(tag);
      s.className = cls;
      s.textContent = text;
      if (hide) s.setAttribute("aria-hidden", "true");
      el.appendChild(s);
      return s;
    };
    var sep = function () { add("span", "np-rel-sep", " · ", true); };
    var cc = /^[A-Z]{2}$/.test(rel.cc || "") ? rel.cc : null;
    if (cc) {
      var f = add("span", "np-rel-flag", String.fromCodePoint(0x1F1E6 + cc.charCodeAt(0) - 65, 0x1F1E6 + cc.charCodeAt(1) - 65), true);
      if (window.twemoji) { try { twemoji.parse(f); } catch (e) { /* Windows draws the letters */ } }
    }
    var label = rel.l ? (rel.l === "self-released" ? "Self-released" : rel.l) : null;
    var parts = [];
    if (rel.alb && (tier === "full" || tier === "noCat")) parts.push(function () { add("cite", "np-rel-album", rel.alb); });
    if (label) parts.push(function () { add("span", "np-rel-label", label); if (rel.cat && tier === "full") add("span", "np-rel-cat", " " + rel.cat); });
    if (rel.y) parts[tier === "yearFirst" ? "unshift" : "push"](function () { add("span", "np-rel-year", String(rel.y)); });
    parts.forEach(function (p, i) { if (i) sep(); p(); });
  }

  /** The line's whole, for its title and for screen readers. */
  function whole(rel) {
    var cc = /^[A-Z]{2}$/.test(rel.cc || "") ? rel.cc : null;
    var label = rel.l ? (rel.l === "self-released" ? "Self-released" : rel.l) + (rel.cat ? " " + rel.cat : "") : null;
    return (cc ? "From " + country(cc) + ". " : "") + [rel.alb, label, rel.y].filter(Boolean).join(" · ");
  }

  /** As much as fits: the whole line, then without the catalog number, then without the album, then the year first. */
  function fitOne(el, rel) {
    for (var i = 0; i < TIERS.length; i++) {
      build(el, rel, TIERS[i]);
      if (el.scrollWidth <= el.clientWidth + 1) break;
    }
  }

  /** Every line drawn, fitted again (a resize, the countdown's card taking room). */
  function fit() {
    lines.forEach(function (rel, el) {
      if (!el.isConnected) lines.delete(el);
      else if (!el.hidden) fitOne(el, rel);
    });
  }

  /**
   * The song's original release under its artist, as a record listing gives it
   * (the bot's tagUpdate release): the artist's flag, the album, the label and
   * its catalog number, the year. One line, fitted to the room it has.
   * @param {?{y: number, alb: string, l: string, cat: string, cc: string}} rel
   */
  function into(el, rel) {
    var shown = rel && (rel.y || rel.l || rel.alb) ? rel : null;
    el.hidden = !shown;
    el.textContent = "";
    if (!shown) { lines.delete(el); el.removeAttribute("title"); el.removeAttribute("aria-label"); return; }
    lines.set(el, shown);
    el.title = whole(shown);
    el.setAttribute("aria-label", whole(shown));
    el.setAttribute("role", "note");
    fitOne(el, shown);
  }

  /** The stage's line (js/room.js, with each song's facts). */
  function render(rel) {
    var el = document.getElementById("npRelease");
    if (el) into(el, rel);
  }

  /** A saved record as it's shown: a mod's correction (fix) over what was found. */
  function shownOf(info) {
    if (!info) return null;
    var fix = info.fix || {}, out = {};
    FIELDS.forEach(function (f) {
      var v = f in fix ? fix[f] : info[f];
      if (v !== null && v !== undefined && v !== "") out[f] = v;
    });
    return out;
  }

  /**
   * Any song's line, from the bot's releaseInfo (by its song, else its upload):
   * drawn when the answer comes, if the element is still showing that song.
   */
  function forSong(el, type, cid) {
    var key = String(type || 1) + cid;
    el.dataset.release = key;
    into(el, null);
    return recordFor(type, cid).then(function (got) {
      if (el.dataset.release === key) into(el, shownOf(got.info));
      return got;
    }, function () { return null; /* nothing to show: the line stays away */ });
  }

  /** A song's saved record and its key there: the play history's song, else "u" and the upload. */
  function recordFor(type, cid) {
    var key = String(type || 1) + cid, db = ftapi.db();
    return db.ref("globalTracks/" + key + "/song").once("value").then(function (s) {
      var id = s.val() || "u" + key;
      return db.ref("releaseInfo/" + id).once("value").then(function (r) { return { id: id, info: r.val() }; });
    });
  }

  var resizing = null;
  window.addEventListener("resize", function () {
    clearTimeout(resizing);
    resizing = setTimeout(fit, 150);
  });

  return { render: render, fit: fit, forSong: forSong, recordFor: recordFor, shownOf: shownOf, whole: whole, FIELDS: FIELDS };
})();
