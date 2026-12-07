// Pictures and videos for the social posts, in the site's colours and type.
//
//   story  1080 x 1920 (9:16): Reels, Shorts, TikTok, Stories
//   feed   1080 x 1350 (4:5):  feed posts, carousels, Bluesky, X, Pinterest
//
// Every frame has the same head (the room's mark, and what the post is as a
// tag in the post's colour) and foot ("Listen live" and the address), all on
// one left edge, with what matters inside the platforms' safe zone (SAFE). A
// song scene is the song's cover with a record sliding out of its sleeve, its
// name, its artist and its facts as tags, on the cover's own colours: the
// cover blurred to fill the frame and darkened (ground.mjs), so no two posts
// in a feed look alike and every one is the room's.
// As a video the record turns and the video loops seamlessly. Videos are
// silent: the song is added in each app from its own licensed sound picker.
// Lists (the charts, New Music Friday, Rising, Wrapped) are slides, and as a
// video a countdown.
//
// The colours and the ground are ground.mjs, the parts (words, tags, head,
// foot) pieces.mjs. Uses sharp (a dev dependency) for the pictures and ffmpeg
// for the videos. Never deployed (tools/).

import sharp from "sharp";
import { spawn } from "child_process";
import { writeFileSync, mkdirSync, existsSync, statSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { BG, GOLD, TEXT, SOFT, DIM, usable, accentOf, backdrop } from "./ground.mjs";
import { words, headline, oneLine, rounded, shadow, tag, tags, rankBadge, header, footer, bigNumber } from "./pieces.mjs";

export { BG, GOLD, TEXT, SOFT, DIM, usable, accentOf, words, oneLine };

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const STORY = { w: 1080, h: 1920 };
export const FEED = { w: 1080, h: 1350 };
const FPS = 30;

// ---------------------------------------------------------------- pieces

/**
 * A square cover from an image's bytes. YouTube thumbnails are 16:9 (or 4:3
 * with black bands): the middle square is the picture.
 */
export async function squareCover(bytes, size = 1000) {
  try {
    const m = await sharp(bytes).metadata();
    let src = bytes;
    if (m.width !== m.height) {
      // a video frame: drop the black bands around the picture, then take its middle square
      try {
        const t = await sharp(bytes).trim({ background: "#000000", threshold: 40 }).toBuffer({ resolveWithObject: true });
        if (t.info.width >= m.width * 0.4 && t.info.height >= m.height * 0.4) src = t.data;
      } catch { /* nothing to trim */ }
    }
    return await sharp(src).resize(size, size, { fit: "cover", position: "centre" }).jpeg({ quality: 92 }).toBuffer();
  } catch { return null; }
}

/** The room's mark on a plain tile, when a song has no cover. */
export async function plainCover(size = 1000) {
  const mark = await sharp(ROOT + "img/idlogo2.png").resize({ width: Math.round(size * 0.6) }).png().toBuffer();
  const mm = await sharp(mark).metadata();
  return sharp({ create: { width: size, height: size, channels: 3, background: "#282828" } })
    .composite([{ input: mark, left: Math.round((size - mm.width) / 2), top: Math.round((size - mm.height) / 2) }])
    .jpeg({ quality: 92 }).toBuffer();
}

/**
 * A vinyl record with the cover as its label (it spins in the video), with a
 * lit rim and a ring in the post's colour round the label, so it stands off
 * a dark cover's ground.
 */
async function vinyl(cover, d, accent) {
  const r = d / 2;
  const grooves = [];
  for (let gr = r * 0.4; gr < r * 0.97; gr += 5) grooves.push(`<circle cx="${r}" cy="${r}" r="${gr.toFixed(1)}" fill="none" stroke="#fff" stroke-opacity="${(0.03 + 0.035 * ((gr / 5) % 3 === 0)).toFixed(3)}" stroke-width="1"/>`);
  const label = Math.round(d * 0.36);
  const disc = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${r}" cy="${r}" r="${r}" fill="#0b0b0b"/>${grooves.join("")}
    <circle cx="${r}" cy="${r}" r="${r - 2}" fill="none" stroke="#fff" stroke-opacity="0.2" stroke-width="3"/>
    <circle cx="${r}" cy="${r}" r="${label / 2 + 5}" fill="none" stroke="${accent}" stroke-opacity="0.9" stroke-width="4"/></svg>`);
  const lab = await sharp(cover).resize(label, label).composite([{ input: Buffer.from(`<svg width="${label}" height="${label}"><circle cx="${label / 2}" cy="${label / 2}" r="${label / 2}"/></svg>`), blend: "dest-in" }]).png().toBuffer();
  const hole = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${r}" cy="${r}" r="${d * 0.012}" fill="${BG}"/></svg>`);
  return sharp(disc).composite([{ input: lab, left: Math.round(r - label / 2), top: Math.round(r - label / 2) }, { input: hole }]).png().toBuffer();
}

