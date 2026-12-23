/**
 * discover-nav.js — where Discover's page stands when you get to it.
 *
 * A page you go to starts at the top; one you come back to with Back or
 * Forward opens where you left it (Discover's pages are drawn again each
 * time, so the browser can't keep the place itself). It waits a moment for
 * a page whose songs are still loading, and gives up as soon as you scroll.
 *
 * A page you go to from Discover's own links and buttons puts the focus on
 * its title, so a keyboard carries on from the top of the new page and a
 * screen reader says which page it is. Not while you type (search changes
 * the page as you go), nor on the page you arrive on.
 *
 * discover.js calls firetable.discoverNav.arrived(#dBrowse) each time it
 * shows a page (setView), and watch(#dBrowse) once it's there: the page you
 * start on, and the one you come back to from Live, are left like any other.
 *
 * Depends on: state.js (firetable)
 */
firetable.discoverNav = (function () {
  "use strict";
  var spots = {}; // address → how far down it was
  var shown = null; // the address of the page on screen
  var back = false; // this address came from Back or Forward
  var watched = null;
  var settling = 0;

  // before discover.js's own popstate listener, which draws the page
  window.addEventListener("popstate", function () {
    back = true;
    setTimeout(function () { back = false; });
  });

  function here() { return location.pathname + location.search + location.hash; }

  function watch(box) {
    if (watched === box) return;
    watched = box;
    var queued = false;
    box.addEventListener("scroll", function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        if (document.body.classList.contains("ft-discover")) spots[here()] = box.scrollTop;
      });
    }, { passive: true });
    ["wheel", "touchstart", "keydown", "pointerdown"].forEach(function (type) {
      box.addEventListener(type, function () { settling++; }, { passive: true });
    });
  }

  /**
   * To y once the page is long enough for it (its songs may still be loading).
   * Before the next paint, not at once: Home's shelves are cut to two rows
   * first (js/discover-shelves.js), which moved the page under the place just
   * set, and had it laid out twice.
   */
  function settle(box, y) {
    var mine = ++settling, until = Date.now() + 2500;
    requestAnimationFrame(function again() {
      if (mine !== settling || Date.now() > until) return;
      if (box.scrollHeight - box.clientHeight >= y - 1) {
        box.scrollTop = y;
        return;
      }
      requestAnimationFrame(again);
    });
  }

  function focusTitle(box) {
    if (!document.body.classList.contains("ft-discover")) return;
    var a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable)) return;
    // only when what took you here was in Discover (or nothing has the focus)
    if (a && a !== document.body && !a.closest("#discoverPage, #nav-tabs, #pv-full")) return;
    var h = box.querySelector("h1, h2");
    if (!h) return;
    if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: true });
  }

  /** A page is on screen in box (#dBrowse): put it where it should stand. */
  function arrived(box) {
    if (!box) return;
    watch(box);
    var key = here(), was = shown;
    shown = key;
    if (key === was) { settle(box, 0); return; } // the same page again: its top
    var y = back ? spots[key] || 0 : 0;
    settle(box, y);
    if (!y) spots[key] = 0;
    if (was !== null) focusTitle(box);
  }

  return { arrived: arrived, watch: watch };
})();
