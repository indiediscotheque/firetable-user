// Tests for the social posting's own logic: no network, no platform keys.
//   node --test tools/social/social.test.mjs
// CI: .github/workflows/lint.yml. Never deployed (tools/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { isoWeek, plain, genreTags, clip, graphemes, dayRange, zoned, artists, artistSlug, HttpError, redact, http, netError } from "./util.mjs";
import { caption, linkFor, blueskyFacets, youtubeTitle, hashtags } from "./captions.mjs";
import { roomGenre, tagsFor, GENRES } from "./keywords.mjs";
import { kit } from "./platforms/studio.mjs";
import { songOf, newPost, KINDS, AUTO } from "./content.mjs";
import { rookiePost, ribbon, ROOKIE_DAYS } from "./rookie.mjs";
import { plainCover } from "./render.mjs";
import { targetsFor, configured, withinBudget, budgets, onFailure, release } from "./run.mjs";
import { emptyState, saveState, loadState, markPosted, wasPosted, count, today } from "./state.mjs";
import { oneLine, usable } from "./render.mjs";
import { vivid } from "./ground.mjs";
import { points, scores, arms, choose, remember } from "./learn.mjs";
import { HOOKS, PROMPTS, hookFor, promptFor } from "./hooks.mjs";
import { due, measure, report, weekly } from "./metrics.mjs";
import { contenders, answers, verdict, votes, pollFact } from "./versus.mjs";

const post = (o = {}) => ({
  id: "fresh:1_abc", kind: "fresh", emoji: "🆕", title: "Röyksopp & Robyn - Do It Again", targets: "song",
  hook: "New synthpop from Röyksopp & Robyn: \"Do It Again\", a song with a long enough name to matter when the limits are tight",
  facts: ["Out Nov 20 on a record whose name is also on the long side of things.", "Sounds like Robyn, The Knife, Annie."],
  prompt: "Save it for your next playlist.", cta: "Listen live, 24/7, on Indie Discotheque", link: "https://www.indiediscotheque.com/music/artists/royksopp/",
  tags: ["NewMusic", "Synthpop", "NewRelease", "Electropop", "SynthMusic", "IndieDiscotheque"], topic: "Synthpop",
  searchTitle: "Röyksopp & Robyn - Do It Again (New Synthpop 2026)", sound: { title: "Do It Again", artist: "Röyksopp & Robyn" },
  mentions: { instagram: ["royksopp"], bluesky: ["royksopp.bsky.social"] },
  media: { video: "a.mp4", image: "a.jpg", story: "a-story.jpg" }, platforms: {}, ...o
});

test("weeks, words and dates", () => {
  assert.equal(isoWeek("2026-11-23"), "2026-W48");
  assert.equal(isoWeek("2027-01-01"), "2026-W53");
  assert.equal(isoWeek("2021-01-04"), "2021-W01");
  assert.equal(plain("Starting From Zero (feat. Michael McDonald)"), "starting from zero");
  assert.equal(plain("Café Del Mar (Radio Edit)"), "cafe del mar");
  assert.deepEqual(genreTags("Post-Punk & Darkwave"), ["postpunk", "darkwave"]);
  assert.deepEqual(artists("Breakbot & Irfane"), ["Breakbot", "Irfane"]);
  assert.equal(artistSlug("Röyksopp"), "royksopp");
  assert.equal(clip("hello wonderful world", 12), "hello…");
  assert.equal(graphemes("🇺🇸👍🏽a"), 3);
  const from = Date.UTC(2026, 10, 16, 6), to = from + 6 * 86400000;
  assert.equal(dayRange(from, to, "America/Chicago"), "Nov 16–22");
  assert.equal(dayRange(Date.UTC(2026, 10, 30, 12), Date.UTC(2026, 11, 6, 12), "UTC"), "Nov 30–Dec 6");
  const z = zoned(Date.UTC(2026, 10, 23, 3), "America/Chicago");
  assert.deepEqual([z.date, z.h, z.wd], ["2026-11-22", 21, 7]);
});

