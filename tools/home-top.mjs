// The top of the home page as Discover's Home draws it: the week's new songs,
// the most played one large and the rest as covers (js/discover.js viewHome,
// leadCard, card), and the countdown's card while there is one
// (js/countdown-stage.js renderPromo). tools/plain-pages.mjs puts them in the
// page it builds, so a visitor sees Home with its covers at the first paint
// (js/head.js), not Live's empty stage, then a plain list, then the covers once
// the database has answered. The same boxes with the same words, so nothing
// moves when the live page takes their place; the buttons are drawn but do
// nothing until it does (spans, hidden from screen readers). Never deployed.
const DAY = 86400000;
const CARDS = 12; // enough for two rows on a wide screen (js/discover-shelves.js shows two)
const HOUR = 3600000;

const drawn = (name, more = "row-icon material-symbols-outlined") => `<span class="${more}" aria-hidden="true">${name}</span>`;
const clock = (sec) => Math.floor(sec / 60) + ":" + String(Math.floor(sec % 60)).padStart(2, "0");
// (the day it is where most of the room is: the page counts by the visitor's own)
const isoDay = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

/** This week's releases as Home leads with them: the last 8 days, most played first; none when there are fewer than six. */
export function newestWeek(tracks, now) {
  const from = isoDay(now - 7 * DAY);
  const week = tracks.filter((t) => String(t.rel).slice(0, 10) >= from)
    .sort((x, y) => (y.plays || 0) - (x.plays || 0) || String(y.rel || "").localeCompare(String(x.rel || "")));
  return week.length >= 6 ? week : [];
}

/**
 * New this week.
 * @param {Object[]} week - newestWeek()
 * @param {Object} h - tools/plain-pages.mjs's helpers: esc, art, songUrl, artistLine, plural, day, icon, genreLink, link (to the New page)
 */
export function weekSection(week, h) {
  const { esc, art, songUrl, artistLine, plural } = h;
  const short = (ms) => h.day(ms).replace(/, \d{4}$/, "");
  const title = (t) => (songUrl(t) ? `<a href="${esc(songUrl(t))}" rel="noopener">${esc(t.t)}</a>` : esc(t.t));
  const cover = (t, more) => `<div class="pv-art discart${more}" style="background-image:url(${esc(art(t))})">${drawn("play_arrow", "material-symbols-filled previewicon")}</div>`;
  const card = (t) => `<div class="pvbar">${cover(t, "")}<div class="qtxt"><div class="listwords"><div class="fresh-title"><span class="fresh-track-title">${title(t)}</span>` +
    `<span class="fresh-track-artist">${artistLine(t.a)}</span></div>${drawn("more_vert")}${drawn("playlist_add")}</div><div class="fresh-meta">` +
    (t.plays ? `<span class="histdj"></span><span class="histdate">first ${esc(short(t.first))}</span><span class="histtime">${esc(plural(t.plays, "play", "plays"))}</span>`
      : '<span class="d-tag d-befirst">Be the first</span><span class="histdj">Nobody has played it yet</span>') + "</div></div></div>";
  const t = week[0], dot = '<span aria-hidden="true">·</span>';
  const meta = [t.g ? h.genreLink(t.g) : "", t.dur ? `<span>${clock(t.dur)}</span>` : "", `<span>Out ${esc(short(Date.parse(String(t.rel).slice(0, 10) + "T12:00:00Z")))}</span>`].filter(Boolean).join(dot);
  const found = t.plays ? (t.first ? `<span>first ${esc(short(t.first))}</span>` + dot : "") + `<span>${esc(plural(t.plays, "play", "plays"))}</span>` : '<span class="d-befirst">Be the first</span>';
  return `<section class="d-week"><div class="d-head"><h2>New this week</h2><a href="${esc(h.link)}">See all ${week.length}</a><span class="d-actions d-headacts" aria-hidden="true">` +
    `<span class="butt d-panelmain">${h.icon("play_arrow")}<span>Play all</span></span><span class="butt graybutt">${h.icon("playlist_add")}<span>Save all</span></span></span></div>` +
    `<div class="pvbar d-lead">${cover(t, " d-leadart")}<div class="d-leadtext"><div class="d-leadtop"><p class="d-kicker">${t.plays ? "Most played" : "Just out"}</p>` +
    `<span class="d-leadown">${drawn("more_vert")}${drawn("playlist_add")}</span></div><div class="d-leadmid"><h3 class="d-leadtitle">${title(t)}</h3><p class="d-leadartist">${artistLine(t.a)}</p>` +
    `<p class="d-leadmeta">${meta}</p></div><p class="d-leadfound">${found}</p></div></div>` +
    `<div class="ft-cards d-compact">${week.slice(1, CARDS + 1).map(card).join("")}</div></section>`;
}

