// What the home page downloads from this site before anyone does anything,
// as the deploy serves it (minified: tools/minify.mjs; gzipped), against the
// limits in tools/size-budget.json. Lint runs it on every pull request, so a
// change that makes the site's first load heavier fails until it's made
// lighter again or the budget is raised on purpose (edit the json in the same
// pull request, and say why).
//
//   node tools/size-budget.mjs           check, and list the biggest files
//   node tools/size-budget.mjs --write   set the budget to today's sizes plus 5%
//
// Counted: index.html, the site's own <script src> (joined as the deploy joins
// them: tools/bundle.mjs) and stylesheets it links,
// and what it preloads (fonts, emoji data). The libraries it serves itself
// (Firebase, Floating UI: tools/vendor.mjs) have a line of their own: they
// change only when one's upgraded. Not counted: other sites' scripts (the
// players), what loads later on first use (js/lazy.js) or after the first paint
// (css/dialogs.css), pictures, and config.js (server-only).
// Never deployed (tools/).
import { readFileSync, writeFileSync } from "fs";
import { gzipSync } from "zlib";
import { minified, minifiable } from "./minify.mjs";
import { fromSource, joined, plan } from "./bundle.mjs";
import postcss from "postcss";
import nesting from "postcss-nesting";

const BUDGET = new URL("./size-budget.json", import.meta.url);
const KINDS = { scripts: "the site's own scripts", libraries: "its copies of libraries", styles: "stylesheets", other: "the page, fonts and data it preloads" };

const html = readFileSync("index.html", "utf8");
const own = (url) => !/^(https?:)?\/\//.test(url) && !/^config\.js/.test(url);
const path = (url) => url.split(/[?#]/)[0];
const files = [];
for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) if (own(m[1])) files.push({ file: path(m[1]), kind: /^js\/(firebase|floating-ui)-[\w-]+\.min\.js$/.test(path(m[1])) ? "libraries" : "scripts" });
for (const m of html.matchAll(/<link\b[^>]*>/g)) {
  const tag = m[0], href = (/\bhref="([^"]+)"/.exec(tag) || [])[1];
  if (!href || !own(href)) continue;
  if (/\bmedia="not all"/.test(tag)) continue; // the dialogs' (css/dialogs.css): after the first paint
  if (/\brel="stylesheet"/.test(tag)) files.push({ file: path(href), kind: "styles" });
  else if (/\brel="preload"/.test(tag)) files.push({ file: path(href), kind: "other" });
}
files.push({ file: "index.html", kind: "other" });

const minify = new Set(minifiable());
const rows = [];
// the scripts the deploy joins, as one download each; what each adds is its own size within it
const bundles = plan(html), inBundle = new Set(bundles.flatMap((b) => b.parts)), parts = [];
for (const b of bundles) {
  rows.push({ file: b.file, kind: "scripts", size: gzipSync((await joined(b, fromSource)).code, { level: 9 }).length });
  for (const file of b.parts) parts.push({ file: "  in " + b.file + ": " + file, size: gzipSync((await fromSource(file)).code, { level: 9 }).length });
}
for (const f of files) {
  if (inBundle.has(f.file)) continue;
  let body = readFileSync(f.file);
  if (minify.has(f.file)) {
    let src = body.toString("utf8");
    // stylesheets as the deploy serves them: flattened first (tools/flatten-css.mjs)
    if (f.file.endsWith(".css")) src = (await postcss([nesting({ edition: "2024-02" })]).process(src, { from: f.file })).css;
    body = Buffer.from((await minified(f.file, src)).code);
  }
  // fonts are compressed already; the server sends them as they are
  const size = /\.(woff2|png|jpe?g|webp|mp3)$/.test(f.file) ? body.length : gzipSync(body, { level: 9 }).length;
  rows.push({ ...f, size });
}

const kb = (n) => (n / 1024).toFixed(1) + " KB";
const totals = { total: 0 };
for (const k of Object.keys(KINDS)) totals[k] = 0;
for (const r of rows) { totals[r.kind] += r.size; totals.total += r.size; }

if (process.argv.includes("--write")) {
  const budget = {};
  for (const k of Object.keys(totals)) budget[k] = Math.ceil(totals[k] * 1.05 / 1024);
  writeFileSync(BUDGET, JSON.stringify({ "//": "KB, gzipped, of what the home page loads first from this site: node tools/size-budget.mjs (--write sets today's sizes + 5%)", ...budget }, null, 2) + "\n");
  console.log("Budget set: " + JSON.stringify(budget));
  process.exit(0);
}

const budget = JSON.parse(readFileSync(BUDGET, "utf8"));
let over = 0;
console.log("First load from this site (minified, gzipped):");
for (const k of [...Object.keys(KINDS), "total"]) {
  const limit = budget[k] * 1024, ok = totals[k] <= limit;
  if (!ok) over++;
  console.log("  " + (ok ? "ok   " : "OVER ") + (KINDS[k] || "in all").padEnd(40) + kb(totals[k]).padStart(10) + "  of " + budget[k] + " KB");
}
console.log("Biggest:");
[...rows, ...parts].sort((a, b) => b.size - a.size).slice(0, 12).forEach((r) => console.log("  " + kb(r.size).padStart(9) + "  " + r.file));
if (over) {
  console.log("::error::The site's first load is over its budget (tools/size-budget.json). Make it lighter (load it on first use: js/lazy.js), or raise the budget in the same pull request and say why.");
  process.exit(1);
}
