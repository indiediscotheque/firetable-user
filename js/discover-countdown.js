/**
 * discover-countdown.js — the countdown, one of Discover's pages (December
 * 2026): The Indie Discotheque 100, every year's list, all year round.
 *
 * It's Charts' own: the last of its periods (Week, Month, Year, All time,
 * Countdown), with Charts' heading, and Charts lit in the rail; not a page of
 * the rail's or a phone's tiles of its own (the owner, December 10, 2026).
 * #discover/countdown is the latest year's list, #discover/countdown/<year>
 * any other. Every song on it plays whole in Discover, is saved to your
 * playlists (a visitor's crate), opens its song sheet and its ⋮ menu, like
 * every other song there; the whole list plays from number one, or counted
 * down from the bottom as it was on the night, and saves as a playlist. Each
 * song plays as Discover plays every song (js/discover-play.js): the best
 * working copy there is, its YouTube Music audio track, then SoundCloud in
 * full, then a YouTube video (firetable-hostbot's lib/discover-play.js looks
 * the countdown's songs up first). Home has a shelf of the latest year's top
 * five.
 *
 * What it reads is the hostbot's (firetable-hostbot lib/countdown.js,
 * tools/history/countdown-backfill.js), all public:
 *   countdown/info          the show: name, size, start, midnight, status
 *   countdown/years         which years there are (asked shallow, over REST:
 *                           a few bytes, not every list)
 *   countdown/years/<year>  that year's songs by rank (each published as it
 *                           plays on the night), bonus/<n>, and about
 *                           (backfilled: worked out afterwards)
 * While a year is being counted down its list stays live: each song shows
 * as it plays. The order is a secret until then, so a list on the night
 * starts with what's still to come.
 *
 * The list's own page (countdown/, js/countdown-page.js) stays, for links
 * and search engines; this page links to it for how the list is made.
 *
 * discover.js loads this the first time Home or the countdown is drawn
 * (js/lazy.js, the countdown-page-js meta in index.html), makes the one
 * there is with firetable.discoverCountdown(deps) and calls page(year) or
 * shelf(). deps are its helpers, its state() and render(), which draws
 * Discover's page again.
 */
