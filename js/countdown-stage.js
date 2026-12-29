/**
 * countdown-stage.js — The Indie Discotheque 100 on the stage (loaded by
 * js/countdown-watch.js only when there's a countdown around).
 *
 *   - The promo: a card atop Discover's Home from when the bot puts the plan
 *     together in December, and in December's last 14 days a note in Live,
 *     right after the room's theme and wherever that is (inside #themeSlot,
 *     js/theme-slot.js; the owner, December 29, 2026: it had been on the stage,
 *     over the video): a section of the left column with the show's name, its
 *     date and when it starts; a little calendar page (Dec 31) beside the theme
 *     on a phone and in the folded column. Then on the day when it starts, then
 *     "starts in" by the second for the last half hour. Both link to the
 *     list's page (countdown/). In the Turntable theme the note is the right
 *     column's header instead, over its tabs' panels, and in the email theme
 *     it's on the stage. Each can be hidden, until the next stage of it
 *     (the day, live, after). A week after number one they're gone, with
 *     nobody taking them down.
 *   - While it's on: a card with the song's place, big; "of 100", how it moved
 *     since last year (▲4, ▼2, new, back), the line that says why it's there,
 *     how far through the show it is, and the time until number one. The top
 *     ten wear gold. A bonus song (one that just missed the list) says so.
 *   - Number two ends exactly at midnight: its last ten seconds count down
 *     across the stage, one number a second, on the database's clock.
 *   - A song cut short (the one before the show, and those that lose their
 *     ending to keep number one on time) fades out over its last seconds.
 *   - Number one: "Happy New Year" over fireworks, then the card wears its
 *     crown. (A rehearsal: no new year, no fireworks.) Reduced motion: no
 *     fireworks and no movement, the same words.
 *   - After: "See the whole list" for a couple of hours. After number one the
 *     note and the card open the year's list in Discover (#discover/countdown/
 *     <year>, js/discover-countdown.js), where every song plays.
 * Screen readers hear each song's place as it starts (a polite live region).
 * Everything comes from songToPlay.cd and countdown/info (firetable-hostbot,
 * README "the year-end countdown"); nothing is written.
 */
