/**
 * telemetry.js — what goes wrong and how fast the site feels, from real visits.
 *
 * Two kinds of report go straight to the room's database (its REST address,
 * with navigator.sendBeacon, so they leave even as the page closes and need
 * neither sign-in nor the Firebase library):
 *   - clientErrors: an error in this site's own scripts (message, file with
 *     its ?v= version, line, column, a short stack, the page, the browser).
 *     At most 5 a visit, each once; other sites' scripts (players, browser
 *     add-ons) aren't ours to fix and are left out. One of the site's own
 *     scripts that didn't load is said once ("A script didn't load"), and the
 *     errors that follow from it aren't sent; nor are those that follow the
 *     first error made while the page was still loading (a script that
 *     didn't run leaves every script after it without what it defines). A
 *     browser older than the site supports can't read its scripts at all:
 *     its first error is sent, marked as that, and the visitor is told
 *     (js/old-browser.js).
 *   - clientVitals: once a visit, the first time the page is hidden or
 *     closed, how fast it felt: largest paint, response to input (the
 *     slowest), layout shift, first paint and server response (the Web
 *     Vitals), Live or Discover, phone or computer. A paint is timed only
 *     while the page has been in view since it opened: a tab opened in the
 *     background paints when it's first looked at, minutes later, which says
 *     nothing of the site's speed (Google's Web Vitals leave those out too).
 * Robots' pages send neither (js/ft-connection.js tells them).
 * No user id, name or address goes with them: only whether someone's signed
 * in, and the browser's family and version. Anyone can add a report; only
 * the bot and supermods can read them, and the bot deletes them after two
 * weeks. The weekly Site health report (firetable-hostbot
 * tools/site-health.js) groups them and maps errors back to the source.
 *
 * And when one of the scripts every page starts with doesn't load, it says so
 * on the page, with a way to try again (js/load-note.js).
 *
 * Loaded right after config.js (it needs ftconfigs.firebase.databaseURL),
 * before Firebase and the site's other scripts, so their errors are caught. Written, and
 * minified (tools/minify.mjs), for any browser: it's what notices one too old.
 */
