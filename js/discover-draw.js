/**
 * discover-draw.js — Discover's page put on screen (#dBrowse) without
 * building what's already there again.
 *
 * Home is drawn from a dozen answers (the new releases, the week's chart, the
 * room's people and plays, the library's pages…), each a moment after the
 * other. Every one of them rebuilt the whole page, six times in the first
 * second, and on a computer, with three times the covers a phone shows, the
 * browser answered nothing meanwhile. So:
 * - soon(): what arrives together is drawn once;
 * - page(): on Home only the sections that changed are put in (the others keep
 *   their covers, their marks and the focus); any other page as a whole;
 * - side(): the crate beside it, only when it changed.
 *
 * js/discover.js draws every page through this (renderBrowse).
 */
firetable.discoverDraw = (function () {
  "use strict";
  var TOGETHER = 30, APART = 200; // ms: what arrives within the first is one draw; draws are at least the second apart

  /** `draw`, a moment after it's called, once for however many calls there were. */
  function soon(draw) {
    var timer = 0, last = -APART;
    return function () {
      if (timer) return;
      timer = setTimeout(function () { timer = 0; last = performance.now(); draw(); }, Math.max(TOGETHER, last + APART - performance.now()));
    };
  }

  // A control that draws the page again keeps the focus once it's drawn
  // (Genres' Grid | Map and decades, Charts' period, steps and drop-downs, the
  // other chips, a genre's radio on the map's card); it stays where it was on
  // screen, so the page doesn't scroll to it
  var REDRAWS = ["data-gview", "data-decade", "data-period", "data-step", "data-gtab", "data-djtab", "data-djsort", "data-layout", "data-more", "data-slug"];
  /** The focused control in the page, as a selector that finds it again; null when it's none of those. */
  function pressed(el) {
    var a = document.activeElement;
    if (!a || a === el || !el.contains(a) || !a.matches("button, select")) return null;
    if (a.id) return "#" + CSS.escape(a.id);
    var at = REDRAWS.filter(function (x) { return a.hasAttribute(x); })[0];
    return at ? a.tagName.toLowerCase() + (a.classList.length ? "." + CSS.escape(a.classList[0]) : "") + "[" + at + '="' + CSS.escape(a.getAttribute(at)) + '"]' : null;
  }

  /** The page's sections as drawn: [{html, node}], or null when it isn't all elements. */
  function parse(html) {
    var t = document.createElement("template");
    t.innerHTML = html;
    var nodes = Array.prototype.slice.call(t.content.childNodes);
    if (nodes.some(function (n) { return n.nodeType !== 1; })) return null;
    return nodes.map(function (n) { return { html: n.outerHTML, node: n }; });
  }

  /**
   * Put `next` in place of what's there, keeping each section that reads as it
   * did. What others put in the page (the countdown's card) isn't touched.
   */
  function patch(el, was, next) {
    var from = 0;
    next.forEach(function (p) {
      for (var i = from; i < was.length; i++) {
        if (was[i].html !== p.html) continue;
        while (from < i) was[from++].node.remove(); // not in the new page, or further down in it
        from = i + 1;
        p.node = was[i].node;
        return;
      }
      if (from < was.length) el.insertBefore(p.node, was[from].node);
      else el.appendChild(p.node);
    });
    while (from < was.length) was[from++].node.remove();
  }

  /**
   * Draw a page.
   * @param {HTMLElement} el - #dBrowse
   * @param {string} html
   * @param {boolean} [parts] - section by section (Home)
   * @returns {boolean} false when it's the page that's there already (coming
   *   back from Live, the database sending what it sent before): nothing is
   *   built, and the place on it is kept
   */
  function page(el, html, parts) {
    if (html === el._drawn && el.firstChild) return false;
    var keep = pressed(el), had = document.activeElement;
    var was = el._parts, next = parts ? parse(html) : null;
    if (next && was && was.length && was.every(function (p) { return p.node.parentNode === el; })) patch(el, was, next);
    else if (next) el.replaceChildren.apply(el, next.map(function (p) { return p.node; }));
    else el.innerHTML = html;
    el._drawn = html;
    el._parts = next;
    if (keep && had !== document.activeElement && el.querySelector(keep)) el.querySelector(keep).focus({ preventScroll: true });
    return true;
  }

  /** The crate's column (#dSide), its place kept; the same one isn't built again, or measured. */
  function side(el, html) {
    var old = el.querySelector('.d-sidebody[data-tab="list"]');
    if (old && old._drawn === html) return;
    var y = old ? old.scrollTop : 0;
    el.innerHTML = '<div class="d-sidebody" data-tab="list">' + html + "</div>";
    el.firstChild._drawn = html;
    if (y) el.firstChild.scrollTop = y;
  }

  return { soon: soon, page: page, side: side };
})();
