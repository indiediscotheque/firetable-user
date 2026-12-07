// "Which one takes number one?": Thursday's poll, and Monday's answer.
//
// By Thursday the week's chart has two songs at the top and four days still
// to run. This post puts them side by side and asks which will be number one.
// Where a platform has real polls the post carries one (Instagram, Threads,
// Mastodon, Telegram, Discord); elsewhere it asks for an A or a B in the
// replies. Nobody's vote moves the chart: the room's plays decide, as always.
// Monday's chart post then says how the vote went against what the room
// played ("You called it", or "the room's plays put it at number 3"), so the
// week has a question, a wait and an answer.
//
// Why a poll: a vote is the easiest thing a post can ask of someone, and
// answers are what the feeds rank on. Why this one: the two songs, their
// plays and the result are all the room's own. Posts name songs and artists,
// never the room's DJs. Never deployed (tools/).

import { writeFileSync } from "fs";
import { join } from "path";
import { createHash } from "crypto";
import { GOLD, SOFT } from "./ground.mjs";
import { words, headline, rounded, shadow, rankBadge, header, footer, tag } from "./pieces.mjs";
import { frameOf, gridOf, stack, finish } from "./render.mjs";
import { http, artists, clip, plural, num, isoWeek } from "./util.mjs";
import { wasPosted, markPosted } from "./state.mjs";
import { roomGenre, tagsFor } from "./keywords.mjs";

const LETTERS = ["A", "B"];
// the poll stays open until just before Monday's chart
const OPEN_HOURS = 90;
// fewer votes than this say nothing worth repeating
const MIN_VOTES = 5;

/** The two songs at the top of a running chart, by different artists, each played at least twice. */
export function contenders(rows) {
  const a = (rows || []).find((r) => r && r.cid && (r.plays || 0) >= 2);
  if (!a) return null;
  const first = (r) => String(artists(r.a)[0] || r.a).toLowerCase();
  const b = rows.find((r) => r && r.cid && r !== a && (r.plays || 0) >= 2 && first(r) !== first(a));
  return b ? [a, b] : null;
}

/** A song as a poll's answer: its first artist and its name, cut to what the platform allows. */
export const answer = (r, max) => clip(`${artists(r.a)[0] || r.a}: ${r.t}`, max);

/** The poll's answers for a platform (Instagram and Threads allow 25 characters, Mastodon 50, Discord 55, Telegram 100). */
export function answers(poll, max = 25) {
  const out = poll.songs.map((s) => answer(s, max));
  // two songs whose names cut to the same words: say which is which
  return out[0] === out[1] ? out.map((o, i) => clip(`${LETTERS[i]}: ${o}`, max)) : out;
}

// ---------------------------------------------------------------- the picture

/** The two covers side by side, each with its letter, its song and its artist, over the question. */
export async function versusFrame(v, format = "feed") {
  const F = frameOf(format), g = gridOf(format);
  const layers = [];
  const head = await header(v.kicker, g, GOLD);
  layers.push(...head.layers);
  const foot = await footer(v.site, g);
  layers.push(...foot.layers);
  const W = g.right - g.x, gap = 24, tile = Math.floor((W - gap) / 2);
  const y = head.bottom + g.after;
  let under = y + tile;
  for (const [i, s] of v.songs.entries()) {
    const x = g.x + i * (tile + gap);
    const sh = await shadow(tile, 28);
    layers.unshift({ input: sh.input, left: x - sh.pad, top: y - sh.pad });
    layers.push({ input: await rounded(s.cover, tile, 16), left: x, top: y });
    const badge = await rankBadge(LETTERS[i], Math.round(tile * 0.26), GOLD);
    layers.push({ input: badge.input, left: x - Math.round(badge.width * 0.14), top: y - Math.round(badge.height * 0.14) });
    const t = await words(s.title, { size: Math.round(g.meta * 1.3), weight: 700, width: tile, maxHeight: Math.round(g.meta * 1.3 * 2.5), min: 24 });
    const a = await words(s.artist, { size: g.meta, weight: 500, color: SOFT, width: tile, maxHeight: Math.round(g.meta * 1.3), min: 22 });
    // where it stands, as the song frames say theirs: a glass tag
    const note = s.note ? await tag(s.note, { size: Math.round(g.meta * 0.9), glass: true, maxWidth: tile }) : null;
    under = Math.max(under, stack(layers, x, y + tile + Math.round(g.after * 0.7), [t, a, note].filter(Boolean), foot.top - 16, 12));
  }
  // a Story's frame is narrower: the question a little smaller, so it stays on one line
  const q = await headline(v.title, { size: Math.round(g.title * (format === "story" ? 0.7 : 0.82)), width: W, maxHeight: Math.round(g.titleMax * 0.9) });
  const sub = await words(v.sub, { size: Math.round(g.artist * 0.72), weight: 500, color: SOFT, width: W, maxHeight: Math.round(g.artist * 1.9), min: 24 });
  stack(layers, g.x, under + Math.round(g.after * 1.1), [q, sub], foot.top - 16, Math.round(g.artist * 0.3));
  return finish(F, GOLD, layers, v.songs[0].cover, 0.62);
}