(function () {
  "use strict";
  var me = document.currentScript;
  var own = location.origin + "/";
  /** A script beside this one, for what the others can't say; tried again when it doesn't come either. */
  function beside(file, done, tries) {
    var s = document.createElement("script");
    s.src = String((me && me.src) || "js/telemetry.js").replace(/telemetry\.js.*$/, file);
    s.onload = done;
    s.onerror = function () { if (tries) setTimeout(function () { beside(file, done, tries - 1); }, 3000); };
    document.head.appendChild(s);
  }

  // One of the scripts every page starts with didn't load: the page can't
  // start, so it says so, with a way to try again (js/load-note.js). One
  // fetched later says so itself, where it was wanted, and the page starts
  // without one it doesn't wait for (async: js/analytics.js, which blockers stop).
  var stuck = false;
  function cantStart() {
    if (stuck) return;
    stuck = true;
    beside("load-note.js", function () {
      window.ftLoadNote.show("Part of the page didn't load, so the room can't start. Check your connection, then try again.");
    }, 3);
  }
  if (!window.ftconfigs) cantStart(); // config.js, which comes before this
  window.addEventListener("error", function (e) {
    var el = e.target;
    if (el && el.tagName === "SCRIPT" && !el.async && document.readyState === "loading" && String(el.src).indexOf(own) === 0) cantStart();
  }, true);

  var cfg = window.ftconfigs && window.ftconfigs.firebase;
  if (!cfg || !cfg.databaseURL || typeof navigator.sendBeacon !== "function") return;
  var parts = String(cfg.databaseURL).split("?"); // the test emulator's address has ?ns=
  var base = parts[0].replace(/\/+$/, "");
  var query = parts[1] ? "?" + parts[1] : "";

  /** Send one report (fire and forget). */
  function send(node, data) {
    data.at = { ".sv": "timestamp" };
    var url = base + "/" + node + ".json" + query;
    var body = JSON.stringify(data);
    // a plain-text body: no preflight, and the database reads it as JSON
    try { if (navigator.sendBeacon(url, body)) return; } catch (e) { /* fall through */ }
    try { fetch(url, { method: "POST", body: body, keepalive: true, mode: "no-cors" }); } catch (e) { /* nothing more to do */ }
  }

  /** "Chrome 140 / Android": the browser's family and major version, and the system. */
  function browser() {
    var ua = navigator.userAgent || "";
    var os = /iPhone|iPod/.test(ua) ? "iOS" : /iPad/.test(ua) ? "iPadOS" : /Android/.test(ua) ? "Android" : /CrOS/.test(ua) ? "ChromeOS" :
      /Mac OS X/.test(ua) ? (navigator.maxTouchPoints > 1 ? "iPadOS" : "macOS") : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "other";
    var names = { Edg: "Edge", OPR: "Opera", CriOS: "Chrome", FxiOS: "Firefox", SamsungBrowser: "Samsung" };
    var m = ua.match(/(Edg|OPR|SamsungBrowser|CriOS|FxiOS|Firefox|Chrome)\/(\d+)/);
    var safari = ua.match(/Version\/(\d+(?:\.\d+)?).*Safari/);
    var name = m ? (names[m[1]] || m[1]) + " " + m[2] : safari ? "Safari " + safari[1] : "other";
    return (name + " / " + os).slice(0, 60);
  }

  /** The page, without anything personal: the first parts of its address and #. */
  function page() {
    var path = location.pathname.split("/").slice(0, 3).join("/") || "/";
    var hash = (location.hash || "").split("/")[0];
    return (path + hash).slice(0, 80);
  }

  /** The site's version: the ?v= of the bundle firetable.js is in (tools/bundle.mjs), or its own (the deploy sets both from the file). */
  function version() {
    var s = document.querySelector('script[src*="js/app-core.js"], script[src*="js/firetable.js"]');
    var m = s && /[?&]v=([0-9A-Za-z._-]{1,20})/.exec(s.getAttribute("src"));
    return m ? m[1] : "";
  }

  function signedIn() { return !!(window.ftapi && window.ftapi.uid); }

  // A robot's page isn't a visit: a browser driven by a script (unless the
  // database is on this computer: the tests), or one that names itself a
  // robot (js/ft-connection.js knows the names, once it has run).
  var scripted = !!navigator.webdriver && !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(base);
  function robot() {
    if (scripted) return true;
    try { return !!(window.ftapi && window.ftapi.connection && window.ftapi.connection.named()); } catch (e) { return false; }
  }

  // Older than the site supports (tools/minify.mjs: Safari 15.4, and the Chrome
  // and Firefox of its day): told by two things every one of those has, not
  // by what the browser calls itself.
  var old = typeof Object.hasOwn !== "function" || typeof Array.prototype.at !== "function";
  var OLD = "This browser is older than the site supports";
  var told = false;
  /** Say so on the page (js/old-browser.js, beside this file), once. */
  function tellOld() {
    if (told) return;
    told = true;
    try { beside("old-browser.js", null, 0); } catch (e) { /* nothing more to do */ }
  }

  // ─── Errors ────────────────────────────────────────────────────────────────
  var sent = 0, seen = {};
  /** A path on this site ("js/chat.js?v=…"), or null for another site's file. */
  function ownFile(url) {
    url = String(url || "");
    if (!url) return "";
    return url.indexOf(own) === 0 ? url.slice(own.length) : null;
  }
  // one of the site's scripts didn't load, or didn't run while the page was
  // loading (or can't be read by this browser): what follows is its knock-on
  var broken = false;
  function report(message, file, line, col, stack) {
    if (sent >= 5 || broken || robot()) return;
    // a database key in the message (chatData/-Nx…/reactions) would make each its own error
    var m = String(message || "").replace(/\/-[A-Za-z0-9_-]{19}(?![A-Za-z0-9_-])/g, "/<key>").slice(0, 300);
    // "Script error.": another site's script, and the browser won't say what
    if (!m || /^(Uncaught )?Script error\.?$/i.test(m)) return;
    // the browser putting off a resize to the next frame: harmless, and nothing to fix
    if (/ResizeObserver loop/i.test(m)) return;
    var f = ownFile(file);
    if (f === null) return;
    // no file (a promise turned down): only when its stack passes through this site
    if (!f && stack && String(stack).indexOf(own) === -1) return;
    var key = m + "|" + f + "|" + line + "|" + col;
    if (seen[key]) return;
    seen[key] = true;
    sent++;
    if (old) {
      m = (OLD + ": " + m).slice(0, 300);
      tellOld();
    }
    if (old || document.readyState === "loading") broken = true;
    var st = String(stack || "").split(own).join("").slice(0, 800);
    send("clientErrors", {
      m: m, f: f.slice(0, 120), l: Math.max(0, line | 0), c: Math.max(0, col | 0), st: st,
      p: page(), b: browser(), v: version(), u: signedIn()
    });
  }
  window.addEventListener("error", function (e) {
    if (e.target && e.target !== window) return; // a picture or file that didn't load
    report(e.message, e.filename, e.lineno, e.colno, e.error && e.error.stack);
  });
  // one of the site's scripts that didn't load (the connection dropped, the
  // host was busy): said once, and the errors it causes in the scripts after
  // it (everything they'd have defined is missing) aren't sent
  window.addEventListener("error", function (e) {
    var el = e.target;
    if (!el || el.tagName !== "SCRIPT" || !ownFile(el.src)) return;
    report("A script didn't load", el.src, 0, 0, "");
    broken = true;
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    // a fetch or player the site stopped on purpose
    if (r && (r.name === "AbortError" || /signal is aborted/i.test(r.message || ""))) return;
    var message = r && r.message ? (r.name ? r.name + ": " : "") + r.message : String(r);
    var stack = r && r.stack ? String(r.stack) : "";
    // where in this site's scripts it went wrong: the first of its frames that's ours
    var frame = /(https?:\/\/[^\s)]+?):(\d+):(\d+)/g, at = null, any = false, x;
    while ((x = frame.exec(stack))) {
      any = true;
      if (x[1].indexOf(own) === 0) { at = x; break; }
    }
    // only other sites' frames: theirs, unless the database turned down a write of ours
    if (any && !at && !/permission.?denied/i.test(message)) return;
    report("Unhandled: " + message, at ? at[1] : "", at ? at[2] : 0, at ? at[3] : 0, at ? stack : "");
  });

  // ─── How fast it felt (Web Vitals) ─────────────────────────────────────────
  var v = { lcp: null, fcp: null, inp: null, cls: 0, ttfb: null };
  function watch(type, fn, opts) {
    try {
      var o = { type: type, buffered: true };
      for (var k in opts) o[k] = opts[k];
      new PerformanceObserver(function (list) { list.getEntries().forEach(fn); }).observe(o);
    } catch (e) { /* this browser doesn't measure it */ }
  }
  // When the page was first out of view (0: opened in a background tab): no
  // paint after that is timed. And a page the browser got ready before the
  // click (prerendering) is timed from the click.
  var hiddenAt = document.visibilityState === "hidden" && !document.prerendering ? 0 : Infinity;
  try {
    performance.getEntriesByType("visibility-state").forEach(function (e) { if (e.name === "hidden") hiddenAt = Math.min(hiddenAt, e.startTime); });
  } catch (e) { /* this browser keeps no such record */ }
  document.addEventListener("visibilitychange", function (e) {
    if (document.visibilityState === "hidden") hiddenAt = Math.min(hiddenAt, e.timeStamp);
  }, true);
  var nav = null;
  try { nav = performance.getEntriesByType("navigation")[0] || null; } catch (e) { /* no navigation timing */ }
  var clicked = (nav && nav.activationStart) || 0;
  /** When a paint came, for one made while the page had been in view all along; null otherwise. */
  function inView(e) { return e.startTime < hiddenAt ? Math.max(0, e.startTime - clicked) : null; }
  watch("largest-contentful-paint", function (e) { var t = inView(e); if (t !== null) v.lcp = t; });
  watch("paint", function (e) { var t = e.name === "first-contentful-paint" ? inView(e) : null; if (t !== null) v.fcp = t; });
  // layout shift: the worst burst (shifts under 1 s apart, 5 s at most), as Google counts it
  var burst = 0, burstStart = 0, lastShift = 0;
  watch("layout-shift", function (e) {
    if (e.hadRecentInput) return;
    if (burst && e.startTime - lastShift < 1000 && e.startTime - burstStart < 5000) burst += e.value;
    else { burst = e.value; burstStart = e.startTime; }
    lastShift = e.startTime;
    if (burst > v.cls) v.cls = burst;
  });
  // response to input: the slowest tap, click or key press
  watch("event", function (e) {
    if (e.interactionId && (v.inp === null || e.duration > v.inp)) v.inp = e.duration;
  }, { durationThreshold: 40 });
  watch("first-input", function (e) { if (v.inp === null || e.duration > v.inp) v.inp = e.duration; });
  if (nav && nav.responseStart > 0) v.ttfb = Math.max(0, nav.responseStart - clicked);

  var flushed = false;
  function flush() {
    if (flushed || robot()) return;
    flushed = true;
    var out = { view: document.body && document.body.classList.contains("ft-discover") ? "discover" : "live",
      mob: !!(window.matchMedia && matchMedia("(pointer: coarse)").matches), b: browser(), v: version(), u: signedIn() };
    ["lcp", "fcp", "inp", "ttfb"].forEach(function (k) { if (typeof v[k] === "number" && v[k] >= 0) out[k] = Math.min(600000, Math.round(v[k])); });
    out.cls = Math.min(100, Math.round(v.cls * 1000) / 1000);
    send("clientVitals", out);
  }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });
  window.addEventListener("pagehide", flush);
})();
