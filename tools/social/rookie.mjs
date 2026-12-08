// "Welcome to the decks": a new DJ's rookie card, on the room's social media.
//
// A DJ's first card ever is their rookie card, printed during their first
// song in the room (the hostbot's lib/card-drops.js). This is the one
// opted-in exception to "posts never name the room's DJs": the hostbot copies
// a rookie card to rookieShare/<cardId> only for a DJ who turned on "Post my
// name, my song and my rookie card on Indie Discotheque's social media"
// (Settings, users/<uid>/shareRookie, off unless they turn it on) and whose
// name isn't hidden on public pages (publicName); it takes the entry away
// again if they turn it off before it's posted. So everything here is
// public, and theirs to share.
//
// Each entry from the last 14 days is posted once (oldest first, one a run:
// the run is hourly, and the budgets in run.mjs space them out), and marked
// posted. The picture is the song's cover with the card's gold "ROOKIE CARD"
// ribbon across it, and "Welcome to the decks, <name>!".
// Never deployed (tools/).

import sharp from "sharp";
import { writeFileSync } from "fs";
import { join } from "path";
import { createHash } from "crypto";
import { GOLD, SOFT } from "./ground.mjs";
import { words, headline, rounded, shadow, tag, header, footer } from "./pieces.mjs";
import { frameOf, gridOf, stack, finish } from "./render.mjs";
import { wasPosted, markPosted } from "./state.mjs";
import { tagsFor } from "./keywords.mjs";

const DAY = 86400000;
// how long an entry waits to be posted: after that it's old news
export const ROOKIE_DAYS = 14;
// the card's own gold (js/card-specials.js), and its ink and edge
const FOIL = ["#8a6a1f", "#f7e08a", "#c9a227", "#fff4c2", "#a8801c"];
const INK = "#1a1408", EDGE = "#5c4510";

// ---------------------------------------------------------------- the picture

/** The card's gold ribbon with notched ends, `w` by `h`, saying ★ ROOKIE CARD ★. */
export async function ribbon(w, h) {
  const n = Math.round(h * 0.42);
  const stops = FOIL.map((c, i) => `<stop offset="${(i / (FOIL.length - 1)).toFixed(2)}" stop-color="${c}"/>`).join("");
  const svg = `<svg width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient></defs>
    <polygon points="2,2 ${w - 2},2 ${w - n},${h / 2} ${w - 2},${h - 2} 2,${h - 2} ${n},${h / 2}" fill="url(#g)" stroke="${EDGE}" stroke-width="3"/></svg>`;
  const label = await words("★  ROOKIE CARD  ★", { size: Math.round(h * 0.46), weight: 900, color: INK, width: w - 2 * n, align: "center", spacing: 0.04, min: 16 });
  const input = await sharp(Buffer.from(svg)).composite([{ input: label.input, left: Math.round((w - label.width) / 2), top: Math.round((h - label.height) / 2) }]).png().toBuffer();
  return { input, width: w, height: h };
}

/** A thin gold edge round a cover `size` square, as the rookie card's frame. */
function goldEdge(size, radius) {
  const stops = FOIL.map((c, i) => `<stop offset="${(i / (FOIL.length - 1)).toFixed(2)}" stop-color="${c}"/>`).join("");
  return Buffer.from(`<svg width="${size}" height="${size}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient></defs>
    <rect x="5" y="5" width="${size - 10}" height="${size - 10}" rx="${radius}" fill="none" stroke="url(#g)" stroke-width="10"/></svg>`);
}

/**
 * The rookie's frame: the head, the song's cover in a gold edge with the
 * ribbon across it, "Welcome to the decks, <name>!", the song, the foot.
 * @param {{cover: Buffer, name: string, title: string, artist: string, site: string}} r
 * @param {"feed"|"story"} format
 */
