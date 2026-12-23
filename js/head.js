/**
 * head.js — what must happen before the first paint, in one small request
 * (it blocks the page, so it stays short; README "light mode" explains it):
 * 1. iPhone/iPad viewport: maximum-scale=1 so tapping a field doesn't zoom.
 * 2. Light mode (ftLook): data-look="light" on <html>, and the color-scheme
 *    and theme-color metas (before this in <head>), so even the blank page
 *    before the stylesheets is the right colour. The stage, the full-screen
 *    player and the Turntable theme stay dark (css/looks.css, js/ttskin.js);
 *    the email theme is light (js/olskin.js).
 * 4. The chat in its own window (?popout=chat, js/popout.js): html.popout
 *    and its stylesheet (css/popout.css), so the window paints as just the
 *    chat. (Below 3 in the file, but it runs first: a popped-out chat has no
 *    columns to fold.)
 * 3. The left column folded into a toolbar (js/rail.js): where it was left
 *    folded, or, with no choice kept, on a smaller computer screen with a
 *    mouse once this device has signed in, html.rail and its stylesheet
 *    (css/rail.css), so the page paints folded. And Discover's right column
 *    folded to a strip where it was left so (html.side-shut, js/side-panel.js).
 * 5. Stylesheets: the dialogs' turned on once it's here, and one the web host
 *    refused (it limits how fast one address may ask) asked for again.
 * 6. html.known on a device someone has signed in on, or has put Discover's
 *    "what this place is" away on, so it isn't painted there and taken back.
 * 7. The home page's Discover, filled in when it was built (<html data-home>,
 *    tools/plain-pages.mjs), from the first paint for whoever gets Discover
 *    (js/discover.js init decides the same), with its large cover fetched
 *    first. Without it a visitor saw Live's empty stage until every script had run.
 * 8. Live laid out from the first paint as it will be once sign-in has
 *    answered: a visitor's (#mainGrid.login, the welcome under the stage) on a
 *    device nobody has signed in on, else a member's with the tab they left
 *    open. It waited for the answer, and then moved everything on the page.
 * Runs before storage.js, so it reads localStorage itself.
 */

// ── 1. The viewport on iPhone and iPad ──
(function () {
  var vp = document.querySelector('meta[name="viewport"]');
  if (vp && /interactive-widget/.test(vp.getAttribute("content") || "") &&
      (/iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))) {
    vp.setAttribute("content", "width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content");
  }
})();

// ── 2. Light mode ──
var ftLook = (function () {
  "use strict";

  var KEY = "firetableLook"; // STORAGE.look in js/constants.js
  var PREFS = ["dark", "light", "auto"];
  var BAR = { dark: "#181818", light: "#f1eee8" }; // the browser's bar: --color-bg in each look
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
  var listeners = [];
  var scheme = document.querySelector('meta[name="color-scheme"]');
  var bar = document.querySelector('meta[name="theme-color"]');

  function read() {
    var v = null;
    try { v = window.localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
    return PREFS.indexOf(v) === -1 ? "dark" : v;
  }
  var pref = read();

  /** "light" or "dark": what the page wants, before the Turntable theme has its say. */
  function wanted() {
    if (pref === "auto") return media && media.matches ? "light" : "dark";
    return pref;
  }

  /** A theme that's on has its own look whatever the choice: Turntable dark, the email theme (js/olskin.js) light, or dark when its own Dark mode is on. */
  function themed() {
    var c = document.body && document.body.classList;
    return !c ? null : c.contains("tt-skin") ? "dark" : c.contains("ol-skin") ? (c.contains("ol-dark") ? "dark" : "light") : null;
  }

  /** Put the look on the page: data-look on <html>, the browser's bar colour, every control's state. */
  function apply() {
    var look = themed() || wanted();
    if (look === "light") root.setAttribute("data-look", "light");
    else root.removeAttribute("data-look");
    // the browser's own drawing (the blank page before the stylesheets, scrollbars,
    // form controls) and its bar, in the same look
    if (scheme) scheme.setAttribute("content", look);
    if (bar) bar.setAttribute("content", BAR[look]);
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](wanted(), pref); } catch (e) { /* one control's trouble isn't the page's */ }
    }
    return look;
  }

  function set(p) {
    if (PREFS.indexOf(p) === -1) p = "dark";
    pref = p;
    try {
      if (p === "dark") window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, p);
    } catch (e) { /* storage blocked: it lasts this visit */ }
    // A page's worth of colours changes at once: each element's own transition is held
    // off, and where the browser can, the whole page cross-fades (a view transition)
    // instead of a hundred things fading at their own speeds. Not with reduced motion.
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var swap = function () {
      root.classList.add("look-switching");
      apply();
      setTimeout(function () { root.classList.remove("look-switching"); }, 60);
    };
    if (document.startViewTransition && !still && document.visibilityState === "visible") {
      try { document.startViewTransition(swap); } catch (e) { swap(); }
    } else swap();
    return wanted();
  }

  // the device's setting changed (sunset, or by hand): follow it when asked to
  if (media) {
    var follow = function () { if (pref === "auto") apply(); };
    if (media.addEventListener) media.addEventListener("change", follow);
    else if (media.addListener) media.addListener(follow);
  }
  // another tab changed it
  window.addEventListener("storage", function (e) {
    if (e.key === KEY || e.key === null) { pref = read(); apply(); }
  });

  apply();

  return {
    /** "dark" | "light" | "auto": the choice on this device */
    pref: function () { return pref; },
    /** "dark" | "light": what that choice means now (the device decides "auto") */
    current: wanted,
    isLight: function () { return wanted() === "light"; },
    set: set,
    /** Flip between dark and light (from "auto", to the other of what's showing). */
    toggle: function () { return set(wanted() === "light" ? "dark" : "light"); },
    apply: apply,
    /** fn(current, pref) runs now and on every change, so a control can show the state. */
    onChange: function (fn) { listeners.push(fn); try { fn(wanted(), pref); } catch (e) { /* ignore */ } }
  };
})();