/** Light on the record, which stays still while the record turns under it. */
function shine(d) {
  const r = d / 2;
  return Buffer.from(`<svg width="${d}" height="${d}"><defs>
    <linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0.2" stop-color="#fff" stop-opacity="0"/>
      <stop offset="0.42" stop-color="#fff" stop-opacity="0.13"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/>
      <stop offset="0.58" stop-color="#fff" stop-opacity="0.09"/><stop offset="0.8" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <mask id="m"><circle cx="${r}" cy="${r}" r="${r}" fill="#fff"/><circle cx="${r}" cy="${r}" r="${d * 0.18}" fill="#000"/></mask>
  </defs><rect width="${d}" height="${d}" fill="url(#s)" mask="url(#m)"/></svg>`);
}

// ---------------------------------------------------------------- the frame

// Where the platforms' own buttons and captions sit over a 9:16 frame. The
// strictest of them together: Reels' top 14% and bottom 35% (Meta), Shorts'
// 288 px top and 192 px right (Google), TikTok's ~150 px of buttons on the
// right. Words stay inside this box (y 290-1250, left of x 930), which is
// also inside Instagram's 3:4 crop of a Reel on the profile grid.
export const SAFE = { top: 290, bottom: 1250, right: 930 };

// The layout: everything hangs from one left edge (the mark, the cover, the
// words, the foot), and the record slides out of the sleeve to the right.
// One frame for every post, so the series is recognisable; the cover and its
// colours are what change. Type is sized for a phone, where a 1080 px frame
// is about 390 points wide: a title of 84 px reads as 30 pt. Three formats:
//   feed   1080 x 1350, for feeds and carousels
//   reel   1080 x 1920 inside SAFE, for videos (Reels, TikTok, Shorts), whose
//          captions and buttons cover the bottom third
//   story  1080 x 1920, for Stories, which only keep ~250 px clear top and bottom
const GRID = {
  feed: { x: 72, top: 60, logo: 46, kicker: 28, bottom: FEED.h - 56, right: FEED.w - 72, cover: 680, title: 84, titleMax: 215, artist: 48, meta: 30, foot: 32, after: 30 },
  reel: { x: 96, top: SAFE.top, logo: 48, kicker: 28, bottom: SAFE.bottom, right: SAFE.right, cover: 500, title: 68, titleMax: 176, artist: 44, meta: 28, foot: 30, after: 26 },
  story: { x: 96, top: 250, logo: 58, kicker: 34, bottom: 1640, right: 984, cover: 760, title: 100, titleMax: 250, artist: 56, meta: 34, foot: 36, after: 40 }
};
export const frameOf = (format) => format === "feed" ? FEED : STORY;
export const gridOf = (format) => GRID[format] || GRID.reel;

