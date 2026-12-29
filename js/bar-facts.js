/**
 * bar-facts.js — the room's song in the player bar: after its artist, its
 * artist's flag and the year, then how often the room has played it
 * ("The Midnight · 🇺🇸 2025 · 12 plays"). They were on the stage, written over
 * the video with the song's title, which the bar had already (the owner,
 * December 29, 2026). The line's tooltip has the rest the stage said: the
 * album and the label, every version's plays, first and last played and by
 * whom, the tempo; so does About this song, which the title opens.
 *
 * js/room.js loads it with the first song and calls it with each song and
 * each tagUpdate, the bot's facts, so nothing is read from the database. It
 * adds its own element to the bar (js/discover.js barHtml), shown only while
 * the bar plays the room (.pb.is-room) and never on a phone, whose bar has no
 * room for it. A fact that doesn't fit is left out whole, before the artist's
 * name is cut (css/discover.css .pb-facts).
 */
firetable.barFacts = (function () {
  "use strict";

  /** The line's element, made the first time; null until Discover has built the bar. */
  function line() {
    var el = document.getElementById("pv-songfacts");
    var artist = document.getElementById("pv-artist");
    if (el || !artist) return el;
    el = document.createElement("span");
    el.id = "pv-songfacts";
    el.className = "pb-facts";
    artist.insertAdjacentElement("afterend", el);
    return el;
  }

  /** The bot's facts about the song on now, or null while they're another song's. */
  function factsNow() {
    var u = firetable.tagUpdate, s = firetable.song;
    return u && u.adamData && s && s.cid && s.cid != 0 && String(u.cid) === String(s.cid) ? u.adamData : null;
  }

  /** "12 plays"; "first play" for a new version of a song the room has played; "" when nothing's known. */
  function playsText(a) {
    if (a.playcount > 0) return firetable.utilities.pluralize(a.playcount, "play", "plays");
    return a.all_versions_playcount > 0 ? "first play" : "";
  }

  /** The tooltip: what the stage's card says of the song under its artist, a line each (js/room.js writes them). */
  function whole(rel) {
    var said = ["npBpm", "playCount", "firstPlay", "lastPlay"].map(function (id) {
      var el = document.getElementById(id);
      return el ? el.textContent : "";
    });
    return [rel && firetable.npRelease ? firetable.npRelease.whole(rel) : ""].concat(said).filter(Boolean).join("\n");
  }

  function add(el, text, cc) {
    var s = document.createElement("span");
    if (cc) firetable.npRelease.flagInto(s, cc);
    s.appendChild(document.createTextNode(text));
    el.appendChild(s);
  }

  function draw() {
    var el = line(), a = factsNow();
    if (!el) return;
    el.textContent = "";
    el.removeAttribute("title");
    if (!a) return;
    var rel = a.release || null, np = firetable.npRelease;
    var cc = rel && np && np.CC.test(rel.cc || "") ? rel.cc : null;
    var year = rel && rel.y ? String(rel.y) : "", plays = playsText(a);
    if (year || cc) add(el, year, cc);
    if (plays) add(el, plays);
    el.title = whole(rel);
  }

  /** Draw the song's facts now, and again once the release's script (its flag) is here. */
  function render() {
    draw();
    var a = factsNow();
    if (a && a.release && !firetable.npRelease) ftLazy.own("np-release-js", "js/np-release.js").then(draw, function () { /* the year without its flag */ });
  }

  // the tempo comes a moment after the song (js/room.js writes it first)
  ftapi.events.on("songBpm", function () { setTimeout(draw, 0); });

  return { render: render };
})();
