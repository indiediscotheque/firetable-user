// The parts every social frame is built from: words, tags, the head (the
// room's mark and what the post is), the foot (where to listen) and a rank.
// Each is a picture with its size, ready to place. Never deployed (tools/).

import sharp from "sharp";
import { fileURLToPath } from "url";
import { GOLD, TEXT, SOFT, INK, BG } from "./ground.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FONT = ROOT + "tools/fonts/Inter-VariableFont_opsz,wght.full.woff2";
const LOGO = ROOT + "img/idlogo2.png";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Words as a picture: pango markup, wrapped to `width`, in the site's font; shrinks to fit maxHeight. `leading` is the extra space between lines, in ems. */
export async function words(text, { size, weight = 400, color = TEXT, width = 960, spacing = 0, maxHeight = 0, align = "left", min = 28, leading = 0.1 }) {
  for (let s = size; ; s -= 4) {
    const { data, info } = await sharp({ text: {
      text: `<span foreground="${color}" font_weight="${weight}"${spacing ? ` letter_spacing="${Math.round(spacing * 1024)}"` : ""}>${esc(text)}</span>`,
      font: "Inter " + s, fontfile: FONT, width, wrap: "word-char", rgba: true, dpi: 72, align, spacing: Math.round(s * leading)
    } }).png().toBuffer({ resolveWithObject: true });
    if (!maxHeight || info.height <= maxHeight || s - 4 < min) {
      if (maxHeight && info.height > maxHeight) {
        const top = await sharp(data).extract({ left: 0, top: 0, width: info.width, height: maxHeight }).png().toBuffer();
        return { input: top, width: info.width, height: maxHeight };
      }
      return { input: data, width: info.width, height: info.height };
    }
  }
}

/**
 * A title: on one line when it fits there up to a quarter smaller (so one
 * last word never drops to a line of its own), else wrapped, its lines set
 * close like a headline's.
 */
export async function headline(text, { size, width, maxHeight, min = 44, weight = 800 }) {
  for (let s = size; s >= size * 0.74; s -= 4) {
    const one = await words(text, { size: s, weight, width, leading: -0.1 });
    if (one.height <= s * 1.45) return one;
  }
  return words(text, { size: Math.round(size * 0.86), weight, width, maxHeight, min, leading: -0.1 });
}

/** Text cut to about one line at this size (Inter averages ~0.55 em a character; bold a little more). */
export function oneLine(text, size, width, weight = 400) {
  const max = Math.floor(width / (size * (weight >= 700 ? 0.6 : 0.54)));
  const chars = [...String(text)];
  return chars.length <= max ? String(text) : chars.slice(0, max - 1).join("").replace(/[\s,·-]+$/, "") + "…";
}

const roundMask = (w, h, r) => Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}"/></svg>`);

/** A picture as a square with rounded corners. */
export async function rounded(bytes, size, radius) {
  return sharp(bytes).resize(size, size, { fit: "cover" }).composite([{ input: roundMask(size, size, radius), blend: "dest-in" }]).png().toBuffer();
}

/** The soft shadow under a cover (place it `pad` up and left of the cover). */
export function shadow(size, blur = 40) {
  const pad = blur * 2;
  return sharp(Buffer.from(`<svg width="${size + pad * 2}" height="${size + pad * 2}"><rect x="${pad}" y="${pad + 18}" width="${size}" height="${size}" rx="24" fill="#000" fill-opacity="0.6"/></svg>`))
    .blur(blur).png().toBuffer().then((input) => ({ input, pad }));
}

/**
 * A tag: words on a pill. Filled (the post's subject, "Listen live": dark
 * words on gold or the song's colour) or glass (a fact about the song: white
 * words on a dark, see-through pill, readable over any cover's colours).
 * `play` draws a play triangle before the words.
 */
export async function tag(text, { size = 30, fill = GOLD, glass = false, upper = !glass, maxWidth = 900, play = false } = {}) {
  const padX = Math.round(size * 0.62), padY = Math.round(size * 0.36);
  const icon = play ? Math.round(size * 0.95) : 0;
  const t = await words(upper ? String(text).toUpperCase() : String(text), {
    size, weight: glass ? 600 : 800, color: glass ? TEXT : INK, spacing: upper ? 1.5 : 0,
    width: Math.max(80, maxWidth - padX * 2 - icon), maxHeight: Math.round(size * 1.4), min: 20
  });
  const w = t.width + padX * 2 + icon, h = t.height + padY * 2;
  const tri = Math.round(size * 0.62);
  const shape = Buffer.from(`<svg width="${w}" height="${h}">` +
    (glass ? `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${h / 2 - 1}" fill="#000" fill-opacity="0.42" stroke="#fff" stroke-opacity="0.22" stroke-width="2"/>`
      : `<rect width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>`) +
    (play ? `<path d="M${padX} ${(h - tri) / 2}v${tri}l${Math.round(tri * 0.86)} ${-tri / 2}z" fill="${INK}"/>` : "") + "</svg>");
  const input = await sharp(shape).composite([{ input: t.input, left: padX + icon, top: padY }]).png().toBuffer();
  return { input, width: w, height: h };
}