/** Parts stacked down the left edge from `y`, `gap` apart, dropping the last ones that won't fit above `room`. */
export function stack(layers, x, y, parts, room, gap) {
  const keep = [...parts];
  while (keep.length > 1 && y + keep.reduce((h, p) => h + p.height + gap, 0) - gap > room) keep.pop();
  for (const p of keep) { layers.push({ input: p.input, left: x, top: y }); y += p.height + gap; }
  return y;
}

// ---------------------------------------------------------------- a song

/**
 * Everything a song frame is made of, laid out for `format`. `rank` puts the
 * song's place in a chart on the cover's corner; `page` says where a
 * carousel's slide is ("Swipe →", "3 / 12").
 * @param {{cover: Buffer, accent?: string, kicker: string, title: string, artist: string, meta?: string[], site: string, rank?: number, page?: string}} s
 * @param {"feed"|"reel"|"story"} format
 */
export async function songScene(s, format = "reel") {
  const F = frameOf(format), g = gridOf(format);
  const accent = s.accent || await accentOf(s.cover);
  const layers = [];
  const head = await header(s.kicker, g, accent);
  layers.push(...head.layers);
  const foot = await footer(s.site, g, { page: s.page });
  // the sleeve on the left edge; the record's centre at the sleeve's right edge, so half of it shows
  const C = g.cover, D = Math.round(C * 0.94);
  const cx = g.x, cy = head.bottom + g.after;
  const dx = cx + C - Math.round(D / 2), dy = cy + Math.round((C - D) / 2);
  const coverPng = await rounded(s.cover, C, 18);
  const disc = await vinyl(s.cover, D, accent);
  const sh = await shadow(C);
  layers.unshift({ input: sh.input, left: cx - sh.pad, top: cy - sh.pad });
  const W = g.right - g.x;
  const t = await headline(s.title, { size: g.title, width: W, maxHeight: g.titleMax });
  const a = await words(s.artist, { size: g.artist, weight: 600, color: SOFT, width: W, maxHeight: Math.round(g.artist * 1.25), min: 32 });
  const m = await tags(s.meta || [], { size: g.meta, maxWidth: W });
  stack(layers, g.x, cy + C + g.after, [t, a, m].filter(Boolean), foot.top - 16, Math.round(g.artist * 0.4));
  layers.push(...foot.layers);
  const base = await sharp(await backdrop(F, accent, s.cover)).composite(layers).png().toBuffer();
  // on top of everything in a still: the place in the chart, on the cover's top corner
  const top = [];
  if (s.rank != null) {
    const b = await rankBadge(s.rank, Math.round(C * 0.2), accent);
    top.push({ input: b.input, left: cx - Math.round(b.width * 0.16), top: cy - Math.round(b.height * 0.16) });
  }
  return { F, accent, base, disc, shine: shine(D), cover: coverPng, top, pos: { disc: [dx, dy], cover: [cx, cy], D, C } };
}