// ── 4. The chat in its own window ──
// Everything else reads ftPopout: no player (js/player.js), no presence or
// idle reports of its own (js/firetable.js; js/idle.js tells the room's window it's in use), no Turntable theme (js/lazy.js).
var ftPopout = (function () {
  "use strict";
  if (!/[?&]popout=chat(?:&|$)/.test(location.search)) return false;
  document.documentElement.classList.add("popout");
  var meta = document.querySelector('meta[name="popout-css"]');
  var css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = meta ? meta.content : "css/popout.css";
  css.setAttribute("blocking", "render");
  document.head.appendChild(css);
  return true;
})();

// ── 3. The folded columns ──
// The left one where it was left folded ("1"; "0" is left open), or with no
// choice kept, from 1024 to 1369px wide with a mouse once this device has
// signed in (the same in js/rail.js); nothing downloads otherwise (js/lazy.js
// loads it the first time). blocking="render": a browser that knows it waits
// for the stylesheet before painting; the others draw the column open for a
// moment. Discover's right one where it was left folded.
(function () {
  "use strict";
  var root = document.documentElement;
  var on = null, known = null;
  try {
    on = window.localStorage.getItem("firetableRail"); // STORAGE.rail in js/constants.js
    known = window.localStorage.getItem("ft-has-account"); // js/users.js AUTH_KNOWN_KEY
    if (window.localStorage.getItem("firetableSide") === "1") root.classList.add("side-shut"); // STORAGE.side
  } catch (e) { /* storage blocked */ }
  if (ftPopout) return;
  var small = known && window.matchMedia && window.matchMedia("(min-width: 1024px) and (max-width: 1369px) and (hover: hover)").matches;
  if (on !== "1" && !(on === null && small)) return;
  root.classList.add("rail");
  var meta = document.querySelector('meta[name="rail-css"]');
  var css = document.createElement("link");
  css.rel = "stylesheet";
  css.id = "nav-railCss";
  css.href = meta ? meta.content : "css/rail.css";
  css.setAttribute("blocking", "render");
  document.head.appendChild(css);
})();