/** A row of glass tags (a song's facts), as many as fit in `maxWidth`. */
export async function tags(items, { size = 30, maxWidth = 900, gap = 12 } = {}) {
  const made = [];
  let w = 0;
  for (const item of items.filter(Boolean)) {
    const t = await tag(item, { size, glass: true, maxWidth });
    if (made.length && w + gap + t.width > maxWidth) break;
    made.push({ input: t.input, left: w ? w + gap : 0, top: 0, width: t.width, height: t.height });
    w = (w ? w + gap : 0) + t.width;
  }
  if (!made.length) return null;
  const h = Math.max(...made.map((m) => m.height));
  const input = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(made.map(({ input: i, left, top }) => ({ input: i, left, top }))).png().toBuffer();
  return { input, width: w, height: h };
}

/** A place in a chart: its number on a disc in the post's colour, to sit on the cover's corner. */
export async function rankBadge(rank, d, accent) {
  const n = await words(String(rank), { size: Math.round(d * (String(rank).length > 1 ? 0.46 : 0.56)), weight: 900, color: INK, width: d });
  const disc = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2 - 5}" fill="${accent}" stroke="${BG}" stroke-width="10"/></svg>`);
  const input = await sharp(disc).composite([{ input: n.input, left: Math.round((d - n.width) / 2), top: Math.round((d - n.height) / 2) }]).png().toBuffer();
  return { input, width: d, height: d };
}

/**
 * The head of every frame, on the left edge: the room's mark, and beside it
 * what the post is, as a tag in the post's colour.
 */
export async function header(kicker, g, accent) {
  const logo = await sharp(LOGO).resize({ height: g.logo }).png().toBuffer({ resolveWithObject: true });
  const gap = Math.round(g.logo * 0.42);
  const k = await tag(kicker, { size: g.kicker, fill: accent, maxWidth: g.right - g.x - logo.info.width - gap });
  const row = Math.max(g.logo, k.height);
  return {
    layers: [{ input: logo.data, left: g.x, top: g.top + Math.round((row - g.logo) / 2) },
      { input: k.input, left: g.x + logo.info.width + gap, top: g.top + Math.round((row - k.height) / 2) }],
    bottom: g.top + row
  };
}

/**
 * The foot of every frame: what to do next ("Listen live", the one gold
 * button) and the address beside it. In a carousel, `page` on the right
 * says where the slide is in it ("Swipe →", "3 / 12").
 */
export async function footer(site, g, { page = "" } = {}) {
  const cta = await tag("Listen live", { size: Math.round(g.foot * 0.8), play: true });
  const a = await words(site, { size: g.foot, weight: 600, color: TEXT, width: g.right - g.x - cta.width - 20 });
  const top = g.bottom - cta.height;
  const layers = [{ input: cta.input, left: g.x, top }, { input: a.input, left: g.x + cta.width + Math.round(g.foot * 0.55), top: top + Math.round((cta.height - a.height) / 2) }];
  if (page) {
    const p = await words(page, { size: Math.round(g.foot * 0.9), weight: 700, color: SOFT, width: 260 });
    // only where it clears the address (a video frame is narrower, and has no pages)
    if (g.x + cta.width + a.width + 60 + p.width <= g.right) layers.push({ input: p.input, left: g.right - p.width, top: top + Math.round((cta.height - p.height) / 2) });
  }
  return { layers, top };
}

/** A big number with what it counts beside it ("11,801 plays in 2026"), in the post's colour. */
export async function bigNumber(big, label, { size, labelSize, color, width }) {
  const n = await words(big, { size, weight: 900, color, width });
  if (!label) return n;
  const l = await words(label, { size: labelSize, weight: 700, color: TEXT, width: Math.max(160, width - n.width - 24) });
  const w = n.width + 24 + l.width, h = Math.max(n.height, l.height);
  const input = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    // the label sits on the number's baseline (a numeral's foot is about a seventh up its line)
    .composite([{ input: n.input, left: 0, top: h - n.height }, { input: l.input, left: n.width + 24, top: Math.max(0, h - l.height - Math.round(n.height * 0.15)) }]).png().toBuffer();
  return { input, width: w, height: h };
}
