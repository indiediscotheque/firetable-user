// How each post did, read back from the platforms that say: Instagram and
// Threads (their insights), Facebook, Bluesky and Mastodon (their counts).
// Telegram, Discord, Pinterest and the drafts tell us nothing, so they're
// left out. learn.mjs turns these numbers into which way of writing the next
// post gets.
//
// A post is read a day after it went out (most of what a post gets comes in
// its first day) and once more after a week, which is the number kept.
//
// Needs, beyond what posting needs:
//   Instagram  the instagram_manage_insights permission (Facebook Login) or
//              instagram_business_manage_insights (Instagram Login)
//   Threads    threads_manage_insights
// tools/social/auth.mjs asks for them; a token made before it did has to be
// made again. Until then that platform is skipped, and says so once a run.
//
// Once a week the numbers go to the private post-kit channel (studio.mjs's
// STUDIO_DISCORD_WEBHOOK or STUDIO_TELEGRAM_CHAT_ID) and to the workflow
// run's summary: the week's posts, best first, and which ways of writing are
// ahead. Never deployed (tools/).

import { http, num, isoWeek, zoned, dayRange } from "./util.mjs";
import { scores, arms, points } from "./learn.mjs";

const DAY = 86400000;
const FIRST = DAY, LAST = 7 * DAY, KEEP = 150 * DAY;

const ver = (env) => env.GRAPH_API_VERSION || "v23.0";
const n = (x) => Number(x) || 0;
/** Insights as Meta gives them ({data: [{name, values: [{value}]}]}) as one object. */
const byName = (j) => Object.fromEntries(((j && j.data) || []).map((d) => [d.name, n(d.values && d.values[0] && d.values[0].value) || n(d.total_value && d.total_value.value)]));

// what each kind of Instagram post can be asked for: a Reel, a feed post, then the few every kind has
const IG_METRICS = ["reach,views,likes,comments,shares,saved,ig_reels_avg_watch_time", "reach,views,likes,comments,shares,saved,follows", "reach,likes,comments,shares,saved"];

export const READERS = {
  async instagram(id, { env, state }) {
    const host = env.INSTAGRAM_GRAPH_HOST || "graph.instagram.com";
    const token = (state.tokens.instagram && state.tokens.instagram.token) || env.INSTAGRAM_TOKEN;
    let last;
    for (const metric of IG_METRICS) {
      try {
        const m = byName(await http(`https://${host}/${ver(env)}/${id}/insights?metric=${metric}&access_token=${encodeURIComponent(token)}`, { tries: 2 }));
        return { reach: m.reach, views: m.views, likes: m.likes, comments: m.comments, shares: m.shares, saves: m.saved, follows: m.follows, watch: m.ig_reels_avg_watch_time };
      } catch (err) {
        last = err;
        // a metric this kind of post doesn't have: ask for fewer. Anything else (no permission, gone) is the answer
        if (err.status !== 400 || /permission|scope|OAuth/i.test(err.message)) break;
      }
    }
    throw last;
  },
  async threads(id, { env, state }) {
    const token = (state.tokens.threads && state.tokens.threads.token) || env.THREADS_TOKEN;
    const m = byName(await http(`https://graph.threads.net/v1.0/${id}/insights?metric=views,likes,replies,reposts,quotes,shares&access_token=${encodeURIComponent(token)}`, { tries: 2 }));
    return { views: m.views, likes: m.likes, comments: m.replies, shares: n(m.reposts) + n(m.quotes) + n(m.shares) };
  },
  async facebook(id, { env }) {
    const j = await http(`https://graph.facebook.com/${ver(env)}/${id}?fields=shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)&access_token=${encodeURIComponent(env.FACEBOOK_PAGE_TOKEN)}`, { tries: 2 });
    return { likes: j.reactions && j.reactions.summary && j.reactions.summary.total_count, comments: j.comments && j.comments.summary && j.comments.summary.total_count, shares: j.shares && j.shares.count };
  },
  async bluesky(id) {
    const j = await http("https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=" + encodeURIComponent(id), { tries: 2 });
    const p = (j.posts || [])[0];
    if (!p) throw new Error("Bluesky no longer has the post");
    return { likes: p.likeCount, comments: p.replyCount, shares: n(p.repostCount) + n(p.quoteCount), saves: p.bookmarkCount };
  },
  async mastodon(id, { env }) {
    const s = await http(env.MASTODON_URL.replace(/\/$/, "") + "/api/v1/statuses/" + encodeURIComponent(id), { headers: { Authorization: "Bearer " + env.MASTODON_TOKEN }, tries: 2 });
    return { likes: s.favourites_count, comments: s.replies_count, shares: s.reblogs_count };
  }
};

// the keys a reader needs, so a platform whose keys were taken away is passed over quietly
const NEEDS = { instagram: ["INSTAGRAM_TOKEN"], threads: ["THREADS_TOKEN"], facebook: ["FACEBOOK_PAGE_TOKEN"], bluesky: [], mastodon: ["MASTODON_URL", "MASTODON_TOKEN"] };
const FIX = {
  instagram: "its token may lack instagram_manage_insights: make it again with tools/social/auth.mjs",
  threads: "its token may lack threads_manage_insights: make it again with tools/social/auth.mjs threads"
};
const clean = (m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v != null && !isNaN(Number(v))).map(([k, v]) => [k, Number(v)]));