firetable.discoverCountdown = (function () {
  "use strict";
  var SHELF = 5;          // Home's shelf: the latest list's top five
  var YEAR = /^(?:19|20)\d\d$/;

  /** A song on the list, as Discover's rows and player take it. */
  function track(r) {
    return { type: Number(r.type) === 2 ? 2 : 1, cid: String(r.cid), a: String(r.a || ""), t: String(r.t || ""), img: r.img || undefined,
      s: r.s || undefined, rank: Number(r.rank) || 0, why: r.why || "", move: r.move, last: r.last, skipped: !!r.skipped, dj: r.fd || null, first: !!r.first };
  }

  /** A year's songs by rank, number one first (what's published so far); its bonus songs apart. */
  function rowsOf(data) {
    data = data || {};
    var rows = Object.keys(data).filter(function (k) { return /^\d+$/.test(k); }).map(function (k) { return data[k]; })
      .filter(function (r) { return r && r.cid != null && r.rank; }).sort(function (a, b) { return a.rank - b.rank; }).map(track);
    var bonus = Object.keys(data.bonus || {}).map(function (k) { return data.bonus[k]; }).filter(function (r) { return r && r.cid != null; }).map(track);
    return { rows: rows, bonus: bonus };
  }

  /** How a song moved since last year, in words (for its badge's title and screen readers). */
  function moveLabel(t) {
    if (t.move === "new") return "New entry";
    if (t.move === "re") return "Back on the list after a year away";
    if (t.move > 0) return "Up " + t.move + " from number " + t.last + " last year";
    if (t.move < 0) return "Down " + (-t.move) + " from number " + t.last + " last year";
    return "Same place as last year";
  }
  /** Its badge: ▲3, ▼2, new, back, or = (none in a list's first year). */
  function moveBadge(t, esc) {
    if (t.first || t.move == null) return "";
    var mv = t.move, cls = mv === "new" ? "new" : mv === "re" ? "re" : mv > 0 ? "up" : mv < 0 ? "down" : "same";
    var text = mv === "new" ? "new" : mv === "re" ? "back" : mv > 0 ? "▲" + mv : mv < 0 ? "▼" + (-mv) : "=";
    return '<span class="d-mv ' + cls + '" title="' + esc(moveLabel(t)) + '"><span class="sr-only">' + esc(moveLabel(t)) + '</span><span aria-hidden="true">' + esc(text) + "</span></span>";
  }

  /** The database's REST address of a path (the address may carry its own query: an emulator's ?ns=). */
  function restUrl(path, query) {
    var cfg = typeof ftconfigs !== "undefined" ? ftconfigs : {};
    var base = String((cfg.firebase && cfg.firebase.databaseURL) || "").replace(/\/$/, "");
    if (!base) return null;
    var url = new URL(base);
    url.pathname = url.pathname.replace(/\/$/, "") + "/" + path + ".json";
    Object.keys(query || {}).forEach(function (k) { url.searchParams.set(k, query[k]); });
    return url.href;
  }

  // ─── What it reads ─────────────────────────────────────────────────────
  // c is one page's context: {deps, esc, S (what's been read)}

  function db(c) { return c.deps.db(); }
  /** The show now, when it's the real one (never a rehearsal). */
  function show(c) { return c.S.info && !c.S.info.rehearsal ? c.S.info : null; }
  function onAir(c, y) { var i = show(c); return !!(i && i.key === String(y) && (i.status === "live" || i.status === "planned")); }
  function name(c) {
    var i = show(c);
    return (i && i.name) || "The " + ((typeof ftconfigs !== "undefined" && ftconfigs.roomName) || "Indie Discotheque") + " 100";
  }
  /** Discover's page again, when it's one that shows the countdown (it or Home). */
  function changed(c) {
    var D = c.deps.state();
    if (D.mode === "discover" && (D.view === "countdown" || D.view === "home")) c.deps.render();
  }

  /** The show, followed (its status changes on the night). */
  function followInfo(c) {
    var S = c.S;
    if (S.info !== undefined || S.infoAsked) return;
    S.infoAsked = true;
    try {
      db(c).ref("countdown/info").on("value", function (snap) {
        var was = JSON.stringify(S.info);
        S.info = snap.val();
        if (JSON.stringify(S.info) !== was) changed(c);
      }, function (err) { S.info = null; c.deps.quiet(err); changed(c); });
    } catch (e) { S.infoAsked = false; /* before Firebase starts: the next draw asks again */ }
  }

  /** Which years there are, once a visit (asked again after a failure). */
  function askYears(c) {
    var S = c.S;
    if (S.yearsAsked) return;
    S.yearsAsked = true;
    var url = restUrl("countdown/years", { shallow: "true" });
    var ask = function () { return fetch(url, { cache: "no-cache" }); };
    // (a page whose connection waits for a person asks then: js/ft-connection.js)
    (url ? (ftapi.connection.held() ? ftapi.connection.whenOpen().then(ask) : ask()).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }) : Promise.reject(new Error("no database address in config.js"))).then(function (got) {
      S.years = Object.keys(got || {}).filter(function (k) { return YEAR.test(k); });
      S.yearsFailed = false;
      changed(c);
    }, function (err) {
      S.yearsAsked = false; // the next draw (Try again) asks again
      S.yearsFailed = true;
      c.deps.quiet(err);
      changed(c);
    });
  }
  function start(c) { followInfo(c); askYears(c); }

  /** Every year there is, newest first: the one on the night too, before its first song is out. */
  function years(c) {
    var list = (c.S.years || []).slice(), i = show(c);
    if (i && YEAR.test(String(i.key)) && list.indexOf(String(i.key)) === -1) list.push(String(i.key));
    return list.sort().reverse();
  }
  /** The latest list that's finished (Home's shelf): not one still to be counted down. */
  function latestDone(c) {
    return years(c).filter(function (y) { return !onAir(c, y); })[0] || null;
  }

  /** A year's list, read once (followed live while it's on air); undefined while it loads. */
  function listOf(c, y) {
    var S = c.S, ref = db(c).ref("countdown/years/" + y);
    if (S.failed[y]) return undefined;
    var live = onAir(c, y);
    var failed = function (err) { S.live[y] = false; delete S.lists[y]; S.failed[y] = true; c.deps.quiet(err); changed(c); };
    if (live && !S.live[y]) {
      S.live[y] = true;
      ref.on("value", function (snap) { S.lists[y] = snap.val(); delete S.tops[y]; changed(c); }, failed);
    } else if (!live && !(y in S.lists) && !S.live[y]) {
      S.lists[y] = undefined;
      ref.once("value").then(function (snap) { S.lists[y] = snap.val(); changed(c); }, failed);
    }
    return S.lists[y];
  }

  /** Home's shelf: a year's top five, a small read (its whole list when it's here already). */
  function topOf(c, y) {
    var S = c.S;
    if (S.lists[y]) return rowsOf(S.lists[y]).rows.slice(0, SHELF);
    if (!(y in S.tops)) {
      S.tops[y] = undefined;
      db(c).ref("countdown/years/" + y).orderByKey().limitToFirst(SHELF).once("value").then(function (snap) {
        S.tops[y] = rowsOf(snap.val()).rows;
        changed(c);
      }, function (err) { S.tops[y] = []; c.deps.quiet(err); });
    }
    return S.tops[y];
  }

  // ─── What it draws ─────────────────────────────────────────────────────

  /** One song's row: its rank, the first DJ to play it here, how it moved, and why it's there. */
  function songRow(c, t, list, i) {
    var why = t.skipped ? "Couldn't be played on the night" : t.why;
    return c.deps.row(t, list, i, { stamp: "#" + t.rank, rank: true, dj: t.dj ? c.deps.djShown(null, t.dj) : null,
      right: moveBadge(t, c.esc) + (why ? '<span class="d-cdwhy" title="' + c.esc(why) + '">' + c.esc(why) + "</span>" : "") });
  }
  function songRows(c, rows, list) {
    return '<div class="ft-rows d-rowlist d-cdlist">' + rows.map(function (t, k) { return songRow(c, t, list, k); }).join("") + "</div>";
  }

  /** What the list is, in a line: on the night, worked out afterwards, or counted down live. */
  function status(c, y, shown, about) {
    var i = show(c), now = i && i.key === String(y) ? i.status : null;
    if (about && about.backfilled) return "Worked out afterwards from the room's history as it stood at the end of " + y + ". It wasn't counted down live.";
    if (now === "live") return "On now, live in the room and on the radio: " + shown + " of " + i.size + " played, with number one at midnight.";
    if (now === "planned") return "Counted down live on New Year's Eve, with number one at midnight. The list fills in here song by song as it plays.";
    return "Counted down live in the room and on the radio on New Year's Eve " + y + ", with number one at midnight.";
  }

  /**
   * Every year, newest first, as one segmented row like Charts' periods above
   * it (the one shown lit); it scrolls sideways where they don't all fit, the
   * one shown brought into view once the page is drawn.
   */
  function yearChips(c, y) {
    var all = years(c);
    if (all.length < 2) return "";
    setTimeout(showYear, 0);
    return '<nav class="d-seg d-cdyears" aria-label="Year">' + all.map(function (x) {
      return '<a class="d-segbtn' + (x === y ? " on" : "") + '" href="' + c.deps.hrefTo("discover/countdown/" + x) + '"' + (x === y ? ' aria-current="page"' : "") + ">" + c.esc(x) + "</a>";
    }).join("") + "</nav>";
  }
  /** The year shown, in view in its row (an early year on a phone is past the right edge). */
  function showYear() {
    var row = document.querySelector("#dBrowse .d-cdyears"), on = row && row.querySelector(".on");
    if (!on || row.scrollWidth <= row.clientWidth) return;
    var left = on.offsetLeft, right = left + on.offsetWidth;
    if (left < row.scrollLeft || right > row.scrollLeft + row.clientWidth) row.scrollLeft = left - (row.clientWidth - on.offsetWidth) / 2;
  }

  /** The buttons for the whole list: counted down (and saved), from number one, live on the night, and how it's made. */
  function actions(c, y, rows) {
    var d = c.deps, h = onAir(c, y) ? '<a class="butt d-panelmain" href="' + d.hrefTo("live") + '">' + d.ms("sensors") + "<span>Listen live</span></a>" : "";
    if (rows.length) {
      h += d.playAllButton("countdown-up", "Count it down", "Play the list from number " + rows[rows.length - 1].rank + " up to number one", "Save all") +
        '<button type="button" class="butt graybutt d-playall" data-list="countdown" title="Play the list from number one down">' + d.ms("format_list_numbered") + "<span>From number one</span></button>";
    }
    return '<div class="d-actions">' + h + '<a class="butt graybutt" href="countdown/?year=' + encodeURIComponent(y) + '" target="_blank" rel="noopener">' +
      d.ms("info") + "<span>How the list is made</span></a></div>";
  }

  /** The page's head: its covers, name and year, what it is, its facts and buttons. */
  function pageHead(c, y, list, about) {
    var d = c.deps, i = show(c), size = i && i.key === y ? i.size : list.rows.length, one = list.rows[0];
    var facts = [d.n(size) + " songs"].concat(one && one.rank === 1 ? ["Number one: " + one.a + ", " + one.t] : [],
      list.bonus.length ? [d.n(list.bonus.length) + " bonus " + (list.bonus.length === 1 ? "song" : "songs")] : []);
    return '<div class="d-pagehead">' + d.mosaic(list.rows.slice(0, 4).map(function (t) { return t.type + "_" + t.cid; }), true) +
      '<div class="d-pagetext"><p class="d-kicker">' + c.esc(onAir(c, y) ? "New Year's Eve " + y : "The " + y + " list") + "</p><h2>" + c.esc(name(c)) + "</h2>" +
      '<p class="d-fact">' + c.esc(status(c, y, list.rows.length, about)) + "</p>" + d.factChips(facts) + actions(c, y, list.rows) + "</div></div>";
  }

  /** Before the night's first songs: the numbers still to come, as one quiet line. */
  function stillToCome(c, y, rows) {
    var i = show(c), waiting = rows.length ? rows[0].rank - 1 : i && i.key === y ? i.size : 0;
    if (waiting < 1) return "";
    return '<p class="d-fact d-cdwait">' + c.esc(waiting > 1 ? "Numbers 1 to " + waiting + " are still to come, one at a time, with number one at midnight." : "Number one is still to come, at midnight.") + "</p>";
  }

  /** The year the page shows: the one asked for, else the latest. */
  function yearFor(c, want) { return want && YEAR.test(want) ? String(want) : years(c)[0] || null; }

  /** The page for #discover/countdown[/<year>]. */
  function page(c, want) {
    start(c);
    var d = c.deps, S = c.S, top = d.chartBar("countdown");
    if (S.yearsFailed) { S.yearsFailed = false; return top + d.failNote("Couldn't load the countdown's years. Check your connection and try again."); }
    if (S.years === null || S.info === undefined) return top + d.loading();
    var y = yearFor(c, want);
    if (!y) return top + d.emptyNote("The first countdown is put together in December, and counted down live on New Year's Eve.");
    var data = listOf(c, y);
    if (S.failed[y]) { delete S.failed[y]; return top + yearChips(c, y) + d.failNote("Couldn't load the " + y + " list. Check your connection and try again."); }
    if (data === undefined) return top + yearChips(c, y) + d.loading();
    var list = rowsOf(data);
    if (!list.rows.length && !onAir(c, y)) return top + yearChips(c, y) + d.emptyNote("There's no list for " + y + ".");
    var label = name(c) + " · " + y;
    d.setList("countdown", label, list.rows);
    d.setList("countdown-up", label + " · counted down", list.rows.slice().reverse());
    d.setList("countdown-bonus", label + " · bonus songs", list.bonus);
    var h = top + pageHead(c, y, list, data && data.about) + yearChips(c, y);
    h += "<section>" + d.head("The list") + stillToCome(c, y, list.rows) + (list.rows.length ? songRows(c, list.rows, "countdown") : "") + "</section>";
    if (list.bonus.length) h += "<section>" + d.head("Bonus songs") + '<p class="d-fact">Songs that just missed the list, played to fill the time on the night</p>' + songRows(c, list.bonus, "countdown-bonus") + "</section>";
    return h;
  }

  /** Home's shelf: the latest list's top five, and the whole of it a tap away. Nothing before there's a list. */
  function shelf(c) {
    start(c);
    var y = latestDone(c), rows = y ? topOf(c, y) : null;
    if (!rows || !rows.length) return "";
    c.deps.setList("home-countdown", name(c) + " · " + y, rows);
    return "<section>" + c.deps.head(name(c) + " · " + y, "The whole list", "discover/countdown/" + y) +
      '<p class="d-fact">The songs the room\'s DJs have loved most, counted down every New Year\'s Eve</p>' + songRows(c, rows, "home-countdown") + "</section>";
  }

  function create(deps) {
    var c = { deps: deps, esc: deps.esc, S: {
      info: undefined,  // countdown/info (null: none)
      infoAsked: false,
      years: null,      // the years there are; null until they're in
      yearsAsked: false,
      yearsFailed: false,
      lists: {},        // year -> its data (null: none), undefined while it loads
      live: {},         // year -> true once it's followed live
      failed: {},       // year -> its read failed
      tops: {}          // year -> Home's shelf (its top five), undefined while it loads
    } };
    return {
      page: function (want) { return page(c, want); },
      shelf: function () { return shelf(c); },
      /** The page's name in the browser's tab. */
      title: function (want) { var y = yearFor(c, want); return name(c) + (y ? " · " + y : ""); },
      changed: function () { changed(c); }
    };
  }
  create.rowsOf = rowsOf;
  create.moveLabel = moveLabel;
  return create;
})();
