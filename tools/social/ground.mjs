// The social posts' colours and ground: the site's palette, the colour a
// post takes from its cover, and what every frame is drawn on (the cover
// itself, blurred to fill the frame and darkened so the words read).
// Never deployed (tools/).

import sharp from "sharp";

// the site's palette (css/looks.css :root); INK is the text on a filled gold or coloured tag
export const BG = "#181818", GOLD = "#cc9933", TEXT = "#ffffff", SOFT = "#d0d0d0", DIM = "#9a9a9a", INK = "#141414";
// "live now": the one post that isn't gold or the song's colour
export const LIVE = "#ff5a5f";

const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const rgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || "")); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };

/** A colour light and lively enough to draw with on the dark background. */
export function usable(color) {
  const c = rgb(color);
  if (!c) return GOLD;
  const [r, g, b] = c.map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let l = (max + min) / 2, s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.2 || d < 0.08) return GOLD; // a grey: the room's gold instead
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  // bright and saturated enough to read on #181818, and to carry dark words as a tag
  l = Math.min(0.72, Math.max(0.6, l));
  s = Math.max(0.6, s);
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return hex(f(0) * 255, f(8) * 255, f(4) * 255);
}

/**
 * The liveliest colour in a picture's pixels (raw RGB): the hue most of its
 * colourful pixels share, weighted by how vivid each is. A cover's average
 * is mud (a neon sunset on black averages to dark grey); this is the pink.
 * Null when hardly any of it is coloured.
 */
export function vivid(data) {
  const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  for (let i = 0; i + 2 < data.length; i += 3) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (max < 70 || d < 55) continue; // too dark or too grey to be a colour
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const bin = bins[Math.floor(((h * 60 + 360) % 360) / 30) % 12];
    const w = d / 255;
    bin[0] += r * w; bin[1] += g * w; bin[2] += b * w; bin[3] += w;
  }
  const best = bins.reduce((a, b) => b[3] > a[3] ? b : a);
  if (best[3] < (data.length / 3) * 0.008) return null;
  return hex(best[0] / best[3], best[1] / best[3], best[2] / best[3]);
}

/** The colour a post takes from its cover, for its tag, its rank and the light behind it. */
export async function accentOf(cover, fallback) {
  if (fallback && usable(fallback) !== GOLD) return usable(fallback);
  try {
    const data = await sharp(cover).resize(48, 48, { fit: "cover" }).removeAlpha().raw().toBuffer();
    return usable(vivid(data));
  } catch { return GOLD; }
}

/**
 * The ground: the cover itself, blurred to fill the frame, under a dark veil
 * that deepens towards the foot (where the words are), a little of the
 * post's colour in the top corner, and grain so nothing bands. Without a
 * cover, the room's near-black. `veil` is how dark: 0.5 for a song, more for
 * a list, whose rows are all words.
 */
export async function backdrop({ w, h }, accent, cover, veil = 0.5) {
  const over = Buffer.from(`<svg width="${w}" height="${h}"><defs>
    <linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c0c0c" stop-opacity="${veil}"/><stop offset="0.45" stop-color="#0c0c0c" stop-opacity="${veil}"/><stop offset="1" stop-color="#0c0c0c" stop-opacity="${Math.min(0.94, veil + 0.36)}"/></linearGradient>
    <radialGradient id="a" cx="0.85" cy="0.22" r="0.7"><stop offset="0" stop-color="${accent}" stop-opacity="0.26"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
  </defs><rect width="${w}" height="${h}" fill="url(#v)"/><rect width="${w}" height="${h}" fill="url(#a)"/></svg>`);
  const grain = await sharp({ create: { width: w, height: h, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 36 } } }).greyscale().ensureAlpha(0.05).png().toBuffer();
  let ground = null;
  if (cover) {
    try {
      // blurred small, drawn large and blurred again: a wash of the cover's colours with none of
      // its shapes, in a fraction of the time a blur that wide takes on the whole frame
      const small = await sharp(cover).resize(Math.round(w / 30), Math.round(h / 30), { fit: "cover" }).blur(2.6).modulate({ saturation: 1.6 }).png().toBuffer();
      ground = await sharp(small).resize(w, h, { kernel: "cubic" }).blur(24).removeAlpha().png().toBuffer();
    } catch { /* the plain ground */ }
  }
  ground = ground || await sharp({ create: { width: w, height: h, channels: 3, background: "#121212" } }).png().toBuffer();
  return sharp(ground).composite([{ input: over }, { input: grain, blend: "overlay" }]).png().toBuffer();
}