test("each platform's words fit its limits and lead with the keywords", () => {
  const p = post();
  for (const name of ["instagram", "tiktok", "facebook", "threads", "bluesky", "mastodon", "pinterest", "telegram"]) {
    assert.ok(caption(p, name).startsWith("🆕 New synthpop from Röyksopp"), name + " leads with the hook");
  }
  assert.ok(graphemes(caption(p, "bluesky")) <= 300);
  assert.ok(graphemes(caption(p, "threads")) <= 500);
  assert.ok(graphemes(caption(p, "mastodon")) <= 500);
  const pin = caption(p, "pinterest");
  assert.ok(pin.length <= 500 && !pin.includes("#"), "Pinterest: keywords, no hashtags");
  const ig = caption(p, "instagram");
  assert.match(ig, /link in bio/);
  assert.ok(!ig.includes("https://"), "Instagram links aren't clickable: none in the caption");
  assert.equal((ig.match(/#\w+/g) || []).length, 5);
  assert.match(ig, /#NewMusic #Synthpop/);
  assert.match(ig, /@royksopp/);
  assert.match(ig, /Save it for your next playlist/);
  assert.deepEqual(hashtags(p, "threads"), ["#Synthpop"]);
  assert.match(caption(p, "youtube"), /#Shorts #NewMusic #Synthpop$/);
  assert.ok(youtubeTitle(post({ searchTitle: "x".repeat(200) })).length <= 100);
  assert.equal(youtubeTitle(p), "Röyksopp & Robyn - Do It Again (New Synthpop 2026)");
  // a hook too long for Bluesky on its own is cut, not dropped
  const long = caption(post({ hook: "word ".repeat(120), facts: [] }), "bluesky");
  assert.ok(graphemes(long) <= 300 && long.endsWith("…"));
  // no DJ is ever named
  for (const name of ["instagram", "threads", "bluesky"]) assert.ok(!/found by|played by|brought it/i.test(caption(p, name)));
});

test("genre keywords", () => {
  assert.equal(roomGenre(null, [], ["Nu-Disco"]), "Nu-Disco");
  assert.equal(roomGenre("Soundtrack", "Dance"), "EDM");
  assert.equal(roomGenre("nu-disco"), "Nu-Disco");
  assert.equal(roomGenre("Soundtrack"), null);
  assert.deepEqual(tagsFor(["NewMusic", "NewRelease"], ["French House"]).slice(0, 5), ["NewMusic", "FrenchHouse", "NewRelease", "FrenchTouch", "HouseMusic"]);
  assert.deepEqual(tagsFor(["MusicChart", "Top10"], ["House", "Psych"]).slice(0, 4), ["MusicChart", "HouseMusic", "Psychedelic", "Top10"]);
  assert.ok(Object.values(GENRES).every((g) => g.tags.every((t) => /^[A-Z0-9][A-Za-z0-9]*$/.test(t))), "tags are CamelCase");
});

test("links say which platform sent the visit", () => {
  const u = new URL(linkFor(post(), "instagram_story"));
  assert.equal(u.searchParams.get("utm_source"), "instagram");
  assert.equal(u.searchParams.get("utm_medium"), "story");
  assert.equal(u.searchParams.get("utm_campaign"), "fresh");
});

test("the post kit: the sound to pick and each caption, minus what already went out", () => {
  const k = kit(post());
  assert.equal(k.sound, "\"Do It Again\" by Röyksopp & Robyn");
  assert.deepEqual(k.steps.map((s) => s.where), ["Instagram Reel", "Instagram Story", "TikTok", "YouTube Short", "Facebook Reel"]);
  assert.match(k.steps[3].text, /^Röyksopp & Robyn - Do It Again \(New Synthpop 2026\)/);
  // the Reel went out with licensed music through the API: not in the kit
  const k2 = kit(post({ platforms: { instagram: { status: "done" }, tiktok: { status: "done" } } }));
  assert.ok(!k2.steps.some((s) => s.where === "Instagram Reel"));
  assert.match(k2.steps.find((s) => s.where === "TikTok").how, /inbox/);
  assert.deepEqual(kit(post({ media: { image: "a.jpg" } })).steps, []);
});

test("people can hear the song: its own video, linked where links play", () => {
  const p = post({ listen: "https://www.youtube.com/watch?v=abc" });
  for (const name of ["threads", "mastodon", "telegram", "discord"]) assert.match(caption(p, name), /▶ Hear it: https:\/\/www\.youtube\.com\/watch\?v=abc/, name);
  assert.ok(!caption(p, "instagram").includes("youtube.com"), "not where links don't work");
  assert.ok(!caption(post(), "threads").includes("Hear it"), "nothing when there's no video");
});

test("a song gets one post of its own, whichever upload or kind it comes up in", () => {
  const a = songOf({ a: "Justice", t: "Starting From Zero (feat. Michael McDonald)" });
  assert.equal(a, songOf({ artist: "Justice & Michael McDonald", title: "Starting from Zero (Official Video)" }));
  assert.equal(a, songOf({ a: "JUSTICE", t: "Starting From Zero" }));
  assert.notEqual(a, songOf({ a: "Justice", t: "Starting From Zero (Breakbot Remix)" }), "a remix is a song of its own");
  assert.notEqual(a, songOf({ a: "Justice", t: "Generator" }));
  assert.notEqual(a, songOf({ a: "Breakbot", t: "Starting From Zero" }));
});

test("Bluesky rich text counts bytes, not characters", async () => {
  const text = "🆕 Röyksopp @royksopp.bsky.social https://example.com/a?b=1 #NewMusic";
  const f = await blueskyFacets(text, async () => "did:plc:abc");
  const bytes = Buffer.from(text);
  const slice = (x) => bytes.subarray(x.index.byteStart, x.index.byteEnd).toString();
  assert.deepEqual(f.map(slice), ["https://example.com/a?b=1", "@royksopp.bsky.social", "#NewMusic"]);
  assert.equal(f[1].features[0].did, "did:plc:abc");
  assert.equal(f[2].features[0].tag, "NewMusic");
});

test("a post goes only where its keys are set, and fits the platform", () => {
  const env = { BLUESKY_HANDLE: "a", BLUESKY_APP_PASSWORD: "b", TIKTOK_CLIENT_KEY: "c", TIKTOK_CLIENT_SECRET: "d", TIKTOK_REFRESH_TOKEN: "e", INSTAGRAM_TOKEN: "f",
    FACEBOOK_PAGE_ID: "1", FACEBOOK_PAGE_TOKEN: "2", DISCORD_WEBHOOK_URL: "g", STUDIO_DISCORD_WEBHOOK: "h" };
  assert.deepEqual(configured(env).map((p) => p.name).sort(), ["bluesky", "discord", "facebook", "facebook_story", "instagram", "instagram_story", "studio", "tiktok"]);
  // a song: a Reel, a TikTok draft, Bluesky, Discord and the kit
  assert.deepEqual(targetsFor(post(), env), ["instagram", "facebook", "tiktok", "bluesky", "discord", "studio"]);
  // a list: carousels, the countdown through TikTok and the kit (the kit last: it reads what the others did)
  assert.deepEqual(targetsFor(post({ kind: "chart", targets: "list" }), env), ["instagram", "facebook", "tiktok", "bluesky", "discord", "studio"]);
  // no video (no ffmpeg): no TikTok, no kit
  assert.deepEqual(targetsFor(post({ kind: "chart", targets: "list", media: { image: "a.jpg" } }), env), ["instagram", "facebook", "bluesky", "discord"]);
  // "right now": Stories and the quick feeds only
  assert.deepEqual(targetsFor(post({ kind: "busy", targets: "live" }), env), ["instagram_story", "facebook_story", "bluesky", "discord"]);
  assert.deepEqual(targetsFor(post({ kind: "chart", targets: "list" }), { ...env, SOCIAL_PLATFORMS: "instagram" }), ["instagram"]);
  assert.deepEqual(targetsFor(post(), { ...env, SOCIAL_SKIP: "fresh:tiktok" }), ["instagram", "facebook", "bluesky", "discord", "studio"]);
});

test("budgets keep each platform to a steady few", () => {
  const H = 3600000, now = Date.UTC(2026, 10, 23, 18);
  const st = (...hoursAgo) => ({ sent: hoursAgo.map((h) => ({ p: "instagram", at: now - h * H })) });
  assert.ok(withinBudget(st(), "instagram", now, {}));
  assert.ok(!withinBudget(st(5), "instagram", now, {}), "one a day");
  assert.ok(!withinBudget(st(19), "instagram", now, {}), "20 hours apart");
  assert.ok(withinBudget(st(23.8), "instagram", now, {}), "yesterday's, a few minutes later in the day, doesn't block today's");
  assert.ok(!withinBudget(st(21, 45, 69, 93, 117), "instagram", now, {}), "five a week");
  assert.ok(withinBudget({ sent: [{ p: "threads", at: now - 5 * H }] }, "threads", now, {}), "Threads: two a day, 4 hours apart");
  assert.ok(!withinBudget({ sent: [{ p: "threads", at: now - 2 * H }] }, "threads", now, {}));
  assert.deepEqual(budgets({ SOCIAL_BUDGET: "threads=3/15/2,pinterest=0" }).threads, [3, 15, 2]);
  assert.ok(!withinBudget({ sent: [] }, "pinterest", now, { SOCIAL_BUDGET: "pinterest=0" }), "0 turns one off");
  // Bluesky and Discord get every post, however many went out today
  const many = (p) => ({ sent: Array.from({ length: 30 }, (_, i) => ({ p, at: now - i * 60000 })) });
  for (const p of ["bluesky", "discord"]) assert.ok(withinBudget(many(p), p, now, {}), p);
  assert.ok(!withinBudget(many("bluesky"), "bluesky", now, { SOCIAL_BUDGET: "bluesky=2" }), "SOCIAL_BUDGET can still set one");
});

test("a refused account fails at once and gives the budget back", () => {
  const now = Date.UTC(2026, 10, 25, 14), post = { at: now };
  const credits = new HttpError("https://graph.threads.net/v1.0/me/threads", 402, '{"detail":"credits depleted"}');
  const st = { status: "pending", tries: 1 };
  assert.match(onFailure(st, credits), /out of API credits/);
  assert.equal(st.status, "failed", "no point trying again until there are credits");
  const busy = { status: "pending", tries: 1 };
  assert.equal(onFailure(busy, new HttpError("https://graph.threads.net/v1.0/me/threads", 503, "")), null);
  assert.equal(busy.status, "pending", "a server stumbling is tried again");
  busy.tries = 3;
  onFailure(busy, new Error("network"));
  assert.equal(busy.status, "failed", "after three tries");
  const state = { sent: [{ p: "threads", at: now }, { p: "bluesky", at: now }, { p: "threads", at: now - 86400000 }] };
  release(state, "threads", post);
  assert.deepEqual(state.sent, [{ p: "bluesky", at: now }, { p: "threads", at: now - 86400000 }]);
  assert.ok(withinBudget(state, "threads", now + 5 * 3600000, {}), "the next post can go to Threads");
});

test("secrets in an address stay out of the logs", () => {
  const hook = new HttpError(redact("https://discord.com/api/webhooks/1574539783766302883/9pkQ-abc_DEF?wait=true"), 404, "Unknown Webhook");
  assert.ok(!hook.message.includes("9pkQ") && hook.message.includes("/webhooks/1574539783766302883/…"), hook.message);
  assert.equal(redact("https://api.telegram.org/bot123456:AA-bc_d/sendPhoto"), "https://api.telegram.org/bot…/sendPhoto");
  assert.equal(redact("https://graph.facebook.com/v21.0/me?access_token=abc&x=1"), "https://graph.facebook.com/v21.0/me?access_token=…&x=1");
});

test("the state forgets what's too old and keeps the rest", () => {
  const dir = mkdtempSync(join(tmpdir(), "social-"));
  const file = join(dir, "state.json");
  const s = emptyState();
  const now = Date.UTC(2026, 10, 23);
  markPosted(s, "old", {}, now - 500 * 86400000);
  markPosted(s, "new", {}, now);
  count(s, "2026-11-23", "fresh");
  count(s, "2026-11-23", "fresh");
  count(s, "2026-10-01", "fresh");
  s.queue.push({ at: now - 5 * 86400000 }, { at: now });
  s.sent.push({ p: "threads", at: now - 9 * 86400000 }, { p: "threads", at: now });
  saveState(file, s, now);
  const back = loadState(file);
  assert.deepEqual(Object.keys(back.posted), ["new"]);
  assert.equal(today(back, "2026-11-23", "fresh"), 2);
  assert.equal(today(back, "2026-10-01", "fresh"), 0);
  assert.equal(back.queue.length, 1);
  assert.equal(back.sent.length, 1);
  assert.ok(!existsSync(file + ".tmp"));
});

test("drawing helpers", () => {
  assert.equal(oneLine("short", 40, 800), "short");
  const cut = oneLine("Together feat. Nikki Nair, Jessy Lanza, Prentiss and many more", 40, 500, 700);
  assert.ok(cut.endsWith("…") && cut.length <= Math.floor(500 / 24));
  assert.equal(usable("#7f7f7f"), "#cc9933"); // grey: the room's gold
  assert.equal(usable("nonsense"), "#cc9933");
  assert.match(usable("#0a2a10"), /^#[0-9a-f]{6}$/);
  // a cover's colour is its liveliest hue, not its average: a little neon pink on black is pink, not grey
  const px = (n, rgb) => Array.from({ length: n }, () => rgb).flat();
  const pink = vivid(Buffer.from([...px(900, [8, 8, 10]), ...px(100, [255, 40, 160])]));
  assert.match(pink, /^#f[0-9a-f]2[0-9a-f]a[0-9a-f]$/);
  assert.notEqual(usable(pink), "#cc9933");
  assert.equal(vivid(Buffer.from(px(1000, [120, 120, 124]))), null); // a grey cover has none: the room's gold
  assert.equal(usable(vivid(Buffer.from(px(1000, [120, 120, 124])))), "#cc9933");
});

// ---------------------------------------------------------------- learning from results, hooks, the poll

const DAY = 86400000, NOW = Date.UTC(2026, 11, 7, 18);
/** Measured posts on Bluesky: each `[way, likes]`, a day apart. */
const measured = (rows, group = "hook:fresh") => Object.fromEntries(rows.map(([way, likes], i) => ["p" + i, { at: NOW - (i + 2) * DAY, kind: "fresh", title: "Post " + i, v: { [group]: way }, ids: { bluesky: "at://x/" + i }, m: { bluesky: { likes, at: NOW } } }]));

test("a post's score is where it stands among the platform's others, by what people did for each who saw it", () => {
  assert.deepEqual(points({ likes: 10, comments: 2, shares: 3, saves: 1 }), { raw: 10 + 4 + 12 + 3, rate: null });
  assert.equal(points({ likes: 10, reach: 200 }).rate, 0.05);
  assert.equal(points({ likes: 3, reach: 5 }).rate, null, "too few people to make a rate of");
  const sc = scores(measured([["keyword", 1], ["stat", 9], ["keyword", 3], ["stat", 6]]), NOW);
  assert.deepEqual(["p0", "p1", "p2", "p3"].map((id) => sc.get(id)), [0, 1, 1 / 3, 2 / 3]);
  assert.equal(scores(measured([["keyword", 1], ["stat", 9]]), NOW).size, 0, "too few posts to rank");
  // a big account's likes don't beat a small one's sends: reach is taken out
  const r = { a: { at: NOW, m: { instagram: { reach: 5000, likes: 50 } } }, b: { at: NOW, m: { instagram: { reach: 400, shares: 6 } } },
    c: { at: NOW, m: { instagram: { reach: 900, likes: 2 } } }, d: { at: NOW, m: { instagram: { reach: 700, likes: 5 } } } };
  assert.equal(scores(r, NOW).get("b"), 1);
  assert.equal(scores({ old: { at: NOW - 200 * DAY, m: { bluesky: { likes: 99 } } }, ...measured([["a", 1], ["a", 2], ["a", 3], ["a", 4]]) }, NOW).has("old"), false);
});

test("the next post is written the way that has done best, and nothing is written off on a post or two", () => {
  const none = { results: {} };
  const first = choose(none, "hook:fresh", ["keyword", "stat", "like"], "fresh:1", NOW);
  assert.equal(first, choose(none, "hook:fresh", ["keyword", "stat", "like"], "fresh:1", NOW), "the same post always gets the same way");
  assert.equal(choose(none, "hook:fresh", ["keyword"], "x", NOW), "keyword");
  const results = measured([["keyword", 1], ["stat", 9], ["keyword", 2], ["stat", 8], ["keyword", 3], ["stat", 7]]);
  const known = arms(results, "hook:fresh", NOW);
  assert.deepEqual([known.keyword.n, known.stat.n, known.keyword.mean.toFixed(2), known.stat.mean.toFixed(2)], [3, 3, "0.20", "0.80"]);
  assert.equal(choose({ results }, "hook:fresh", ["keyword", "stat"], "fresh:9", NOW), "stat", "the way that's ahead");
  assert.equal(choose({ results }, "hook:fresh", ["keyword", "stat", "like"], "fresh:9", NOW), "like", "a way never tried comes first");
  assert.equal(choose({ results }, "hook:fresh", ["keyword"], "fresh:9", NOW), "keyword", "only the ways that are true for this song are on offer");
  // one good post doesn't beat a way that's steadily nearly as good: the way tried least gets its bonus
  const thin = measured([["stat", 9], ["keyword", 8], ["keyword", 8], ["keyword", 8], ["keyword", 8], ["keyword", 8], ["keyword", 1], ["keyword", 1]]);
  assert.equal(choose({ results: thin }, "hook:fresh", ["keyword", "stat"], "z", NOW), "stat");
});

test("a hook is only written a way that's true for the song, and always names it", () => {
  const ctx = { state: { results: {} }, now: NOW };
  const song = { a: "Justice", t: "Neverender", cid: "abc", rel: "2026-12-04", plays: 0 };
  assert.deepEqual(Object.entries(HOOKS.fresh({ t: song, g: "French house", like: [], now: NOW })).filter(([, v]) => v).map(([k]) => k), ["keyword"], "nobody has played it yet: no plays to open on");
  const played = HOOKS.fresh({ t: { ...song, plays: 6 }, g: "French house", like: ["Breakbot", "Daft Punk", "SebastiAn"], now: NOW });
  assert.equal(played.stat, "6 plays in its first 3 days here: Justice, \"Neverender\" (new French house)");
  assert.equal(played.like, "For fans of Breakbot and Daft Punk: Justice, \"Neverender\" (new French house)");
  for (const text of Object.values(played)) assert.ok(text.includes("Justice") && text.includes("Neverender"), text);
  assert.equal(HOOKS.fresh({ t: { ...song, plays: 6, rel: "2026-10-01" }, g: "", like: [], now: NOW }).stat, null, "an old release's plays aren't its first days");
  assert.equal(HOOKS.onthisday({ t: { ...song, plays: 4 }, g: "", room: "the room", ago: 1 }).stat, null);
  assert.match(HOOKS.onthisday({ t: { ...song, plays: 142 }, g: "electro", room: "Indie Discotheque", ago: 14 }).stat, /^142 plays and still going: Justice's "Neverender" first played in Indie Discotheque 14 years ago today \(electro\)$/);
  const rows = [{ a: "A", t: "One", mv: "new" }, { a: "B", t: "Two", mv: 2 }, { a: "C", t: "Three", mv: "new" }, { a: "D", t: "Four", mv: "new" }];
  const chart = HOOKS.chart({ rows, top: rows[0], words: "house", room: "the room" });
  assert.equal(chart["new"], "3 new songs in this week's top 4 house songs, by plays in the room");
  assert.equal(HOOKS.chart({ rows: rows.slice(0, 2), top: rows[0], words: "house", room: "the room" })["new"], null);
  // the way it was written is kept, so its results count for that way
  const h = hookFor(ctx, "fresh", { t: { ...song, plays: 6 }, g: "house", like: [], now: NOW }, "fresh:1_abc");
  assert.ok(["keyword", "stat"].includes(h.way) && h.text.includes("Neverender"));
  const p = promptFor(ctx, "song", "fresh:1_abc");
  assert.ok(PROMPTS.song[p.way].includes(p.text));
  assert.ok(Object.values(PROMPTS).every((g) => ["save", "send", "ask"].every((k) => g[k].length)), "every kind of post can ask for a save, a send or an answer");
});

test("a finished post is remembered with where it went, and read back a day and a week later", async () => {
  const state = emptyState();
  const p = post({ at: NOW - 30 * 3600000, variant: { "hook:fresh": "stat", "prompt:song": "send" }, platforms: {
    bluesky: { status: "done", id: "at://did/app.bsky.feed.post/1", url: "https://bsky.app/x" }, instagram: { status: "done", id: 123 },
    tiktok: { status: "done", id: "draft1", draft: true }, threads: { status: "failed" }, telegram: { status: "done", id: 7, pollId: 8 } } });
  remember(state, p, NOW);
  const r = state.results["fresh:1_abc"];
  assert.deepEqual(r.ids, { bluesky: "at://did/app.bsky.feed.post/1", instagram: "123", telegram: "7" }, "not the draft, not the one that failed");
  assert.deepEqual(r.v, { "hook:fresh": "stat", "prompt:song": "send" });
  remember(state, post({ id: "none", platforms: { studio: { status: "done", id: null } } }), NOW);
  assert.equal(state.results.none, undefined, "nothing to read back: nothing kept");
  assert.deepEqual(due(state.results, NOW), ["fresh:1_abc"]);
  assert.deepEqual(due(state.results, NOW - 10 * 3600000), [], "not before it's a day old");
  const log = [];
  const readers = { bluesky: async () => ({ likes: 4, comments: 1, shares: 2, saves: undefined }), instagram: async () => { throw new HttpError("https://graph.facebook.com/v23.0/123/insights", 403, "(#10) permission"); } };
  const env = { INSTAGRAM_TOKEN: "t" };
  assert.equal(await measure(state, { env, now: NOW, log: (m) => log.push(m), readers }), 1);
  assert.deepEqual(r.m, { bluesky: { likes: 4, comments: 1, shares: 2, at: NOW } });
  assert.ok(log.some((m) => /instagram: couldn't read.*instagram_manage_insights/.test(m)), "a token without the permission says how to fix it");
  assert.deepEqual(due(state.results, NOW + DAY), [], "read once: not again until it's a week old");
  assert.deepEqual(due(state.results, NOW + 7 * DAY), ["fresh:1_abc"]);
  await measure(state, { env, now: NOW + 7 * DAY, log: () => {}, readers });
  assert.equal(r.final, true);
  assert.deepEqual(due(state.results, NOW + 30 * DAY), []);
  await measure(state, { env, now: NOW + 200 * DAY, log: () => {}, readers });
  assert.deepEqual(state.results, {}, "old results are dropped");
});

test("the week's numbers go to the private channel once, on Monday", async () => {
  const monday = Date.UTC(2026, 11, 7, 17); // 11:00 in Chicago
  const state = { ...emptyState(), results: measured([["keyword", 1], ["stat", 9], ["keyword", 3], ["stat", 6]]) };
  for (const [i, r] of Object.values(state.results).entries()) { r.at = monday - (i + 1) * DAY; r.urls = { bluesky: "https://bsky.app/p/" + i }; }
  const text = report(state, { now: monday, tz: "America/Chicago" });
  assert.match(text, /^📈 The week on social, Nov 30–Dec 6: 4 post\(s\)/);
  assert.match(text, /1\. Post 1 \(100\)\n {3}bluesky: 9 likes https:\/\/bsky\.app\/p\/1/);
  assert.match(text, /hook \(fresh\): opens on one of the room's numbers 83 over 2 · opens on the genre and the artist 17 over 2/);
  assert.equal(report(emptyState(), { now: monday }), null, "nothing read back yet: nothing to say");
  const sent = [];
  const send = async (url, o) => { sent.push([url, JSON.parse(o.body)]); return {}; };
  const env = { TZ: "America/Chicago", STUDIO_DISCORD_WEBHOOK: "https://discord.com/api/webhooks/1/x" };
  assert.equal(await weekly(state, { env, now: monday - DAY, log: () => {}, send }), null, "not on a Sunday");
  assert.ok(await weekly(state, { env, now: monday, log: () => {}, send }));
  assert.equal(sent.length, 1);
  assert.ok(sent[0][1].content.startsWith("📈 The week on social"));
  assert.equal(await weekly(state, { env, now: monday + 3600000, log: () => {}, send }), null, "once a week");
});

test("the poll: the two songs at the top, answers that fit, and Monday's verdict", async () => {
  const rows = [{ a: "Slow Magic", t: "Lost", cid: "a1", plays: 3 }, { a: "Slow Magic & Friend", t: "Another", cid: "a2", plays: 3 },
    { a: "The Knocks", t: "Slow Song feat. Dragonette and a great many more words", cid: "b1", plays: 3, g: "Indie Rock" }, { a: "One Play", t: "Wonder", cid: "c1", plays: 1 }];
  assert.deepEqual(contenders(rows).map((r) => r.cid), ["a1", "b1"], "two artists, not one artist twice");
  assert.equal(contenders(rows.slice(0, 2)), null);
  assert.equal(contenders([rows[0], rows[3]]), null, "a song played once isn't in the running");
  const poll = { week: "2026-W49", hours: 90, songs: [rows[0], rows[2]].map((r) => ({ cid: r.cid, a: r.a, t: r.t })), vote: "Vote for the one you'd play.", reply: "A or B? Tell us below." };
  assert.deepEqual(answers(poll, 25), ["Slow Magic: Lost", "The Knocks: Slow Song…"]);
  assert.ok(answers(poll, 25).every((o) => graphemes(o) <= 25), "Instagram's and Threads' limit");
  const same = answers({ songs: [{ a: "An Artist With A Long Name", t: "One" }, { a: "An Artist With A Long Name", t: "Two" }] }, 25);
  assert.notEqual(same[0], same[1]);
  assert.ok(same.every((o) => graphemes(o) <= 25));
  // the words end on "vote" where the poll is real, and ask for a reply where it isn't
  const p = post({ id: "versus:2026-W49", kind: "versus", targets: "poll", prompt: "", poll, listen: null });
  for (const name of ["threads", "mastodon", "telegram", "discord"]) assert.match(caption(p, name), /Vote for the one you'd play\./, name);
  for (const name of ["instagram", "facebook", "bluesky"]) assert.match(caption(p, name), /A or B\? Tell us below\./, name);
  assert.match(caption(p, "instagram", { poll: true }), /Vote for the one you'd play\./, "Instagram with a poll attached");
  assert.ok(graphemes(caption(p, "bluesky")) <= 300 && graphemes(caption(p, "threads")) <= 500);
  const env = { BLUESKY_HANDLE: "a", BLUESKY_APP_PASSWORD: "b", INSTAGRAM_TOKEN: "f", THREADS_TOKEN: "t", DISCORD_WEBHOOK_URL: "g", STUDIO_DISCORD_WEBHOOK: "h" };
  assert.deepEqual(targetsFor(p, env), ["instagram", "threads", "bluesky", "discord"], "no Stories, no kit");
  // Monday: every platform's votes added up, set against where the room's plays put the song
  const final = [{ cid: "b1" }, { cid: "zz" }, { cid: "a1" }];
  assert.equal(verdict(poll, [3, 9], final), "You called it: 75% of 12 votes picked \"Slow Song feat. Dragonette and a great many more words\" for number one.");
  assert.equal(verdict(poll, [9, 3], final), "Thursday's poll picked \"Lost\" (75% of 12 votes). The room's plays put it at number 3.");
  assert.equal(verdict(poll, [9, 3], [{ cid: "zz" }]), "Thursday's poll picked \"Lost\" (75% of 12 votes). The room's plays had other ideas.");
  assert.equal(verdict(poll, [2, 2], final), "", "level: nothing to say");
  assert.equal(verdict(poll, [3, 1], final), "", "too few votes to repeat");
  const readers = { threads: async () => [4, 6], mastodon: async () => { throw new Error("down"); }, telegram: async (id) => (id === "8" ? [1, 2] : [50, 50]) };
  assert.deepEqual(await votes({ ids: { threads: "1", mastodon: "2", telegram: "7", bluesky: "at://x" }, pollIds: { telegram: "8" } }, { env: {}, state: emptyState(), readers }), [5, 8], "Telegram's poll is its own message; a platform that's down goes uncounted");
  const ctx = { state: { results: { "versus:2026-W49": { poll, ids: {} } } }, env: {} };
  assert.equal(await pollFact(ctx, "2026-W49", final), "", "no votes read: the chart says nothing about it");
  assert.equal(await pollFact(ctx, "2026-W48", final), "", "no poll that week");
});

test("a read waits out a web host that drops the connection, and says why when it gives up", async () => {
  const real = globalThis.fetch;
  const down = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" }) });
  let calls = 0;
  try {
    globalThis.fetch = async () => { if (++calls < 3) throw down(); return new Response("window.config = {}", { headers: { "content-type": "text/javascript" } }); };
    assert.equal(await http("https://example.com/config.js", { tries: 3, backoff: 1 }), "window.config = {}");
    assert.equal(calls, 3);
    calls = 0;
    globalThis.fetch = async () => { calls++; throw down(); };
    await assert.rejects(http("https://example.com/config.js", { tries: 4, backoff: 1 }), /config\.js: fetch failed \(ETIMEDOUT\) \(4 tries\)/);
    assert.equal(calls, 4);
    calls = 0;
    await assert.rejects(http("https://example.com/post", { method: "POST", tries: 4, backoff: 1 }), /fetch failed/);
    assert.equal(calls, 1, "a post isn't sent twice");
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(netError(new Error("plain")), "plain");
});

test("rookie: a DJ's rookie card they chose to share, posted once each, from the last 14 days, oldest first", async () => {
  const DAY = 86400000, now = Date.UTC(2026, 11, 8, 18);
  const shared = {
    old: { card: "old", djid: "u0", name: "Gone", title: "Too Late", artist: "Someone", date: now - (ROOKIE_DAYS + 1) * DAY },
    b: { card: "b", djid: "u2", name: "Bea", title: "Digital Love", artist: "Daft Punk", date: now - 2 * DAY, image: "https://example.com/b.jpg" },
    a: { card: "a", djid: "u1", name: "Ana", title: "1901", artist: "Phoenix", date: now - 5 * DAY },
    done: { card: "done", djid: "u3", name: "Cy", title: "Porcelain", artist: "Moby", date: now - DAY },
    noname: { card: "noname", djid: "u4", title: "Kelly", artist: "Air", date: now - DAY }
  };
  const reads = [], prepared = [];
  const state = emptyState();
  markPosted(state, "rookie:done");
  const ctx = { now, state, out: mkdtempSync(join(tmpdir(), "rookie-")), room: "Indie Discotheque", site: "https://www.indiediscotheque.com/", host: "indiediscotheque.com",
    data: { read: async (path, query) => { reads.push(path + "?" + query); return shared; } } };
  const cover = await plainCover(400);
  const deps = { prepare: async (c, t) => { prepared.push(t); return { cover }; }, newPost };
  const first = await rookiePost(ctx, deps);
  assert.equal(first.id, "rookie:a", "the oldest waiting first");
  assert.equal(first.kind, "rookie");
  assert.equal(first.title, "Welcome to the decks, Ana!");
  assert.match(first.hook, /^Welcome to the decks, Ana! Their first song in Indie Discotheque was "1901" by Phoenix/);
  assert.equal(first.targets, "image");
  assert.ok(wasPosted(state, "rookie:a"), "marked posted");
  assert.deepEqual(prepared[0], { a: "Phoenix", t: "1901", image: undefined }, "the song's cover, as every song post gets it");
  assert.match(reads[0], /^rookieShare\?orderBy="date"&startAt=\d+$/, "only the last 14 days are read (rookieShare is indexed on date)");
  assert.equal(Number(reads[0].split("=").pop()), now - ROOKIE_DAYS * DAY);
  const sharp = (await import("sharp")).default;
  for (const [f, w, h] of [[first.media.image, 1080, 1350], [first.media.story, 1080, 1920]]) {
    assert.ok(existsSync(join(ctx.out, f)), f + " drawn");
    const m = await sharp(join(ctx.out, f)).metadata();
    assert.deepEqual([m.width, m.height], [w, h], f);
  }
  for (const name of ["instagram", "threads", "bluesky", "mastodon", "telegram"]) assert.ok(caption(first, name).includes("Welcome to the decks, Ana!"), name);
  assert.ok(graphemes(caption(first, "bluesky")) <= 300);
  const second = await rookiePost(ctx, deps);
  assert.equal(second.id, "rookie:b");
  assert.equal(await rookiePost(ctx, deps), null, "too old, already posted or with no name: nothing more");
  assert.ok(!wasPosted(state, "rookie:old") && !wasPosted(state, "rookie:noname"));
  // with nothing shared
  ctx.data.read = async () => null;
  assert.equal(await rookiePost({ ...ctx, state: emptyState() }, deps), null);
  // a scheduled run tries it, last
  assert.equal(typeof KINDS.rookie, "function");
  assert.equal(AUTO[AUTO.length - 1], "rookie");
  // the card's gold ribbon, as drawn on the picture
  const band = await ribbon(700, 90);
  const px = await sharp(band.input).extract({ left: 60, top: 30, width: 1, height: 1 }).raw().toBuffer();
  assert.ok(px[0] > 120 && px[1] > 90 && px[2] < px[0] - 40, "the ribbon is gold (" + [...px.slice(0, 3)] + ")");
});

// ---------------------------------------------------------------- the year-end countdown
import { beforeDue, afterDue, countdownPost, moved, postId } from "./countdown.mjs";

const CD_MIDNIGHT = Date.UTC(2027, 0, 1, 6); // Chicago
const cdInfo = (o = {}) => ({ key: "2026", year: 2026, name: "The Indie Discotheque 100", size: 100, full: true, since: 2012, tz: "America/Chicago",
  start: CD_MIDNIGHT - 7 * 3600000, midnight: CD_MIDNIGHT, status: "planned", first: false, rehearsal: false, ...o });
const cdRows = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => {
  const rank = from + i;
  return [rank, { rank, a: "Artist " + rank, t: "Song " + rank, type: 1, cid: "v" + rank, why: "Played by " + (200 - rank) + " DJs over 8 years", move: rank % 3 ? 2 : "new", last: rank + 2 }];
}));

test("countdown: what's due before the show, one at a time, at sensible hours", () => {
  const info = cdInfo();
  const at = (iso) => Date.parse(iso);
  assert.equal(beforeDue(info, at("2026-12-01T09:00:00Z")), null, "3 AM in Chicago: not yet");
  assert.equal(beforeDue(info, at("2026-12-01T17:00:00Z")), "announce");
  assert.equal(beforeDue(info, at("2026-12-24T17:00:00Z")), "week");
  assert.equal(beforeDue(info, at("2026-12-30T17:00:00Z")), "eve");
  assert.equal(beforeDue(info, at("2026-12-31T16:00:00Z")), "today", "10 AM on the day");
  assert.equal(beforeDue(info, info.start - 30 * 60000), "soon");
  assert.equal(beforeDue(info, info.start + 1000), null);
});

test("countdown: during the show, the start, each ten as it completes, the top 10 and number one; after, the full list and the movers", () => {
  const info = cdInfo({ status: "live" });
  const rows = (o) => Object.values(o).sort((a, b) => a.rank - b.rank);
  const none = () => false;
  assert.deepEqual(afterDue(info, [], info.start + 60000, none), { what: "live" });
  const done = (...w) => (x) => w.includes(x);
  assert.equal(afterDue(info, rows(cdRows(92, 100)), info.start, done("live")), null, "nine of the first ten: nothing yet");
  assert.deepEqual(afterDue(info, rows(cdRows(90, 100)), info.start, done("live")), { what: "block", from: 91, to: 100 });
  assert.equal(afterDue(info, rows(cdRows(90, 100)), info.start, done("live", "block91")), null);
  assert.deepEqual(afterDue(info, rows(cdRows(10, 100)), info.start, done("live", "block91", "block81")), { what: "top10" });
  assert.deepEqual(afterDue(info, rows(cdRows(10, 100)), info.start, done("live", "top10")), { what: "block", from: 11, to: 20 }, "the latest ten only");
  const over = { ...info, status: "done" };
  assert.deepEqual(afterDue(over, rows(cdRows(1, 100)), CD_MIDNIGHT + 60000, done("live", "top10")), { what: "one" });
  assert.equal(afterDue(over, rows(cdRows(1, 100)), CD_MIDNIGHT + 3600000, done("one")), null, "1 AM: the full list waits for the day");
  assert.deepEqual(afterDue(over, rows(cdRows(1, 100)), Date.parse("2027-01-01T18:00:00Z"), done("one")), { what: "full" });
  assert.deepEqual(afterDue(over, rows(cdRows(1, 100)), Date.parse("2027-01-02T18:00:00Z"), done("one", "full")), { what: "movers" });
  assert.equal(afterDue({ ...over, first: true }, rows(cdRows(1, 100)), Date.parse("2027-01-02T18:00:00Z"), done("one", "full")), null, "no movers the first year");
  assert.equal(moved({ move: 4 }), "▲4");
  assert.equal(moved({ move: "new" }, true), "", "the first year has no movement");
});

test("countdown: the ten just played go out at once, past every budget; a rehearsal never does; a late post stands in for the earlier ones", async () => {
  const out = mkdtempSync(join(tmpdir(), "cd-"));
  const state = emptyState();
  const data = { info: cdInfo({ status: "live" }), years: { 2026: cdRows(88, 100) } };
  const ctx = { state, out, now: data.info.start + 3600000, site: "https://example.com/", room: "Indie Discotheque", host: "example.com", tz: "America/Chicago", pageCheck: false,
    data: { read: async (p) => p === "countdown/info" ? data.info : p === "countdown/years/2026" ? data.years[2026] : null } };
  const listed = [];
  const h = { newPost, songPost: async () => { throw new Error("not number one yet"); },
    listMedia: async (c, base, o) => { listed.push(o); return { media: { image: base + "-1.jpg", slides: [], glance: [], story: base + "-story.jpg", video: null }, mentions: {} }; } };
  markPosted(state, "countdown:2026:live:100");
  const p = await countdownPost(ctx, h);
  assert.equal(p.id, "countdown:2026:block91:100");
  assert.equal(p.urgent, true);
  assert.equal(p.targets, "rising");
  assert.match(p.facts[0], /^91\. Artist 91 - Song 91\n92\./);
  assert.equal(listed[0].rows.length, 10);
  assert.ok(wasPosted(state, "countdown:2026:announce:100"), "the posts before the show are done with once it's on");
  data.info = { ...data.info, rehearsal: true };
  assert.equal(await countdownPost({ ...ctx, state: emptyState() }, h), null, "a rehearsal is never posted");
  // the plan appeared late: the day before stands in for the announcement and the week
  const late = emptyState();
  data.info = cdInfo();
  const eve = await countdownPost({ ...ctx, state: late, now: Date.parse("2026-12-30T17:00:00Z") }, h);
  assert.equal(eve.id, "countdown:2026:eve:100");
  assert.equal(eve.targets, "event");
  assert.ok(existsSync(join(out, eve.media.image)) && existsSync(join(out, eve.media.story)), "a picture for the feeds and one for Stories");
  assert.ok(wasPosted(late, "countdown:2026:announce:100") && wasPosted(late, "countdown:2026:week:100"));
  // an announcement that went out with the wrong number of songs doesn't stand for the right one
  const wrong = emptyState();
  markPosted(wrong, "countdown:2026:announce", { kind: "countdown" });
  markPosted(wrong, "countdown:2026:announce:40", { kind: "countdown" });
  const fixed = await countdownPost({ ...ctx, state: wrong, now: Date.parse("2026-12-10T17:00:00Z") }, h);
  assert.equal(fixed.id, postId(data.info, "announce"));
  assert.match(fixed.hook, /the 100 songs/, "the corrected announcement says 100");
  // a list the bot doesn't call full is never announced
  data.info = cdInfo({ size: 40, full: false });
  assert.equal(await countdownPost({ ...ctx, state: emptyState(), now: Date.parse("2026-12-10T17:00:00Z") }, h), null, "40 songs: nothing posted");
  // and never with a link that doesn't answer yet
  data.info = cdInfo();
  assert.equal(await countdownPost({ ...ctx, pageCheck: true, site: "http://127.0.0.1:9/", state: emptyState(), now: Date.parse("2026-12-10T17:00:00Z") }, h), null, "the page isn't up: nothing posted");
  assert.deepEqual(targetsFor({ ...eve, media: { ...eve.media } }, { INSTAGRAM_TOKEN: "x", INSTAGRAM_USER_ID: "1", BLUESKY_HANDLE: "a", BLUESKY_APP_PASSWORD: "b" }).sort(), ["bluesky", "instagram", "instagram_story"].sort());
  assert.ok(KINDS.countdown && AUTO.includes("countdown"));
});
