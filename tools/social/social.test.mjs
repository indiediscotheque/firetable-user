// The social posting, where a mistake goes out in public or can't be taken
// back (CLAUDE.md, "Tests"): a song posted once, each platform kept to its
// few a day, a rehearsal never posted, keys kept out of the logs. No network,
// no platform keys.
//   node --test tools/social/social.test.mjs
// CI: .github/workflows/lint.yml. Never deployed (tools/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { HttpError, redact } from "./util.mjs";
import { songOf, newPost, KINDS, AUTO } from "./content.mjs";
import { targetsFor, withinBudget, budgets } from "./run.mjs";
import { emptyState, markPosted, wasPosted } from "./state.mjs";

test("a song gets one post of its own, whichever upload or kind it comes up in", () => {
  const a = songOf({ a: "Justice", t: "Starting From Zero (feat. Michael McDonald)" });
  assert.equal(a, songOf({ artist: "Justice & Michael McDonald", title: "Starting from Zero (Official Video)" }));
  assert.equal(a, songOf({ a: "JUSTICE", t: "Starting From Zero" }));
  assert.notEqual(a, songOf({ a: "Justice", t: "Starting From Zero (Breakbot Remix)" }), "a remix is a song of its own");
  assert.notEqual(a, songOf({ a: "Justice", t: "Generator" }));
  assert.notEqual(a, songOf({ a: "Breakbot", t: "Starting From Zero" }));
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

test("secrets in an address stay out of the logs", () => {
  const hook = new HttpError(redact("https://discord.com/api/webhooks/1574539783766302883/9pkQ-abc_DEF?wait=true"), 404, "Unknown Webhook");
  assert.ok(!hook.message.includes("9pkQ") && hook.message.includes("/webhooks/1574539783766302883/…"), hook.message);
  assert.equal(redact("https://api.telegram.org/bot123456:AA-bc_d/sendPhoto"), "https://api.telegram.org/bot…/sendPhoto");
  assert.equal(redact("https://graph.facebook.com/v21.0/me?access_token=abc&x=1"), "https://graph.facebook.com/v21.0/me?access_token=…&x=1");
});

// ---------------------------------------------------------------- learning from results, hooks, the poll

const DAY = 86400000, NOW = Date.UTC(2026, 11, 7, 18);

// ---------------------------------------------------------------- the year-end countdown
import { countdownPost, postId } from "./countdown.mjs";

const CD_MIDNIGHT = Date.UTC(2027, 0, 1, 6); // Chicago
const cdInfo = (o = {}) => ({ key: "2026", year: 2026, name: "The Indie Discotheque 100", size: 100, full: true, since: 2012, tz: "America/Chicago",
  start: CD_MIDNIGHT - 7 * 3600000, midnight: CD_MIDNIGHT, status: "planned", first: false, rehearsal: false, ...o });
const cdRows = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => {
  const rank = from + i;
  return [rank, { rank, a: "Artist " + rank, t: "Song " + rank, type: 1, cid: "v" + rank, why: "Played by " + (200 - rank) + " DJs over 8 years", move: rank % 3 ? 2 : "new", last: rank + 2 }];
}));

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
