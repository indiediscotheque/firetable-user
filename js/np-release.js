/**
 * np-release.js — the song's original release on the stage, under its artist
 * (js/room.js calls it with each song's facts, tagUpdate). Like Intergalactic
 * FM's now playing: where the artist is from, the album, the label and its
 * catalog number, the year (firetable-hostbot, README "every song's release").
 * The full-screen player has the same line (js/discover-full.js), for any
 * song it plays, looked up here (forSong) from the bot's public releaseInfo.
 * The flag is the artist's, one for every song of theirs (artistInfo/<artist>,
 * firetable-hostbot lib/artist-country.js), never a song's own; an artist's
 * page has it beside their name (artistFlag).
 */
firetable.npRelease = (function () {
  "use strict";
  var TIERS = ["full", "noCat", "noAlbum", "yearFirst"];
  var lines = new Map(); // each line drawn: its element → its release
  var FIELDS = ["y", "alb", "l", "cat"]; // the song's; cc is its artist's
  var CC = /^[A-Z]{2}$/;

  function country(cc) {
    try { return window.Intl && Intl.DisplayNames ? new Intl.DisplayNames(["en"], { type: "region" }).of(cc) : cc; } catch (e) { return cc; }
  }

  /** "AU" → 🇦🇺, drawn as Twemoji where the system has no flags. */
  function flagInto(f, cc) {
    f.textContent = String.fromCodePoint(0x1F1E6 + cc.charCodeAt(0) - 65, 0x1F1E6 + cc.charCodeAt(1) - 65);
    if (window.twemoji) { try { twemoji.parse(f); } catch (e) { /* Windows draws the letters */ } }
    return f;
  }

  /**
   * An artist's key, as the bot keeps their country (firetable-hostbot
   * lib/artist-country.js, the same steps): the credited artist without the
   * guests they feature, keyed like an artist page ("Cut Copy feat. X" →
   * "cut-copy"); a name in another script keeps its letters.
   */
  function artistKey(name) {
    var main = String(name || "").replace(/\s*[([]?\s*\b(?:feat\.?|ft\.?|featuring)\s.*$/i, "").trim();
    var slug = main.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/đ/g, "d").replace(/ł/g, "l")
      .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
    if (slug) return slug;
    return main.toLowerCase().replace(/[.#$[\]/\s\u0000-\u001f\u007f]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  /** An artist's country as shown: a mod's correction, else what was found; null when neither. */
  function countryOf(a) {
    if (!a) return null;
    var fix = a.fix && CC.test(String(a.fix.cc || "")) ? a.fix.cc : null;
    return fix || (CC.test(String(a.cc || "")) ? a.cc : null);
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
    var cc = CC.test(rel.cc || "") ? rel.cc : null;
    if (cc) flagInto(add("span", "np-rel-flag", "", true), cc);
    var label = rel.l ? (rel.l === "self-released" ? "Self-released" : rel.l) : null;
    var parts = [];
    if (rel.alb && (tier === "full" || tier === "noCat")) parts.push(function () { add("cite", "np-rel-album", rel.alb); });
    if (label) parts.push(function () { add("span", "np-rel-label", label); if (rel.cat && tier === "full") add("span", "np-rel-cat", " " + rel.cat); });
    if (rel.y) parts[tier === "yearFirst" ? "unshift" : "push"](function () { add("span", "np-rel-year", String(rel.y)); });
    parts.forEach(function (p, i) { if (i) sep(); p(); });
  }

  /** The line's whole, for its title and for screen readers. */
  function whole(rel) {
    var cc = CC.test(rel.cc || "") ? rel.cc : null;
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
   * (the bot's tagUpdate release): its artist's flag, the album, the label and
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

  /**
   * A saved record as it's shown: a mod's correction (fix) over what was
   * found, and its artist's flag (a song's own, from before artists had one,
   * until its artist does).
   */
  function shownOf(info, artist) {
    var fix = (info && info.fix) || {}, out = {};
    if (info) FIELDS.forEach(function (f) {
      var v = f in fix ? fix[f] : info[f];
      if (v !== null && v !== undefined && v !== "") out[f] = v;
    });
    var cc = countryOf(artist) || (info && CC.test(String(info.cc || "")) ? info.cc : null);
    if (cc) out.cc = cc;
    return out;
  }

  /**
   * Any song's line, from the bot's releaseInfo (by its song, else its upload)
   * and its artist's country: drawn when the answer comes, if the element is
   * still showing that song.
   */
  function forSong(el, type, cid, artist) {
    var key = String(type || 1) + cid;
    el.dataset.release = key;
    into(el, null);
    return recordFor(type, cid, artist).then(function (got) {
      if (el.dataset.release === key) into(el, shownOf(got.info, got.artist.info));
      return got;
    }, function () { return null; /* nothing to show: the line stays away */ });
  }

  /** An artist's saved record (their country, a mod's correction), or null. */
  function artistRecord(key) {
    if (!key) return Promise.resolve(null);
    return ftapi.db().ref("artistInfo/" + key).once("value").then(function (s) { return s.val(); }, function () { return null; });
  }

  /**
   * A song's saved record and its key there (the play history's song, else
   * "u" and the upload), and its artist's: {id, info, artist: {key, name, info}}.
   * The artist is the one given, else the upload's, else the lookup's.
   */
  function recordFor(type, cid, artist) {
    var key = String(type || 1) + cid, db = ftapi.db();
    var named = artist ? Promise.resolve(artist) : db.ref("globalTracks/" + key + "/artist").once("value").then(function (s) { return s.val(); }, function () { return null; });
    return Promise.all([db.ref("globalTracks/" + key + "/song").once("value"), named]).then(function (got) {
      return savedAt(db, got[0].val(), key).then(function (rec) {
        var name = got[1] || (rec.info && rec.info.a) || "", ak = artistKey(name);
        return artistRecord(ak).then(function (a) { return { id: rec.id, info: rec.info, artist: { key: ak, name: name, info: a } }; });
      });
    });
  }

  /**
   * Where a song's record is: under its play history's song; a new upload's,
   * looked up before the history linked it, is still under "u" and the upload
   * until the bot moves it (firetable-hostbot lib/release-adopt.js), and a
   * correction saved meanwhile goes with it. {id, info}.
   */
  function savedAt(db, song, key) {
    var read = function (id) { return db.ref("releaseInfo/" + id).once("value").then(function (r) { return { id: id, info: r.val() }; }); };
    if (!song) return read("u" + key);
    return read(song).then(function (rec) {
      if (rec.info) return rec;
      return read("u" + key).then(function (up) { return up.info ? up : rec; }, function () { return rec; });
    });
  }

  /** An artist's flag after their name (their page's heading): where they're from, when it's known. */
  function artistFlag(el, name) {
    if (!el) return Promise.resolve(null);
    var ak = artistKey(name);
    el.dataset.artistFlag = ak;
    var old = el.querySelector(".np-artist-flag");
    if (old) old.remove();
    return artistRecord(ak).then(function (a) {
      var cc = countryOf(a);
      if (!cc || el.dataset.artistFlag !== ak || !el.isConnected) return null;
      var f = document.createElement("span");
      f.className = "np-artist-flag";
      f.setAttribute("role", "img");
      f.setAttribute("aria-label", "From " + country(cc));
      f.title = "From " + country(cc);
      el.appendChild(flagInto(f, cc));
      return cc;
    });
  }

  var resizing = null;
  window.addEventListener("resize", function () {
    clearTimeout(resizing);
    resizing = setTimeout(fit, 150);
  });

  return {
    render: render, fit: fit, forSong: forSong, recordFor: recordFor, shownOf: shownOf, whole: whole, FIELDS: FIELDS,
    artistKey: artistKey, countryOf: countryOf, artistFlag: artistFlag, country: country, flagInto: flagInto, CC: CC
  };
})();
