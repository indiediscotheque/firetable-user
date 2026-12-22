// The songs on the pages that say what the room is to someone who's never been
// (turntable-fm-alternative/, listen-together/, nu-disco-radio/): each has a
// marker, <!-- songs:chart --> or <!-- songs:<genre> -->, which the deploy's
// build of the library's pages (tools/plain-pages.mjs, --home) fills with this
// week's chart or the genre's favorites from what it has already read. So a
// visit reads nothing from the database. With nothing to show, or run from the
// repo as it is, the marker is a comment and the page reads the same without it.
// Never deployed (tools/).
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

export const LANDING = ["turntable-fm-alternative", "listen-together", "nu-disco-radio"];

/**
 * Fill each page's marker in `root`.
 * @param {string} root - the site's folder
 * @param {(what: string) => ({title: string, songs: Object[], more: string, path: string}|null)} listFor
 * @param {{esc: Function, art: Function, artistLine: Function}} draw - plain-pages' own
 * @returns {number} how many were filled
 */
export function fillLanding(root, listFor, { esc, art, artistLine }) {
  let filled = 0;
  for (const name of LANDING) {
    const file = join(root, name, "index.html");
    if (!existsSync(file)) continue;
    const html = readFileSync(file, "utf8");
    const out = html.replace(/<!-- songs:([a-z0-9-]+) -->/, (marker, what) => {
      const list = listFor(what);
      if (!list || !list.songs.length) return marker;
      filled++;
      return `<section aria-labelledby="lp-songs">\n<h2 id="lp-songs">${esc(list.title)}</h2>\n<ol class="lp-songs">\n` +
        list.songs.map((t) => `<li><img src="${esc(art(t))}" alt="" width="320" height="180" loading="lazy" /><span><b>${esc(t.t)}</b> <span>${artistLine(t.a)}</span></span></li>`).join("\n") +
        `\n</ol>\n<p><a href="${esc(list.path)}">${esc(list.more)}</a></p>\n</section>`;
    });
    if (out !== html) writeFileSync(file, out);
  }
  return filled;
}
