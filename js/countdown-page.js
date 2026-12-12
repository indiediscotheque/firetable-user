/**
 * countdown-page.js — the list's own page (countdown/index.html): The Indie
 * Discotheque 100, live while it's on and every year's list after.
 *
 * It reads the hostbot's public nodes over the Realtime Database's REST API
 * (no sign-in, no Firebase library, nothing written): countdown/info (the
 * show: name, size, start, midnight, status), the years there are
 * (countdown/years, shallow) and one year's songs (countdown/years/<year>/<rank>,
 * each published as it starts, and bonus/<n>; about.backfilled for the years
 * before the first live one, worked out afterwards by the history job). While a countdown is on it
 * looks again every 15 seconds. ?year=2026 opens that year. Its songs play
 * in Discover (#discover/countdown/<year>, js/discover-countdown.js), which
 * this page links to.
 */
(function () {
  "use strict";
  var cfg = typeof ftconfigs !== "undefined" ? ftconfigs : {};
  var db = String((cfg.firebase && cfg.firebase.databaseURL) || "").replace(/\/$/, "");
  var el = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; });
  };
  var P = { info: null, years: [], year: null, timer: null, fixes: null };

  function read(path, query) {
    if (!db) return Promise.reject(new Error("no database address in config.js"));
    // the address may carry its own query (an emulator's ?ns=): the path goes before it
    var url = new URL(db);
    url.pathname = url.pathname.replace(/\/$/, "") + "/" + path + ".json";
    new URLSearchParams(query || "").forEach(function (v, k) { url.searchParams.set(k, v); });
    return fetch(url.href, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function wallClock(ms, tz) {
    var o = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" };
    try { return new Date(ms).toLocaleString([], Object.assign({ timeZone: tz }, o)); } catch (e) { return new Date(ms).toLocaleString([], o); }
  }

  function moveText(row, first) {
    if (first || row.move == null) return "";
    if (row.move === "new") return "New";
    if (row.move === "re") return "Back";
    if (row.move > 0) return "▲" + row.move;
    if (row.move < 0) return "▼" + (-row.move);
    return "=";
  }

  function moveLabel(row) {
    if (row.move === "new") return "New entry";
    if (row.move === "re") return "Back on the list after a year away";
    if (row.move > 0) return "Up " + row.move + " from number " + row.last + " last year";
    if (row.move < 0) return "Down " + (-row.move) + " from number " + row.last + " last year";
    return "Same place as last year";
  }

  /** A song's picture: YouTube's thumbnail, or the one saved with it. */
  function cover(row) {
    if (Number(row.type) === 1 && row.cid) return "https://i.ytimg.com/vi/" + encodeURIComponent(row.cid) + "/mqdefault.jpg";
    return row.img || "../img/idlogo.png";
  }

  function link(row) {
    if (!row.cid) return null;
    if (Number(row.type) === 1) return "https://www.youtube.com/watch?v=" + encodeURIComponent(row.cid);
    // SoundCloud: its page when saved with the song, else its player page (as js/helpers.js trackPageUrl)
    if (/^https:\/\/(?:www\.|m\.)?soundcloud\.com\/[^\s"'<>]+$/i.test(String(row.url || ""))) return row.url;
    return "https://w.soundcloud.com/player/?visual=true&url=" + encodeURIComponent("https://api.soundcloud.com/tracks/" + row.cid);
  }

  function rowHtml(row, first) {
    var mv = moveText(row, first), href = link(row);
    var name = '<span class="cdp-title">' + esc(row.t) + '</span> <span class="cdp-artist">' + esc(row.a) + "</span>";
    return '<li class="cdp-row' + (row.rank <= 10 ? " is-top" : "") + (row.skipped ? " is-skipped" : "") + '" value="' + esc(row.rank) + '">' +
      '<span class="cdp-rank" aria-hidden="true">' + esc(row.rank) + "</span>" +
      '<img class="cdp-cover" src="' + esc(cover(row)) + '" alt="" loading="lazy" width="64" height="64" />' +
      '<span class="cdp-song">' + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + name + "</a>" : name) +
      '<span class="cdp-why">' + esc(row.skipped ? "Couldn't be played this year" : row.why || "") + "</span></span>" +
      (mv ? '<span class="cdp-move" title="' + esc(moveLabel(row)) + '"><span class="sr-only">' + esc(moveLabel(row)) + '</span><span aria-hidden="true">' + esc(mv) + "</span></span>" : "") +
      "</li>";
  }

  function status(info, year, shown, about) {
    if (about && about.backfilled) return "The " + year + " list, worked out afterwards from the room's history as it stood at the end of " + year + ". It wasn't counted down live.";
    if (!info) return year ? "The " + year + " list." : "The first countdown is put together in December.";
    var live = info.key === String(year) && info.status === "live";
    if (live) return "On now, live in the room and on the radio: " + shown + " of " + info.size + " played. Number one at midnight (" + wallClock(info.midnight, info.tz) + ").";
    if (info.key === String(year) && info.status === "planned") return "Counted down live " + wallClock(info.start, info.tz) + ", with number one at midnight. The list appears here song by song as it plays.";
    return "The " + year + " list.";
  }

  function render(year, data) {
    var info = P.info && !P.info.rehearsal ? P.info : null;
    data = data || {};
    var rows = Object.keys(data).filter(function (k) { return /^\d+$/.test(k); }).map(function (k) { return data[k]; }).filter(Boolean)
      .sort(function (a, b) { return a.rank - b.rank; });
    var first = !!(info && info.key === String(year) ? info.first : rows.some(function (r) { return r.first; }));
    var size = info && info.key === String(year) ? info.size : rows.length;
    var waiting = rows.length ? rows[0].rank - 1 : size || 0;
    var html = "";
    if (waiting > 0) html += '<li class="cdp-row cdp-wait" value="1"><span class="cdp-rank" aria-hidden="true">' + (waiting > 1 ? "1–" + waiting : "1") +
      '</span><span class="cdp-song"><span class="cdp-title">Still to come</span><span class="cdp-why">' + (waiting > 1 ? "Numbers 1 to " + waiting + " play" : "Number one plays") + " on the night, one at a time.</span></span></li>";
    html += rows.map(function (r) { return rowHtml(r, first); }).join("");
    el("cdp-list").innerHTML = html;
    var bonus = data.bonus ? Object.keys(data.bonus).map(function (k) { return data.bonus[k]; }).filter(Boolean) : [];
    el("cdp-bonus").hidden = !bonus.length;
    el("cdp-bonusList").innerHTML = bonus.map(function (r) { return rowHtml(r, true); }).join("");
    el("cdp-status").textContent = status(info, year, rows.length, data.about);
    if (info && info.name) el("cdp-title").textContent = info.name + (year ? " · " + year : "");
    // the same list in Discover, where every song plays whole (js/discover-countdown.js)
    el("cdp-play").hidden = !rows.length;
    el("cdp-playLink").href = "../#discover/countdown/" + encodeURIComponent(year);
  }

  function renderYears() {
    var nav = el("cdp-years");
    nav.hidden = P.years.length < 2;
    nav.innerHTML = P.years.map(function (y) {
      return '<a href="?year=' + esc(y) + '"' + (String(y) === String(P.year) ? ' aria-current="page"' : "") + ">" + esc(y) + "</a>";
    }).join("");
  }

  function load() {
    clearTimeout(P.timer);
    el("cdp-error").hidden = true;
    var wanted = new URLSearchParams(location.search).get("year");
    // a mod's tag fixes the list may not have yet (js/discover-fixes.js): read once
    var fixes = P.fixes ? Promise.resolve(P.fixes) : read("discover/fixes").catch(function () { return {}; });
    return Promise.all([read("countdown/info"), read("countdown/years", "shallow=true"), fixes]).then(function (got) {
      P.info = got[0];
      P.fixes = got[2] || {};
      P.years = Object.keys(got[1] || {}).filter(function (k) { return /^\d{4}$/.test(k); }).sort().reverse();
      var current = P.info && !P.info.rehearsal ? P.info.key : null;
      if (current && P.years.indexOf(current) === -1) P.years.unshift(current);
      P.year = wanted && /^\d{4}$/.test(wanted) ? wanted : P.years[0] || current;
      renderYears();
      return P.year ? read("countdown/years/" + P.year) : null;
    }).then(function (data) {
      if (data && window.firetable && firetable.discoverFixes) firetable.discoverFixes.applyDeep(data, P.fixes);
      render(P.year, data);
      schedule();
    }).catch(function (e) {
      el("cdp-status").textContent = "";
      el("cdp-error").hidden = false;
      console.log("countdown page:", e && e.message);
    });
  }

  /**
   * The next look, while this year's show is coming or on: every 15 s near and
   * during it, else every 5 minutes (nothing is revealed before it starts).
   */
  function schedule() {
    clearTimeout(P.timer);
    var info = P.info;
    if (!info || info.key !== String(P.year) || (info.status !== "live" && info.status !== "planned")) return;
    var soon = info.status === "live" || !Number(info.start) || Number(info.start) - Date.now() < 30 * 60000;
    P.timer = setTimeout(poll, soon ? 15000 : 5 * 60000);
  }

  /**
   * Only countdown/info (small; the bot writes it with every song revealed):
   * the list is read again only when it changed. Reading the whole list every
   * 15 s cost each open page megabytes an hour on the night (billed).
   */
  function poll() {
    read("countdown/info").then(function (info) {
      if (JSON.stringify(info) !== JSON.stringify(P.info)) return load();
      schedule();
    }, schedule);
  }

  el("cdp-retry").addEventListener("click", load);
  load();
})();
