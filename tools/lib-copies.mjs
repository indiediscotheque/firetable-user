// Discover's library pages as static files on the web host, so browsers read
// them from there instead of the database (js/discover-lib.js).
//
// What it costs: the database bills every byte it sends, and the library is
// read by every visitor who opens Discover (the artist index alone is about
// 170 KB, each genre's page about 30 KB). The deploy already reads every page
// for the plain pages (tools/plain-pages.mjs, from a copy kept between runs),
// so writing them out as files costs nothing more; the web host's bandwidth
// isn't billed by the byte.
//
//   <out>/lib/<path>.json   discover/lib/<path> as the database holds it
//                           (genres, djs, artistIndex, years, rising, genre/*,
//                           genreYear/*, dj/*, artist/*, year/*, onThisDay/*)
//   <out>/lib/meta.json     {at}: discover/lib/meta's "at", the build they're
//                           from. A browser uses the files only while this
//                           matches the database's, so it never shows a week
//                           that's gone. The deploy uploads it last, after
//                           the pages, so it never names pages not there yet.
//
// Each file's time is set to the build's, so an unchanged page isn't uploaded
// again. Never deployed itself (tools/).

import { mkdirSync, writeFileSync, rmSync, utimesSync } from "fs";
import { join, dirname } from "path";

// what a page's path may be (slugs, keys, years, "slug_year", "MM-DD"): also
// what the browser asks for (js/discover-lib.js)
const PATH_OK = /^[A-Za-z0-9_-]{1,80}(?:\/[A-Za-z0-9_-]{1,80})?$/;

/** Every day of a year, "MM-DD" (the leap day too): discover/lib/onThisDay's pages. */
export function monthDays() {
  const out = [];
  for (let m = 1; m <= 12; m++) {
    const days = new Date(Date.UTC(2024, m, 0)).getUTCDate();
    for (let d = 1; d <= days; d++) out.push(String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0"));
  }
  return out;
}

/**
 * Write the library's pages under <out>/lib/.
 * @param {string} out - the plain pages' folder (music)
 * @param {Array<*>} ats - discover/lib/meta's "at" each time the run looked
 *   (its start, the pages' copy, its end): when the bot rebuilt the library
 *   during the run, the pages may be from two builds, and none are written
 * @param {Object<string, *>} pages - "discover/lib/<path>" -> value, as read
 * @returns {number} the files written (0 when there's no single build to name)
 */
export function writeLibCopies(out, ats, pages) {
  const dir = join(out, "lib");
  rmSync(dir, { recursive: true, force: true });
  const at = Number(ats[0]);
  if (!at || ats.some((x) => Number(x) !== at)) return 0;
  mkdirSync(dir, { recursive: true });
  const when = new Date(at);
  let n = 0;
  for (const [key, value] of Object.entries(pages)) {
    const path = key.replace(/^discover\/lib\//, "");
    if (path === key || path === "meta" || path.startsWith("songs/") || !PATH_OK.test(path) || value == null) continue;
    const file = join(dir, path + ".json");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
    utimesSync(file, when, when);
    n++;
  }
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ at }));
  return n;
}
