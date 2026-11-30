// The interface's floor: what every page keeps whatever it looks like. It
// checks the served pages, scripts and stylesheets (and the library's plain
// pages, built by tools/plain-pages.mjs) for the tells that make a site hard
// to use or that misreport what happened. The rules follow the web floor of
// unslop-anything (github.com/erkamyaman/unslop-anything), fitted to this
// site:
//
//   zoom-disabled      the viewport stops pinch-zoom (maximum-scale, user-scalable=no)
//   placeholder-label  a text box whose only label is its placeholder
//   img-no-alt         an <img> with no alt (alt="" for decoration)
//   role-button-focus  role="button" on an element Tab can't reach (no tabindex)
//   focus-removed      outline taken away with nothing in its place
//   transition-all     transition on every property
//   reduced-motion     a stylesheet that animates forever without a prefers-reduced-motion rule
//   oops-error         "Oops" or "Something went wrong": say what failed and what to do
//   buzzword-copy      seamless, effortless, supercharge, unlock your…, all in one place
//
// Something that's fine as it is says so where it is, with the reason, on its
// line or the line before (in a stylesheet, anywhere in the rule):
//   /* ui-tells-ok: focus-removed: the field around it shows focus */
//
//   node tools/ui-tells.mjs          check the site (lint runs it on every pull request)
//   node tools/ui-tells.mjs --list   the rules and their fixes
//
// Never deployed (tools/). Tests: node --test tools/ui-tells.test.mjs
import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import postcss from "postcss";

export const RULES = {
  "zoom-disabled": "Pinch-zoom is off. Take maximum-scale and user-scalable out of the viewport meta (16px text in inputs stops iOS zooming in on them).",
  "placeholder-label": "A placeholder is the only label. Add aria-label, aria-labelledby or a <label> (wrapping it, or for= its id).",
  "img-no-alt": "An image without alt. Say what it shows, or alt=\"\" when it's decoration.",
  "role-button-focus": "role=\"button\" that Tab can't reach. Use a <button>, or add tabindex=\"0\" (and Enter and Space to press it).",
  "focus-removed": "Outline removed with nothing in its place. Keep the :focus-visible ring, or show focus another way in the same rule (background, border, box-shadow, colour).",
  "transition-all": "Transition on every property. Name the properties that change (never width, height, top or left).",
  "reduced-motion": "This stylesheet animates forever but has no @media (prefers-reduced-motion: reduce) rule. Stop or calm the animation there.",
  "oops-error": "\"Oops\" / \"Something went wrong\" says nothing. Say what failed and what the person can do.",
  "buzzword-copy": "Marketing filler. Say plainly what it does, or cut it."
};

const OK_MARK = /ui-tells-ok:\s*([\w-]+)/g;
const BUZZ = /\b(seamless(?:ly)?|effortless(?:ly)?|supercharge[sd]?|unlock your|all in one place|game[- ]changer)\b/i;
const OOPS = /\boops\b|something went wrong/i;

/** 1-based line of each offset in src. */
function lineOf(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") starts.push(i + 1);
  return (at) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
}

/** Comments blanked out (their newlines kept, so lines still count right). */
const blank = (s) => s.replace(/[^\n]/g, " ");
const stripHtmlComments = (src) => src.replace(/<!--[\s\S]*?-->/g, blank);
const stripJsComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, blank)
  .replace(/(^|[\s;{}(),])\/\/.*$/gm, (m, pre) => pre + blank(m.slice(pre.length)));

/** The rules waved through on each line: line -> Set of rule ids. */
function marks(src) {
  const out = new Map();
  src.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(OK_MARK)) {
      if (!out.has(i + 1)) out.set(i + 1, new Set());
      out.get(i + 1).add(m[1]);
    }
  });
  return out;
}
const waved = (ok, rule, ...lines) => lines.some((n) => ok.get(n)?.has(rule));

