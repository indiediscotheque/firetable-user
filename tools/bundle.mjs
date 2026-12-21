// Join the scripts every page loads into a few files for publishing. The
// source stays one small script per part (index.html lists them, in order);
// the deploy runs this on its copy of the site after minifying it
// (tools/minify.mjs --maps), so a visit asks for five files instead of
// eighty-six. Measured on a throttled connection (December 2026): the first
// paint comes about 25% sooner and Discover shows about 20% sooner.
//
//   node tools/bundle.mjs            write js/app-*.js (and maps), and point index.html at them
//   node tools/bundle.mjs --check    do it in memory, from the source, and fail if it can't be done
//
// What stays as it was:
// - the order the scripts run in, and the globals they share (var and function
//   at the top of a file are still the page's);
// - a script that throws as it starts leaves the others running: each is in a
//   try of its own that reports the error, as the browser would have;
// - the scripts before js/firetable.js are their own files: config.js is only
//   on the server, and js/telemetry.js has to run in a browser that can't read
//   the others (ES5) to say so;
// - each script is still published by itself too: pages built before this
//   deploy (and other pages, like embed/stage/) name them;
// - a source map beside each bundle names the source's own files, so the
//   browser's tools and the hostbot's Site health report still say
//   "js/chat.js:120".
//
// Why five and not one: the site is published several times a day, and a
// change downloads its bundle again, not all of them. A new script joins the
// bundle its place in index.html falls in. Never deployed (tools/).
import { createHash } from "crypto";
import { readFileSync, writeFileSync, existsSync, statSync, utimesSync } from "fs";
import { basename } from "path";
import { pathToFileURL } from "url";
import { minified } from "./minify.mjs";