// ── 5. Stylesheets, and the icon font ──
// One that didn't arrive (the host was busy: it answers "429 Too Many Requests"
// to an address that asks for a lot at once) left the page undrawn until
// someone reloaded it, so it's asked for again: after 2, 8 and 30 seconds.
(function () {
  "use strict";
  var WAITS = [2000, 8000, 30000];
  var ICONS = "Material Symbols Outlined"; // css/looks.css

  function url(el, n) { return el.href.replace(/[?&]r=\d$/, "") + (el.href.indexOf("?") === -1 ? "?" : "&") + "r=" + n; }
  function font(el, n) {
    setTimeout(function () {
      new FontFace(ICONS, "url(" + url(el, n + 1) + ")", { weight: "100 700" }).load().then(function (f) { document.fonts.add(f); }, function () { if (n + 1 < WAITS.length) font(el, n + 1); });
    }, WAITS[n]);
  }

  document.addEventListener("load", function (e) {
    if (e.target.tagName === "LINK" && e.target.media === "not all") e.target.media = "all"; // css/dialogs.css
  }, true);
  document.addEventListener("error", function (e) {
    var el = e.target, n = el.tagName === "LINK" ? Number(el.getAttribute("data-try")) : WAITS.length;
    if (n >= WAITS.length || el.href.indexOf(location.origin) !== 0) return;
    if (el.as === "font" && window.FontFace) return font(el, 0);
    if (el.rel !== "stylesheet") return;
    setTimeout(function () {
      var again = el.cloneNode();
      again.setAttribute("data-try", n + 1);
      again.href = url(el, n + 1);
      el.replaceWith(again); // in the same place: the order decides which rule wins
    }, WAITS[n]);
  }, true);
})();

// ── 6. Someone who knows the place ──
(function () {
  "use strict";
  try { // the same two as js/discover-tabs.js intro()
    if (localStorage.getItem("ft-has-account") || localStorage.getItem("firetableIntro") === "0") document.documentElement.classList.add("known");
  } catch (e) { /* storage blocked: shown */ }
})();

// ── 7. Discover, on the home page ──
(function () {
  "use strict";
  var root = document.documentElement, cover = root.getAttribute("data-home"), promo = root.getAttribute("data-promo");
  if (cover === null || ftPopout || !window.MutationObserver) return;
  var mode = null, account = true;
  try {
    mode = localStorage.getItem("ft-mode"); // js/discover.js MODE_KEY, as JSON
    account = !!localStorage.getItem("ft-has-account");
    if (promo && localStorage.getItem("ft-countdown-hidden") === promo) root.classList.add("promo-hid"); // js/countdown-stage.js HIDE_KEY
  } catch (e) { return; /* storage blocked: as it was */ }
  if (!/^#?(discover\/?)?$/.test(location.hash) || (mode ? mode !== '"discover"' : account)) return;
  if (cover) {
    var l = document.createElement("link");
    l.rel = "preload";
    l.as = "image";
    l.href = cover;
    l.setAttribute("fetchpriority", "high");
    document.head.appendChild(l);
  }
  // <body> isn't here yet: the moment it is, before anything paints
  var seen = new MutationObserver(function () {
    if (!document.body) return;
    seen.disconnect();
    document.body.classList.add("ft-discover");
  });
  seen.observe(root, { childList: true });
})();

// ── 8. Live's layout, before sign-in answers ──
(function () {
  "use strict";
  if (ftPopout || !window.MutationObserver) return;
  var root = document.documentElement, member, view, side, mobile;
  try {
    member = !!localStorage.getItem("ft-has-account"); // js/auth-forms.js AUTH_KNOWN_KEY
    view = localStorage.getItem("firetableNavView"); // STORAGE.nav… in js/constants.js
    side = localStorage.getItem("firetableNavSide");
    mobile = localStorage.getItem("firetableNavMobile");
  } catch (e) { return; /* storage blocked: as it was */ }
  if (member) root.classList.add("member");
  // the grid's classes as js/nav-state.js apply() and js/users.js set them, the moment it's parsed
  var seen = new MutationObserver(function () {
    var grid = document.getElementById("mainGrid");
    if (!grid) return;
    seen.disconnect();
    if (!grid.classList.contains("pre-auth")) return;
    if (!member) { grid.classList.add("login"); return; }
    if (/^(history|cards)$/.test(view)) grid.classList.replace("view-playlists", "view-" + view);
    var on = window.matchMedia("(min-width: 640px)").matches ? side : mobile;
    if (on === "people" || on === "view") grid.classList.replace("mmchat", on === "people" ? "mmusrs" : "mmqueue");
  });
  seen.observe(root, { childList: true, subtree: true });
})();