/** The scene as one picture: a JPEG (the record still, a little turned). */
export async function sceneStill(scene) {
  const D = scene.pos.D;
  const big = await sharp(scene.disc).rotate(18, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
  const turned = await sharp(big.data).extract({ left: Math.floor((big.info.width - D) / 2), top: Math.floor((big.info.height - D) / 2), width: D, height: D }).png().toBuffer();
  return sharp(scene.base).composite([
    { input: turned, left: scene.pos.disc[0], top: scene.pos.disc[1] },
    { input: scene.shine, left: scene.pos.disc[0], top: scene.pos.disc[1] },
    { input: scene.cover, left: scene.pos.cover[0], top: scene.pos.cover[1] },
    ...(scene.top || [])
  ]).flatten({ background: BG }).jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer();
}

// ---------------------------------------------------------------- lists

export const finish = (F, accent, layers, cover, veil) => backdrop(F, accent, cover, veil).then((b) => sharp(b).composite(layers).flatten({ background: BG })
  .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer());

/** One row of a list: its rank, cover, song and artist, and its note ("New", "↑3") as a tag on the right. */
async function listRow(layers, r, { g, y, rowH, accent }) {
  const art = Math.round(rowH * 0.8);
  let x = g.x;
  if (r.rank != null) {
    const rank = await words(String(r.rank), { size: Math.round(rowH * 0.42), weight: 900, color: accent, width: 90 });
    layers.push({ input: rank.input, left: x, top: y + Math.round((rowH - rank.height) / 2) });
    x += 92;
  }
  layers.push({ input: await rounded(r.cover, art, 10), left: x, top: y + Math.round((rowH - art) / 2) });
  x += art + 26;
  let right = g.right;
  if (r.note) {
    // what's new is the news: filled; a move up or down is a quiet glass tag
    const n = await tag(r.note, { size: Math.round(rowH * 0.16), fill: accent, glass: !/^new$/i.test(r.note), upper: false, maxWidth: 280 });
    layers.push({ input: n.input, left: g.right - n.width, top: y + Math.round((rowH - n.height) / 2) });
    right -= n.width + 20;
  }
  const w = right - x;
  const ts = Math.round(rowH * 0.25), as = Math.round(rowH * 0.19);
  const tt = await words(oneLine(r.title, ts, w, 700), { size: ts, weight: 700, width: w + 40 });
  const aa = await words(oneLine(r.artist, as, w, 500), { size: as, weight: 500, color: SOFT, width: w + 40 });
  const top = y + Math.round((rowH - tt.height - aa.height - 8) / 2);
  layers.push({ input: tt.input, left: x, top });
  layers.push({ input: aa.input, left: x, top: top + tt.height + 8 });
}

/**
 * A list frame: the head, a title, then up to five rows of songs with their covers.
 * @param {{kicker: string, title: string, sub?: string, rows: Array<{rank?: number|string, cover: Buffer, title: string, artist: string, note?: string}>, site: string, accent?: string, page?: string}} l
 */
export async function listFrame(l, format = "feed") {
  const F = frameOf(format), g = gridOf(format);
  const accent = l.accent || GOLD;
  const layers = [];
  const head = await header(l.kicker, g, accent);
  layers.push(...head.layers);
  const W = g.right - g.x;
  let y = head.bottom + g.after;
  const t = await headline(l.title, { size: g.title, width: W, maxHeight: g.titleMax, min: 40 });
  layers.push({ input: t.input, left: g.x, top: y });
  y += t.height + 8;
  if (l.sub) {
    const s = await words(l.sub, { size: g.meta, weight: 500, color: SOFT, width: W, maxHeight: Math.round(g.meta * 1.5) });
    layers.push({ input: s.input, left: g.x, top: y });
    y += s.height;
  }
  y += 24;
  const foot = await footer(l.site, g, { page: l.page });
  layers.push(...foot.layers);
  const n = l.rows.length;
  const rowH = Math.min(184, Math.floor((foot.top - 24 - y) / Math.max(n, 1)));
  for (const [i, r] of l.rows.entries()) {
    // a hairline between rows, so five songs read as five
    if (i) layers.push({ input: Buffer.from(`<svg width="${W}" height="2"><rect width="${W}" height="2" fill="#fff" fill-opacity="0.1"/></svg>`), left: g.x, top: y - 1 });
    await listRow(layers, r, { g, y, rowH, accent });
    y += rowH;
  }
  return finish(F, accent, layers, l.rows[0] && l.rows[0].cover, 0.72);
}

/** Up to four covers as a square of side `M` at the left edge: one, or a 2 x 2. */
async function coverBlock(layers, covers, g, y, M) {
  const four = covers.length >= 4;
  const tile = four ? (M - 12) / 2 : M;
  const spots = four ? [[0, 0], [tile + 12, 0], [0, tile + 12], [tile + 12, tile + 12]] : [[0, 0]];
  const sh = await shadow(M);
  layers.unshift({ input: sh.input, left: g.x - sh.pad, top: y - sh.pad });
  for (let i = 0; i < spots.length; i++) layers.push({ input: await rounded(covers[i], Math.round(tile), 14), left: g.x + Math.round(spots[i][0]), top: y + Math.round(spots[i][1]) });
}

/**
 * A title frame: the head, up to four covers, a big number when the post is
 * about one (its own line, in the post's colour, never over the covers), a
 * title and a line or two, all on the left edge. A list's first slide,
 * Wrapped, themes and "the room is busy".
 * @param {{kicker: string, title: string, sub?: string, big?: string, bigLabel?: string, covers: Buffer[], site: string, accent?: string, lines?: string[], page?: string}} c
 */
export async function titleFrame(c, format = "feed") {
  const F = frameOf(format), g = gridOf(format);
  const accent = c.accent || GOLD;
  const covers = (c.covers || []).filter(Boolean);
  const layers = [];
  const head = await header(c.kicker, g, accent);
  layers.push(...head.layers);
  const foot = await footer(c.site, g, { page: c.page });
  layers.push(...foot.layers);
  let y = head.bottom + g.after;
  const W = g.right - g.x;
  // the covers make room for the number
  const M = c.big ? Math.round(g.cover * 0.74) : g.cover;
  if (covers.length) {
    await coverBlock(layers, covers, g, y, M);
    y += M + g.after;
  }
  const parts = [];
  if (c.big) parts.push(await bigNumber(c.big, c.bigLabel, { size: Math.round(g.title * 1.9), labelSize: Math.round(g.artist * 0.9), color: accent, width: W }));
  parts.push(await headline(c.title, { size: g.title, width: W, maxHeight: g.titleMax }));
  for (const [i, line] of [c.sub, ...(c.lines || [])].filter(Boolean).entries()) {
    parts.push(i ? await tag(line, { size: g.meta, glass: true, maxWidth: W })
      : await words(line, { size: Math.round(g.artist * 0.85), weight: 500, color: SOFT, width: W, maxHeight: Math.round(g.artist * 2.2), min: 26 }));
  }
  stack(layers, g.x, y, parts, foot.top - 16, Math.round(g.artist * 0.36));
  return finish(F, accent, layers, covers[0], 0.58);
}

// ---------------------------------------------------------------- video

/** Run ffmpeg; rejects with the end of its log. */
export function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.env.FFMPEG || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => { err = (err + d).slice(-4000); });
    p.on("error", reject);
    p.on("close", (code) => code === 0 ? resolve() : reject(new Error("ffmpeg failed (" + code + "): " + err.trim())));
  });
}

