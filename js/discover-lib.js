/**
 * discover-lib.js — Discover's library pages (discover/lib/<path>: genres,
 * DJs, artists, years, on this day) from the web host instead of the database.
 *
 * The deploy writes every page of the library as a static file beside the
 * plain pages (music/lib/<path>.json, tools/lib-copies.mjs), with
 * music/lib/meta.json naming the build they're from (discover/lib/meta's
 * "at"). The database bills every byte it sends; the web host doesn't.
 *
 * Once a visit it reads that meta.json (no-cache: a few bytes) and the
 * database's own discover/lib/meta/at (one number). When they match, each page
 * is fetched from the host, linked with ?v=<the build> so the browser keeps
 * it for the week (.htaccess). When they don't (firetable-hostbot rebuilt the
 * library and the deploy hasn't run since, or this site has no copies), or a
 * page has no file, or the host fails, the page is read from the database
 * as before. The deploy uploads meta.json after the pages, so a match always
 * means the files are there.
 *
 * firetable.discoverLib.read(path) resolves with the page's value (null when
 * there's none). js/discover.js and js/ttcat.js load it on first use (js/lazy.js).
 */
firetable.discoverLib = (function () {
  "use strict";
  var BASE = "music/lib/";
  var PATH_OK = /^[A-Za-z0-9_-]{1,80}(?:\/[A-Za-z0-9_-]{1,80})?$/; // as tools/lib-copies.mjs writes them
  var build = null; // Promise of the copies' version ("?v=" value) when they're the database's library, else null
  var WAIT_MS = 4000; // no answer about the build by then: the database, and asked again next time
  var stats = { host: 0, db: 0 };

  function href(path) { return new URL(BASE + path, document.baseURI).href; }
  /** The build's "at" as 16 hex digits: the .htaccess rule keeps files linked so for a year. */
  function versionOf(at) {
    var h = Math.floor(Number(at)).toString(16);
    return /^[0-9a-f]{1,16}$/.test(h) ? ("0000000000000000" + h).slice(-16) : null;
  }
  function version() {
    if (build) return build;
    var host = fetch(href("meta.json"), { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    var db = ftapi.db().ref("discover/lib/meta/at").once("value").then(function (s) { return s.val(); }, function () { return null; });
    var answered = false;
    var mine = build = Promise.race([
      Promise.all([host, db]).then(function (v) { answered = true; return v[0] && v[1] && Number(v[0].at) === Number(v[1]) ? versionOf(v[1]) : null; }),
      new Promise(function (ok) { setTimeout(function () { if (!answered && build === mine) build = null; ok(null); }, WAIT_MS); })
    ]);
    return mine;
  }
  function fromDb(path) {
    stats.db++;
    return ftapi.db().ref("discover/lib/" + path).once("value").then(function (s) { return s.val(); });
  }

  /**
   * One page of the library.
   * @param {string} path - under discover/lib/ ("genres", "artist/cut-copy")
   * @returns {Promise<*>} its value, null when there's none
   */
  function read(path) {
    if (!PATH_OK.test(path)) return fromDb(path);
    // a page whose connection is waiting for a person (js/ft-connection.js) waits here too:
    // asked now, the build's check would give up after WAIT_MS and read the page from the database
    return ftapi.connection.whenOpen().then(version).then(function (v) {
      if (!v) return fromDb(path);
      return fetch(href(path + ".json?v=" + v)).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      }).then(function (value) {
        stats.host++;
        return value;
      }, function () { return fromDb(path); }); // no file (a page the deploy didn't write), or the host failed
    });
  }

  return { read: read, versionOf: versionOf, stats: stats };
})();
