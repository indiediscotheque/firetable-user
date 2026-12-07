/**
 * gif-picker.js — GIF in the chat's "+": KLIPY's GIFs, trending and searched.
 *
 * - Shown only when config.js has a klipyKey (js/chat-add.js has the
 *   stand-in, which loads this and css/gif-picker.css the first time GIF is
 *   chosen). It opens over the "+" (#chatAdd), which is off while the chat
 *   box is (signed out, reconnecting).
 * - Opens on what's trending; typing searches (after a pause). More load as
 *   the list is scrolled to its end, or with "More".
 * - Arrow keys move between GIFs, Tab moves on, Enter sends, Escape closes
 *   and focus goes back to the "+".
 * - A GIF is sent as its link alone (the md GIF on static.klipy.com): the
 *   chat shows it as a picture (js/chat-images.js: "Show images in chat",
 *   then "Show GIFs in chat"; with either off, the sender is told once), and
 *   the bot's database rules let a link from KLIPY's hosts through even when
 *   links are from mods only (firetable-hostbot firebase-rules.json).
 * - KLIPY is told which GIF was sent (their share trigger), with an id kept
 *   on this device that isn't the account's (STORAGE.klipyId).
 * - With reduced motion, the list shows each GIF's still picture.
 *
 * Depends on: state.js (firetable), constants.js (STORAGE), firetable.js
 *   (ftapi), ui.js (positionPopover, toast), config.js (ftconfigs.klipyKey)
 */