export async function haveFfmpeg() {
  try { await ffmpeg(["-version"]); return true; } catch { return false; }
}

// what every platform takes: H.264 high, yuv420p, 30 fps, a keyframe every second, moov first,
// and a silent AAC track: the song is added in the app, from its own licensed sound picker
const ENCODE = ["-c:v", "libx264", "-preset", "medium", "-crf", "19", "-profile:v", "high", "-pix_fmt", "yuv420p", "-r", String(FPS), "-g", String(FPS),
  "-c:a", "aac", "-b:a", "64k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart"];

// how long the record takes to slide out of its sleeve as a video opens (and back in as it ends)
export const SLIDE = 0.9;

/**
 * A song scene as a silent video that loops seamlessly. It opens on movement,
 * since a feed decides in its first second or two whether a video is worth
 * showing on: the record slides out of the sleeve, turns, and slides back in
 * at the end. It makes whole turns and ends where it began, so the last frame
 * leads straight into the first.
 * @param {object} scene from songScene(…, "story")
 * @param {{duration: number, out: string, tmp: string}} o
 */
export async function songVideo(scene, o) {
  mkdirSync(o.tmp, { recursive: true });
  const f = (n, b) => { const p = join(o.tmp, n); writeFileSync(p, b); return p; };
  const base = f("base.png", scene.base), disc = f("disc.png", scene.disc), sh = f("shine.png", scene.shine), cover = f("cover.png", scene.cover);
  const D = o.duration, [dx, dy] = scene.pos.disc, [cx, cy] = scene.pos.cover;
  // tucked behind the sleeve at both ends, out at its usual place between, easing to a stop
  const tucked = cx + Math.round((scene.pos.C - scene.pos.D) / 2);
  const x = `'${tucked}+${dx - tucked}*(1-pow(1-min(1,min(t,${D}-t)/${SLIDE}),2))'`;
  const turn = D / Math.max(1, Math.round(D / 3.6)); // whole turns, about one every 3.6 s
  const loop = (p) => ["-loop", "1", "-framerate", String(FPS), "-t", String(D), "-i", p];
  const g = [
    `[1:v]format=rgba,rotate=a='t*2*PI/${turn.toFixed(4)}':c=none:ow=iw:oh=ih[disc]`,
    `[0:v][disc]overlay=x=${x}:y=${dy}[a]`, `[a][2:v]overlay=x=${x}:y=${dy}[b]`, `[b][3:v]overlay=${cx}:${cy},format=yuv420p[v]`
  ];
  await ffmpeg([...loop(base), ...loop(disc), ...loop(sh), ...loop(cover), "-f", "lavfi", "-t", String(D), "-i", "anullsrc=r=48000:cl=stereo",
    "-filter_complex", g.join(";"), "-map", "[v]", "-map", "4:a", "-t", String(D), ...ENCODE, o.out]);
  return o.out;
}

