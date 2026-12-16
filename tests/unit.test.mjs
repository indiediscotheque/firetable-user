// Unit tests of what the site must never get wrong (CLAUDE.md, "Tests"): what
// people type or name is shown as text, never run as markup (escaping, the
// chat formatter, links, pictures, keys, a playlist's rows). They run the
// site's own code, loaded as the site loads it (index.html, under the real
// Content-Security-Policy), so nothing is copied or built. No emulator needed.
//   cd tests && npm ci && npm run unit
// Never deployed. CI: .github/workflows/smoke.yml
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { policy, config, serveSite, launchOptions, openPage } from "./harness.mjs";

let browser, page, server, SITE;
const errors = [];

before(async () => {
  const site = await serveSite({ csp: policy(), configJs: config("demo-unit") });
  server = site.server;
  SITE = site.SITE;
  browser = await chromium.launch(launchOptions());
  page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await openPage(page, site.SITE);
  await page.waitForFunction(() => window.firetable && firetable.started && firetable.parser && typeof linkifyStr === "function", null, { timeout: 30000 });
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** Run fn(...args) in the page; returns its (serializable) result. */
const run = (fn, ...args) => page.evaluate(([src, a]) => (0, eval)("(" + src + ")")(...a), [fn.toString(), args]);
/** formatChatText in a scratch element: the HTML, plus what the browser made of it. */
const chat = (txt, showImages = false) => run((t, si) => {
  const was = firetable.showImages;
  firetable.showImages = si;
  const html = firetable.ui.formatChatText(t);
  firetable.showImages = was;
  const box = document.createElement("div");
  box.innerHTML = html; // parsed, never attached: nothing loads or runs
  const handlers = [...box.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => a.name)).filter((n) => /^on/i.test(n));
  return {
    html, text: box.textContent, handlers,
    tags: [...box.querySelectorAll("*")].map((el) => el.tagName.toLowerCase()),
    links: [...box.querySelectorAll("a")].map((a) => ({ href: a.getAttribute("href"), target: a.target, rel: a.rel })),
    imgs: [...box.querySelectorAll("img")].map((i) => i.getAttribute("src"))
  };
}, txt, showImages);

// ─── Escaping ────────────────────────────────────────────────────────────────

test("htmlEscape escapes every markup character", async () => {
  assert.equal(await run(() => firetable.utilities.htmlEscape(`<a href="x" onclick='y'>&</a>`)),
    "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  assert.equal(await run(() => firetable.utilities.htmlEscape(5)), "5");
});

test("decodeEntities decodes text without making elements", async () => {
  const r = await run(() => {
    const out = firetable.utilities.decodeEntities("Rock &amp; Roll &lt;img src=x onerror=alert(1)&gt; &#39;hi&#39;");
    return { out, plain: firetable.utilities.decodeEntities("no entities"), nul: firetable.utilities.decodeEntities(null) };
  });
  assert.equal(r.out, "Rock & Roll <img src=x onerror=alert(1)> 'hi'");
  assert.equal(r.plain, "no entities");
  assert.equal(r.nul, "");
});

// ─── The chat formatter ──────────────────────────────────────────────────────

test("chat: markup people type is shown as text, never as elements", async () => {
  for (const attack of [
    `<script>alert(1)</script>`,
    `<img src=x onerror=alert(1)>`,
    `<svg onload=alert(1)>`,
    `&lt;img src=x onerror=alert(1)&gt;`,
    `"><img src=x onerror=alert(1)>`,
    `<a href="javascript:alert(1)">click</a>`,
    `**<b onmouseover=alert(1)>bold</b>**`,
    "`<img src=x onerror=alert(1)>`",
    `<iframe src="https://evil.example"></iframe>`
  ]) {
    const r = await chat(attack);
    assert.deepEqual(r.handlers, [], attack + " → " + r.html);
    assert.ok(!r.tags.some((t) => ["script", "img", "svg", "iframe"].includes(t)), attack + " → " + r.html);
    assert.ok(!r.links.some((l) => /^javascript:/i.test(l.href || "")), attack + " → " + r.html);
  }
});

test("chat: links open safely in a new tab, untouched by markdown", async () => {
  const r = await chat("see https://example.com/a_b_c*d*e and www.example.org");
  assert.deepEqual(r.links.map((l) => l.href), ["https://example.com/a_b_c*d*e", "http://www.example.org"]);
  for (const l of r.links) {
    assert.equal(l.target, "_blank");
    assert.match(l.rel, /noopener/);
  }
  assert.ok(!/<em>/.test(r.html), "no markdown inside the URL");
});

test("chatImages.src: http(s) images on trusted image hosts only", async () => {
  const r = await run(() => [
    "https://i.imgur.com/a.JPG", "http://i.redd.it/b.gif?x=1", "https://upload.wikimedia.org/c.png#f", "https://media.tenor.com/d.webp", "https://i1.sndcdn.com/e.avif",
    "https://imgur.com/AbC1234", "https://i.imgur.com/AbC1234.gifv", "https://imgur.com/a/AbC1234",
    "https://giphy.com/gifs/cat-dance-xT9IgG50Fb7Mi0prBC", "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
    "https://pbs.twimg.com/media/Fab123?format=jpg&name=small", "https://pbs.twimg.com/media/Fab123", "https://pbs.twimg.com/media/Fab123?format=exe",
    "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafk@jpeg", "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafk",
    "https://images.unsplash.com/photo-1", "https://f4.bcbits.com/img/a1_10.jpg", "https://is1-ssl.mzstatic.com/image/thumb/x/600x600bb.jpg",
    "https://wsrv.nl/?url=evil.test/a.jpg&output=webp", "https://wsrv.nl/a.png",
    "https://cdn.discordapp.com/attachments/1/2/c.png?ex=1", location.origin + "/img/idlogo.png",
    "javascript:alert(1)//.png", "data:image/png;base64,AAAA", "ftp://i.imgur.com/e.png", "https://i.imgur.com/page", "not a url", ""
  ].map((u) => firetable.chatImages.src(u)));
  assert.deepEqual(r, [
    "https://i.imgur.com/a.JPG", "http://i.redd.it/b.gif?x=1", "https://upload.wikimedia.org/c.png#f", "https://media.tenor.com/d.webp", "https://i1.sndcdn.com/e.avif",
    "https://i.imgur.com/AbC1234.jpg", "https://i.imgur.com/AbC1234.gif", null,
    "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif", "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
    "https://pbs.twimg.com/media/Fab123?format=jpg&name=small", null, null,
    "https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/bafk@jpeg", null,
    "https://images.unsplash.com/photo-1", "https://f4.bcbits.com/img/a1_10.jpg", "https://is1-ssl.mzstatic.com/image/thumb/x/600x600bb.jpg",
    "https://wsrv.nl/?url=evil.test/a.jpg&output=webp", "https://wsrv.nl/a.png",
    "https://cdn.discordapp.com/attachments/1/2/c.png?ex=1", r[21],
    null, null, null, null, null, null
  ]);
  assert.match(r[21] || "", /\/img\/idlogo\.png$/, "this site's own pictures show");
});

test("chatImages.src: a picture on any other host comes through wsrv.nl, lookalikes included; a page there stays a link", async () => {
  const r = await run(() => [
    "https://example.com/cat.png", "http://evil.test/a.gif?x=1&y=\"2\"", "https://imgur.com.evil.test/a.png", "https://evilimgur.com/a.png",
    "https://i.imgur.com@evil.test/a.png", "https://user:pw@i.imgur.com/a.png", "https://x.fastly.net/a.SVG", "https://evil.test/page",
    "https://evil.test/gifs/cat-xT9IgG50Fb7Mi0prBC", "https://i.imgur.com./a.png", "https://I.IMGUR.COM/a.png"
  ].map((u) => firetable.chatImages.src(u)));
  const via = (u) => "https://wsrv.nl/?w=1200&h=800&fit=inside&we&n=-1&url=" + encodeURIComponent(u);
  assert.deepEqual(r, [
    via("https://example.com/cat.png"), via("http://evil.test/a.gif?x=1&y=%222%22"), via("https://imgur.com.evil.test/a.png"), via("https://evilimgur.com/a.png"),
    null, null, via("https://x.fastly.net/a.SVG"), null,
    null, "https://i.imgur.com./a.png", "https://i.imgur.com/a.png"
  ]);
  assert.ok(r.filter(Boolean).every((u) => !/["'<> ]/.test(u)), "safe in an attribute");
});

test("chat: a hosted image links to the page posted, shows the picture, and loads privately", async () => {
  const r = await chat("look https://imgur.com/AbC1234", true);
  assert.deepEqual(r.imgs, ["https://i.imgur.com/AbC1234.jpg"]);
  assert.equal(r.links[0].href, "https://imgur.com/AbC1234");
  assert.match(r.html, /referrerpolicy="no-referrer"/);
  assert.match(r.html, /loading="lazy"/);
  assert.match(r.html, /alt="Image from imgur.com"/);
});

test("strip: drops tags and decodes entities", async () => {
  assert.equal(await run(() => firetable.ui.strip("<b>Hi</b> &amp; <i>bye</i>")), "Hi & bye");
});

// ─── Keys ────────────────────────────────────────────────────────────────────

test("isSafeKey: push-style keys only", async () => {
  const r = await run(() => ["-Nabc_09XYZ", "a", "x,*", 'a"b', "a b", "a/b", "a<b", "", "k".repeat(65), 5, null]
    .map((k) => ftapi.utilities.isSafeKey(k)));
  assert.deepEqual(r, [true, true, false, false, false, false, false, false, false, false, false]);
});

// ─── A playlist's rows ───────────────────────────────────────────────────────

test("a playlist row (queue-rows.js): Title · Artist, its place, tags, length and actions, every value escaped", async () => {
  const r = await run(() => {
    const box = document.createElement("div");
    box.innerHTML = firetable.ui.queueRowHTML("k1", { type: 1, cid: "abc<\"x", name: "Röyksopp - Running <b>(Remix)</b>", duration: "3:05", flagged: { code: 9, date: 0 } }, false, 1);
    const row = box.firstChild;
    return {
      key: row.getAttribute("data-key") + "|" + row.getAttribute("data-cid") + "|" + row.getAttribute("data-tags") + "|" + row.getAttribute("data-broken") + "|" + row.getAttribute("data-track-seconds"),
      shown: row.querySelector(".q-title").textContent + " · " + row.querySelector(".q-artist").textContent,
      tags: [...row.querySelectorAll(".q-tag")].map((t) => t.textContent).join(","),
      len: row.querySelector(".trackDuration").textContent,
      flag: row.querySelector("button.track-warning").textContent.trim(),
      acts: [...row.querySelectorAll(".row-icon")].map((b) => b.classList[2]).join(","),
      bold: row.querySelectorAll("b").length
    };
  });
  assert.equal(r.key, 'k1|abc<"x|Röyksopp - Running <b>(Remix)</b>|1|185');
  assert.equal(r.shown, "Running <b>(Remix)</b> · Röyksopp");
  assert.equal(r.tags, "Next,Low audio,Remix");
  assert.equal(r.len, "3:05");
  assert.equal(r.flag, "disc_full");
  assert.equal(r.acts, "deletesong,histeal,tracklink-btn,bottomsongs,closeeditor,bumpsongs,row-more", "no ⇄ without a swap");
  assert.equal(r.bold, 0, "a name is text, never markup");
});

test("no page errors while the site loaded and ran these", () => {
  assert.deepEqual(errors, []);
});
