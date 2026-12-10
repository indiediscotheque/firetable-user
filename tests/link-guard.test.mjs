// Unit tests for "Open this link?" (js/link-guard.js, its stand-in and click
// handler in js/lazy.js): which chat links ask before they open, what the
// dialog says about a link, and Google Safe Browsing's answers through
// api/safebrowsing.php (stood in for here). Also pictures in chat being on
// by default (js/settings.js). They run the site's own code in the page, as
// unit.test.mjs does. No emulator needed.
//   cd tests && npm ci && node --test link-guard.test.mjs
// Never deployed. CI: .github/workflows/smoke.yml (npm run unit)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { policy, config, serveSite, launchOptions, openPage } from "./harness.mjs";

let browser, page, server;
const errors = [];
const lookups = [];
// What the stand-in api/safebrowsing.php answers, by the link asked about
const ANSWERS = {
  "https://phish.test/login": [200, { checked: true, threats: ["SOCIAL_ENGINEERING", "MALWARE"] }],
  "https://down.test/": [502, { error: "Google answered: error 503" }],
  "https://notsetup.test/": [501, { error: "Link checks aren't set up on this server (no Safe Browsing key)." }]
};

before(async () => {
  const site = await serveSite({ csp: policy(), configJs: config("demo-unit") });
  server = site.server;
  browser = await chromium.launch(launchOptions());
  page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/\/api\/safebrowsing\.php/, (route) => {
    const url = new URL(route.request().url()).searchParams.get("url");
    lookups.push(url);
    const [status, body] = ANSWERS[url] || [200, { checked: true, threats: [] }];
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  await openPage(page, site.SITE);
  await page.waitForFunction(() => window.firetable && firetable.started && firetable.linkGuard, null, { timeout: 30000 });
  // as js/lazy.js loads it once the page has settled
  await page.evaluate(() => ftLazy.own("linkguard-js", "js/link-guard.js"));
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** Run fn(...args) in the page; returns its (serializable) result. */
const run = (fn, ...args) => page.evaluate(([src, a]) => (0, eval)("(" + src + ")")(...a), [fn.toString(), args]);

/** Click a link in a chat line, as posted; whether the click was kept from opening it, and the dialog as it then is. */
const clickChatLink = (txt) => run(async (t) => {
  const box = document.body; // the chat itself is set aside while signed out (js/users.js)
  const line = document.createElement("div");
  line.className = "chatText";
  line.innerHTML = firetable.ui.formatChatText(t);
  box.appendChild(line);
  let stopped = null;
  const watch = (e) => { stopped = e.defaultPrevented; e.preventDefault(); }; // after the guard: never really opens
  document.addEventListener("click", watch);
  line.querySelector("a").click();
  document.removeEventListener("click", watch);
  line.remove();
  await new Promise((r) => setTimeout(r, 300)); // Safe Browsing's (stood-in) answer
  const dlg = document.getElementById("lg-box");
  const out = { stopped, open: !!(dlg && dlg.open) };
  if (out.open) {
    const $ = (id) => document.getElementById(id);
    Object.assign(out, {
      title: $("lg-title").textContent, host: $("lg-host").textContent, url: $("lg-url").textContent,
      notes: [...document.querySelectorAll("#lg-notes li")].map((li) => li.className.replace("lg-note lg-note-", "")),
      verdict: $("lg-verdict").hidden ? null : $("lg-verdict").textContent, verdictClass: $("lg-verdict").className,
      openText: $("lg-open").textContent, openHref: $("lg-open").href, openRel: $("lg-open").rel, openTarget: $("lg-open").target,
      danger: $("lg-open").classList.contains("redbutt"), always: !$("lg-alwaysLine").hidden, focus: document.activeElement && document.activeElement.id
    });
  }
  return out;
}, txt);

const closeDialog = () => run(() => { const d = document.getElementById("lg-box"); if (d && d.open) d.close(); });

test("linkGuard.asks: well-known sites, the chat's picture hosts and this site open straight away; anywhere else asks", async () => {
  const r = await run(() => {
    const links = {
      "https://www.youtube.com/watch?v=abc": false, "https://music.youtube.com/x": false, "https://youtu.be/abc": false,
      "https://artist.bandcamp.com/album/x": false, "https://open.spotify.com/track/1": false, "https://en.wikipedia.org/wiki/Disco": false,
      "https://i.imgur.com/a.png": false, "https://imgur.com/AbC1234": false, [location.origin + "/?list=a.b"]: false,
      "https://example.com/": true, "http://203.0.113.9/x": true, "https://bit.ly/abc": true,
      "https://soundcloud.com.evil.test/a": true, "https://evilsoundcloud.com/a": true,
      "https://www.youtube.com/redirect?q=https%3A%2F%2Fevil.test": true, "https://out.reddit.com/t3_x?url=https%3A%2F%2Fevil.test": true,
      "https://en.wikipedia.org/w/index.php?title=x&returnto=https://evil.test": true,
      "mailto:someone@example.com": false, "javascript:alert(1)": false, "": false
    };
    return Object.keys(links).map((h) => [h, firetable.linkGuard.asks(h), links[h]]);
  });
  for (const [href, got, want] of r) assert.equal(got, want, href);
});

test("linkGuard.notes: what the dialog says about a link, most serious first", async () => {
  const r = await run(() => {
    const kinds = (h) => firetable.linkGuard.notes(h).map((n) => n.kind);
    return {
      plain: kinds("https://example.com/page"),
      program: kinds("https://example.com/free-nitro.EXE"),
      apk: kinds("https://files.example.com/app.apk?x=1"),
      borrowed: [kinds("https://soundcloud-login.com/"), kinds("https://steamcommunlty.com/gift"), kinds("https://discord.gift-nitro.ru/")],
      real: [kinds("https://pineapple.com/"), kinds("https://steamcommunity.com/id/x"), kinds("https://www.google.co.uk/maps"), kinds("https://discord.gg/abc"),
        kinds("https://www.youtube.com/watch?v=a"), kinds("https://youtubers-club.example/")],
      alphabet: kinds("https://p\u0430ypal.com/"), // a Cyrillic "а"
      short: kinds("https://bit.ly/abc"),
      bounce: kinds("https://www.youtube.com/redirect?q=https://evil.test"),
      ip: kinds("http://203.0.113.9:8080/x"),
      ipv6: kinds("https://[2001:db8::1]/"),
      text: firetable.linkGuard.notes("https://soundcloud-login.com/")[0].text
    };
  });
  assert.deepEqual(r.plain, []);
  assert.deepEqual(r.program, ["program"]);
  assert.deepEqual(r.apk, ["program"]);
  assert.deepEqual(r.borrowed, [["borrowed"], ["borrowed"], ["borrowed"]]);
  assert.deepEqual(r.real, [[], [], [], [], [], ["borrowed"]], "real sites, and words that only contain a name, aren't flagged; a word starting with one is");
  assert.deepEqual(r.alphabet, ["alphabet"]);
  assert.deepEqual(r.short, ["short"]);
  assert.deepEqual(r.bounce, ["bounce"]);
  assert.deepEqual(r.ip, ["ip", "http", "port"]);
  assert.deepEqual(r.ipv6, ["ip"]);
  assert.equal(r.text, "Its name has “soundcloud” in it, but it isn't that site.");
});

test("linkGuard.verdict: api/safebrowsing.php's answers, read", async () => {
  const r = await run(() => {
    const v = firetable.linkGuard.verdict;
    return [
      v(200, { checked: true, threats: [] }), v(200, { checked: true, threats: ["MALWARE", "NEW_KIND"] }),
      v(501, { error: "not set up" }), v(502, { error: "Google said no." }), v(200, {}), v(429, null)
    ];
  });
  assert.deepEqual(r, [
    { state: "clean", threats: [] }, { state: "listed", threats: ["MALWARE"] }, { state: "off", threats: [] },
    { state: "failed", threats: [], why: "Google said no." }, { state: "failed", threats: [], why: "it answered 200" },
    { state: "failed", threats: [], why: "it answered 429" }
  ]);
});

test("chat: a link to a well-known site opens as it is, with no dialog and no lookup", async () => {
  lookups.length = 0;
  const r = await clickChatLink("listen https://www.youtube.com/watch?v=abc");
  assert.deepEqual(r, { stopped: false, open: false });
  assert.deepEqual(lookups, []);
});

test("chat: a link to another site asks first, shows where it goes, and what Safe Browsing knows", async () => {
  lookups.length = 0;
  const r = await clickChatLink("look at https://example.com/some/page?x=1 ok");
  await closeDialog();
  assert.equal(r.stopped, true, "the link didn't open");
  assert.equal(r.open, true);
  assert.equal(r.title, "Open this link?");
  assert.equal(r.host, "example.com");
  assert.equal(r.url, "https://example.com/some/page?x=1");
  assert.deepEqual(r.notes, []);
  assert.match(r.verdict, /^Google Safe Browsing knows of no problems with this site/);
  assert.equal(r.verdictClass, "lg-verdict is-clean");
  assert.deepEqual([r.openText, r.openHref, r.openRel, r.openTarget, r.danger, r.always], ["Open link", "https://example.com/some/page?x=1", "noopener noreferrer", "_blank", false, true]);
  assert.equal(r.focus, "lg-cancel", "Cancel has the focus, so Enter doesn't open it");
  assert.deepEqual(lookups, ["https://example.com/some/page?x=1"]);
});

test("chat: a site Safe Browsing lists turns the dialog into a warning", async () => {
  const r = await clickChatLink("free nitro https://phish.test/login");
  await closeDialog();
  assert.equal(r.title, "This link is dangerous");
  assert.equal(r.verdict, "Google Safe Browsing lists this as a deceptive site (phishing): it may try to get your password or card details, and as a site that spreads harmful software.");
  assert.equal(r.verdictClass, "lg-verdict is-listed");
  assert.deepEqual([r.openText, r.danger, r.always, r.focus], ["Open anyway", true, false, "lg-cancel"]);
});

test("chat: a check that failed says so and tries again; one not set up says nothing", async () => {
  lookups.length = 0;
  const failed = await clickChatLink("https://down.test/");
  const again = await run(async () => {
    document.getElementById("lg-retry").click();
    await new Promise((r) => setTimeout(r, 300));
    return document.getElementById("lg-verdict").textContent;
  });
  await closeDialog();
  assert.equal(failed.verdict, "Couldn't check it with Google Safe Browsing (Google answered: error 503). Try again");
  assert.match(again, /^Couldn't check it/);
  assert.deepEqual(lookups, ["https://down.test/", "https://down.test/"], "a failed check is asked again, not kept");
  const off = await clickChatLink("https://notsetup.test/");
  await closeDialog();
  assert.equal(off.verdict, null);
  assert.equal(off.title, "Open this link?");
});

test("chat: \"Open links to … without asking\" remembers the site; Settings forgets it; the setting turns asking off", async () => {
  await clickChatLink("https://friend.example.org/mix");
  const r = await run(async () => {
    document.getElementById("lg-always").checked = true;
    const open = document.getElementById("lg-open");
    open.addEventListener("click", (e) => e.preventDefault(), { once: true }); // never really opens
    open.click();
    await new Promise((r) => setTimeout(r, 50));
    const G = firetable.linkGuard;
    const out = {
      closed: !document.getElementById("lg-box").open,
      saved: G.trustedSites(), asksNow: G.asks("https://friend.example.org/other"), otherSub: G.asks("https://x.friend.example.org/"),
      forgetShown: !document.getElementById("linkTrustForget").hidden
    };
    document.getElementById("linkTrustForget").click();
    out.afterForget = [G.trustedSites(), G.asks("https://friend.example.org/other"), document.getElementById("linkTrustForget").hidden];
    const toggle = document.getElementById("linkAskToggle");
    out.toggleOn = toggle.checked;
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
    out.off = [firetable.linkAsk, localStorage[STORAGE.linkAsk], G.asks("https://example.com/")];
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
    out.on = G.asks("https://example.com/");
    return out;
  });
  assert.deepEqual(r, {
    closed: true, saved: ["friend.example.org"], asksNow: false, otherSub: true, forgetShown: true,
    afterForget: [[], true, true], toggleOn: true, off: [false, "false", false], on: true
  });
});

test("chat: a short link, a bare address or a program can't be set to always open", async () => {
  for (const link of ["https://bit.ly/abc", "http://203.0.113.9/x", "https://example.com/setup.exe"]) {
    const r = await clickChatLink(link);
    await closeDialog();
    assert.equal(r.always, false, link);
  }
});

test("settings: pictures in chat are on by default, once even on a device that saved the old default", async () => {
  const r = await run(() => ({ on: firetable.showImages, box: document.getElementById("showImagesToggle").checked, once: localStorage[STORAGE.showImagesOn] }));
  assert.deepEqual(r, { on: true, box: true, once: "1" });
});

test("no errors in the page", () => {
  assert.deepEqual(errors, []);
});