/** Each bundle, and the script it starts with (in index.html's order). */
const STARTS = [["core", "js/firetable.js"], ["chat", "js/cards.js"], ["lists", "js/search.js"], ["room", "js/users.js"], ["discover", "js/discover-queue.js"]];
/** The last script of the last bundle. */
const LAST = "js/init.js";
const TAG = /^[ \t]*<script\b([^>]*)\bsrc="([^"?]+)(?:\?[^"]*)?"([^>]*)><\/script>[ \t]*\n/gm;

/**
 * Which scripts go in which bundle, from the page's own list.
 * @param {string} html - index.html
 * @returns {{file: string, parts: string[]}[]}
 */
export function plan(html) {
  const files = [...html.matchAll(TAG)].map((m) => m[2]);
  const from = files.indexOf(STARTS[0][1]), to = files.indexOf(LAST);
  if (from === -1 || to < from) throw new Error("index.html doesn't load " + STARTS[0][1] + " and, after it, " + LAST);
  const own = files.slice(from, to + 1);
  const odd = own.filter((f) => !/^js\/[\w.-]+\.js$/.test(f));
  if (odd.length) throw new Error("not the site's own script among those that are joined (move it before " + STARTS[0][1] + "): " + odd.join(", "));
  const at = STARTS.map(([name, first]) => {
    const i = own.indexOf(first);
    if (i === -1) throw new Error("index.html doesn't load " + first + ", which starts the \"" + name + "\" bundle (tools/bundle.mjs)");
    return i;
  });
  if (at.some((n, i) => i && n <= at[i - 1])) throw new Error("the bundles' first scripts aren't in index.html's order (tools/bundle.mjs)");
  return STARTS.map(([name], i) => ({ file: "js/app-" + name + ".js", parts: own.slice(at[i], at[i + 1]) }));
}

/** The page with each bundle's scripts replaced by the bundle, where its first one was. */
export function rewrite(html, bundles) {
  const first = new Map(bundles.map((b) => [b.parts[0], b.file])), all = new Set(bundles.flatMap((b) => b.parts));
  return html.replace(TAG, (tag, before, src) => !all.has(src) ? tag : first.has(src) ? `\t<script src="${first.get(src)}?v=0"></script>\n` : "");
}

// ---------------------------------------------------------------- source maps

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decode(text) {
  const out = [];
  let value = 0, shift = 0;
  for (const c of text) {
    const d = B64.indexOf(c);
    value += (d & 31) << shift;
    if (d & 32) { shift += 5; continue; }
    out.push(value & 1 ? -(value >> 1) : value >> 1);
    value = shift = 0;
  }
  return out;
}
function encode(numbers) {
  return numbers.map((n) => {
    let v = n < 0 ? (-n << 1) | 1 : n << 1, s = "";
    do { const d = v & 31; v >>>= 5; s += B64[v ? d | 32 : d]; } while (v);
    return s;
  }).join("");
}

/** A map being put together: a file's own map added at the line its code starts on. */
function joiner() {
  const map = { version: 3, sources: [], sourcesContent: [], names: [], mappings: "" };
  const lines = [], last = [0, 0, 0, 0]; // source, line, column, name: each segment says how far it is from the one before
  return {
    /**
     * @param {number} at - lines written before this file's code
     * @param {string} code - its code
     * @param {string|null} json - its map; null for a library published as it came
     * @param {string} file
     */
    add(at, code, json, file) {
      while (lines.length < at) lines.push("");
      const own = json ? JSON.parse(json) : { sources: [file], sourcesContent: [code], names: [], mappings: code.split("\n").map((_, i) => (i ? "AACA" : "AAAA")).join(";") };
      const base = [map.sources.length, 0, 0, map.names.length], here = [0, 0, 0, 0];
      map.sources.push(...own.sources);
      map.sourcesContent.push(...own.sourcesContent);
      map.names.push(...own.names);
      for (const line of own.mappings.split(";")) {
        lines.push(!line ? "" : line.split(",").map((s) => {
          const seg = decode(s);
          return encode(seg.map((n, i) => {
            if (!i) return n; // the column in the code, which is where it was
            here[i - 1] += n;
            const v = base[i - 1] + here[i - 1], d = v - last[i - 1];
            last[i - 1] = v;
            return d;
          }));
        }).join(","));
      }
    },
    done: () => JSON.stringify({ ...map, mappings: lines.join(";") })
  };
}

// ---------------------------------------------------------------- the bundle

const MAP_LINE = /\/\/# sourceMappingURL=\S+\s*$/;
const FAILED = "}catch(e){(window.reportError||function(x){setTimeout(function(){throw x})})(e)}\n";

/**
 * One bundle's code and its map.
 * @param {{file: string, parts: string[]}} bundle
 * @param {(file: string) => Promise<{code: string, map: string|null}>} get - a script, minified
 * @returns {Promise<{code: string, map: string}>}
 */
export async function joined(bundle, get) {
  const maps = joiner();
  let code = "", at = 0;
  for (const file of bundle.parts) {
    const part = await get(file), own = part.code.replace(MAP_LINE, "").replace(/\n*$/, "\n");
    // a file-wide "use strict" would be lost inside the try (and, first in a bundle, would be everyone's)
    if (/^\s*(?:\/\*[\s\S]*?\*\/\s*)*(["'])use strict\1/.test(own)) throw new Error(file + " starts with \"use strict\" for the whole file: put it inside its function, like the others");
    maps.add(at + 1, own, part.map, file);
    code += "try{\n" + own + FAILED;
    at = code.split("\n").length - 1;
  }
  const map = maps.done();
  const v = createHash("sha256").update(map).digest("hex").slice(0, 10);
  return { code: code + "//# sourceMappingURL=" + basename(bundle.file) + ".map?v=" + v + "\n", map };
}

/** A script minified in memory from the source (a library is published as it came). */
export async function fromSource(file) {
  const src = readFileSync(file, "utf8");
  return /\.min\.js$/.test(file) ? { code: src, map: null } : minified(file, src, { map: true });
}
/** A script as tools/minify.mjs --maps left it. */
async function fromBuild(file) {
  const map = file + ".map";
  if (!existsSync(map) && !/\.min\.js$/.test(file)) throw new Error(file + " has no source map: run node tools/minify.mjs --maps first");
  return { code: readFileSync(file, "utf8"), map: existsSync(map) ? readFileSync(map, "utf8") : null };
}

async function main() {
  const check = process.argv.includes("--check");
  const html = readFileSync("index.html", "utf8"), bundles = plan(html);
  let bytes = 0;
  for (const b of bundles) {
    const out = await joined(b, check ? fromSource : fromBuild);
    bytes += Buffer.byteLength(out.code);
    if (check) { new Function(out.code); continue; } // it reads as a script
    writeFileSync(b.file, out.code);
    writeFileSync(b.file + ".map", out.map);
    // as new as its newest part, or the page's list of them: the upload sends only the bundles that changed
    const t = Math.max(...[...b.parts, "index.html", "tools/bundle.mjs"].map((f) => statSync(f).mtimeMs)) / 1000;
    [b.file, b.file + ".map"].forEach((f) => utimesSync(f, t, t));
  }
  if (!check) {
    const { atime, mtime } = statSync("index.html");
    writeFileSync("index.html", rewrite(html, bundles));
    utimesSync("index.html", atime, mtime);
  }
  console.log((check ? "Would join " : "Joined ") + bundles.reduce((n, b) => n + b.parts.length, 0) + " scripts into " + bundles.length + " (" + Math.round(bytes / 1024) + " KB): " + bundles.map((b) => basename(b.file) + " " + b.parts.length).join(", ") + ".");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
