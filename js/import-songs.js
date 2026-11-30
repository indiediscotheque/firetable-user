/**
 * import-songs.js — reading a list of songs (Import → A list of songs, 1.20):
 * what someone pasted, one song per line, or a CSV export from another
 * service. Text in, songs out ({a: artist, t: title, d?: seconds}); nothing
 * here touches the page or the database. import.js (firetable.importer) asks
 * the room's bot to find each one.
 *
 * Depends on: state.js (firetable)
 */

firetable.songList = (function () {
  var S = {};
  var SEPARATORS = [" - ", " \u2013 ", " \u2014 ", " -- "];
  var clip = function (v) { return String(v || "").trim().slice(0, 300); };

  /**
   * One pasted line as a song: {a, t, d?}, or null for a line that isn't one.
   * "Artist - Title" (or – or —), "Artist<tab>Title", with numbering, bullets
   * and a trailing length ("3:45" or "(3:45)") taken off.
   * @param {string} line
   * @returns {{a:string, t:string, d?:number}|null}
   */
  S.parseLine = function (line) {
    var text = String(line || "").replace(/\s+$/, "");
    if (!text.trim() || /^\s*(#|\/\/)/.test(text)) return null;
    text = text.replace(/^\s*(?:\d{1,4}[.):\]]?\s+|[-*\u2022\u00b7]\s+)/, "");
    var d = 0;
    var len = text.match(/\s*[([]?(\d{1,2}):([0-5]\d)[)\]]?\s*$/);
    if (len && len.index > 0) {
      d = Number(len[1]) * 60 + Number(len[2]);
      text = text.slice(0, len.index);
    }
    var a = "", t = text.trim();
    if (t.indexOf("\t") !== -1) {
      var cols = t.split("\t").map(function (c) { return c.trim(); }).filter(Boolean);
      a = cols[0] || "";
      t = cols.slice(1).join(" ") || "";
    } else {
      for (var i = 0; i < SEPARATORS.length; i++) {
        var at = t.indexOf(SEPARATORS[i]);
        if (at > 0) { a = t.slice(0, at); t = t.slice(at + SEPARATORS[i].length); break; }
      }
    }
    a = clip(a);
    t = clip(t);
    if (!t) return null;
    var song = { a: a, t: t };
    if (d > 0) song.d = d;
    return song;
  };

  /** CSV (or TSV) rows: [[field, ...], ...], quotes and all. */
  var csvRows = function (text) {
    var first = text.split(/\r?\n/, 1)[0];
    var delim = first.indexOf("\t") !== -1 ? "\t" : (first.split(";").length > first.split(",").length ? ";" : ",");
    var rows = [], row = [], field = "", quoted = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"' && field === "") quoted = true;
      else if (c === delim) { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (f) { return String(f).trim(); }); });
  };

  /**
   * A CSV export's songs, or null when the text isn't a CSV with artist and
   * title columns. Column names other services use: Artist / Artist Name(s) /
   * Artists, Title / Track / Track Name / Name / Song, Duration (ms) / Duration / Time.
   * @param {string} text
   * @returns {Array<{a, t, d?}>|null}
   */
  S.parseCsv = function (text) {
    var rows = csvRows(String(text || ""));
    if (rows.length < 2) return null;
    var head = rows[0].map(function (h) { return String(h).trim().toLowerCase().replace(/[^a-z()]+/g, " ").trim(); });
    var find = function (names) {
      for (var i = 0; i < head.length; i++) if (names.indexOf(head[i]) !== -1) return i;
      return -1;
    };
    var ai = find(["artist", "artists", "artist name", "artist name(s)", "artist names", "artist s", "artist name s", "album artist"]);
    var ti = find(["title", "track", "track name", "track title", "name", "song", "song name", "song title"]);
    if (ti === -1 || ai === -1) return null;
    var ms = find(["duration (ms)", "duration ms", "track duration (ms)", "time (ms)"]);
    var di = ms !== -1 ? ms : find(["duration", "time", "length"]);
    return rows.slice(1).map(function (r) {
      var t = clip(r[ti]);
      if (!t) return null;
      var song = { a: clip(String(r[ai] || "").replace(/\s*;\s*/g, ", ")), t: t };
      var raw = di !== -1 ? String(r[di] || "").trim() : "";
      var d = ms !== -1 ? Math.round(Number(raw) / 1000)
        : /^\d{1,2}:\d{2}$/.test(raw) ? Number(raw.split(":")[0]) * 60 + Number(raw.split(":")[1]) : Number(raw);
      if (d > 0 && d <= 86400) song.d = d;
      return song;
    }).filter(Boolean);
  };

  /** What someone pasted or picked: a CSV export, or one song per line. */
  S.readSongs = function (text) {
    return S.parseCsv(text) || String(text || "").split(/\r?\n/).map(S.parseLine).filter(Boolean);
  };

  return S;
})();