firetable.countdownStage = (function () {
  "use strict";
  var HOUR = 3600000;
  var STAGE_DAYS = 14; // Live's note: December's last 14 days (Discover's card has all of December)
  var S = { info: null, song: null, el: null, timer: null, said: "", party: null, started: false, hiddenNow: "", watched: null, cssReady: false, fade: null, faded: false };
  var byId = function (id) { return document.getElementById(id); };
  var calm = function () { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; };

  /**
   * Its stylesheet. The note's room is only measured once it's in (S.cssReady):
   * before, the note is a plain block as wide as the stage, and the song's
   * words were moved clear of all of it, a letter a line, until the next
   * redraw (December 20, 2026, on a slow load). Its arrival redraws.
   */
  function css() {
    var have = byId("countdown-css");
    if (have) { S.cssReady = !!have.sheet; return; }
    var meta = document.querySelector('meta[name="countdown-css"]');
    var link = document.createElement("link");
    link.id = "countdown-css";
    link.rel = "stylesheet";
    link.href = meta ? meta.content : "css/countdown.css";
    link.addEventListener("load", function () { S.cssReady = true; render(); });
    document.head.appendChild(link);
  }

  function build() {
    var stage = byId("djStage");
    if (!stage || byId("cd-stage")) return;
    var el = document.createElement("aside");
    el.id = "cd-stage";
    el.className = "cd-stage";
    el.setAttribute("aria-label", "The year-end countdown");
    el.insertAdjacentHTML("beforeend",
      '<div class="cd-pill" id="cd-pillWrap" hidden><a id="cd-pill" href="countdown/" target="_blank" rel="noopener">' +
      '<span class="cd-cal" id="cd-pillCal" aria-hidden="true"><span class="cd-calTop" id="cd-pillMonth"></span><span class="cd-calDay" id="cd-pillDay"></span></span>' +
      '<span class="cd-pillWords"><span class="cd-pillKicker" id="cd-pillKicker"></span><span class="cd-pillText" id="cd-pillText"></span><span class="cd-pillSub" id="cd-pillSub"></span></span></a>' +
      '<button type="button" class="cd-pillHide" id="cd-pillHide" aria-label="Hide the countdown\'s note"><i class="material-symbols-outlined" aria-hidden="true">close</i></button></div>' +
      '<div class="cd-card" id="cd-card" hidden>' +
      '<p class="cd-show" id="cd-show"></p>' +
      '<p class="cd-rank" aria-hidden="true"><span class="cd-hash">#</span><span id="cd-num"></span></p>' +
      '<p class="cd-of" id="cd-of"></p>' +
      '<p class="cd-move" id="cd-move" hidden></p>' +
      '<p class="cd-why" id="cd-why"></p>' +
      '<div class="cd-progress" aria-hidden="true"><div class="cd-progress-bar" id="cd-bar"></div></div>' +
      '<p class="cd-clock" id="cd-clock"></p>' +
      '</div>' +
      '<p class="sr-only" id="cd-say" aria-live="polite"></p>' +
      '<div class="cd-finale" id="cd-finale" aria-hidden="true" hidden><span id="cd-finale-n"></span></div>' +
      '<div class="cd-party" id="cd-party" hidden><canvas class="cd-fireworks" id="cd-fireworks" aria-hidden="true"></canvas>' +
      '<p class="cd-party-text" id="cd-party-text"></p></div>');
    stage.appendChild(el);
    S.el = el;
    S.note = byId("cd-pillWrap");
    byId("cd-pillHide").addEventListener("click", function () { hide(); render(); });
    // a new width can move the note and the song's words: measure again
    var queued = false;
    window.addEventListener("resize", function () {
      if (queued || !S.info) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; renderPill(ftapi.now()); });
    });
    // so does going in or out of the Turntable or the email theme (the body's classes)
    var skin = skinOf();
    new MutationObserver(function () {
      if (skinOf() === skin) return;
      skin = skinOf();
      if (S.info) renderPill(ftapi.now());
    }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  }

  /** The room's look: "tt" (Turntable), "ol" (email), or "" (its own). */
  function skinOf() {
    var c = document.body.classList;
    return c.contains("tt-skin") ? "tt" : c.contains("ol-skin") ? "ol" : "";
  }

  /** "3:12:45" or "4:05" */
  function clockText(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    var two = function (n) { return (n < 10 ? "0" : "") + n; };
    return h ? h + ":" + two(m) + ":" + two(r) : m + ":" + two(r);
  }

  /** "4:55 PM" where the show's midnight is */
  function wallClock(ms, tz) {
    try {
      return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: tz || undefined, timeZoneName: "short" });
    } catch (e) {
      return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
  }

  /** The show's date where its midnight is: {m: "Dec", d: "31", long: "Wednesday, December 31", weekday: "Wednesday"} */
  function calDate(ms, tz) {
    var f = function (o) {
      try { return new Intl.DateTimeFormat([], Object.assign({ timeZone: tz || undefined }, o)).format(new Date(ms)); } catch (e) { return new Intl.DateTimeFormat([], o).format(new Date(ms)); }
    };
    return { m: f({ month: "short" }), d: f({ day: "numeric" }), long: f({ weekday: "long", month: "long", day: "numeric" }), weekday: f({ weekday: "long" }) };
  }

  /** "Tonight" on the show's own day where its midnight is, "Tomorrow" the day before (the "day" stage starts 36 hours out). */
  function dayWord(i, now) {
    return calDate(now, i.tz).long === calDate(i.start, i.tz).long ? "Tonight" : "Tomorrow";
  }

  /** "Thu, Dec 31" where the show's midnight is */
  function shortDay(ms, tz) {
    var o = { weekday: "short", month: "short", day: "numeric" };
    try { return new Intl.DateTimeFormat([], Object.assign({ timeZone: tz || undefined }, o)).format(new Date(ms)); } catch (e) { return new Intl.DateTimeFormat([], o).format(new Date(ms)); }
  }

  /** How a song moved since last year, as the card shows it ("" when there's nothing to say). */
  function moveText(cd) {
    if (!cd || cd.first || cd.rehearsal || cd.bonus || cd.move == null) return "";
    if (cd.move === "new") return "New entry";
    if (cd.move === "re") return "Back on the list";
    if (cd.move > 0) return "▲ " + cd.move + " from #" + cd.last;
    if (cd.move < 0) return "▼ " + (-cd.move) + " from #" + cd.last;
    return "Same place as last year";
  }

  function moveClass(cd) {
    if (!cd || typeof cd.move !== "number") return cd && (cd.move === "new" || cd.move === "re") ? "cd-move is-new" : "cd-move";
    return "cd-move " + (cd.move > 0 ? "is-up" : cd.move < 0 ? "is-down" : "is-same");
  }

  function setText(id, text) {
    var e = byId(id);
    if (e && e.textContent !== text) e.textContent = text;
    return e;
  }

  /**
   * Which stage of the promo it is: "early" (December: Discover's card),
   * "soon" (from the 18th: Live's note too), "day" (36 hours out),
   * "live", "after" (a week), or "". Each is its own, so hiding one doesn't
   * hide the next.
   */
  function promoPhase(i, now) {
    if (!i || i.status === "stopped") return "";
    if (i.status === "done") return !i.rehearsal && now < i.midnight + 7 * 24 * HOUR ? "after" : "";
    if (i.status === "live" || now >= i.start) return now < i.midnight + HOUR ? "live" : "";
    var left = i.start - now;
    return left <= 36 * HOUR ? "day" : i.rehearsal ? "" : now >= i.midnight - STAGE_DAYS * 24 * HOUR ? "soon" : "early";
  }

  /** Hidden by this visitor, until the next stage of the promo. */
  var HIDE_KEY = "ft-countdown-hidden";
  function hidden(phase) {
    try { return localStorage.getItem(HIDE_KEY) === (S.info && S.info.key) + ":" + phase; } catch (e) { return false; }
  }
  function hide() {
    try { localStorage.setItem(HIDE_KEY, S.info.key + ":" + promoPhase(S.info, ftapi.now())); } catch (e) { /* private mode: until the next page */ }
    S.hiddenNow = promoPhase(S.info, ftapi.now());
  }

  /**
   * The note in Live: its calendar page (top: the month, or LIVE, or the
   * year after; below: the day, or 100) and its words: the show's name, then
   * "Tonight 6:20 PM", "Starts in 12:34", "Live now" (between songs), the list
   * after; a second line, and in the left column a heading (k) over them. The
   * whole sentence is its label.
   */
  function pillText(i, now, phase) {
    var day = calDate(i.start, i.tz);
    if (phase === "soon") {
      return { m: day.m, d: day.d, t: i.name, sub: shortDay(i.start, i.tz) + " · " + wallClock(i.start, i.tz) + " · number one at midnight", full: "New Year's Eve, " + day.long + ": " + i.name + ", number one at midnight" };
    }
    if (phase === "day") {
      var left = i.start - now, when = dayWord(i, now);
      return left < 30 * 60000 ? { m: day.m, d: day.d, t: "Starts in " + clockText(left), sub: i.name, full: i.name + " starts in " + clockText(left) }
        : { m: day.m, d: day.d, t: when + " " + wallClock(i.start, i.tz), sub: i.name, full: i.name + ": " + when.toLowerCase() + " from " + wallClock(i.start, i.tz) + ", number one at midnight" };
    }
    if (phase === "live") return S.song && S.song.cd ? null : { m: "Live", d: day.d, t: "Live now", sub: i.name, full: i.name + " is live now" };
    if (phase === "after") return { m: String(i.year), d: String(i.size || 100), t: "The " + i.year + " list", sub: i.name, full: i.name + " " + i.year + ": see the whole list" };
    return null;
  }

  /**
   * Where the note goes: with the room's theme, inside #themeSlot after its
   * pill, so it's wherever the theme is (js/theme-slot.js moves the two as one).
   * In the Turntable theme (not on a phone, where its panel is under the room)
   * it's the right column's header, as an item of the page's grid; the
   * column's panels start under it (css/countdown.css). The stage has it on
   * that phone, in the email theme, and while the theme is out of the page
   * (signing in or out). Moved, never copied (its ids are the same either way).
   * @returns {string} "tt" (the Turntable column), "theme" or "stage"
   */
  function placeNote(wrap) {
    var grid = byId("mainGrid"), slot = byId("themeSlot"), skin = skinOf();
    var tt = !!grid && skin === "tt" && window.matchMedia("(min-width: 640px)").matches;
    var at = tt ? "tt" : slot && !skin ? "theme" : "stage";
    var home = tt ? grid : at === "theme" ? slot : S.el;
    if (wrap.parentNode !== home) home.insertBefore(wrap, at === "stage" ? home.firstChild : null);
    wrap.classList.toggle("is-tt", tt);
    wrap.classList.toggle("is-theme", at === "theme");
    return at;
  }

  /** The Turntable column's panels start under the note: its height, measured once its words are in. */
  function measureNote(wrap, on) {
    var body = document.body;
    var h = on ? wrap.offsetHeight + "px" : "";
    body.classList.toggle("cd-tt-note", !!h);
    if (h) body.style.setProperty("--cd-note-h", h); else body.style.removeProperty("--cd-note-h");
  }

  /**
   * With the note on the stage, the song's words (#nowplaying) stop short of
   * it, as they do of the card: only where they'd reach it (on a phone they
   * end before the DJ).
   */
  function makeRoom(wrap, on) {
    var body = document.body, np = byId("nowplaying");
    if (!S.cssReady) on = false; // unstyled, it measures the stage's width
    if (on && np) {
      var reach = np.getBoundingClientRect().right + (parseFloat(getComputedStyle(np).marginRight) || 0);
      on = reach > wrap.getBoundingClientRect().left;
    }
    var w = on ? wrap.offsetWidth + "px" : "";
    if (body.classList.contains("cd-pill-on") === on && body.style.getPropertyValue("--cd-pill-w") === w) return;
    body.classList.toggle("cd-pill-on", on);
    if (on) body.style.setProperty("--cd-pill-w", w); else body.style.removeProperty("--cd-pill-w");
    if (firetable.npRelease) firetable.npRelease.fit();
  }

  function renderPill(now) {
    var i = S.info, wrap = S.note, phase = promoPhase(i, now);
    if (!wrap) return;
    var at = placeNote(wrap); // first: its parts are looked up by id, and signing out can take them out of the page
    var text = phase && !hidden(phase) && S.hiddenNow !== phase ? pillText(i, now, phase) : null;
    wrap.hidden = !text;
    var pill = byId("cd-pill");
    if (text) {
      setText("cd-pillMonth", text.m);
      setText("cd-pillDay", text.d);
      setText("cd-pillKicker", i.rehearsal ? "Rehearsal" : "New Year's Eve");
      setText("cd-pillText", text.t);
      setText("cd-pillSub", text.sub || "");
      wrap.classList.toggle("is-live", phase === "live");
      if (pill.title !== text.full) { pill.title = text.full; pill.setAttribute("aria-label", text.full); }
    }
    // after number one: the year's list in Discover, where every song plays (js/discover-countdown.js)
    var after = phase === "after";
    pill.href = after ? "#discover/countdown/" + encodeURIComponent(i.year) : "countdown/";
    if (after) { pill.removeAttribute("target"); pill.removeAttribute("rel"); } else { pill.target = "_blank"; pill.rel = "noopener"; }
    measureNote(wrap, !!text && at === "tt");
    makeRoom(wrap, !!text && at === "stage");
    renderPromo(now, phase);
  }

  // ------------------------------------------------------------ atop Discover's Home

  function promoCard() {
    var card = byId("cd-promo");
    if (card && !card.hasAttribute("data-built")) return card;
    if (card) card.remove(); // the one the home page came with (tools/home-top.mjs): the same, with Hide working
    card = document.createElement("aside");
    card.id = "cd-promo";
    card.className = "cd-promo";
    card.setAttribute("aria-labelledby", "cd-promoTitle");
    card.insertAdjacentHTML("beforeend",
      '<span class="cd-cal cd-promoCal" aria-hidden="true"><span class="cd-calTop" id="cd-promoMonth"></span><span class="cd-calDay" id="cd-promoDay"></span></span>' +
      '<div class="cd-promoBody"><p class="cd-promoKicker" id="cd-promoKicker"></p><h2 class="cd-promoTitle" id="cd-promoTitle"></h2><p class="cd-promoText" id="cd-promoText"></p>' +
      '<ul class="cd-promoFacts" id="cd-promoFacts"></ul>' +
      '<p class="cd-promoActions"><a class="butt cd-promoGo" id="cd-promoGo"></a><button type="button" class="cd-promoHide" id="cd-promoHide">Hide</button></p></div>' +
      '<span class="cd-promoMark" id="cd-promoMark" aria-hidden="true"></span>');
    card.querySelector("#cd-promoHide").addEventListener("click", function () { hide(); render(); renderPromo(ftapi.now(), ""); }); // (render waits for the database; the card goes at once)
    return card;
  }

  /** "6:20 PM" and "CST", apart, where the show's midnight is */
  function clockParts(ms, tz) {
    var parts;
    try {
      parts = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit", timeZone: tz || undefined, timeZoneName: "short" }).formatToParts(new Date(ms));
    } catch (e) {
      parts = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" }).formatToParts(new Date(ms));
    }
    var zone = parts.filter(function (p) { return p.type === "timeZoneName"; }).map(function (p) { return p.value; }).join("");
    var time = parts.filter(function (p) { return p.type !== "timeZoneName"; }).map(function (p) { return p.value; }).join("").trim();
    return { time: time, zone: zone };
  }

  /**
   * The card's words for each stage of the promo: kicker, title, a line, its
   * facts (big value over a small label), the button, and its calendar page.
   */
  function promoWords(i, phase, now) {
    var since = i.since ? " since " + i.since : "";
    var day = calDate(i.start, i.tz), at = clockParts(i.start, i.tz);
    var go = { go: "How the list is made", href: "countdown/" };
    var timing = [[String(i.size), "songs"], [at.time, "starts" + (at.zone ? " · " + at.zone : "")], ["Midnight", "number one"]];
    var page = { m: day.m, d: day.d, mark: String(i.size) };
    if (phase === "early" || phase === "soon") {
      return Object.assign({ k: "New Year's Eve · " + day.weekday, t: i.name, x: "The " + i.size + " songs this room's DJs have loved most" + since + ", counted down live in the room and on the radio. Every DJ who ever played a song is one vote for it.", facts: timing }, go, page);
    }
    if (phase === "day") return Object.assign({ k: dayWord(i, now), t: i.name, x: "Live in the room and on the radio, counted down to number one at midnight.", facts: timing }, go, page);
    if (phase === "live") {
      var played = Math.min(i.revealed || 0, i.size);
      return Object.assign({ k: "Live now", t: i.name, x: "Counting down to number one at midnight, live in the room and on the radio.",
        facts: [[String(played), "played"], [String(i.size - played), "to go"], ["Midnight", "number one"]], go: "Listen live", href: "#live", here: true }, page, { m: "Live" });
    }
    return { k: "New Year's Eve " + i.year, t: i.name, x: "Number one, and all " + i.size + ", with why each one is there.", facts: [], go: "See the " + i.year + " list",
      href: "#discover/countdown/" + encodeURIComponent(i.year), here: true, m: String(i.year), d: String(i.size), mark: "#1" };
  }

  /** The card's facts, drawn again only when they change. */
  function renderFacts(facts) {
    var list = byId("cd-promoFacts"), key = JSON.stringify(facts);
    if (!list || list.dataset.key === key) return;
    list.dataset.key = key;
    list.hidden = !facts.length;
    var esc = firetable.utilities.htmlEscape;
    list.innerHTML = facts.map(function (f) {
      return '<li><span class="cd-factV">' + esc(f[0]) + '</span><span class="cd-factL">' + esc(f[1]) + "</span></li>";
    }).join("");
  }

  /** Atop Discover's Home (its pages are drawn again and again: put back each time). */
  function renderPromo(now, phase) {
    var browse = byId("dBrowse");
    var home = /^#discover\/?$/.test(location.hash);
    var show = !!(browse && home && phase && !S.info.rehearsal && !hidden(phase) && S.hiddenNow !== phase);
    // Discover builds its pages after the page loads: look again in a moment (for half a minute)
    if (home && phase && !browse && (S.waits = (S.waits || 0) + 1) <= 30) setTimeout(function () { renderPromo(ftapi.now(), promoPhase(S.info, ftapi.now())); }, 1000);
    var card = byId("cd-promo");
    if (!show) { if (card) card.remove(); return; }
    card = promoCard();
    if (browse.firstElementChild !== card) browse.insertBefore(card, browse.firstChild);
    var w = promoWords(S.info, phase, now);
    setText("cd-promoKicker", w.k);
    setText("cd-promoTitle", w.t);
    setText("cd-promoText", w.x);
    setText("cd-promoMonth", w.m);
    setText("cd-promoDay", w.d);
    setText("cd-promoMark", w.mark);
    card.classList.toggle("is-live", phase === "live");
    renderFacts(w.facts);
    var go = setText("cd-promoGo", w.go);
    go.href = w.href;
    if (w.here) { go.removeAttribute("target"); go.removeAttribute("rel"); } else { go.target = "_blank"; go.rel = "noopener"; }
    watchBrowse(browse);
  }

  /** Discover draws its pages over #dBrowse's contents: put the card back on Home. */
  function watchBrowse(browse) {
    if (S.watched === browse || typeof MutationObserver === "undefined") return;
    S.watched = browse;
    new MutationObserver(function () {
      if (byId("cd-promo") !== browse.firstElementChild) renderPromo(ftapi.now(), promoPhase(S.info, ftapi.now()));
    }).observe(browse, { childList: true });
  }

  /** The card for the song on the decks. */
  function renderCard(now) {
    var card = byId("cd-card");
    var cd = S.song && S.song.cd;
    if (!card) return;
    card.hidden = !cd;
    if (document.body.classList.contains("cd-card-on") !== !!cd) {
      document.body.classList.toggle("cd-card-on", !!cd); // the song's words keep clear of it (css/countdown.css)
      if (firetable.npRelease) firetable.npRelease.fit(); // and its release line fits the room left
    }
    if (!cd) return;
    card.classList.toggle("is-top", !cd.bonus && cd.rank <= 10);
    card.classList.toggle("is-one", !cd.bonus && cd.rank === 1);
    card.classList.toggle("is-bonus", !!cd.bonus);
    setText("cd-show", (cd.name || "The Indie Discotheque 100") + (cd.rehearsal ? " · rehearsal" : cd.year ? " · " + cd.year : ""));
    setText("cd-num", String(cd.rank));
    setText("cd-of", cd.bonus ? "Bonus: just missed the list" : "of " + cd.size);
    var move = moveText(cd);
    var mv = setText("cd-move", move);
    if (mv) { mv.hidden = !move; mv.className = moveClass(cd); }
    setText("cd-why", cd.why || "");
    var bar = byId("cd-bar");
    if (bar) bar.style.width = Math.round(100 * Math.max(0, Math.min(1, (cd.size - cd.rank + 1) / cd.size))) + "%";
    var toOne = (cd.midnight || 0) - now;
    setText("cd-clock", cd.rank === 1 && !cd.bonus ? (cd.rehearsal ? "Number one" : "Happy New Year") : toOne > 0 ? "#1 in " + clockText(toOne) : "");
    announce(cd);
  }

  /** Screen readers hear each song's place once, as it starts. */
  function announce(cd) {
    var key = cd.key + ":" + cd.rank + ":" + (cd.bonus ? "b" : "");
    if (S.said === key) return;
    S.said = key;
    var move = moveText(cd);
    setText("cd-say", (cd.bonus ? "Bonus, number " : "Number ") + cd.rank + " in " + (cd.name || "the countdown") + ": " +
      (cd.a || "") + ", " + (cd.t || "") + "." + (move ? " " + move + "." : ""));
  }

  /** Number two's last ten seconds, across the stage. */
  function renderFinale(now) {
    var f = byId("cd-finale");
    var cd = S.song && S.song.cd;
    if (!f) return;
    var ends = cd && cd.rank === 2 && !cd.bonus ? S.song.started + S.song.duration * 1000 : 0;
    var left = ends - now;
    var on = ends > 0 && left > 0 && left <= 10500;
    f.hidden = !on;
    if (on) setText("cd-finale-n", String(Math.max(1, Math.ceil(left / 1000 - 0.05))));
  }

  /** Number one's first seconds: Happy New Year (and fireworks, unless motion is turned down). */
  function renderParty(now) {
    var p = byId("cd-party");
    var cd = S.song && S.song.cd;
    if (!p) return;
    var on = !!(cd && cd.rank === 1 && !cd.bonus && now - S.song.started < 25000 && now >= S.song.started);
    p.hidden = !on;
    if (!on) { stopFireworks(); return; }
    setText("cd-party-text", cd.rehearsal ? "Number one" : "Happy New Year");
    if (!cd.rehearsal && !calm()) startFireworks();
  }

  // ------------------------------------------------------------ fireworks

  function startFireworks() {
    if (S.party) return;
    var canvas = byId("cd-fireworks");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d");
    var sparks = [], last = 0, until = Date.now() + 20000;
    var colors = ["#eeaa22", "#cc9933", "#ffffff", "#ff6b6b", "#6bc5ff", "#b48cff"];
    var size = function () { canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight; };
    size();
    var burst = function () {
      var x = canvas.width * (0.15 + Math.random() * 0.7), y = canvas.height * (0.15 + Math.random() * 0.45);
      var c = colors[Math.floor(Math.random() * colors.length)];
      for (var i = 0; i < 70; i++) {
        var a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 3.5;
        sparks.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 60 + Math.random() * 40, c: c });
      }
    };
    var frame = function (t) {
      if (!S.party) return;
      if (t - last > 550 && Date.now() < until) { burst(); last = t; }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      sparks = sparks.filter(function (s) { return s.life > 0; });
      sparks.forEach(function (s) {
        s.x += s.vx; s.y += s.vy; s.vy += 0.04; s.vx *= 0.985; s.life--;
        ctx.globalAlpha = Math.max(0, s.life / 100);
        ctx.fillStyle = s.c;
        ctx.fillRect(s.x, s.y, 2.5, 2.5);
      });
      ctx.globalAlpha = 1;
      if (Date.now() < until || sparks.length) S.party = requestAnimationFrame(frame);
      else S.party = null;
    };
    S.party = requestAnimationFrame(frame);
  }

  function stopFireworks() {
    if (!S.party) return;
    cancelAnimationFrame(S.party);
    S.party = null;
    var canvas = byId("cd-fireworks");
    if (canvas && canvas.getContext) canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  }

  // ------------------------------------------------------------ the fade

  /**
   * When the song playing is cut short, or 0: a countdown song that loses its
   * ending (cd.cut), or the song before the show, which the room ends at the
   * start (firetable-hostbot, lib/countdown.js).
   */
  function cutAt(song, info) {
    if (!song || !song.started || !song.duration) return 0;
    var end = song.started + song.duration * 1000;
    if (song.cd) return song.cd.cut ? end : 0;
    if (!info || (info.status !== "planned" && info.status !== "live") || song.started >= info.start) return 0;
    return end > info.start - 10000 ? Math.min(end, info.start) : 0;
  }

  /** The room's players at `part` of your volume (not a preview, the radio, or an iPhone, which has only its buttons). */
  function volumeAt(part) {
    if (firetable.preview || firetable.radioOn || ftLazy.ios()) return false;
    firetable.utilities.setPlayersVolume(Math.round(firetable.utilities.getEffectiveVolume(true) * part));
    return true;
  }

  /** That song fades out over its last seconds, rather than stopping dead; the next one is at your volume. */
  function planFade() {
    var FADE = 3500, at = cutAt(S.song, S.info), song = S.song;
    clearTimeout(S.fade);
    if (S.faded) { S.faded = false; volumeAt(1); }
    if (!at || at - ftapi.now() < 1000) return;
    var step = function () {
      var left = at - ftapi.now();
      if (S.song !== song || left < -8000) return planFade(); // the next song, or none came
      if (left > 0 || !S.faded) S.faded = volumeAt(Math.max(0, Math.min(1, left / FADE)));
      S.fade = setTimeout(step, 150);
    };
    S.fade = setTimeout(step, Math.max(0, at - FADE - ftapi.now()));
  }

  // ------------------------------------------------------------ the clock

  function render() {
    if (!S.el) return;
    var now = ftapi.now();
    renderPill(now);
    renderCard(now);
    renderFinale(now);
    renderParty(now);
    var cd = S.song && S.song.cd;
    var showing = !!cd || !S.note.hidden;
    S.el.hidden = !showing;
    // a tenth of a second for number two's count, every second on the day, else twice a minute
    var phase = promoPhase(S.info, now);
    schedule(cd && cd.rank <= 2 ? 100 : cd || phase === "day" || phase === "live" ? 1000 : 30000);
  }

  function schedule(ms) {
    clearTimeout(S.timer);
    S.timer = setTimeout(render, ms);
  }

  /** Start (once): the stage's part, and following the show and the song. */
  function start(info) {
    if (info) S.info = info;
    if (S.started) return render();
    S.started = true;
    css();
    build();
    S.song = firetable.song || null;
    ftapi.events.on("newSong", function (song) { S.song = song; planFade(); render(); });
    ftapi.db().ref("countdown/info").on("value", function (snap) {
      var was = cutAt(S.song, S.info);
      S.info = snap.val();
      if (cutAt(S.song, S.info) !== was || !S.fade) planFade();
      render();
    }, function () {});
    window.addEventListener("hashchange", function () { render(); });
    render();
  }

  /**
   * The home page as the deploy builds it, while there's a countdown around
   * (tools/plain-pages.mjs): it carries the show as it was then, and this file
   * and its stylesheet load with it. The card goes atop Home as Discover makes
   * its page (js/discover.js build), before anything is painted, so nothing
   * moves when the database answers. start() then follows the show itself.
   */
  function early() {
    var meta = document.querySelector('meta[name="countdown-info"]'), grid = byId("mainGrid");
    if (!meta || !grid || typeof MutationObserver === "undefined") return;
    try { S.info = JSON.parse(meta.content); } catch (e) { return; }
    var made = new MutationObserver(function () {
      if (!firetable.started) return;
      made.disconnect();
      css();
      if (!S.started) renderPromo(ftapi.now(), promoPhase(S.info, ftapi.now()));
    });
    made.observe(grid, { childList: true });
  }
  early();

  return { start: start, render: render, moveText: moveText, clockText: clockText, cutAt: cutAt };
})();
