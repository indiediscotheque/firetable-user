/**
 * analytics.js — Google Analytics (GA4): how many people visit, where they
 * come from and which pages they open. It's the tag Google hands out as an
 * inline snippet, as a file: the Content-Security-Policy runs no inline
 * scripts.
 *
 * The measurement IDs are on the <script> that loads this file (data-id, one
 * or several with a space between: each is a stream in Analytics, and every
 * one gets the same visits), on every page: index.html (and the library's
 * pages built from it, tools/plain-pages.mjs), about/, privacy/ and terms/.
 * Not the embeds, which show inside other sites. Take the <script> out of a
 * page to stop counting it; another room puts its own ID there.
 *
 * - Only on the live site: nothing loads from this computer's own address
 *   (localhost, 127.0.0.1: development and the browser tests).
 * - Not for a browser that sends Global Privacy Control ("don't sell or share
 *   my data"): Google's script is never fetched.
 * - Asked first in Europe (the law there wants a yes before its cookies): a
 *   browser whose clock is set to Europe, or doesn't say, loads nothing until
 *   its visitor answers "May we count your visit?" (js/consent.js, loaded only
 *   for them, from data-ask). Everywhere else it loads, and Settings › Privacy
 *   (js/settings.js) turns it off or on for anyone. The answer is kept on the
 *   device ("ftAnalytics"). The clock's time zone is read here and sent nowhere.
 * - A private part of the address never leaves: with a one-time ?token= (the
 *   way back from Last.fm, js/ui.js checkLastfmToken) the page is reported
 *   with only its campaign parameters (utm_…, gclid and the like).
 * - Moving between Live and the library's pages (history.pushState,
 *   js/discover.js) is counted by Analytics itself: "Page changes based on
 *   browser history events" in the stream's Enhanced measurement, on by default.
 *
 * - What someone does is counted by name only: ftAnalytics.event("sign_up",
 *   { method: "password" }), when an account is made here (js/lazy.js), and
 *   "first_step" as a new member chats, adds songs and hops on the first time
 *   (js/first-steps.js), so Analytics can say which sites and posts bring
 *   members and DJs. Never who: no name, email or id goes with it. Nothing
 *   is sent (or kept for later) where visits aren't counted.
 *
 * .htaccess allows Google's tag (script-src) and where it reports to
 * (connect-src). README, "analytics".
 */
(function () {
  "use strict";
  var tag = document.currentScript;
  var ids = ((tag && tag.getAttribute("data-id")) || "").split(/[\s,]+/).filter(function (id) {
    return /^G-[A-Z0-9]{4,20}$/.test(id);
  });
  if (!ids.length) return;

  // the live site only
  var host = location.hostname;
  if (!/^https?:$/.test(location.protocol) || host === "localhost" || /\.localhost$/.test(host) ||
      host === "127.0.0.1" || host === "[::1]") return;
  // the visitor's browser says not to (js/settings.js says so by its switch)
  if (navigator.globalPrivacyControl === true) return;

  var PRIVATE = /^(token)$/i;                                    // never reported
  var CAMPAIGN = /^(utm_[a-z_]+|gclid|gbraid|wbraid|dclid|_gl)$/i; // where a visit came from

  /** The page's address when it holds something private: only its campaign parameters kept. Otherwise "". */
  function cleaned() {
    var url, secret = false, keep = [];
    try { url = new URL(location.href); } catch (e) { return ""; }
    url.searchParams.forEach(function (value, key) {
      if (PRIVATE.test(key)) secret = true;
      if (CAMPAIGN.test(key)) keep.push([key, value]);
    });
    if (!secret) return "";
    url.search = "";
    keep.forEach(function (pair) { url.searchParams.append(pair[0], pair[1]); });
    return url.href;
  }

  /** Google's snippet, as it gives it (once). */
  function load() {
    if (loaded) return;
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    var clean = cleaned();
    ids.forEach(function (id) {
      if (clean) window.gtag("config", id, { page_location: clean });
      else window.gtag("config", id);
    });

    var lib = document.createElement("script");
    lib.async = true;
    lib.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(ids[0]);
    document.head.appendChild(lib);
  }

  /** Stop: nothing more is sent (Google's own switch), and its cookies go. */
  function stop() {
    ids.forEach(function (id) { window["ga-disable-" + id] = true; });
    var parts = host.split("."), names = document.cookie.split(/;\s*/).map(function (c) { return c.split("=")[0]; });
    names.filter(function (name) { return /^_ga(_|$)/.test(name); }).forEach(function (name) {
      for (var i = 0; i < parts.length; i++) {
        document.cookie = name + "=; path=/; max-age=0" + (i ? "; domain=" + parts.slice(i - 1).join(".") : "");
      }
    });
  }

  var KEY = "ftAnalytics", loaded = false;
  var answer = null;
  try { answer = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }

  /** Whether this browser's clock is in Europe (its islands and overseas parts too), or keeps its place to itself. */
  function asksFirst() {
    var zone = "";
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* unknown */ }
    return !zone || /^(Europe\/|Etc\/|UTC$|GMT$|Arctic\/|Atlantic\/(Azores|Canary|Faroe|Madeira|Reykjavik)$|Asia\/(Nicosia|Famagusta)$|Africa\/Ceuta$|America\/(Cayenne|Guadeloupe|Marigot|Martinique)$|Indian\/(Mayotte|Reunion)$)/.test(zone);
  }

  // for the question (js/consent.js) and Settings: whether visits from here are counted, and changing it
  window.ftAnalytics = {
    on: function () { return answer ? answer === "yes" : loaded; },
    /** Count something done here, where visits are counted (never who did it). */
    event: function (name, about) {
      if (loaded && answer !== "no") window.gtag("event", name, about || {});
    },
    set: function (yes) {
      answer = yes ? "yes" : "no";
      try { localStorage.setItem(KEY, answer); } catch (e) { /* storage blocked: for this page only */ }
      if (yes) {
        ids.forEach(function (id) { window["ga-disable-" + id] = false; });
        load();
      } else stop();
      document.dispatchEvent(new Event("ft-analytics"));
    }
  };

  if (answer === "yes" || (answer !== "no" && !asksFirst())) return load();
  var ask = answer !== "no" && tag.getAttribute("data-ask");
  if (!ask) return;
  var question = document.createElement("script");
  question.src = new URL(ask, document.baseURI).href;
  var show = function () { document.head.appendChild(question); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show);
  else show();
})();