firetable.gifPicker = (function () {
  "use strict";
  var API = "https://api.klipy.com/api/v1/";
  var PER_PAGE = 24;
  var SEARCH_PAUSE = 350; // ms after the last key
  var KLIPY_MEDIA = /^https:\/\/static\d?\.klipy\.com\//;
  var el = null, grid = null, status = null, more = null, search = null, arrow = null, button = null;
  var state = { q: "", page: 0, hasNext: false, loading: null, seen: {} };
  var timer = 0;
  var hinted = false; // told this visit that GIFs show as links for them

  // ── What KLIPY is asked, and what it answers (no page needed: unit tests) ──

  /** The country part of a language tag ("en-GB" → "gb"), or "" when it has none. */
  function locale(lang) {
    var m = /^[a-z]{2,3}[-_](?:[a-z]{4}[-_])?([a-z]{2})\b/i.exec(String(lang || ""));
    return m ? m[1].toLowerCase() : "";
  }

  /**
   * The address of a page of GIFs.
   * @param {string} key - the app key (config.js klipyKey)
   * @param {{q?: string, page?: number, customerId?: string, locale?: string, perPage?: number}} o
   * @returns {string}
   */
  function url(key, o) {
    var q = String(o.q || "").trim();
    var p = new URLSearchParams();
    if (q) p.set("q", q);
    p.set("page", String(o.page || 1));
    p.set("per_page", String(o.perPage || PER_PAGE));
    if (o.customerId) p.set("customer_id", o.customerId);
    if (o.locale) p.set("locale", o.locale);
    p.set("content_filter", "medium");
    return API + encodeURIComponent(key) + "/gifs/" + (q ? "search" : "trending") + "?" + p.toString();
  }

  /** Where KLIPY is told a GIF was sent. */
  function shareUrl(key, slug) {
    return API + encodeURIComponent(key) + "/gifs/share/" + encodeURIComponent(slug);
  }

  function fileUrl(file, size, kind) {
    var f = file && file[size] && file[size][kind];
    return f && typeof f.url === "string" && KLIPY_MEDIA.test(f.url) ? f.url : "";
  }

  /**
   * A page of KLIPY's answer as the picker shows it, in KLIPY's order. Ads and
   * GIFs with no picture on KLIPY's own hosts are left out.
   * @param {Object} json - {data: {data: [...], has_next}}
   * @returns {{items: Array<{id: string, slug: string, title: string, send: string, thumb: string, still: string, w: number, h: number}>, hasNext: boolean}}
   */
  function items(json) {
    var page = (json && json.data) || {};
    var list = Array.isArray(page.data) ? page.data : [];
    var out = [];
    list.forEach(function (g) {
      if (!g || (g.type && g.type !== "gif")) return;
      var f = g.file || {};
      var send = fileUrl(f, "md", "gif") || fileUrl(f, "md", "webp") || fileUrl(f, "hd", "gif");
      var thumb = fileUrl(f, "sm", "webp") || fileUrl(f, "sm", "gif") || send;
      if (!send || !g.slug) return;
      var size = (f.sm && (f.sm.webp || f.sm.gif)) || {};
      out.push({
        id: String(g.id), slug: String(g.slug), title: String(g.title || "").trim(), send: send, thumb: thumb,
        still: fileUrl(f, "sm", "jpg") || fileUrl(f, "xs", "jpg") || thumb,
        w: Number(size.width) || 1, h: Number(size.height) || 1
      });
    });
    return { items: out, hasNext: !!page.has_next };
  }

  // ── This device's id for KLIPY (never the account's) ──

  function customerId() {
    try {
      var id = localStorage[STORAGE.klipyId];
      if (id && /^[\w-]{8,64}$/.test(id)) return id;
      id = window.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage[STORAGE.klipyId] = id;
      return id;
    } catch (e) {
      return "";
    }
  }

  function key() { return (typeof ftconfigs !== "undefined" && ftconfigs.klipyKey) || ""; }

  // ── The picker ──

  function esc(s) { return firetable.utilities.htmlEscape(String(s)); }

  function stillOnly() { return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches; }

  /** The picker's element (made once), and its stylesheet. */
  function build() {
    if (!document.getElementById("gif-picker-css")) {
      var meta = document.querySelector('meta[name="gif-css"]');
      var css = document.createElement("link");
      css.id = "gif-picker-css";
      css.rel = "stylesheet";
      css.href = meta ? meta.content : "css/gif-picker.css";
      document.head.appendChild(css);
    }
    el = document.createElement("div");
    el.id = "gifPicker";
    el.className = "ft-popover";
    el.setAttribute("popover", "auto");
    el.insertAdjacentHTML("beforeend", '<div id="gifPickerArrow" class="ft-arrow"></div>' +
      '<div class="ft-popover-box gif-picker" role="dialog" aria-label="GIFs">' +
      '<input type="search" class="gif-search" placeholder="Search KLIPY" aria-label="Search GIFs" enterkeyhint="search" autocomplete="off">' +
      '<div class="gif-grid" role="group" aria-label="GIFs"></div>' +
      '<p class="gif-status" role="status"></p>' +
      '<button type="button" class="butt gif-more" hidden>More</button>' +
      '<p class="gif-credit">Powered by <a href="https://klipy.com" target="_blank" rel="noopener">KLIPY</a></p></div>');
    grid = el.querySelector(".gif-grid");
    status = el.querySelector(".gif-status");
    more = el.querySelector(".gif-more");
    search = el.querySelector(".gif-search");
    arrow = el.querySelector(".ft-arrow");
    bind();
    document.body.appendChild(el);
  }

  function bind() {
    search.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () { restart(search.value); }, SEARCH_PAUSE);
    });
    search.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); clearTimeout(timer); restart(search.value); }
      // a search box with words in it would only clear them: Escape closes the picker, as anywhere in it
      if (e.key === "Escape") { e.preventDefault(); el.hidePopover(); }
      if (e.key === "ArrowDown") { var first = grid.querySelector(".gif-item"); if (first) { e.preventDefault(); first.focus(); } }
    });
    grid.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest(".gif-item");
      if (b) choose(b);
    });
    grid.addEventListener("keydown", arrows);
    more.addEventListener("click", function () { load(); });
    status.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest(".gif-retry")) load();
    });
    // near the list's end: the next page
    grid.addEventListener("scroll", function () {
      if (state.hasNext && !state.loading && grid.scrollTop + grid.clientHeight > grid.scrollHeight - 160) load();
    }, { passive: true });
    // the button says it's closed as it closes (toggle comes a moment later)
    el.addEventListener("beforetoggle", function (e) {
      if (e.newState === "closed" && button) { button.setAttribute("aria-expanded", "false"); button.classList.remove("on"); }
    });
    el.addEventListener("toggle", function (e) {
      if (e.newState === "open") return;
      clearTimeout(timer);
      // Escape or a click elsewhere: back to the button, unless the click took focus somewhere
      if (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)) {
        if (button && !button.disabled) button.focus();
      }
    });
  }

  /** Arrow keys between GIFs: left and right in order, up and down a row. */
  function arrows(e) {
    var all = Array.prototype.slice.call(grid.querySelectorAll(".gif-item"));
    var i = all.indexOf(document.activeElement);
    if (i === -1) return;
    var to = i;
    if (e.key === "ArrowRight") to = i + 1;
    else if (e.key === "ArrowLeft") to = i - 1;
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") to = rowStep(all, i, e.key === "ArrowDown" ? 1 : -1);
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = all.length - 1;
    else return;
    e.preventDefault();
    if (to < 0 && (e.key === "ArrowUp" || e.key === "ArrowLeft")) return search.focus();
    if (all[to]) all[to].focus();
    else if (to >= all.length && state.hasNext) load();
  }

  /** The GIF nearest straight above or below this one (the grid's columns). */
  function rowStep(all, i, dir) {
    var here = all[i].getBoundingClientRect();
    var mid = here.left + here.width / 2;
    var best = -1, bestDist = Infinity;
    for (var j = i + dir; j >= 0 && j < all.length; j += dir) {
      var r = all[j].getBoundingClientRect();
      if (dir > 0 ? r.top < here.bottom - 1 : r.bottom > here.top + 1) continue; // same row
      var d = Math.abs(r.left + r.width / 2 - mid) + Math.abs(r.top - here.top) * 4;
      if (d < bestDist) { best = j; bestDist = d; }
      if (Math.abs(r.top - here.top) > here.height * 3) break;
    }
    return best === -1 ? (dir > 0 ? all.length : -1) : best;
  }

  /** A new list: trending, or this search. */
  function restart(q) {
    q = String(q || "").trim();
    if (q === state.q && state.page) return;
    state = { q: q, page: 0, hasNext: false, loading: null, seen: {} };
    grid.textContent = "";
    grid.scrollTop = 0;
    load();
  }

  /** The next page of the list. */
  function load() {
    var asked = state;
    var page = asked.page + 1;
    if (asked.loading) return asked.loading;
    more.hidden = true;
    status.textContent = page === 1 ? "Loading GIFs…" : "Loading more…";
    asked.loading = fetch(url(key(), { q: asked.q, page: page, customerId: customerId(), locale: locale(navigator.language) }), {
      credentials: "omit", referrerPolicy: "no-referrer"
    }).then(function (res) {
      if (!res.ok) throw new Error("KLIPY answered " + res.status);
      return res.json();
    }).then(function (json) {
      if (state !== asked) return;
      var got = items(json);
      asked.page = page;
      asked.hasNext = got.hasNext;
      show(got.items);
      more.hidden = !got.hasNext;
      status.textContent = grid.children.length ? "" : asked.q ? "No GIFs for “" + asked.q + "”. Try other words." : "No GIFs are trending just now.";
    }).catch(function (err) {
      if (state !== asked) return;
      console.error("[firetable] GIFs:", err);
      status.innerHTML = esc((page === 1 ? "The GIFs didn't load" : "More GIFs didn't load") + " (" + (err && err.message || "no connection") + "). ") +
        '<button type="button" class="linkButton gif-retry">Try again</button>';
    }).then(function () { asked.loading = null; });
    return asked.loading;
  }

  /** Add GIFs to the grid (a GIF already shown isn't shown twice). */
  function show(list) {
    var still = stillOnly();
    var html = "";
    list.forEach(function (g) {
      if (state.seen[g.id]) return;
      state.seen[g.id] = g;
      html += '<button type="button" class="gif-item" data-gif="' + esc(g.id) + '" aria-label="' + esc(g.title || "GIF") + '">' +
        '<img src="' + esc(still ? g.still : g.thumb) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="' + g.w + '" height="' + g.h + '"></button>';
    });
    grid.insertAdjacentHTML("beforeend", html);
  }

  /** With pictures or GIFs off, say once why the GIF just sent shows as a link. */
  function hintLinks() {
    if (hinted || (firetable.showImages && firetable.showGifs !== false)) return;
    hinted = true;
    firetable.ui.toast("Sent. GIFs show as links for you until \"Show images in chat\"" +
      (firetable.showImages ? " and \"Show GIFs in chat\" are" : " is") + " on (Settings → Chat).", "notice");
  }

  /** Send a GIF: its link alone, then tell KLIPY. */
  function choose(b) {
    var g = state.seen[b.getAttribute("data-gif")];
    if (!g || !ftapi.uid) return;
    var q = state.q;
    el.hidePopover();
    var box = document.getElementById("newchat");
    if (box && !box.disabled) box.focus();
    Promise.resolve(ftapi.actions.sendChat(g.send)).then(function () {
      hintLinks();
      fetch(shareUrl(key(), g.slug), {
        method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_id: customerId(), q: q })
      }).catch(function () { /* only KLIPY's count */ });
    }, function (err) {
      console.error("[firetable] sending a GIF:", err);
      var refused = err && /permission/i.test(err.code || err.message || "");
      firetable.ui.toast(refused ? "The room didn't take that GIF: you may be muted, or chat is in slow mode. Try again in a moment."
        : "The GIF didn't send. Check your connection and try again.", "error");
    });
  }

  /**
   * Open the picker under (above) the GIF button, or close it when open.
   * @param {Element} [anchor] - the GIF button
   */
  function toggle(anchor) {
    button = anchor || button || document.getElementById("pickGif");
    if (!key() || (button && button.disabled)) return;
    if (!el) build();
    if (el.matches(":popover-open")) return el.hidePopover();
    el.showPopover();
    if (button) { button.setAttribute("aria-expanded", "true"); button.classList.add("on"); }
    firetable.ui.positionPopover(button, el, arrow, "top");
    if (!state.page && !state.loading) load();
    search.focus();
  }

  return { toggle: toggle, open: toggle, url: url, shareUrl: shareUrl, items: items, locale: locale };
})();