/** Which stage of the promo it is, as js/countdown-stage.js promoPhase has it; "" for those this doesn't draw (while it's on). */
function phaseOf(i, now) {
  if (i.status === "done") return "after";
  if (i.status === "live" || now >= i.start) return "";
  return i.start - now <= 36 * HOUR ? "day" : now >= i.midnight - 14 * 24 * HOUR ? "soon" : "early";
}

/**
 * The countdown's card atop Home, in the words js/countdown-stage.js gives it
 * (which draws its own in place of this one, with Hide working).
 * @returns {{html: string, key: string}} key: what a visitor who hid it has kept ("2026:soon"); both "" when there's none to draw
 */
export function promo(i, now, esc) {
  const phase = i && i.start && i.midnight ? phaseOf(i, now) : "";
  if (!phase) return { html: "", key: "" };
  const at = (o) => new Intl.DateTimeFormat("en-US", { timeZone: i.tz || undefined, ...o });
  const part = (o) => at(o).format(new Date(i.start));
  const time = at({ hour: "numeric", minute: "2-digit", timeZoneName: "short" }).formatToParts(new Date(i.start));
  const zone = time.filter((p) => p.type === "timeZoneName").map((p) => p.value).join("");
  const clockAt = time.filter((p) => p.type !== "timeZoneName").map((p) => p.value).join("").trim();
  const after = phase === "after";
  // "Tonight" only on the show's own day there: the "day" stage starts 36 hours out
  const dayOf = (ms) => at({ month: "numeric", day: "numeric" }).format(new Date(ms));
  const w = after ? { k: "New Year's Eve " + i.year, x: `Number one, and all ${i.size}, with why each one is there.`, go: `See the ${i.year} list`, href: "#discover/countdown/" + i.year, m: String(i.year), d: String(i.size), facts: [] }
    : { k: phase === "day" ? (dayOf(now) === dayOf(i.start) ? "Tonight" : "Tomorrow") : "New Year's Eve · " + part({ weekday: "long" }), go: "How the list is made", href: "countdown/", m: part({ month: "short" }), d: part({ day: "numeric" }),
      x: phase === "day" ? "Live in the room and on the radio, counted down to number one at midnight."
        : `The ${i.size} songs this room's DJs have loved most${i.since ? " since " + i.since : ""}, counted down live in the room and on the radio. Every DJ who ever played a song is one vote for it.`,
      facts: [[String(i.size), "songs"], [clockAt, "starts" + (zone ? " · " + zone : "")], ["Midnight", "number one"]] };
  return { key: i.key + ":" + phase, html: '<aside id="cd-promo" class="cd-promo" data-built aria-labelledby="cd-promoTitle">' +
    `<span class="cd-cal cd-promoCal" aria-hidden="true"><span class="cd-calTop">${esc(w.m)}</span><span class="cd-calDay">${esc(w.d)}</span></span>` +
    `<div class="cd-promoBody"><p class="cd-promoKicker">${esc(w.k)}</p><h2 class="cd-promoTitle" id="cd-promoTitle">${esc(i.name)}</h2><p class="cd-promoText">${esc(w.x)}</p>` +
    `<ul class="cd-promoFacts"${w.facts.length ? "" : " hidden"}>${w.facts.map((f) => `<li><span class="cd-factV">${esc(f[0])}</span><span class="cd-factL">${esc(f[1])}</span></li>`).join("")}</ul>` +
    `<p class="cd-promoActions"><a class="butt cd-promoGo" href="${esc(w.href)}">${esc(w.go)}</a><span class="cd-promoHide" aria-hidden="true">Hide</span></p></div>` +
    `<span class="cd-promoMark" aria-hidden="true">${after ? "#1" : esc(String(i.size))}</span></aside>` };
}