/**
 * A run of still frames as a silent video, each fading into the next (a
 * countdown; the song is added in the app).
 * @param {Array<{jpg: Buffer, dur: number}>} frames
 * @param {{out: string, tmp: string}} o
 */
export async function slideshowVideo(frames, o) {
  mkdirSync(o.tmp, { recursive: true });
  const X = 0.3;
  const inputs = [];
  frames.forEach((fr, i) => {
    const p = join(o.tmp, "slide" + i + ".jpg");
    writeFileSync(p, fr.jpg);
    inputs.push("-loop", "1", "-framerate", String(FPS), "-t", String(fr.dur + X), "-i", p);
  });
  const total = frames.reduce((s, fr) => s + fr.dur, 0) + X;
  const ai = frames.length;
  inputs.push("-f", "lavfi", "-t", String(total), "-i", "anullsrc=r=48000:cl=stereo");
  const g = frames.map((_, i) => `[${i}:v]scale=${STORY.w}:${STORY.h},setsar=1,format=yuv420p[s${i}]`);
  let prev = "s0", at = 0;
  for (let i = 1; i < frames.length; i++) {
    at += frames[i - 1].dur;
    g.push(`[${prev}][s${i}]xfade=transition=fade:duration=${X}:offset=${at.toFixed(2)}[x${i}]`);
    prev = "x" + i;
  }
  g.push(`[${prev}]format=yuv420p[v]`);
  await ffmpeg([...inputs, "-filter_complex", g.join(";"), "-map", "[v]", "-map", ai + ":a", "-t", total.toFixed(2), ...ENCODE, o.out]);
  return o.out;
}

/** A video's length in seconds and size in bytes, to check what was made. */
export async function probe(file) {
  const out = await new Promise((resolve, reject) => {
    const p = spawn(process.env.FFPROBE || "ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", file]);
    let s = "";
    p.stdout.on("data", (d) => { s += d; });
    p.on("error", reject);
    p.on("close", (code) => code === 0 ? resolve(s) : reject(new Error("ffprobe failed on " + file)));
  });
  const j = JSON.parse(out);
  const v = (j.streams || []).find((x) => x.codec_type === "video") || {};
  return { duration: Number(j.format && j.format.duration), width: v.width, height: v.height, audio: (j.streams || []).some((x) => x.codec_type === "audio"), bytes: existsSync(file) ? statSync(file).size : 0 };
}

export { dirname };
