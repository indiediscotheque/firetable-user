/**
 * link-guard.js — "Open this link?": a link in the chat to a site that isn't
 * a well-known one asks before it opens, says where it really goes, and asks
 * Google Safe Browsing whether that site is known for phishing or malware.
 *
 * - Which links ask: http(s) links (in chat, @mentions, replies and the
 *   theme's text: those linkify made, a.userLink) to anywhere but this site,
 *   the chat's picture hosts (js/chat-images.js), the big music, reference
 *   and social sites (KNOWN), and the sites this device was told to always
 *   open (the dialog's "Open links to … without asking"). A link on a known
 *   site that bounces elsewhere (YouTube's /redirect, a link inside a link)
 *   asks too.
 * - Settings → Chat → "Ask before opening links to other sites" turns it off
 *   on this device, and forgets the sites chosen to always open.
 * - The dialog shows the site's real name (a name in another alphabet as the
 *   browser really sees it), and says so when the link is a short link, goes
 *   to a bare server address, isn't encrypted, downloads a program, or
 *   borrows a known site's name.
 * - Google Safe Browsing is asked through api/safebrowsing.php (config.js
 *   safeBrowsingProxyURL), which keeps the key on the server: Google never
 *   sees who's asking. A site it lists turns the dialog into a warning, with
 *   "Open anyway" as the only way on. Not set up there, the dialog says
 *   nothing about it; a check that failed says so and offers to try again.
 * - "Open link" is a real link, so it opens in a new tab as the chat's links
 *   do, with nothing passed to the site (noopener noreferrer).
 *
 * Loaded once the page has settled (js/lazy.js has the stand-in and the
 * click handler, so the choice is made on the click itself). Styles:
 * css/link-guard.css, loaded with it.
 */
