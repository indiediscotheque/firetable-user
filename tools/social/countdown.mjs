// The year-end countdown on social media: The Indie Discotheque 100, the songs
// the room's DJs have loved most, counted down live every New Year's Eve with
// number one at midnight (firetable-hostbot, README "the year-end countdown").
// One kind, "countdown", that knows what's due from countdown/info and the
// songs revealed so far (countdown/years/<year>), each posted once:
//
//   before   announce   when the plan first appears in December: what it is
//            week       a week out
//            eve        the day before, with the start time
//            today      the morning of
//            soon       an hour before (Stories and the quick feeds)
//   during   live       it has started
//            block      every ten songs: the ten just played (quick feeds and a Story)
//            top10      the top 10 starts (Stories and the quick feeds)
//            one        number one, the moment it plays: the song post, everywhere
//   after    full       New Year's Day: the top 10 as a carousel, and the whole list
//            movers     January 2: the biggest climbers and new entries (not the first year)
//
// The bot starts the workflow with kind=countdown at the start, after every
// ten, at the top 10 and at number one (lib/social.js), so those go out within
// minutes; the hourly run catches the rest. Countdown posts skip the daily
// budgets (urgent): it's one night a year. A post that's due late (the plan
// appeared late, a run was missed) stands in for the earlier ones, which are
// marked done, so followers never get a backlog. Rehearsals are never posted.
// Never deployed (tools/).

import { writeFileSync } from "fs";
import { join } from "path";
import { titleFrame } from "./render.mjs";
import { zoned, plural, http } from "./util.mjs";
import { wasPosted, markPosted } from "./state.mjs";

const HOUR = 3600000, DAY = 86400000;
const BEFORE = ["announce", "week", "eve", "today", "soon"];
const TAGS = ["NewYearsEve", "Countdown", "IndieDance", "Synthpop", "NuDisco"];

/**
 * A countdown post's id: the show, the moment, and the number of songs it
 * announced. A post that went out with the wrong number (a short plan the bot
 * has since taken back) doesn't stand for the right one, which goes out too.
 */
export const postId = (info, what) => "countdown:" + info.key + ":" + what + ":" + info.size;

/** "4:55 PM CST" where the show's midnight is */
function clock(ms, tz) {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz, timeZoneName: "short" });
}

/** The songs revealed so far, number one first. */
function revealed(list) {
  return Object.keys(list || {}).filter((k) => /^\d+$/.test(k)).map((k) => list[k]).filter((r) => r && r.a && r.t).sort((a, b) => a.rank - b.rank);
}

/** How a song moved since last year, in a few characters. */
export function moved(r, first) {
  if (first || r.move == null) return "";
  if (r.move === "new") return "New";
  if (r.move === "re") return "Back";
  return r.move > 0 ? "▲" + r.move : r.move < 0 ? "▼" + (-r.move) : "=";
}

/** Which "before" post is due now, or null. */
export function beforeDue(info, now) {
  const left = info.start - now;
  if (left <= 0) return null;
  const z = zoned(now, info.tz), show = zoned(info.start, info.tz);
  if (left <= 75 * 60000) return "soon";
  if (z.date === show.date && z.h >= 9) return "today";
  if (left <= 36 * HOUR && z.h >= 10) return "eve";
  if (left <= 8 * DAY && left > 2 * DAY && z.h >= 10) return "week";
  if (z.m === 12 && z.h >= 10 && left > 2 * DAY) return "announce";
  return null;
}

