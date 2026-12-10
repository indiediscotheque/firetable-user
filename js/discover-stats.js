/**
 * discover-stats.js — the week in numbers, in Discover's Charts (the owner,
 * December 10, 2026).
 *
 * Two places, neither a page of its own (Discover keeps its eight pages):
 *   - above a week's chart (Charts › Week): the room's week in numbers, from
 *     the bot's discover/stats/<week> (firetable-hostbot lib/room-stats.js).
 *     Plays against the week before and the average, each day, the numbers
 *     as tiles; under "More from this week" the top artists and DJs, the
 *     hours (on each visitor's own clock), the genres of the last six weeks
 *     and a few facts. The week's songs are the chart under it, never
 *     repeated here: picking a genre offers to narrow the chart to it.
 *   - Charts › You (#discover/charts/you[/<week>]): your own week, from what
 *     your browser kept of what you heard (js/listen-log.js): songs and time
 *     against your week before and your average, each day (pick one to see
 *     its songs), your top songs (they play here), artists and DJs, your
 *     hours, and Live against Discover. Only you can read it.
 *
 * discover.js loads this the first time either is drawn (js/lazy.js, the
 * stats-js meta in index.html) and makes the one there is with
 * firetable.discoverStats(deps); it loads js/stats-draw.js (the drawings)
 * and css/stats.css itself, then draws Discover's page again.
 */