export async function rookieFrame(r, format = "feed") {
  const F = frameOf(format), g = gridOf(format);
  const layers = [];
  const head = await header("Rookie card", g, GOLD);
  layers.push(...head.layers);
  const foot = await footer(r.site, g);
  layers.push(...foot.layers);
  const C = g.cover, y = head.bottom + g.after, W = g.right - g.x;
  const sh = await shadow(C);
  layers.unshift({ input: sh.input, left: g.x - sh.pad, top: y - sh.pad });
  layers.push({ input: await rounded(r.cover, C, 18), left: g.x, top: y });
  layers.push({ input: goldEdge(C, 18), left: g.x, top: y });
  // the ribbon across the cover's lower part, a little wider than it, as on the card
  const band = await ribbon(Math.min(C + 64, W + 40), Math.round(C * 0.13));
  layers.push({ input: band.input, left: g.x - 32, top: y + Math.round(C * 0.8) - Math.round(band.height / 2) });
  const t = await headline(`Welcome to the decks, ${r.name}!`, { size: g.title, width: W, maxHeight: g.titleMax });
  const s = await words(`${r.artist} – ${r.title}`, { size: g.artist, weight: 600, color: SOFT, width: W, maxHeight: Math.round(g.artist * 2.5), min: 28 });
  const note = await tag("Their first song in the room", { size: g.meta, glass: true, maxWidth: W });
  stack(layers, g.x, y + C + g.after, [t, s, note], foot.top - 16, Math.round(g.artist * 0.4));
  return finish(F, GOLD, layers, r.cover, 0.6);
}

// ---------------------------------------------------------------- the post

/**
 * The rookie cards shared (rookieShare, indexed on date) from the last
 * ROOKIE_DAYS days and not posted yet, oldest first.
 */
export async function waiting(ctx) {
  const since = ctx.now - ROOKIE_DAYS * DAY;
  const all = (await ctx.data.read("rookieShare", `orderBy="date"&startAt=${since}`)) || {};
  return Object.entries(all).map(([card, e]) => ({ card, ...(e || {}) }))
    .filter((e) => e.name && e.title && (e.date || 0) >= since && e.date <= ctx.now + DAY && !wasPosted(ctx.state, "rookie:" + e.card))
    .sort((a, b) => a.date - b.date);
}

/**
 * The next rookie card to post, or null. `deps` is content.mjs's own
 * `prepare` (a song's cover) and `newPost`, handed in so this needn't import
 * the file that imports it.
 */
export async function rookiePost(ctx, { prepare, newPost }) {
  const e = (await waiting(ctx))[0];
  if (!e) return null;
  const id = "rookie:" + e.card;
  markPosted(ctx.state, id);
  console.log(`rookie: ${e.name}, ${e.artist} - ${e.title}`);
  const p = await prepare(ctx, { a: e.artist, t: e.title, image: e.image });
  const look = { cover: p.cover, name: e.name, title: e.title, artist: e.artist, site: ctx.host };
  const base = "rookie-" + createHash("sha1").update(e.card).digest("hex").slice(0, 10);
  writeFileSync(join(ctx.out, base + "-feed.jpg"), await rookieFrame(look, "feed"));
  writeFileSync(join(ctx.out, base + "-story.jpg"), await rookieFrame(look, "story"));
  return newPost(ctx, "rookie", id, {
    emoji: "⭐", title: `Welcome to the decks, ${e.name}!`,
    hook: `Welcome to the decks, ${e.name}! Their first song in ${ctx.room} was "${e.title}" by ${e.artist}, and it printed their rookie card.`,
    facts: ["A DJ's first card here is their rookie card: gold, with an RC shield, and printed only once."],
    prompt: "Say hi, and tell them what to play next.", cta: "Take a turn on the decks", link: ctx.site,
    tags: tagsFor(["DJ", "MusicCommunity"], []), topic: "MusicCommunity", sound: { title: e.title, artist: e.artist },
    media: { image: base + "-feed.jpg", story: base + "-story.jpg", video: null }, targets: "image", color: GOLD
  });
}
