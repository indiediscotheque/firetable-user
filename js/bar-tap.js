/**
 * bar-tap.js — where a click or tap on the player bar opens the full-screen player.
 *
 * The bar (#dMini, js/discover.js) opens the full-screen player from its empty
 * stretches only (the owner, December 5, 2026): a click that lands beside a
 * button or a slider was most likely meant for it, so it does nothing rather
 * than open the player over what the person was doing.
 *   - A control (button, link, slider) does its own thing, as ever. The cover
 *     opens the player; on a phone the title and the artist do too.
 *   - Every other control keeps its whole column of the bar, and KEEP px either
 *     side: above it, below it and in the gaps between it and its neighbours,
 *     a click does nothing.
 *   - A control that runs along the bar (the progress line on its top edge)
 *     keeps a band of KEEP px around it instead.
 *   - What's left (beside the song, between the groups of buttons) opens the
 *     player, and only there does a mouse show the hand (.pb[data-can-open],
 *     css/discover.css).
 */
(function () {
  "use strict";
  var CONTROLS = "button, a, input, select, label, [role='button']";
  var KEEP = 12; // px a click must be clear of a control, either side

  function phone() { return matchMedia("(max-width: 639px)").matches; }

  /** A control whose own click opens the player: the cover; on a phone the title and the artist. */
  function opener(el) {
    if (el.classList.contains("d-mini-open")) return true;
    return phone() && (el.classList.contains("d-sheetlink") || !!el.closest(".pb-artist"));
  }

  /**
   * Is (x, y) clear of every box? `bar` and each box are {left, right, top, bottom}.
   * A box under half the bar's width keeps its column; a wider one keeps a band.
   */
  function clear(x, y, bar, boxes, keep) {
    return boxes.every(function (b) {
      if (x < b.left - keep || x > b.right + keep) return true;
      if (b.right - b.left < (bar.right - bar.left) / 2) return false;
      return y < b.top - keep || y > b.bottom + keep;
    });
  }

  /** The boxes of the bar's controls that are on screen and don't open the player themselves. */
  function boxes(bar) {
    var out = [];
    bar.querySelectorAll(CONTROLS).forEach(function (el) {
      if (opener(el)) return;
      if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) return;
      var b = el.getBoundingClientRect();
      if (b.width >= 2 && b.height >= 2) out.push(b); // not one kept for screen readers alone
    });
    return out;
  }

  /** Where the click was; one from the keyboard or from code has no place, so its target's middle. */
  function place(e) {
    if (e.clientX || e.clientY) return { x: e.clientX, y: e.clientY };
    var b = e.target.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }

  /** Does this click (or this pointer, where it is) open the full-screen player? */
  function opens(e) {
    var t = e.target;
    var bar = t && t.closest ? t.closest("#dMini") : null;
    if (!bar) return false;
    var hit = t.closest(CONTROLS);
    if (hit) return opener(hit);
    var at = place(e);
    return clear(at.x, at.y, bar.getBoundingClientRect(), boxes(bar), KEEP);
  }

  // a mouse over the bar: the hand only where a click would open the player
  // (an attribute, not a class: renderBar writes the bar's classes afresh)
  var shown = null;
  document.addEventListener("pointermove", function (e) {
    if (e.pointerType !== "mouse") return;
    var bar = e.target && e.target.closest ? e.target.closest("#dMini") : null;
    if (shown && shown !== bar) shown.removeAttribute("data-can-open");
    shown = bar;
    if (bar) bar.toggleAttribute("data-can-open", opens(e));
  });

  firetable.barTap = { opens: opens, clear: clear, KEEP: KEEP };
})();