/** Which "during" or "after" post is due now, or null (one at a time; the bot starts a run at each). */
export function afterDue(info, rows, now, posted) {
  const has = (rank) => rows.some((r) => r.rank === rank);
  if (has(1)) {
    if (!posted("one")) return { what: "one" };
    const z = zoned(now, info.tz), mid = zoned(info.midnight, info.tz);
    const days = Math.round((Date.UTC(z.y, z.m - 1, z.d) - Date.UTC(mid.y, mid.m - 1, mid.d)) / DAY);
    if (days >= 0 && (days > 0 || z.h >= 11) && !posted("full")) return { what: "full" };
    if (!info.first && (days > 1 || (days === 1 && z.h >= 11)) && !posted("movers")) return { what: "movers" };
    return null;
  }
  if (info.status !== "live") return null;
  if (!posted("live")) return { what: "live" };
  if (has(10) && !posted("top10")) return { what: "top10" };
  // the latest complete ten (its last song, the best of the ten, has played): 91-100, 81-90, ...
  const top = rows.length ? rows[0].rank : info.size + 1;
  const b = Math.ceil((top - 1) / 10) * 10 + 1;
  if (b > 10 && b + 9 <= info.size && has(b) && !posted("block" + b)) return { what: "block", from: b, to: b + 9 };
  return null;
}

/** A picture post (feed 4:5 and Story 9:16) about the show itself. */
async function showPost(ctx, h, info, what, o) {
  const base = "countdown-" + info.key + "-" + what;
  const look = { kicker: o.kicker, title: o.title, sub: o.sub, big: o.big, bigLabel: o.bigLabel, covers: o.covers || [], site: ctx.host };
  writeFileSync(join(ctx.out, base + "-feed.jpg"), await titleFrame(look, "feed"));
  writeFileSync(join(ctx.out, base + "-story.jpg"), await titleFrame(look, "story"));
  const post = h.newPost(ctx, "countdown", postId(info, what), {
    emoji: o.emoji, title: o.title, hook: o.hook, facts: o.facts, prompt: o.prompt || "", cta: o.cta || `Listen live on ${ctx.room}`,
    link: ctx.site + "countdown/", tags: TAGS, topic: "NewYearsEve", searchTitle: o.searchTitle || o.title,
    media: { image: base + "-feed.jpg", story: base + "-story.jpg", video: null }, targets: o.targets || "event"
  });
  post.urgent = true;
  return post;
}

/** The posts before the show. */
function before(ctx, h, info, what) {
  const at = clock(info.start, info.tz), since = info.since ? " since " + info.since : "";
  const T = {
    announce: { kicker: "New Year's Eve", emoji: "🎆", title: info.name, big: String(info.size), bigLabel: "songs, one night",
      sub: `The songs our DJs have loved most${since}, counted down live. Number one at midnight.`,
      hook: `This New Year's Eve: ${info.name}, the ${info.size} songs our DJs have loved most${since}, counted down live to number one at midnight`,
      facts: ["Every DJ who ever played a song in the room is one vote for it.", "Live in the room and on the radio."], prompt: "What do you think makes number one? Tell us below." },
    week: { kicker: "One week to go", emoji: "⏳", title: info.name, big: "7", bigLabel: "days to go",
      sub: `New Year's Eve, from ${at}. Number one at midnight.`, hook: `One week until ${info.name}: the ${info.size} songs our DJs have loved most${since}, counted down live`,
      facts: [`New Year's Eve from ${at}, with number one at midnight.`], prompt: "Guess number one below." },
    eve: { kicker: "Tomorrow", emoji: "🎆", title: info.name, sub: `Starts ${at} · number one at midnight`,
      hook: `Tomorrow: ${info.name}, counted down live from ${at}, with number one at the stroke of midnight`, facts: ["Every DJ who ever played a song here is one vote for it."] },
    today: { kicker: "Tonight", emoji: "🎆", title: info.name, sub: `Starts ${at} · number one at midnight`,
      hook: `Tonight: ${info.name}. ${info.size} songs, counted down live from ${at}, with number one at midnight`, facts: ["Live in the room and on the radio."] },
    soon: { kicker: "Starting soon", emoji: "🔴", title: info.name + " starts in an hour", sub: `${at} · number one at midnight`, targets: "live",
      hook: `${info.name} starts in an hour, live in the room and on the radio`, facts: [] }
  }[what];
  return showPost(ctx, h, info, what, T);
}