/** Which posts are due a reading now: a day old and never read, or a week old and not read since. */
export function due(results, now = Date.now()) {
  return Object.entries(results || {}).filter(([, r]) => {
    const age = now - (r.at || 0);
    return !r.final && (age >= LAST || (age >= FIRST && !r.read));
  }).map(([id]) => id);
}

/**
 * Read back the posts that are due and keep their numbers in the state.
 * A platform that refuses is skipped for the rest of the run.
 * @returns {Promise<number>} how many posts were read
 */
export async function measure(state, { env = process.env, now = Date.now(), log = console.log, limit = 12, readers = READERS } = {}) {
  state.results = state.results || {};
  for (const [id, r] of Object.entries(state.results)) if (now - (r.at || 0) > KEEP) delete state.results[id];
  const off = new Set();
  let read = 0;
  for (const id of due(state.results, now).slice(0, limit)) {
    const r = state.results[id];
    r.m = r.m || {};
    for (const [name, pid] of Object.entries(r.ids || {})) {
      const reader = readers[name];
      if (!reader || off.has(name) || !(NEEDS[name] || []).every((k) => env[k])) continue;
      try {
        r.m[name] = { ...clean(await reader(pid, { env, state })), at: now };
      } catch (err) {
        // gone (deleted by hand) is that post's own; anything else stops this platform for the run
        if (err.status === 404 || /no longer has/.test(err.message)) continue;
        off.add(name);
        log(`::warning::${name}: couldn't read how posts did${FIX[name] && [400, 403].includes(err.status) ? " (" + FIX[name] + ")" : ""}: ${String(err.message).slice(0, 200)}`);
      }
    }
    r.read = now;
    if (now - r.at >= LAST) r.final = true;
    read++;
  }
  if (read) log(`Read how ${read} post(s) did.`);
  return read;
}

// ---------------------------------------------------------------- the weekly report

const NAMES = { reach: "reached", views: "views", shares: "sends and reposts", saves: "saves", comments: "comments", likes: "likes" };
const WAYS = {
  keyword: "opens on the genre and the artist", stat: "opens on one of the room's numbers", like: "opens on \"for fans of\"", one: "opens on the number one", "new": "opens on the new entries",
  question: "asks which one", save: "asks for a save", send: "asks for a send", ask: "asks a question"
};
const line = (m) => Object.keys(NAMES).filter((k) => m[k]).map((k) => `${num(m[k])} ${NAMES[k]}`).join(", ");

/** The ways of writing, best first, for the groups with something to compare. */
function waysAhead(results, now) {
  const groups = new Set(Object.values(results).flatMap((r) => Object.keys(r.v || {})));
  const out = [];
  for (const g of [...groups].sort()) {
    const a = Object.entries(arms(results, g, now)).sort((x, y) => y[1].mean - x[1].mean);
    if (a.length < 2) continue;
    out.push(`${g.replace(":", " (")})` + ": " + a.map(([way, s]) => `${WAYS[way] || way} ${Math.round(s.mean * 100)} over ${s.n}`).join(" · "));
  }
  return out;
}

/**
 * The week in words: its posts, best first, with what each got, and which
 * ways of writing are ahead. Null when nothing has been read yet.
 */
export function report(state, { now = Date.now(), tz = "America/Chicago" } = {}) {
  const results = state.results || {};
  const sc = scores(results, now);
  const week = Object.entries(results).filter(([, r]) => now - r.at < 8 * DAY && Object.keys(r.m || {}).length)
    .sort((a, b) => (sc.get(b[0]) ?? -1) - (sc.get(a[0]) ?? -1) || points(Object.values(b[1].m)[0]).raw - points(Object.values(a[1].m)[0]).raw);
  if (!week.length) return null;
  const rows = week.slice(0, 8).map(([id, r], i) => `${i + 1}. ${r.title}${sc.has(id) ? ` (${Math.round(sc.get(id) * 100)})` : ""}\n` +
    Object.entries(r.m).filter(([, m]) => line(m)).map(([p, m]) => `   ${p}: ${line(m)}${r.urls && r.urls[p] ? " " + r.urls[p] : ""}`).join("\n"));
  const ways = waysAhead(results, now);
  return [`📈 The week on social, ${dayRange(now - 7 * DAY, now - DAY, tz)}: ${week.length} post(s) read back, best first. A score is where a post stands among the others on the same platform, 0 to 100.`,
    rows.join("\n"), ways.length ? "What's working (the next posts lean this way):\n" + ways.map((w) => "· " + w).join("\n") : ""].filter(Boolean).join("\n\n");
}

/** Monday morning, once a week: the report to the private channel and the run's summary. */
export async function weekly(state, { env = process.env, now = Date.now(), log = console.log, send = http } = {}) {
  const tz = env.TZ || "America/Chicago", z = zoned(now, tz), week = isoWeek(z.date);
  state.last = state.last || {};
  if (z.wd !== 1 || z.h < 10 || state.last.report === week) return null;
  const text = report(state, { now, tz });
  if (!text) return null;
  state.last.report = week;
  log(text);
  for (const [to, go] of [
    [env.STUDIO_DISCORD_WEBHOOK, (u) => send(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: text.slice(0, 1990), flags: 4 }) })],
    [env.STUDIO_TELEGRAM_CHAT_ID && env.TELEGRAM_BOT_TOKEN, () => send(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.STUDIO_TELEGRAM_CHAT_ID, text: text.slice(0, 4000), disable_web_page_preview: true }) })]
  ]) {
    if (to) await go(to).catch((err) => log("::warning::couldn't send the weekly report: " + String(err.message).slice(0, 200)));
  }
  return text;
}