// ---------------------------------------------------------------- the post

/**
 * Thursday's post. `deps` is content.mjs's own `prepare` (a song's cover)
 * and `newPost`, handed in so this needn't import the file that imports it.
 */
export async function versusPost(ctx, { prepare, newPost }) {
  const week = isoWeek(ctx.zone.date);
  if (!ctx.force && (ctx.zone.wd !== ctx.at.versus[0] || ctx.zone.h < ctx.at.versus[1] || wasPosted(ctx.state, "versus-week:" + week))) return null;
  markPosted(ctx.state, "versus-week:" + week);
  const wk = Object.keys((await ctx.data.read("discover/chartIds/week")) || {}).sort().pop();
  const c = wk ? await ctx.data.read("discover/charts/week/" + wk) : null;
  const pair = c && !c.final ? contenders(c.rows) : null;
  if (!pair || wasPosted(ctx.state, "versus:" + wk)) return null;
  const [a, b] = pair;
  console.log(`versus: ${a.a} - ${a.t} (${a.plays}) or ${b.a} - ${b.t} (${b.plays})`);
  const songs = [];
  for (const r of pair) songs.push({ cover: (await prepare(ctx, r)).cover, title: r.t, artist: r.a, note: plural(r.plays, "play", "plays") + " so far" });
  const frame = { kicker: "This or that", title: "Which one takes number one?", sub: "The room's plays decide. The chart is out Monday.", songs, site: ctx.host };
  const base = "versus-" + createHash("sha1").update(wk).digest("hex").slice(0, 10);
  writeFileSync(join(ctx.out, base + "-feed.jpg"), await versusFrame(frame, "feed"));
  writeFileSync(join(ctx.out, base + "-story.jpg"), await versusFrame(frame, "story"));
  const lead = a.plays - b.plays;
  return newPost(ctx, "versus", "versus:" + wk, {
    emoji: "🗳️", title: "Which one takes number one this week?",
    hook: `Which one takes number one this week: "${a.t}" by ${a.a}, or "${b.t}" by ${b.a}?`,
    facts: [lead ? `"${a.t}" is ahead by ${plural(lead, "play", "plays")} in ${ctx.room}, with the week still running.` : `They're level on ${plural(a.plays, "play", "plays")} each in ${ctx.room}, with the week still running.`,
      `A: ${a.a} - ${a.t}\nB: ${b.a} - ${b.t}`, "The room's plays decide. The chart is out Monday."],
    poll: { week: wk, hours: OPEN_HOURS, songs: pair.map((r) => ({ cid: r.cid, a: r.a, t: r.t })), vote: "Vote for the one you'd play.", reply: "A or B? Tell us below." },
    cta: "Hear both, live", link: ctx.site + "music/charts/", tags: tagsFor(["MusicChart", "ThisOrThat", "NewMusic"], pair.map((r) => roomGenre(r.g))), topic: "MusicChart",
    media: { image: base + "-feed.jpg", story: base + "-story.jpg", video: null }, targets: "poll"
  });
}

// ---------------------------------------------------------------- the answer

