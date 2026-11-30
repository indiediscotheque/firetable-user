// tools/ui-tells.mjs: each rule finds its tell, passes what's fine, and can be
// waved through where it's meant. Never deployed (tools/). CI: the lint workflow.
//   node --test tools/ui-tells.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import { checkFile, labelFors, siteFiles, RULES } from "./ui-tells.mjs";

const rules = (file, src, forIds) => checkFile(file, src, forIds).map((f) => f.rule + ":" + f.line);

test("zoom-disabled: the viewport may not stop pinch-zoom", () => {
  assert.deepEqual(rules("a.html", '<meta name="viewport" content="width=device-width, maximum-scale=1" />'), ["zoom-disabled:1"]);
  assert.deepEqual(rules("a.html", '<meta name="viewport" content="width=device-width, user-scalable=no">'), ["zoom-disabled:1"]);
  assert.deepEqual(rules("a.html", '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />'), []);
});

test("placeholder-label: a text box needs a label of its own; aria-label, aria-labelledby, for= or a wrapping label all count", () => {
  const html = [
    '<input type="text" placeholder="Name">',
    '<input type="text" placeholder="Name" aria-label="Name">',
    '<input placeholder="Find" aria-labelledby="findLabel">',
    '<label>Email <input type="email" placeholder="you@example.com"></label>',
    '<input id="pw" type="password" placeholder="Password">',
    '<input type="checkbox" placeholder="odd but not a text box">',
    "<textarea placeholder=\"Chat a thing\"\n  id=\"newchat\"></textarea>"
  ].join("\n");
  assert.deepEqual(rules("a.html", html, new Set(["pw"])), ["placeholder-label:1", "placeholder-label:7"]);
  // in a script's HTML, the same; a label for= anywhere on the site counts
  assert.deepEqual(rules("a.js", "var h = '<input type=\"search\" placeholder=\"Filter\">' + '<input placeholder=\"x\" id=\"y\">';", labelFors(['<label for="y">Y</label>'])), ["placeholder-label:1"]);
});

test("img-no-alt: every picture says what it is, or alt=\"\" for decoration; a comment's <img> is no picture", () => {
  assert.deepEqual(rules("a.html", '<img src="logo.png" />\n<img src="x.png" alt="">\n<!-- <img src="old.png"> -->'), ["img-no-alt:1"]);
  assert.deepEqual(rules("a.js", "// the stand-in is swapped wherever it was put (inline styles, <img>)\nvar h = '<img src=\"' + esc(u) + '\" class=\"art\">';"), ["img-no-alt:2"]);
  assert.deepEqual(rules("a.js", "var h = '<img src=\"' + esc(u) + '\" alt=\"' + esc(a) + '\">';"), []);
});

test("role-button-focus: role=button needs a tab stop, unless it's a real control", () => {
  const js = [
    "'<span role=\"button\" class=\"x\">'",
    "'<span class=\"d-sheetlink\" role=\"button\" tabindex=\"0\">'",
    "'<a role=\"button\" href=\"#\">'"
  ].join("\n");
  assert.deepEqual(rules("a.js", js), ["role-button-focus:1"]);
});

test("focus-removed: outline away only where focus shows another way; the global :focus goes with a :focus-visible ring", () => {
  const css = [
    ".a:focus { outline: none; }",
    ".b:focus-visible { outline: none; background: var(--x); }",
    ".c { outline: 0; color: red; }",
    ".d:focus { outline: none; border-color: transparent; }",
    ".e:focus { outline: none; } /* ui-tells-ok: focus-removed: its row shows it */",
    ".f { &:focus { outline: none; box-shadow: 0 0 0 2px red; } }"
  ].join("\n");
  assert.deepEqual(rules("a.css", css), ["focus-removed:1", "focus-removed:3"]);
  assert.deepEqual(rules("a.css", ":focus { outline: none; }\n:focus-visible { outline: 2px solid red; }"), []);
  assert.deepEqual(rules("a.css", ":focus { outline: none; }"), ["focus-removed:1"], "no ring anywhere: keyboard users lose focus");
});

test("transition-all and reduced-motion", () => {
  assert.deepEqual(rules("a.css", ".a { transition: all 0.2s; }\n.b { transition: opacity 0.2s, transform 0.2s; }\n.c { transition-property: all; }"),
    ["transition-all:1", "transition-all:3"]);
  assert.deepEqual(rules("a.css", ".spin { animation: spin 1s linear infinite; }"), ["reduced-motion:1"]);
  assert.deepEqual(rules("a.css", ".spin { animation: spin 1s linear infinite; }\n@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }"), []);
  assert.deepEqual(rules("a.css", ".once { animation: pop 0.3s; }"), [], "once isn't forever");
});

test("oops-error and buzzword-copy: in a page's text and a script's strings, not its comments", () => {
  assert.deepEqual(rules("a.js", 'toast("Oops! Something went wrong.");\n// something went wrong here once\nvar ok = "Couldn\'t save that playlist. Try again.";'), ["oops-error:1"]);
  assert.deepEqual(rules("a.html", "<p>A seamless way to share music</p>\n<p>All in one place.</p>\n<p>Play songs together.</p>"), ["buzzword-copy:1", "buzzword-copy:2"]);
});

test("ui-tells-ok waves a rule through on its line or the line after, and only that rule", () => {
  assert.deepEqual(rules("a.js", "// ui-tells-ok: img-no-alt: a stand-in, swapped at once\nvar h = '<img src=\"x\">';"), []);
  assert.deepEqual(rules("a.js", "// ui-tells-ok: zoom-disabled: wrong rule\nvar h = '<img src=\"x\">';"), ["img-no-alt:2"]);
});

test("every rule has its fix written out", () => {
  for (const [id, fix] of Object.entries(RULES)) assert.ok(fix.length > 30, id);
});

test("the site itself passes", () => {
  const files = siteFiles();
  assert.ok(files.includes("index.html") && files.includes("css/looks.css") && files.includes("tools/plain-pages.mjs"), "pages, stylesheets and the plain pages' builder");
  assert.ok(!files.some((f) => /\.min\.js$/.test(f) || f.startsWith("tests/")), "not vendored or test code");
  const sources = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
  const forIds = labelFors(sources.values());
  assert.deepEqual(files.flatMap((f) => checkFile(f, sources.get(f), forIds)), []);
});