/** The ten just played, as a list (quick feeds and a Story). */
async function block(ctx, h, info, rows, due) {
  const ten = rows.filter((r) => r.rank >= due.from && r.rank <= due.to);
  const m = await h.listMedia({ ...ctx, video: false }, "countdown-" + info.key + "-" + due.from, {
    rows: ten, ranked: false, kicker: info.name, title: `Numbers ${due.to} to ${due.from}`, listTitle: `#${due.to} to #${due.from}`,
    note: (r) => "#" + r.rank + (moved(r, info.first) ? " · " + moved(r, info.first) : ""), meta: (r) => ["#" + r.rank, r.why || ""]
  });
  const post = h.newPost(ctx, "countdown", postId(info, "block" + due.from), {
    emoji: "🎆", title: `${info.name}: numbers ${due.to} to ${due.from}`, hook: `${info.name}, live: numbers ${due.to} to ${due.from} just played`,
    facts: [ten.map((r) => `${r.rank}. ${r.a} - ${r.t}`).join("\n"), "Number one at midnight."], link: ctx.site + "countdown/", tags: TAGS, topic: "NewYearsEve",
    cta: `Listen live on ${ctx.room}`, media: m.media, mentions: m.mentions, targets: "rising"
  });
  post.urgent = true;
  return post;
}

/** Number one: the song post, everywhere. */
async function one(ctx, h, info, rows) {
  const t = rows[0];
  const post = await h.songPost(ctx, "countdown", postId(info, "one"), { ...t, a: t.a, t: t.t }, {
    emoji: "🏆", kicker: `Number one · ${info.name}`, tags: TAGS, prompts: "list",
    meta: () => [info.name, String(info.year), t.why || ""],
    facts: () => [t.why ? t.why + "." : "", "Every DJ who ever played a song here was one vote.", `See the whole list: ${ctx.site}countdown/`],
    hookData: { info }, searchTitle: () => `Number one in ${info.name} ${info.year}: ${t.a} - ${t.t}`, fallback: "countdown/"
  });
  post.urgent = true;
  return post;
}

/** New Year's Day: the top 10 as a carousel. */
async function full(ctx, h, info, rows) {
  const ten = rows.slice(0, 10);
  const m = await h.listMedia(ctx, "countdown-" + info.key + "-full", {
    rows: ten, kicker: `${info.name} · ${info.year}`, hook: "title", title: `The top 10 of ${info.name}`, listTitle: `Top 10 · ${info.year}`,
    big: String(info.size), bigLabel: "songs, counted down live", sub: "The songs our DJs have loved most, ranked by every DJ who played them",
    note: (r) => moved(r, info.first), meta: (r) => [r.why || ""], closing: "See the whole list"
  });
  const post = h.newPost(ctx, "countdown", postId(info, "full"), {
    emoji: "🏆", title: `${info.name} ${info.year}: the top 10`, hook: `${info.name} for ${info.year}: the songs our DJs have loved most, ranked by every DJ who ever played them`,
    facts: [`Number one: ${ten[0].a}, "${ten[0].t}".`, ten.slice(0, 5).map((r) => `${r.rank}. ${r.a} - ${r.t}`).join("\n")], prompt: "Which one would you have put at number one?",
    link: ctx.site + "countdown/?year=" + info.key, tags: ["BestOf" + info.year, ...TAGS], topic: "BestOf" + info.year,
    sound: { title: ten[0].t, artist: ten[0].a, note: "the number one" }, mentions: m.mentions, media: m.media, targets: "list"
  });
  post.urgent = true;
  return post;
}

/** January 2: who climbed most, and what's new. */
async function movers(ctx, h, info, rows) {
  const up = rows.filter((r) => typeof r.move === "number" && r.move > 0).sort((a, b) => b.move - a.move).slice(0, 3);
  const fresh = rows.filter((r) => r.move === "new").slice(0, 2);
  const pick = [...up, ...fresh].slice(0, 5);
  if (pick.length < 2) return null;
  const m = await h.listMedia({ ...ctx, video: false }, "countdown-" + info.key + "-movers", {
    rows: pick, ranked: false, kicker: info.name, title: "This year's movers", listTitle: "Movers", note: (r) => "#" + r.rank + " · " + moved(r, false), meta: (r) => ["#" + r.rank, moved(r, false)]
  });
  const post = h.newPost(ctx, "countdown", postId(info, "movers"), {
    emoji: "📈", title: `${info.name}: this year's movers`, hook: `The biggest climbers and new entries in ${info.name} for ${info.year}`,
    facts: [pick.map((r) => `#${r.rank} ${r.a} - ${r.t} (${moved(r, false)})`).join("\n")], link: ctx.site + "countdown/?year=" + info.key,
    tags: TAGS, topic: "NewYearsEve", mentions: m.mentions, media: m.media, targets: "rising"
  });
  post.urgent = true;
  return post;
}

