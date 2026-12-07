/**
 * discover-tempo.js — Discover's tempo pages (#discover/bpm/<n>): the songs
 * played here at one BPM.
 *
 * The bot keeps each track's tempo in bpm/<type>_<cid> (from Deezer, or
 * set with !bpm), so a tempo's page asks bpm/ for the tempos around it and
 * looks the songs up in the play history (globalTracks, globalSongs).
 * "128 BPM" is every tempo that rounds to 128; Close by is two either side.
 *
 * discover.js loads it the first time a tempo's page is opened (js/lazy.js)
 * and makes the one there is with firetable.discoverTempo(deps): its helpers
 * (esc, ms, n, hrefTo, db, quiet, loading, emptyNote, setList, mosaic,
 * playAllButton, head, rankedRows, row, djShown, isTempo), its state (the
 * page's D, as a function), render (draws the page again once the tempos
 * arrive) and BPM_MIN / BPM_MAX. It returns {page(bpm)}: the page's markup.
 */
firetable.discoverTempo = (function () {
  "use strict";
  var BPM_NEAR = 2, BPM_FRESH = 5 * 60000;
  var tempoPages = {};  // n -> undefined while it loads, null if it can't, else {at, near}
  var tempoAsked = {};  // n -> when it was asked
  var tempoSongs = {};  // "type_cid" -> Promise of the song, or null
  // discover.js's helpers (there's one set of tempo pages a page)
  var deps = null, esc, ms, n, hrefTo, db, quiet, loading, emptyNote, setList, mosaic, playAllButton, head, rankedRows, row, djShown, isTempo;

  /** The history's song for a tempo's key, as a library row: {type, cid, t, a, plays, first, dj, song}. */
  function tempoSong(key) {
    if (!tempoSongs[key]) {
      var cut = key.indexOf("_");
      var type = Number(key.slice(0, cut)) || 1, cid = key.slice(cut + 1);
      tempoSongs[key] = db().ref("globalTracks/" + type + cid).once("value").then(function (s) {
        var u = s.val();
        if (!u || !u.title) return null;
        var t = { type: type, cid: cid, t: u.title, a: u.artist || "", plays: Number(u.plays) || 0, first: u.first_play_date || null, dj: u.first_play_dj || null, song: u.song || null };
        if (!u.song) return t;
        return db().ref("globalSongs/" + u.song).once("value").then(function (g) {
          var v = g.val() || {};
          if (v.plays) t.plays = Number(v.plays) || t.plays;
          if (v.first_play_date) { t.first = v.first_play_date; t.dj = v.first_play_dj || t.dj; }
          return t;
        }, function () { return t; });
      }).catch(function () { return null; });
    }
    return tempoSongs[key];
  }
  /** bpm/<n>'s page: undefined while it loads (the last one stays up while it's asked again). */
  function tempoPage(n) {
    if (!tempoAsked[n] || Date.now() - tempoAsked[n] > BPM_FRESH) {
      tempoAsked[n] = Date.now();
      db().ref("bpm").orderByChild("bpm").startAt(n - BPM_NEAR - 0.5).endAt(n + BPM_NEAR + 0.49).once("value").then(function (s) {
        var found = [];
        s.forEach(function (c) {
          var b = Number((c.val() || {}).bpm);
          if (b >= deps.BPM_MIN && b <= deps.BPM_MAX) found.push({ key: c.key, bpm: b });
        });
        return Promise.all(found.map(function (f) {
          return tempoSong(f.key).then(function (t) { return t && Object.assign({}, t, { bpm: f.bpm }); });
        })).then(function (songs) {
          // one row per song: its uploads share the history's song
          var seen = {};
          songs = songs.filter(Boolean).sort(function (x, y) { return (y.plays - x.plays) || Math.abs(x.bpm - n) - Math.abs(y.bpm - n); })
            .filter(function (t) { var k = t.song || t.type + "_" + t.cid; if (seen[k]) return false; seen[k] = true; return true; });
          tempoLoaded(n, {
            at: songs.filter(function (t) { return Math.round(t.bpm) === n; }),
            near: songs.filter(function (t) { return Math.round(t.bpm) !== n; })
              .sort(function (x, y) { return (Math.abs(x.bpm - n) - Math.abs(y.bpm - n)) || (y.plays - x.plays); }).slice(0, 50)
          });
        });
      }).catch(function (err) { quiet(err); tempoLoaded(n, tempoPages[n] || null); });
    }
    return tempoPages[n];
  }
  function tempoLoaded(n, val) {
    tempoPages[n] = val;
    var D = deps.state();
    if (D.mode === "discover" && D.view === "bpm" && Number(D.sub) === n) deps.render();
  }
  function tempoLink(n, label) {
    return isTempo(n) ? '<a href="' + hrefTo("discover/bpm/" + n) + '">' + esc(label) + "</a>" : "";
  }

  function viewTempo(bpm) {
    var page = tempoPage(bpm);
    var title = bpm + " BPM";
    var step = function (to, dir, label) {
      return isTempo(to) ? '<a class="butt graybutt iconbutt" href="' + hrefTo("discover/bpm/" + to) + '" title="' + esc(label + ": " + to + " BPM") + '" aria-label="' + esc(label + ": " + to + " BPM") + '">' + ms(dir) + "</a>"
        : '<button type="button" class="butt graybutt iconbutt" disabled aria-label="' + esc(label) + '">' + ms(dir) + "</button>";
    };
    var h = '<div class="d-headrow">' + step(bpm - 1, "chevron_left", "Slower") + step(bpm + 1, "chevron_right", "Faster") + '<p class="d-fact">Songs by tempo, from Deezer or set in chat with !bpm</p></div>';
    if (page === undefined) return h + loading();
    if (page === null) return h + emptyNote("Tempos can't be looked up right now. Try again in a moment.");
    var at = page.at, near = page.near;
    setList("bpm", title, at);
    setList("bpm-near", "Close to " + title, near);
    var plays = at.reduce(function (sum, t) { return sum + (t.plays || 0); }, 0);
    var feel = [tempoLink(bpm / 2, "Half time: " + bpm / 2 + " BPM"), tempoLink(bpm * 2, "Double time: " + bpm * 2 + " BPM")].filter(Boolean);
    h += '<div class="d-pagehead">' + mosaic(at.concat(near).slice(0, 4).map(function (t) { return t.type + "_" + t.cid; }), true) +
      '<div class="d-pagetext"><h2>' + esc(title) + '</h2><p class="d-fact">' + esc(at.length ? firetable.utilities.pluralize(at.length, "song", "songs") + " played here · " + n(plays) + " plays" : "No songs played here at this tempo yet") + "</p>" +
      (feel.length ? '<p class="d-fact">' + feel.join(" · ") + "</p>" : "") +
      (at.length ? '<div class="d-actions">' + playAllButton("bpm", "Play all") + "</div>" : "") + "</div></div>";
    h += "<section>" + head("Most played at " + title) +
      (at.length ? rankedRows(at, "bpm") : emptyNote("A song's tempo comes from Deezer the first time it plays here. The DJ or a mod can set it in chat with !bpm " + bpm + ".")) + "</section>";
    if (near.length) {
      h += "<section>" + head("Close by") + '<p class="d-fact">' + esc("Within " + BPM_NEAR + " BPM, closest first") + "</p>" +
        '<div class="ft-rows d-rowlist">' + near.map(function (t, i) {
          return row(t, "bpm-near", i, { stamp: String(Math.round(t.bpm)), dj: djShown(t.djid, t.dj), right: '<span class="d-num">' + esc(firetable.utilities.pluralize(t.plays, "play", "plays")) + "</span>" });
        }).join("") + "</div></section>";
    }
    return h;
  }

  return function (d) {
    deps = d;
    esc = d.esc;
    ms = d.ms;
    n = d.n;
    hrefTo = d.hrefTo;
    db = d.db;
    quiet = d.quiet;
    loading = d.loading;
    emptyNote = d.emptyNote;
    setList = d.setList;
    mosaic = d.mosaic;
    playAllButton = d.playAllButton;
    head = d.head;
    rankedRows = d.rankedRows;
    row = d.row;
    djShown = d.djShown;
    isTempo = d.isTempo;
    return { page: viewTempo };
  };
})();