/** A tag's attributes, names lower-cased (a JS string's \" read as "). */
export function attrs(text) {
  const out = {};
  for (const m of text.replace(/\\"/g, "\"").matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) {
    out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return out;
}

const TAG = /<(\/?)([a-zA-Z][\w-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const NATIVE = new Set(["button", "a", "input", "select", "textarea", "summary"]);
const TEXT_BOX = /^(|text|search|email|url|tel|password|number)$/;

/** The markup tells in HTML, or in the HTML a script writes. forIds: every label's for= on the site. */
export function checkMarkup(code, file, forIds = new Set()) {
  const found = [], at = lineOf(code);
  let labels = 0;
  for (const m of code.matchAll(TAG)) {
    const [, close, rawName, rest] = m, name = rawName.toLowerCase(), line = at(m.index);
    if (name === "label") { labels = Math.max(0, labels + (close ? -1 : 1)); continue; }
    if (close) continue;
    const a = attrs(rest);
    const say = (rule) => found.push({ file, line, rule });
    if (name === "meta" && a.name === "viewport" && /maximum-scale|user-scalable\s*=\s*(no|0)/i.test(a.content || "")) say("zoom-disabled");
    if (name === "img" && !("alt" in a)) say("img-no-alt");
    if (a.role === "button" && !NATIVE.has(name) && !("tabindex" in a)) say("role-button-focus");
    const box = name === "textarea" || (name === "input" && TEXT_BOX.test((a.type || "").toLowerCase()));
    if (box && "placeholder" in a && !labels && !a["aria-label"] && !a["aria-labelledby"] && !(a.id && forIds.has(a.id))) say("placeholder-label");
  }
  return found;
}

/** Words that should never reach the page: in a page's text, or a script's strings. */
export function checkCopy(code, file) {
  const found = [];
  code.split("\n").forEach((text, i) => {
    if (OOPS.test(text)) found.push({ file, line: i + 1, rule: "oops-error" });
    if (BUZZ.test(text)) found.push({ file, line: i + 1, rule: "buzzword-copy" });
  });
  return found;
}

const NONE = /^(none|0(px)?)$/i;
const SHOWS_FOCUS = /^(background|background-color|border|border-color|border-bottom|border-bottom-color|box-shadow|color|text-decoration|text-decoration-line)$/i;

/** One rule's tells: focus taken away, or a transition on everything. */
function checkCssRule(rule, file) {
  const found = [];
  const decls = (rule.nodes || []).filter((n) => n.type === "decl");
  const removes = decls.find((d) => (/^outline(-style)?$/i.test(d.prop) && NONE.test(d.value.trim())) || (/^outline-width$/i.test(d.prop) && /^0(px)?$/.test(d.value.trim())));
  // :focus on its own goes with the page's one :focus-visible ring (checked in checkCss); a rule
  // for focus may show it another way; a rule for the element itself takes the ring away for good
  const sel = (rule.selector || "").trim(), globalFocus = sel === ":focus", forFocus = /:focus/.test(sel);
  if (removes && !globalFocus && !(forFocus && decls.some((d) => SHOWS_FOCUS.test(d.prop) && !NONE.test(d.value.trim())))) {
    found.push({ file, line: removes.source.start.line, rule: "focus-removed", span: [rule.source.start.line - 1, rule.source.end.line] });
  }
  for (const d of decls) {
    if ((/^transition$/i.test(d.prop) && /(^|,)\s*all\b/i.test(d.value)) || (/^transition-property$/i.test(d.prop) && /\ball\b/i.test(d.value))) {
      found.push({ file, line: d.source.start.line, rule: "transition-all" });
    }
  }
  return found;
}

/** A stylesheet's tells. */
export function checkCss(src, file) {
  const root = postcss.parse(src, { from: file });
  let found = [], forever = null, reduced = false, ring = false, globalOff = null;
  root.walkAtRules(/media/i, (at) => { if (/prefers-reduced-motion/i.test(at.params)) reduced = true; });
  root.walkDecls(/^animation(-iteration-count)?$/i, (d) => { if (/\binfinite\b/i.test(d.value) && !forever) forever = d; });
  root.walkRules((rule) => {
    found = found.concat(checkCssRule(rule, file));
    const sel = rule.selector.trim();
    if (sel === ":focus-visible" && rule.some((d) => d.type === "decl" && /^outline$/i.test(d.prop) && !NONE.test(d.value.trim()))) ring = true;
    if (sel === ":focus" && rule.some((d) => d.type === "decl" && /^outline$/i.test(d.prop) && NONE.test(d.value.trim()))) globalOff = rule;
  });
  if (globalOff && !ring) found.push({ file, line: globalOff.source.start.line, rule: "focus-removed" });
  if (forever && !reduced) found.push({ file, line: forever.source.start.line, rule: "reduced-motion" });
  return found;
}

/** Findings in one file, less those waved through where they are. */
export function checkFile(file, src, forIds) {
  const ok = marks(src);
  let found;
  if (/\.css$/.test(file)) found = checkCss(src, file);
  else if (/\.html$/.test(file)) { const code = stripHtmlComments(src); found = [...checkMarkup(code, file, forIds), ...checkCopy(code, file)]; }
  else { const code = stripJsComments(src); found = [...checkMarkup(code, file, forIds), ...checkCopy(code, file)]; }
  return found.filter((f) => {
    const lines = f.span ? Array.from({ length: f.span[1] - f.span[0] + 1 }, (_, i) => f.span[0] + i) : [f.line, f.line - 1];
    return !waved(ok, f.rule, ...lines);
  }).map(({ span, ...f }) => f);
}

/** Every label's for= across the files (a script's box can be labelled by the page, and the other way round). */
export function labelFors(sources) {
  const ids = new Set();
  for (const src of sources) for (const m of src.replace(/\\"/g, "\"").matchAll(/<label\b[^>]*\bfor\s*=\s*["']([^"']+)["']/gi)) ids.add(m[1]);
  return ids;
}

/** The files that make the site: served pages, scripts and stylesheets, and the plain pages' builder. */
export function siteFiles() {
  return execFileSync("git", ["ls-files", "*.html", "*.css", "*.js", "tools/plain-pages.mjs"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => f && !/\.min\.js$/.test(f) && !/^(tools|tests|docs|node_modules)\//.test(f) || f === "tools/plain-pages.mjs");
}

function main() {
  if (process.argv.includes("--list")) {
    for (const [id, fix] of Object.entries(RULES)) console.log(id.padEnd(18) + " " + fix);
    return;
  }
  const files = siteFiles();
  const sources = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
  const forIds = labelFors(sources.values());
  const found = files.flatMap((f) => checkFile(f, sources.get(f), forIds));
  for (const f of found) console.log("::error file=" + f.file + ",line=" + f.line + "::[" + f.rule + "] " + RULES[f.rule]);
  console.log("Interface floor: " + files.length + " files, " + (found.length ? found.length + " to fix." : "nothing to fix."));
  if (found.length) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