firetable.linkGuard = (function () {
  "use strict";

  // Sites links open to without asking (a site and everything under it).
  // Music first, then reference and news, then social: big services whose
  // pages are their own. Never a host anyone can point anywhere (a free
  // subdomain service, a bare CDN) or a general redirector.
  var KNOWN = [
    "youtube.com", "youtu.be", "soundcloud.com", "bandcamp.com", "spotify.com", "spotify.link", "music.apple.com",
    "podcasts.apple.com", "apple.co", "tidal.com", "deezer.com", "mixcloud.com", "nts.live", "kexp.org", "last.fm",
    "musicbrainz.org", "discogs.com", "genius.com", "rateyourmusic.com", "allmusic.com", "setlist.fm", "songkick.com",
    "bandsintown.com", "whosampled.com", "pitchfork.com", "stereogum.com", "ra.co", "wikipedia.org", "wikimedia.org",
    "wiktionary.org", "imdb.com", "bbc.co.uk", "bbc.com", "npr.org", "theguardian.com", "nytimes.com",
    "reddit.com", "x.com", "twitter.com", "bsky.app", "instagram.com", "tiktok.com", "twitch.tv"
  ];
  // Addresses on those sites that send people on to anywhere
  var BOUNCE = /^(?:out\.reddit\.com|l\.instagram\.com)$/;
  var BOUNCE_PATH = /^\/(?:redirect|attribution_link)(?:\/|$)/; // youtube.com/redirect?q=…
  var SHORT = ["bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "v.gd", "cutt.ly", "rebrand.ly", "shorturl.at",
    "tiny.cc", "ow.ly", "buff.ly", "rb.gy", "t.ly", "s.id", "lnkd.in", "bl.ink", "qrco.de", "shorturl.com"];
  // Names phishing sites borrow, besides this site's own
  var NAMES = ["youtube", "soundcloud", "spotify", "bandcamp", "discord", "steam", "paypal", "instagram", "tiktok",
    "twitter", "reddit", "google", "facebook", "imgur", "giphy", "twitch"];
  // Their real sites whose names only start with theirs
  var REAL = ["steamcommunity.com", "steampowered.com", "steamstatic.com", "discordapp.com", "discordapp.net",
    "googleusercontent.com", "googleapis.com", "googlevideo.com", "youtubekids.com", "paypalobjects.com", "twitchcdn.net"];
  var PROGRAM = /\.(?:exe|msi|scr|bat|cmd|com|ps1|vbs|jar|apk|dmg|pkg|app|deb|rpm|appimage)$/i;
  var THREATS = {
    SOCIAL_ENGINEERING: "a deceptive site (phishing): it may try to get your password or card details",
    MALWARE: "a site that spreads harmful software",
    UNWANTED_SOFTWARE: "a site that pushes unwanted software",
    POTENTIALLY_HARMFUL_APPLICATION: "a site with harmful apps"
  };
  var MAX_TRUSTED = 200;
  var checks = {}; // link → Promise of Safe Browsing's answer, while this page is open
  var dlg = null;
  var current = null; // { href, host, url }

  // ── Which links ask ──

  /** A URL object for an http(s) link, or null. */
  function parse(raw) {
    var u;
    try { u = new URL(String(raw || ""), location.href); } catch (e) { return null; }
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  }

  function hostOf(u) { return u.hostname.toLowerCase().replace(/\.$/, ""); }

  /** Is host this name or under it? */
  function under(host, name) {
    return host === name || host.slice(-name.length - 1) === "." + name;
  }

  /** The sites this device was told to always open. */
  function trustedSites() {
    var list;
    try { list = JSON.parse(localStorage[STORAGE.linkTrust] || "[]"); } catch (e) { list = []; }
    return Array.isArray(list) ? list.filter(function (h) { return typeof h === "string"; }) : [];
  }

  function trust(host) {
    var list = trustedSites().filter(function (h) { return h !== host; });
    list.unshift(host);
    try { localStorage[STORAGE.linkTrust] = JSON.stringify(list.slice(0, MAX_TRUSTED)); } catch (e) { /* private mode */ }
    var forget = document.getElementById("linkTrustForget"); // Settings → Chat
    if (forget) forget.hidden = false;
  }

  /** Does a link on this known site send people on elsewhere? */
  function bounces(u) {
    var host = hostOf(u);
    if (BOUNCE.test(host)) return true;
    if (under(host, "youtube.com") && BOUNCE_PATH.test(u.pathname)) return true;
    // a link inside a link (?url=https://…), which many sites forward to
    return /(?:^|[?&=])https?(?::|%3A)/i.test(u.search);
  }

  /** Is this a link to a site that opens without asking? */
  function known(u) {
    var host = hostOf(u);
    if (u.host === location.host) return true;
    if (trustedSites().indexOf(host) >= 0) return true;
    var listed = KNOWN.some(function (k) { return under(host, k); }) ||
      (firetable.chatImages && firetable.chatImages.trusted && firetable.chatImages.trusted(u.href));
    return !!listed && !bounces(u);
  }

  /**
   * Should opening this link ask first? (Anything not a web link, such as a
   * mail link, opens as it is.)
   * @param {string} href
   * @returns {boolean}
   */
  function asks(href) {
    if (firetable.linkAsk === false) return false;
    var u = parse(href);
    return !!u && !known(u);
  }

  // ── What the dialog says about a link ──

  function isIP(host) {
    return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.charAt(0) === "[";
  }

  /** The name a site was registered under: "google" for maps.google.co.uk. */
  function siteName(host) {
    var labels = host.split("."), n = labels.length;
    if (n >= 3 && labels[n - 1].length === 2 && /^(?:co|com|org|net|ac|gov|edu)$/.test(labels[n - 2])) return labels[n - 3];
    return labels[Math.max(0, n - 2)];
  }

  /**
   * A known site's name in another site's: a word of it is the name, or
   * starts with it (soundcloud-login.com, steamcommunlty.com). The real
   * sites (google.co.uk, discord.gg, steamcommunity.com) never are.
   */
  function borrowed(host) {
    var own = location.hostname.toLowerCase().replace(/^www\./, "").split(".")[0];
    var names = own.length >= 5 && !isIP(location.hostname) ? NAMES.concat([own]) : NAMES;
    if (names.indexOf(siteName(host)) >= 0 || REAL.some(function (r) { return under(host, r); })) return "";
    var words = host.split(".").slice(0, -1).join("-").split("-");
    for (var i = 0; i < names.length; i++) {
      for (var j = 0; j < words.length; j++) {
        if (words[j] === names[i] || (names[i].length >= 5 && words[j].indexOf(names[i]) === 0)) return names[i];
      }
    }
    return "";
  }

  /**
   * What to know about a link before opening it, most serious first.
   * @param {string} href
   * @returns {Array<{kind: string, text: string}>}
   */
  function notes(href) {
    var u = parse(href);
    if (!u) return [];
    var host = hostOf(u), out = [];
    var file = PROGRAM.exec(u.pathname);
    if (file) out.push({ kind: "program", text: "It downloads a program (" + file[0].toLowerCase() + "). Programs from links in chat can take over your device." });
    var name = known(u) ? "" : borrowed(host);
    if (name) out.push({ kind: "borrowed", text: "Its name has “" + name + "” in it, but it isn't that site." });
    if (/(?:^|\.)xn--/.test(host)) out.push({ kind: "alphabet", text: "Its name uses letters from another alphabet, which can look like a site it isn't. It's shown here as your browser really reads it." });
    if (SHORT.some(function (s) { return under(host, s); })) out.push({ kind: "short", text: "It's a short link: where it really goes isn't known until it opens." });
    if (bounces(u)) out.push({ kind: "bounce", text: "It goes on from there to another address." });
    if (isIP(host)) out.push({ kind: "ip", text: "It goes to a bare server address, not a named site." });
    if (u.protocol === "http:") out.push({ kind: "http", text: "It isn't encrypted, so others on your network could see or change the page." });
    if (u.port) out.push({ kind: "port", text: "It uses an unusual port (:" + u.port + ")." });
    return out;
  }

  // ── Google Safe Browsing ──

  function endpoint() {
    var c = typeof ftconfigs !== "undefined" ? ftconfigs : {};
    return c.safeBrowsingProxyURL || "api/safebrowsing.php";
  }

  /**
   * Safe Browsing's answer for a link, once per link while this page is open
   * (the server keeps answers too). Resolves to { state: "clean" | "listed" |
   * "off" | "failed", threats, why }.
   */
  function check(href) {
    if (checks[href]) return checks[href];
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl && setTimeout(function () { ctl.abort(); }, 10000);
    checks[href] = fetch(endpoint() + "?url=" + encodeURIComponent(href), { credentials: "same-origin", signal: ctl && ctl.signal })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) { return verdict(res.status, body); });
      }, function () {
        return { state: "failed", threats: [], why: "it didn't answer" };
      }).then(function (v) {
        if (timer) clearTimeout(timer);
        if (v.state === "failed") delete checks[href]; // ask again next time
        return v;
      });
    return checks[href];
  }

  /** api/safebrowsing.php's answer, read. */
  function verdict(status, body) {
    body = body || {};
    if (status === 501) return { state: "off", threats: [] };
    if (status !== 200 || body.checked !== true || !Array.isArray(body.threats)) {
      return { state: "failed", threats: [], why: typeof body.error === "string" ? body.error : "it answered " + status };
    }
    var threats = body.threats.filter(function (t) { return THREATS[t]; });
    return { state: threats.length ? "listed" : "clean", threats: threats };
  }

  // ── The dialog ──

  function stylesheet() {
    if (document.getElementById("link-guard-css")) return;
    var meta = document.querySelector('meta[name="linkguard-css"]');
    var css = document.createElement("link");
    css.id = "link-guard-css";
    css.rel = "stylesheet";
    css.href = meta ? meta.content : "css/link-guard.css";
    document.head.appendChild(css);
  }

  function build() {
    stylesheet();
    document.body.insertAdjacentHTML("beforeend",
      '<dialog id="lg-box" class="lg-box" aria-labelledby="lg-title" aria-describedby="lg-lead">' +
        '<div class="modalBox">' +
          '<div class="modalHeader"><h2 id="lg-title">Open this link?</h2>' +
            '<button type="button" class="butt graybutt iconbutt closeModal" title="Close" aria-label="Close"><i class="material-symbols-outlined" aria-hidden="true">close</i></button></div>' +
          '<div class="modalContent">' +
            '<p id="lg-lead" class="lg-lead">It goes to another site:</p>' +
            '<p id="lg-host" class="lg-host"></p>' +
            '<p id="lg-url" class="lg-url"></p>' +
            '<ul id="lg-notes" class="lg-notes" hidden></ul>' +
            '<p id="lg-verdict" class="lg-verdict" role="status" aria-live="polite" hidden></p>' +
            '<div class="settingline" id="lg-alwaysLine"><input type="checkbox" id="lg-always"><label for="lg-always" id="lg-alwaysLabel"></label></div>' +
            '<div class="modal-actions">' +
              '<button type="button" class="butt graybutt closeModal" id="lg-cancel">Cancel</button>' +
              '<a class="butt" id="lg-open" target="_blank" rel="noopener noreferrer">Open link</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</dialog>');
    dlg = document.getElementById("lg-box");
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg || e.target.closest(".closeModal")) return dlg.close();
      if (e.target.closest("#lg-retry")) return showCheck();
      if (e.target.closest("#lg-open")) opened();
    });
    return dlg;
  }

  function el(id) { return document.getElementById(id); }

  /** The link was opened (its own default action opens it): remember the site if asked, and close. */
  function opened() {
    if (current && el("lg-always").checked && !el("lg-alwaysLine").hidden) trust(current.host);
    setTimeout(function () { if (dlg.open) dlg.close(); }, 0);
  }

  /** The things to know, as the list under the address. */
  function showNotes(list) {
    var ul = el("lg-notes");
    ul.innerHTML = list.map(function (n) {
      return '<li class="lg-note lg-note-' + n.kind + '">' + firetable.utilities.htmlEscape(n.text) + "</li>";
    }).join("");
    ul.hidden = !list.length;
  }

  /** Ask Safe Browsing about the link on show, and say what it answered. */
  function showCheck() {
    var line = el("lg-verdict"), href = current.href;
    line.hidden = false;
    line.className = "lg-verdict is-checking";
    line.textContent = "Checking it with Google Safe Browsing…";
    return check(href).then(function (v) {
      if (!current || current.href !== href) return;
      showVerdict(v);
    });
  }

  function showVerdict(v) {
    var line = el("lg-verdict"), esc = firetable.utilities.htmlEscape;
    line.className = "lg-verdict is-" + v.state;
    if (v.state === "off") { line.hidden = true; return; }
    if (v.state === "clean") { line.textContent = "Google Safe Browsing knows of no problems with this site. That isn't a promise it's safe."; return; }
    if (v.state === "failed") {
      line.innerHTML = "Couldn't check it with Google Safe Browsing (" + esc(String(v.why || "").replace(/\.$/, "")) + "). " +
        '<button type="button" class="linkButton" id="lg-retry">Try again</button>';
      return;
    }
    line.textContent = "Google Safe Browsing lists this as " + v.threats.map(function (t) { return THREATS[t]; }).join(", and as ") + ".";
    danger(true);
  }

  /** The dialog as a warning (a listed site), or as the plain question. */
  function danger(on) {
    dlg.classList.toggle("is-danger", on);
    el("lg-title").textContent = on ? "This link is dangerous" : "Open this link?";
    el("lg-lead").textContent = on ? "Don't open it unless you're sure. It goes to:" : "It goes to another site:";
    var open = el("lg-open");
    open.textContent = on ? "Open anyway" : "Open link";
    open.classList.toggle("redbutt", on);
    el("lg-alwaysLine").hidden = on || !current.canTrust;
    if (on) el("lg-cancel").focus();
  }

  /**
   * Show "Open this link?" for a link.
   * @param {string} href - the link as clicked
   */
  function ask(href) {
    var u = parse(href);
    if (!u) return;
    if (!dlg) build();
    var host = hostOf(u), list = notes(u.href);
    current = { href: u.href, host: host, canTrust: !list.some(function (n) { return /^(?:short|ip|program|bounce)$/.test(n.kind); }) };
    el("lg-host").textContent = host;
    el("lg-url").textContent = u.href.length > 400 ? u.href.slice(0, 400) + "…" : u.href;
    el("lg-open").href = u.href;
    el("lg-always").checked = false;
    el("lg-alwaysLabel").textContent = "Open links to " + host + " without asking";
    showNotes(list);
    danger(false);
    if (!dlg.open) dlg.showModal();
    el("lg-cancel").focus();
    showCheck();
  }

  return { asks: asks, ask: ask, notes: notes, verdict: verdict, trustedSites: trustedSites, known: function (href) { var u = parse(href); return !!u && known(u); } };
})();
