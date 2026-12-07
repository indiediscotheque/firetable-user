// What the posts taught us. Every post is written one of a few ways (its hook
// opens on the keywords, on one of the room's own numbers, or on "for fans
// of"; its closing line asks for a save, a send or an answer). metrics.mjs
// reads back how each post did, and this picks the next post's way from that:
// mostly what has done best, and now and then the others, so a style that had
// one bad day gets another go.
//
// A post's score is where it stands among the same platform's other posts
// (0 = the weakest, 1 = the best), averaged over the platforms it went to. So
// a like on Bluesky and a like on Instagram are never added together, and a
// platform that tells us how many people saw a post (reach) is judged on what
// those people did, not on how many there were.
//
// What counts, most first: sends and reposts, saves, comments, likes. That is
// the order the feeds themselves give: Instagram names watch time, likes per
// reach and sends per reach as what it ranks on, and sends as what reaches
// people who don't follow you (README "social posting").
// Never deployed (tools/).

import { createHash } from "crypto";

export const WEIGHTS = { shares: 4, saves: 3, comments: 2, likes: 1 };
// a reach under this is too few people to make a rate of
const MIN_REACH = 30;
// how long a result counts, and how many posts a platform needs before its posts are ranked
const WINDOW = 120 * 86400000, MIN_POSTS = 4;
// how readily a style with few posts gets another try (UCB1's constant, for scores of 0 to 1)
const EXPLORE = 0.5;

const hash = (s) => parseInt(createHash("sha1").update(String(s)).digest("hex").slice(0, 10), 16);

/** One of a list, the same one every time for the same seed. */
export const pick = (list, seed) => list[hash(seed) % list.length];

/** What people did with a post, weighted; `rate` is that for each person who saw it, when the platform says how many did. */
export function points(m) {
  const raw = Object.entries(WEIGHTS).reduce((sum, [k, w]) => sum + w * (Number(m && m[k]) || 0), 0);
  const reach = Number(m && (m.reach || m.views)) || 0;
  return { raw, rate: reach >= MIN_REACH ? raw / reach : null };
}

/** Where each value stands among the others: 0 for the lowest, 1 for the highest, ties sharing a place. */
function standing(values) {
  return values.map((v) => {
    const below = values.filter((x) => x < v).length, same = values.filter((x) => x === v).length;
    return values.length > 1 ? (below + (same - 1) / 2) / (values.length - 1) : 0.5;
  });
}

/**
 * Every measured post's score, 0 to 1: its standing on each platform (among
 * that platform's posts judged the same way, by rate or by count), averaged.
 * @param {Record<string, {at: number, m?: Record<string, object>}>} results
 * @returns {Map<string, number>}
 */
export function scores(results, now = Date.now()) {
  const groups = new Map();
  for (const [id, r] of Object.entries(results || {})) {
    if (now - (r.at || 0) > WINDOW) continue;
    for (const [platform, m] of Object.entries(r.m || {})) {
      const p = points(m);
      const key = platform + (p.rate == null ? ":count" : ":rate");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ id, value: p.rate == null ? p.raw : p.rate });
    }
  }
  const parts = new Map();
  for (const rows of groups.values()) {
    if (rows.length < MIN_POSTS) continue;
    standing(rows.map((r) => r.value)).forEach((s, i) => {
      if (!parts.has(rows[i].id)) parts.set(rows[i].id, []);
      parts.get(rows[i].id).push(s);
    });
  }
  return new Map([...parts].map(([id, list]) => [id, list.reduce((a, b) => a + b, 0) / list.length]));
}

/**
 * How each way of writing has done: the posts that used it and their mean score.
 * @param {string} group  what was chosen, e.g. "hook:fresh" or "prompt:song"
 * @returns {Record<string, {n: number, mean: number}>}
 */
export function arms(results, group, now = Date.now()) {
  const sc = scores(results, now);
  const out = {};
  for (const [id, r] of Object.entries(results || {})) {
    const way = r.v && r.v[group];
    if (!way || !sc.has(id)) continue;
    const a = out[way] = out[way] || { n: 0, mean: 0 };
    a.mean = (a.mean * a.n + sc.get(id)) / (a.n + 1);
    a.n++;
  }
  return out;
}

/**
 * Which way to write this post. Ways never measured come first (the same one
 * for the same seed), then the one with the best score, with a bonus for the
 * ones tried least (UCB1), so nothing is written off on a post or two.
 * @param {{results?: object}} state
 * @param {string} group
 * @param {string[]} options  the ways open to this post
 * @param {string} seed       the post's id
 */
export function choose(state, group, options, seed, now = Date.now()) {
  if (options.length < 2) return options[0];
  const known = arms(state && state.results, group, now);
  const untried = options.filter((o) => !known[o]);
  if (untried.length) return pick(untried, group + seed);
  const total = options.reduce((n, o) => n + known[o].n, 0);
  const value = (o) => known[o].mean + EXPLORE * Math.sqrt(Math.log(total + 1) / known[o].n);
  const best = Math.max(...options.map(value));
  return pick(options.filter((o) => value(o) >= best - 1e-9), group + seed);
}

/** Keep a finished post's ways and where it went, for metrics.mjs to measure. */
export function remember(state, post, now = Date.now()) {
  const ids = {}, urls = {}, pollIds = {};
  for (const [name, st] of Object.entries(post.platforms || {})) {
    if (st.status !== "done" || !st.id || st.draft) continue;
    ids[name] = String(st.id);
    if (st.url) urls[name] = st.url;
    // a poll that is a message of its own (Telegram's)
    if (st.pollId) pollIds[name] = String(st.pollId);
  }
  if (!Object.keys(ids).length) return;
  state.results = state.results || {};
  state.results[post.id] = { at: post.at || now, kind: post.kind, title: post.title, v: post.variant || {}, ids, urls, m: {}, ...(post.poll ? { poll: post.poll, pollIds } : {}) };
}