const ver = (env) => env.GRAPH_API_VERSION || "v23.0";
const meta = (j) => {
  const p = (j && j.poll_attachment) || {};
  const total = Number(p.total_votes) || 0;
  return [Math.round(total * (Number(p.option_a_votes_percentage) || 0)), Math.round(total * (Number(p.option_b_votes_percentage) || 0))];
};

// each platform's count of the votes for A and for B, from the post's id there
export const VOTES = {
  async instagram(id, { env, state }) {
    const token = (state.tokens.instagram && state.tokens.instagram.token) || env.INSTAGRAM_TOKEN;
    return meta(await http(`https://${env.INSTAGRAM_GRAPH_HOST || "graph.instagram.com"}/${ver(env)}/${id}/poll_attachment?access_token=${encodeURIComponent(token)}`, { tries: 2 }));
  },
  async threads(id, { env, state }) {
    const token = (state.tokens.threads && state.tokens.threads.token) || env.THREADS_TOKEN;
    const fields = "poll_attachment{option_a_votes_percentage,option_b_votes_percentage,total_votes}";
    return meta(await http(`https://graph.threads.net/v1.0/${id}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(token)}`, { tries: 2 }));
  },
  async mastodon(id, { env }) {
    const s = await http(env.MASTODON_URL.replace(/\/$/, "") + "/api/v1/statuses/" + encodeURIComponent(id), { headers: { Authorization: "Bearer " + env.MASTODON_TOKEN }, tries: 2 });
    return ((s.poll && s.poll.options) || []).slice(0, 2).map((o) => Number(o.votes_count) || 0);
  },
  async discord(id, { env }) {
    const m = await http(env.DISCORD_WEBHOOK_URL.split("?")[0] + "/messages/" + encodeURIComponent(id), { tries: 2 });
    const counts = (m.poll && m.poll.results && m.poll.results.answer_counts) || [];
    return ((m.poll && m.poll.answers) || []).slice(0, 2).map((x) => Number((counts.find((k) => k.id === x.answer_id) || {}).count) || 0);
  },
  // Telegram only tells a bot the count when it closes the poll: left alone on a dry run
  async telegram(id, { env, dry }) {
    if (dry) return [0, 0];
    const r = await http(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/stopPoll`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, message_id: Number(id) }), tries: 1 });
    return ((r.result && r.result.options) || []).slice(0, 2).map((o) => Number(o.voter_count) || 0);
  }
};

/** Every platform's votes for A and B added up. A platform that can't say is left out. */
export async function votes(result, { env = process.env, state, dry = false, readers = VOTES } = {}) {
  const sum = [0, 0];
  for (const [name, id] of Object.entries({ ...result.ids, ...result.pollIds })) {
    if (!readers[name]) continue;
    try {
      const v = await readers[name](id, { env, state, dry });
      sum[0] += v[0] || 0;
      sum[1] += v[1] || 0;
    } catch { /* that platform's votes go uncounted */ }
  }
  return sum;
}

/** How the vote went, set against where the room's plays put the song. Empty when too few voted, or it was level. */
export function verdict(poll, [a, b], rows) {
  const total = a + b;
  if (total < MIN_VOTES || a === b) return "";
  const song = poll.songs[a > b ? 0 : 1];
  const share = `${Math.round((100 * Math.max(a, b)) / total)}% of ${num(total)} votes`;
  const place = (rows || []).findIndex((r) => r && r.cid === song.cid) + 1;
  if (place === 1) return `You called it: ${share} picked "${song.t}" for number one.`;
  return place ? `Thursday's poll picked "${song.t}" (${share}). The room's plays put it at number ${place}.`
    : `Thursday's poll picked "${song.t}" (${share}). The room's plays had other ideas.`;
}

/** For Monday's chart of week `wk`: the line about Thursday's poll, when there was one. */
export async function pollFact(ctx, wk, rows) {
  const result = ((ctx.state && ctx.state.results) || {})["versus:" + wk];
  if (!result || !result.poll) return "";
  return verdict(result.poll, await votes(result, { env: ctx.env || process.env, state: ctx.state, dry: !!ctx.dry }), rows);
}