firetable.discoverStats = (function () {
  "use strict";
  var MORE_KEY = "ft-stats-more", SHOW_KEY = "ft-stats-show";
  var AVG_WEEKS = 8;
  var TODAY_AGAIN = 60000; // your day so far is read again after a minute
  var DAY = 86400000;

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function mondayOf(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }
  /** The ISO week a moment falls in, on this device's clock ("2026-W50"), as the bot names the room's. */
  function weekId(ms) {
    var thu = mondayOf(ms);
    thu.setDate(thu.getDate() + 3);
    var jan4 = mondayOf(new Date(thu.getFullYear(), 0, 4).getTime());
    return thu.getFullYear() + "-W" + pad(1 + Math.round((mondayOf(ms).getTime() - jan4.getTime()) / (7 * DAY)));
  }
  /** A week's Monday and the Monday after, on this device's clock. */
  function weekRange(id) {
    var m = /^(\d{4})-W(\d\d)$/.exec(id || "");
    if (!m) return null;
    var from = mondayOf(new Date(Number(m[1]), 0, 4).getTime());
    from.setDate(from.getDate() + (Number(m[2]) - 1) * 7);
    var to = new Date(from.getTime());
    to.setDate(to.getDate() + 7);
    return { from: from.getTime(), to: to.getTime() };
  }
  function previousWeek(id) { var r = weekRange(id); return r ? weekId(r.from - DAY) : null; }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function dayIndex(ms) { return (new Date(ms).getDay() + 6) % 7; }
  /** The room's hours (UTC) on this device's clock. */
  function localHours(utc) {
    var out = [];
    for (var h = 0; h < 24; h++) { var d = new Date(); d.setHours(h, 30, 0, 0); out.push((utc || [])[d.getUTCHours()] || 0); }
    return out;
  }
  function stored(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function keep(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* private window */ } }
  /** The mean of a list of lists, place by place (to one decimal), or null with none. */
  function meanOf(lists, len) {
    if (!lists.length) return null;
    var out = [];
    for (var i = 0; i < len; i++) out.push(Math.round(lists.reduce(function (s, l) { return s + (Number((l || {})[i]) || 0); }, 0) / lists.length * 10) / 10);
    return out;
  }
  function asList(o, len) { var out = []; for (var i = 0; i < len; i++) out.push(Number((o || {})[i]) || 0); return out; }

  function css(c) {
    if (document.getElementById("stats-css")) return;
    var meta = document.querySelector('meta[name="stats-css"]');
    var link = document.createElement("link");
    link.id = "stats-css";
    link.rel = "stylesheet";
    link.href = meta ? meta.content : "css/stats.css";
    document.head.appendChild(link);
  }
  /** The drawings, loaded once; false until they're here (the page is drawn again then). */
  function ready(c) {
    if (c.draw) return true;
    css(c);
    c.asked = c.asked || ftLazy.own("stats-draw-js", "js/stats-draw.js").then(function () {
      c.draw = firetable.statsDraw;
      c.draw.bindTips(document.getElementById("dBrowse"));
      c.drawFailed = false;
    }, function (err) { c.asked = null; c.drawFailed = true; c.deps.quiet(err); }).then(c.deps.render);
    return false;
  }
  function failed(c, text) {
    return '<p class="d-empty d-failed">' + c.deps.esc(text) + ' <button type="button" class="butt graybutt st-retry">' + c.deps.ms("refresh") + "<span>Try again</span></button></p>";
  }
  function n(c, x) { return c.draw.num(x); }

  // ─── The room's week ──────────────────────────────────────────────────
  function readRoom(c, id) {
    c.roomAt[id] = Date.now();
    c.deps.db().ref("discover/stats/" + id).once("value").then(function (s) {
      var was = c.room[id];
      c.room[id] = s.val() || null;
      if (JSON.stringify(was) !== JSON.stringify(c.room[id])) c.deps.render(); // the same again: nothing redrawn (an open menu stays open)
    },
      function (err) { c.deps.quiet(err); c.room[id] = false; c.deps.render(); });
  }

  /**
   * The week in numbers, above its chart.
   * @param {string|null} id - the chart week
   * @param {Object|undefined} chart - the week's chart: its plays say when these numbers are behind it
   */
  function band(c, id, chart) {
    if (!id) return "";
    if (!ready(c)) return c.drawFailed ? failed(c, "Couldn't load this week's numbers. Check your connection and try again.") : "";
    var s = c.room[id];
    if (!c.roomAt[id]) readRoom(c, id);
    else if (s && chart && chart.plays && chart.plays !== s.plays && Date.now() - c.roomAt[id] > 30000) readRoom(c, id); // a play since: the bot redoes them a minute after each
    if (s === undefined) return '<div class="st st-band st-waiting" aria-hidden="true"></div>';
    if (s === false) return failed(c, "Couldn't load this week's numbers. Check your connection and try again.");
    if (s === null) return chart && chart.plays ? '<section class="st st-band" aria-label="The week in numbers"><p class="st-hero"><span class="st-big">' + n(c, chart.plays) + '</span> <span class="st-bigunit">plays</span></p>' +
      '<p class="d-fact">by ' + c.draw.plural(chart.djs || 0, "DJ", "DJs") + "</p></section>" : "";
    return roomBand(c, s);
  }

  function roomBand(c, s) {
    var prev = s.prev || null, avg = s.avg || null;
    var thisWeek = !s.final;
    var avgLabel = avg ? (avg.weeks > 1 ? avg.weeks + "-week average" : "Average week") : "";
    var h = '<section class="st st-band" aria-label="The week in numbers"><div class="st-herorow"><p class="st-hero"><span class="st-big">' + n(c, s.plays) + '</span> <span class="st-bigunit">plays' + (thisWeek ? " so far" : "") + "</span>" +
      (prev ? c.draw.delta(s.plays, prev.plays, "the week before") : "") + "</p>" +
      '<p class="d-fact">' + c.deps.esc(c.draw.duration(s.secs) + " of music" + (avg ? " · " + avgLabel + ": " + n(c, avg.plays) + " plays" : "")) + "</p></div>";
    h += c.draw.tiles([
      { label: "Songs", value: n(c, s.songs), delta: prev ? c.draw.delta(s.songs, prev.songs, "the week before") : "" },
      { label: "Artists", value: n(c, s.artists), delta: prev ? c.draw.delta(s.artists, prev.artists, "the week before") : "" },
      { label: "DJs", value: n(c, s.djs), delta: prev ? c.draw.delta(s.djs, prev.djs, "the week before") : "", href: c.deps.hrefTo("discover/djs") },
      { label: "Fires", value: n(c, s.fires), delta: prev ? c.draw.delta(s.fires, prev.fires, "the week before") : "" }
    ]);
    h += c.draw.days({ title: "Plays each day", now: s.days, prev: prev && prev.days, avg: avg && avg.days, unit: ["play", "plays"], nowLabel: thisWeek ? "This week" : "That week",
      prevLabel: "Week before", avgLabel: avgLabel || "Average", show: c.ui.show, today: thisWeek ? dayIndex(Date.now()) : null });
    if (s.tz && s.tz !== Intl.DateTimeFormat().resolvedOptions().timeZone) h += '<p class="st-note">Days are the room\'s (' + c.deps.esc(s.tz.replace(/_/g, " ")) + "), as the chart's are. Hours below are yours.</p>";
    h += '<details class="st-more"' + (c.ui.more ? " open" : "") + "><summary>" + c.deps.ms("expand_more") + "<span>More from this week</span></summary>" + (c.ui.more ? roomMore(c, s) : "") + "</details>";
    return h + "</section>";
  }

  /** Under "More from this week": who and what, when, which genres, and a few facts. */
  function roomMore(c, s) {
    var artists = (s.topArtists || []).map(function (a) {
      return { name: a.a, n: a.n, href: c.deps.hrefTo("discover/artist/" + c.deps.artistSlug(a.a)), img: c.deps.artOf(a), sub: c.draw.plural(a.songs || 1, "song", "songs") };
    });
    var djs = (s.topDjs || []).map(function (d) {
      var key = c.deps.djKey(d.djid, d.dj);
      return { name: d.dj || "A DJ", n: d.n, href: key ? c.deps.hrefTo("discover/djs/" + key) : null, sub: d.f ? c.draw.plural(d.f, "fire", "fires") : "" };
    });
    var h = '<div class="st-cols">' + c.draw.ranks("Top artists", artists, ["play", "plays"]) + c.draw.ranks("Top DJs", djs, ["play", "plays"]) + "</div>";
    h += '<div class="st-cols">' + c.draw.clock({ title: "Plays by the hour", hours: localHours(s.hours), avg: s.avg ? localHours(s.avg.hours) : null, unit: ["play", "plays"], note: "On your clock" }) + genres(c, s) + "</div>";
    var busiest = s.days.indexOf(Math.max.apply(null, s.days));
    var daysIn = s.final ? 7 : dayIndex(Date.now()) + 1;
    h += c.draw.tiles([
      { label: "Played to the end", value: s.plays ? Math.round(s.ended / s.plays * 100) + "%" : "—", sub: n(c, s.ended) + " of " + n(c, s.plays) },
      { label: "First plays here", value: s.firsts == null ? "—" : n(c, s.firsts), sub: s.firsts == null ? "Counted from December 2026" : s.plays ? Math.round(s.firsts / s.plays * 100) + "% of plays" : "" },
      { label: "Plays a day", value: n(c, s.plays / Math.max(1, daysIn)), delta: s.prev ? c.draw.delta(s.plays / Math.max(1, daysIn), s.prev.plays / 7, "the week before") : "" },
      { label: "Busiest day", value: s.days[busiest] ? c.draw.DAY_LONG[busiest] : "—", sub: s.days[busiest] ? c.draw.plural(s.days[busiest], "play", "plays") : "" }
    ]);
    return h;
  }

  /** The room's genres, week by week; a genre picked offers its songs on the chart below. */
  function genres(c, s) {
    var g = s.genres;
    if (!g || !g.names || !g.names.length) return "";
    if (c.ui.genre && g.names.indexOf(c.ui.genre) === -1 && c.ui.genre !== "Other") c.ui.genre = null;
    var labels = g.weeks.map(function (id) { var r = weekRange(id); return r ? firetable.utilities.shortDate(r.from) : id; });
    var h = c.draw.stack({ title: "Genres, week by week", labels: labels, series: g.names.map(function (name, i) { return { name: name, n: g.n[i] }; }), other: g.other, pick: c.ui.genre, unit: ["play", "plays"] });
    var sel = document.getElementById("dChartGenre");
    var onChart = c.ui.genre && sel && Array.prototype.some.call(sel.options, function (o) { return o.value === c.ui.genre; });
    if (c.ui.genre && c.ui.genre !== "Other") {
      h += '<p class="st-pickrow">' + (onChart ? '<button type="button" class="butt graybutt" data-stchart="' + c.deps.esc(c.ui.genre) + '">' + c.deps.ms("filter_list") + "<span>Show its songs on the chart</span></button>" : "") +
        '<a class="butt graybutt" href="' + c.deps.hrefTo("discover/genres/" + c.deps.genreSlug(c.ui.genre)) + '">' + c.deps.ms("category") + "<span>" + c.deps.esc(c.ui.genre) + " in the library</span></a></p>";
    }
    return '<div class="st-gwrap">' + h + "</div>";
  }

  // ─── Your week ────────────────────────────────────────────────────────
  function readWeeks(c, uid) {
    c.mine.weeksAt = Date.now();
    c.deps.db().ref("listenWeeks/" + uid).orderByKey().limitToLast(26).once("value").then(function (s) { c.mine.weeks = s.val() || {}; c.mine.failed = false; c.deps.render(); },
      function (err) { c.deps.quiet(err); c.mine.failed = true; c.deps.render(); });
  }
  function readDay(c, uid, key) {
    c.mine.daysAt[key] = Date.now();
    c.deps.db().ref("listens/" + uid + "/" + key).once("value").then(function (s) { c.mine.days[key] = s.val() || {}; c.deps.render(); },
      function (err) { c.deps.quiet(err); c.mine.failed = true; c.deps.render(); });
  }
  /** What you heard in a week, read day by day (today again after a minute); null while any day is still coming. */
  function heard(c, uid, id) {
    var cleared = firetable.listenLog && firetable.listenLog.clearedAt ? firetable.listenLog.clearedAt() : 0; // Settings › Privacy cleared it: read again
    if (c.mine.uid !== uid || cleared > (c.mine.cleared || 0)) c.mine = { uid: uid, weeks: undefined, weeksAt: 0, days: {}, daysAt: {}, failed: false, cleared: cleared };
    if (!c.mine.weeksAt || Date.now() - c.mine.weeksAt > TODAY_AGAIN * 2) readWeeks(c, uid);
    var r = weekRange(id), today = dayKey(Date.now()), out = [], waiting = false;
    for (var t = r.from; t < r.to; t += DAY) {
      var key = dayKey(t + 3 * 3600000); // (a day of 23 or 25 hours keeps its own name)
      if (t > Date.now()) break;
      if (!c.mine.daysAt[key] || (key === today && Date.now() - c.mine.daysAt[key] > TODAY_AGAIN)) readDay(c, uid, key);
      if (c.mine.days[key] === undefined) { waiting = true; continue; }
      Object.keys(c.mine.days[key]).forEach(function (k) { var e = c.mine.days[key][k]; if (e && e.k && typeof e.w === "number") out.push(e); });
    }
    return waiting ? null : out;
  }

  /** Charts › You. */
  function you(c, id) {
    var top = c.deps.chartBar("you");
    if (!c.deps.state().signedIn) {
      return top + '<div class="st st-join"><p class="st-hero"><span class="st-bigunit">Your week in music</span></p><p class="d-fact">Members see what they listen to here, in Live and in Discover: their songs, artists and hours, week by week. Only they can see it.</p>' +
        '<button type="button" class="butt d-panelmain" data-stjoin>' + c.deps.ms("person_add") + "<span>Join to start yours</span></button></div>";
    }
    if (!ready(c)) return top + (c.drawFailed ? failed(c, "Couldn't load your numbers. Check your connection and try again.") : c.deps.loading());
    if (!weekRange(id)) id = weekId(Date.now()); // none, or not a week: this one
    var list = heard(c, ftapi.uid, id);
    if (c.mine.failed) return top + failed(c, "Couldn't load your listening. Check your connection and try again.");
    var ids = Object.keys(c.mine.weeks || {}).concat([weekId(Date.now())]).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort();
    c.deps.setIds("you", ids);
    var at = ids.indexOf(id);
    var r = weekRange(id);
    var title = "Week " + Number(id.split("-W")[1]) + " · " + firetable.utilities.shortDate(r.from) + " to " + firetable.utilities.shortDate(r.to - DAY);
    top += '<div class="d-headrow"><button type="button" class="butt graybutt iconbutt" data-step="-1" title="Earlier" aria-label="Earlier"' + (at > 0 ? "" : " disabled") + ">" + c.deps.ms("chevron_left") + "</button>" +
      '<button type="button" class="butt graybutt iconbutt" data-step="1" title="Later" aria-label="Later"' + (at > -1 && at < ids.length - 1 ? "" : " disabled") + ">" + c.deps.ms("chevron_right") + "</button>" +
      '<p class="d-fact"><b>' + c.deps.esc(title) + "</b> · only you can see this</p></div>";
    var log = firetable.listenLog;
    if (log && log.isOn && !log.isOn()) top += '<p class="st-note st-off">' + c.deps.ms("visibility_off") + ' Your listening isn\'t being kept. <button type="button" class="butt graybutt" data-stlisten="on">Keep it again</button></p>';
    if (!list || c.mine.weeks === undefined) return top + c.deps.loading();
    if (!list.length) return top + c.deps.emptyNote(id === weekId(Date.now()) ? "Nothing yet this week. Songs show here once you've heard 30 seconds of them, in Live or in Discover." : "You didn't listen here that week.");
    return top + yourWeek(c, id, list);
  }

  /** Your week's numbers from what you heard, and from your weeks before (listenWeeks). */
  function yourNumbers(c, id, list) {
    var w = { n: list.length, s: 0, songs: {}, artists: {}, days: [0, 0, 0, 0, 0, 0, 0], hours: [], live: 0, discover: 0 };
    for (var i = 0; i < 24; i++) w.hours.push(0);
    list.forEach(function (e) {
      w.s += Number(e.h) || 0;
      w.songs[e.k] = true;
      if (e.a) w.artists[String(e.a).trim().toLowerCase()] = true;
      w.days[dayIndex(e.w)]++;
      w.hours[new Date(e.w).getHours()]++;
      if (e.src === "discover") w.discover++; else w.live++;
    });
    var weeks = c.mine.weeks || {};
    var prevId = previousWeek(id);
    var before = Object.keys(weeks).filter(function (k) { return k < id; }).sort().slice(-AVG_WEEKS).map(function (k) { return weeks[k]; });
    w.prev = weeks[prevId] || null;
    w.avg = before.length ? { weeks: before.length, n: before.reduce(function (s, x) { return s + (x.n || 0); }, 0) / before.length,
      d: meanOf(before.map(function (x) { return asList(x.d, 7); }), 7), h: meanOf(before.map(function (x) { return asList(x.h, 24); }), 24) } : null;
    return w;
  }

  function yourWeek(c, id, list) {
    var w = yourNumbers(c, id, list);
    if (c.ui.dayWeek !== id) { c.ui.day = null; c.ui.dayWeek = id; }
    var thisWeek = id === weekId(Date.now());
    var h = '<section class="st st-band st-you" aria-label="Your week in numbers"><div class="st-herorow"><p class="st-hero"><span class="st-big">' + n(c, w.n) + '</span> <span class="st-bigunit">songs heard' + (thisWeek ? " so far" : "") + "</span>" +
      (w.prev ? c.draw.delta(w.n, w.prev.n, "your week before") : "") + "</p>" +
      '<p class="d-fact">' + c.deps.esc(c.draw.duration(w.s) + " of listening" + (w.avg ? " · your average week: " + n(c, w.avg.n) + " songs" : "")) + "</p></div>";
    h += c.draw.tiles([
      { label: "Listening time", value: c.draw.duration(w.s), delta: w.prev ? c.draw.delta(w.s, w.prev.s, "your week before") : "" },
      { label: "Different songs", value: n(c, Object.keys(w.songs).length) },
      { label: "Artists", value: n(c, Object.keys(w.artists).length) },
      { label: "Live · Discover", value: Math.round(w.live / Math.max(1, w.n) * 100) + "% · " + Math.round(w.discover / Math.max(1, w.n) * 100) + "%", sub: n(c, w.live) + " in the room, " + n(c, w.discover) + " in Discover" }
    ]);
    h += c.draw.days({ title: "Songs each day (pick one to see its songs)", now: w.days, prev: w.prev && asList(w.prev.d, 7), avg: w.avg && w.avg.d, unit: ["song", "songs"], nowLabel: thisWeek ? "This week" : "That week",
      prevLabel: "Week before", avgLabel: "Your average week", show: c.ui.show, pick: c.ui.day, pickable: true, today: thisWeek ? dayIndex(Date.now()) : null });
    var picked = c.ui.day == null ? list : list.filter(function (e) { return dayIndex(e.w) === c.ui.day; });
    if (c.ui.day != null) h += '<p class="st-pickrow"><b>' + c.deps.esc(c.draw.DAY_LONG[c.ui.day]) + "</b> · " + c.deps.esc(c.draw.plural(picked.length, "song", "songs")) + ' <button type="button" class="butt graybutt" data-stday="all">Show the whole week</button></p>';
    h += yourTops(c, id, picked);
    h += c.draw.clock({ title: "When you listen", hours: w.hours, avg: w.avg && w.avg.h, unit: ["song", "songs"] });
    h += '<p class="st-note">' + c.deps.ms("lock") + " Kept for you alone, from what this account heard here. Settings › Privacy turns it off or clears it.</p>";
    return h + "</section>";
  }

  /** Your most heard songs (they play here, like any chart's), artists and DJs. */
  function yourTops(c, id, list) {
    var songs = {}, artists = {}, djs = {};
    list.forEach(function (e) {
      var s = songs[e.k] = songs[e.k] || { type: Number(String(e.k).charAt(0)) || 1, cid: String(e.k).slice(1), a: e.a || "", t: e.t || "", n: 0, last: 0 };
      s.n++;
      if (e.w > s.last) { s.last = e.w; s.a = e.a || s.a; s.t = e.t || s.t; }
      var ak = String(e.a || "").trim().toLowerCase();
      if (ak) { artists[ak] = artists[ak] || { name: String(e.a).trim(), n: 0, k: e.k }; artists[ak].n++; }
      if (e.src === "live" && e.dj) { djs[e.dj] = djs[e.dj] || { name: e.dj, n: 0 }; djs[e.dj].n++; }
    });
    var most = function (o) { return Object.keys(o).map(function (k) { return o[k]; }).sort(function (x, y) { return y.n - x.n || (y.last || 0) - (x.last || 0) || ((x.name || x.t) < (y.name || y.t) ? -1 : 1); }).slice(0, 10); };
    var top = most(songs);
    c.deps.setList("you", "Your top songs · Week " + Number(id.split("-W")[1]), top);
    var rows = '<section class="st-ranks st-songs"><h3 class="st-figtitle">Your top songs</h3><div class="ft-rows d-rowlist">' + top.map(function (t, i) {
      return c.deps.row(t, "you", i, { stamp: "#" + (i + 1), rank: true, right: '<span class="d-num">' + c.deps.esc(c.draw.plural(t.n, "time", "times")) + "</span>" });
    }).join("") + "</div></section>";
    var artistRows = most(artists).map(function (a) { return { name: a.name, n: a.n, href: c.deps.hrefTo("discover/artist/" + c.deps.artistSlug(a.name)), img: c.deps.artOf({ type: Number(String(a.k).charAt(0)) || 1, cid: String(a.k).slice(1) }) }; });
    var djRows = most(djs).map(function (d) { var key = c.deps.djKey(null, d.name); return { name: d.name, n: d.n, href: key ? c.deps.hrefTo("discover/djs/" + key) : null }; });
    return rows + '<div class="st-cols">' + c.draw.ranks("Your top artists", artistRows, ["song", "songs"]) + c.draw.ranks("DJs you heard most", djRows, ["song", "songs"]) + "</div>";
  }

  // ─── What's pressed ───────────────────────────────────────────────────
  /** What's pressed in the stats, and "More from this week" opened or closed. */
  function bindClicks(c) {
    var browse = document.getElementById("dBrowse");
    if (browse) {
      browse.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest(".st [data-stshow], .st [data-stgenre], .st [data-stday], .st [data-stchart], [data-stlisten], [data-stjoin], .st-retry");
        if (!b) return;
        if (c.draw) c.draw.hideTip();
        if (b.hasAttribute("data-stshow")) { var k = b.getAttribute("data-stshow"); c.ui.show[k] = !c.ui.show[k]; keep(SHOW_KEY, c.ui.show); }
        else if (b.hasAttribute("data-stgenre")) { var g = b.getAttribute("data-stgenre"); c.ui.genre = c.ui.genre === g ? null : g; }
        else if (b.hasAttribute("data-stday")) { var d = b.getAttribute("data-stday"); c.ui.day = d === "all" || Number(d) === c.ui.day ? null : Number(d); }
        else if (b.hasAttribute("data-stchart")) return toChart(c, b.getAttribute("data-stchart"));
        else if (b.hasAttribute("data-stlisten")) { if (firetable.listenLog) firetable.listenLog.setOn(true); }
        else if (b.hasAttribute("data-stjoin")) return firetable.ui.openAuth && firetable.ui.openAuth("auto", { note: "Join to keep your week in music." });
        else { c.room = {}; c.roomAt = {}; c.mine.weeksAt = 0; c.mine.daysAt = {}; c.mine.failed = false; c.drawFailed = false; }
        c.deps.render();
      });
      // "More from this week" stays open or closed, as it was left
      browse.addEventListener("toggle", function (e) {
        if (!e.target.classList || !e.target.classList.contains("st-more") || e.target.open === c.ui.more) return;
        c.ui.more = e.target.open;
        keep(MORE_KEY, c.ui.more);
        c.deps.render();
      }, true);
    }
  }

  /** The chart below, narrowed to a genre (its own drop-down, as if picked there). */
  function toChart(c, g) {
    var sel = document.getElementById("dChartGenre");
    if (!sel) return;
    sel.value = g;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    var list = document.querySelector("#dBrowse .d-chartctl");
    if (list) list.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }


  function create(deps) {
    var c = {
      deps: deps, draw: null, asked: null, drawFailed: false,
      room: {}, roomAt: {}, // week id -> stats (null: none, false: unreadable), and when it was read
      mine: { uid: null, weeks: undefined, weeksAt: 0, days: {}, daysAt: {}, failed: false },
      ui: { show: stored(SHOW_KEY, { prev: true, avg: true }), more: stored(MORE_KEY, false), genre: null, day: null, dayWeek: null }
    };
    bindClicks(c);
    return { band: function (id, chart) { return band(c, id, chart); }, you: function (id) { return you(c, id); }, nowId: function () { return weekId(Date.now()); } };
  }
  create.weekId = weekId; // (for tests)
  create.weekRange = weekRange;
  return create;
})();