/**
 * Does the list's page answer yet? A post is never sent with a link that
 * doesn't: the site's deploy can finish minutes after this workflow runs (the
 * first announcement went out before countdown/ was on the site, and Facebook
 * kept the dead link). Not yet: nothing is posted, and the next run tries again.
 */
async function pageLive(ctx) {
  if (ctx.dry || ctx.pageCheck === false) return true;
  try {
    const res = await http(ctx.site + "countdown/", { method: "HEAD", raw: true, tries: 2 });
    return !!res.ok;
  } catch (e) {
    return false;
  }
}

/**
 * The countdown's post due now, or null.
 * @param {Object} h - content.mjs's newPost, listMedia and songPost
 */
export async function countdownPost(ctx, h) {
  const info = await ctx.data.read("countdown/info");
  if (!info || !info.key || info.rehearsal || info.status === "stopped") return null;
  // only a full list is ever announced (the bot says so: info.full)
  if (info.full !== true) { console.log("countdown: the bot's list isn't full yet (" + info.size + " songs): nothing posted"); return null; }
  if (!(await pageLive(ctx))) { console.log("countdown: " + ctx.site + "countdown/ doesn't answer yet: nothing posted, tried again next run"); return null; }
  const id = (what) => postId(info, what);
  const posted = (what) => wasPosted(ctx.state, id(what));
  if (info.status === "planned") {
    const what = beforeDue(info, ctx.now);
    if (!what || posted(what)) return null;
    // a later post stands in for any earlier one that never went out
    for (const w of BEFORE.slice(0, BEFORE.indexOf(what))) if (!posted(w)) markPosted(ctx.state, id(w), { skipped: true });
    console.log(`countdown: ${what} (${info.name}, ${plural(Math.round((info.start - ctx.now) / HOUR), "hour", "hours")} to go)`);
    return before(ctx, h, info, what);
  }
  const rows = revealed(await ctx.data.read("countdown/years/" + info.key));
  for (const w of BEFORE) if (!posted(w)) markPosted(ctx.state, id(w), { skipped: true });
  const due = afterDue(info, rows, ctx.now, posted);
  if (!due) return null;
  // the tens before this one are done with
  if (due.what === "block") for (let b = due.from + 10; b <= info.size; b += 10) if (!posted("block" + b)) markPosted(ctx.state, id("block" + b), { skipped: true });
  console.log(`countdown: ${due.what}${due.from ? " " + due.to + "-" + due.from : ""}`);
  if (due.what === "live") {
    return showPost(ctx, h, info, "live", { kicker: "Live now", emoji: "🔴", title: info.name + " is on", sub: "Number one at midnight", targets: "event",
      hook: `${info.name} is live now in the room and on the radio: ${info.size} songs, counted down to number one at midnight`, facts: ["Every DJ who ever played a song here is one vote for it."] });
  }
  if (due.what === "top10") {
    return showPost(ctx, h, info, "top10", { kicker: info.name, emoji: "⭐", title: "The top 10 starts now", big: "10", bigLabel: "to go", sub: "Number one at midnight", targets: "live",
      hook: `The top 10 of ${info.name} starts now. Number one at midnight`, facts: [] });
  }
  if (due.what === "block") return block(ctx, h, info, rows, due);
  if (due.what === "one") return one(ctx, h, info, rows);
  if (due.what === "full") return full(ctx, h, info, rows);
  if (due.what === "movers") return movers(ctx, h, info, rows).then((p) => p || (markPosted(ctx.state, id("movers"), { skipped: true }), null));
  return null;
}
