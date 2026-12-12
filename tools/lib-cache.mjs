// The deploy's copy of the database pages that don't change between library
// builds (tools/plain-pages.mjs --cache), kept between runs by the deploy
// workflow, so a deploy reads from the database only what's new.
//
// What it costs: the database bills every byte it sends, and a deploy reads
// thousands of pages. Kept:
//   - the library's pages (discover/lib/..., not meta or the song search's
//     songs/, which tools/song-search.mjs keeps): used while discover/lib/meta
//     says it's the same build. When the play history publishes a new one,
//     a page whose fingerprint in discover/lib/hashes (firetable-hostbot
//     tools/history/lib-hashes.js) is the same as the copy's is used too, so
//     only the pages that changed are read
//   - the pages that are final (markFinal): the charts of weeks, months and
//     years that are over, and theme nights from days ago. Kept until the
//     next library build, because that's when the bot lets go of the tag
//     fixes it has put on them (lib/tag-fixes.js); until then each row read
//     gets them from discover/fixes as before
// A copy older than MAX_AGE_DAYS is never used (fixes are let go after 30
// days whatever happens).
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

const MAX_AGE_DAYS = 25;

/** A library page's fingerprint in discover/lib/hashes: "discover/lib/genres" -> h.genres, ".../artist/x" -> h.artist.x. */
export function hashOf(hashes, path) {
  if (!hashes || !path.startsWith("discover/lib/")) return null;
  const [coll, one] = path.slice("discover/lib/".length).split("/");
  const v = hashes[coll];
  if (one == null) return typeof v === "string" ? v : null;
  return v && typeof v === "object" && typeof v[one] === "string" ? v[one] : null;
}

const libPage = (path) => path.startsWith("discover/lib/") && path !== "discover/lib/meta" && path !== "discover/lib/hashes" && !path.startsWith("discover/lib/songs/");

/**
 * @param {{dir: string, readDb: function(string): Promise<any>, now?: number, log?: function(string): void}} o
 *   dir: where the copy is kept ("" for none); readDb(path) reads the database
 */
export function createLibCache({ dir, readDb, now = Date.now(), log = console.log }) {
  const s = { at: null, pages: {}, hashes: null, final: new Set(), from: 0, read: 0, reused: 0 };
  const has = (p) => Object.prototype.hasOwnProperty.call(s.pages, p);

  /** The copy of this build, or what's unchanged in the last one. */
  async function open() {
    if (!dir) return;
    const meta = await readDb("discover/lib/meta");
    s.at = (meta && meta.at) || null;
    if (!s.at || now - s.at > MAX_AGE_DAYS * 86400000) return;
    let kept = null;
    try { kept = JSON.parse(readFileSync(join(dir, "lib.json"), "utf8")); } catch { /* none yet */ }
    if (kept && kept.pages && kept.at === s.at) s.pages = kept.pages;
    if (kept && kept.at === s.at && kept.hashes) { s.hashes = kept.hashes; return; }
    // this build's pages' fingerprints (once a build), and the old copy's pages that are the same
    s.hashes = await readDb("discover/lib/hashes").catch(() => null);
    if (!s.hashes || !kept || !kept.pages || !kept.hashes || kept.at === s.at) return;
    Object.keys(kept.pages).forEach((p) => {
      const h = libPage(p) && hashOf(s.hashes, p);
      if (h && h === hashOf(kept.hashes, p)) { s.pages[p] = kept.pages[p]; s.reused++; }
    });
  }

  /** These paths hold what's final (charts of periods that are over, old theme nights). */
  function markFinal(paths) { paths.forEach((p) => s.final.add(p)); }

  /** Read a path: from the copy when it has it, else from the database (and kept when it can be). */
  async function read(path) {
    if (!s.at || !(libPage(path) || s.final.has(path))) return readDb(path);
    if (has(path)) { s.from++; return s.pages[path]; }
    const value = await readDb(path);
    s.pages[path] = value;
    s.read++;
    return value;
  }

  /** Keep the copy for the next run; resolves its version ("<build>-<pages>", for the workflow's cache key), or "". */
  function save() {
    if (!dir || !s.at) return "";
    mkdirSync(dir, { recursive: true });
    const n = Object.keys(s.pages).length;
    writeFileSync(join(dir, "lib.json"), JSON.stringify({ at: s.at, hashes: s.hashes, pages: s.pages, key: s.at + "-" + n }));
    log(`Library pages: ${s.from} from the last run's copy` + (s.reused ? ` (${s.reused} unchanged since the last build)` : "") + `, ${s.read} read from the database.`);
    return s.at + "-" + n;
  }

  return { open, read, markFinal, save, get at() { return s.at; } };
}

/**
 * The charts that are over: every period's but the latest two (the bot can
 * still be finishing the one that just ended). "discover/charts/all/all" never is.
 * @param {Object} chartIds - discover/chartIds: {week: {id: ...}, month: ..., year: ...}
 */
export function finalCharts(chartIds) {
  const out = [];
  ["week", "month", "year"].forEach((period) => {
    const ids = Object.keys((chartIds || {})[period] || {}).sort();
    ids.slice(0, Math.max(0, ids.length - 2)).forEach((id) => out.push("discover/charts/" + period + "/" + id));
  });
  return out;
}

/**
 * Theme nights that are over: all but the latest two, from more than 3 days ago.
 * @param {Object} index - discover/themes/index: {id: {from, ...}}
 */
export function finalNights(index, now = Date.now()) {
  const ids = Object.keys(index || {}).sort((a, b) => (index[b].from || 0) - (index[a].from || 0));
  return ids.slice(2).filter((k) => Number(index[k].from) && now - index[k].from > 3 * 86400000).map((k) => "discover/themes/night/" + k);
}
