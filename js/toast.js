/**
 * toast.js — short app-styled notices at the foot of the screen, in place of
 * the browser's alert(): firetable.ui.toast(msg, type, opts).
 *
 * #ft-toast is a manual popover, so it shows above open dialogs too. One
 * notice at a time: a new one replaces the one showing (and hands on its
 * "gone" callback, so queued notices carry on).
 *
 * How long it stays: 3.5 s (an error 5 s), longer for a long message (time
 * to read it), and at least 6 s when it has a button (Undo) to press. With a
 * button it can be pointed at or tabbed into, and while it is the clock
 * stops (a thin bar along its foot shows the time left); Escape there puts
 * it away. An error is read out at once (aria-live="assertive"), the rest
 * when the screen reader is free.
 *
 * Depends on: state.js (firetable.ui)
 */
firetable.ui = firetable.ui || {};

(function () {
  "use strict";
  var FADE = 220; // the fade-out, css/looks.css #ft-toast
  var ui = firetable.ui;
  var clock = { left: 0, from: 0, paused: false };

  /** How long a notice stays: a base, more for a long one, and time to press its button. */
  function lifetime(msg, type, acts, asked) {
    if (asked) return asked;
    var ms = (type === "error" ? 5000 : 3500) + Math.max(0, String(msg).length - 40) * 50;
    if (acts.length) ms = Math.max(ms, 6000);
    return Math.min(ms, 10000);
  }

  function hideToast(el) {
    try {
      if (el.hidePopover && el.matches(":popover-open")) el.hidePopover();
    } catch (e) { /* ignore */ }
    var done = ui._toastOnHide;
    ui._toastOnHide = null;
    if (done) done();
  }

  /** Fade it out now, and take it off the page once faded. */
  function fadeOut(el) {
    clearTimeout(ui._toastTimer);
    ui._toastTimer = null;
    el.classList.remove("show", "is-paused");
    ui._toastHideTimer = setTimeout(function () { hideToast(el); }, FADE);
  }

  function run(el, ms) {
    clock.left = ms;
    clock.from = Date.now();
    clock.paused = false;
    ui._toastTimer = setTimeout(function () { fadeOut(el); }, ms);
  }

  /** Hold the clock while the notice is pointed at or has the focus. */
  function pause(el) {
    if (clock.paused || !ui._toastTimer) return;
    clearTimeout(ui._toastTimer);
    clock.left = Math.max(1500, clock.left - (Date.now() - clock.from));
    clock.paused = true;
    el.classList.add("is-paused");
  }
  function resume(el) {
    if (!clock.paused || el.matches(":hover") || el.contains(document.activeElement)) return;
    el.classList.remove("is-paused");
    run(el, clock.left);
  }

  function actionButton(el, act, seq) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ft-toast-action";
    btn.textContent = act.label;
    btn.addEventListener("click", function () {
      act.fn();
      if (seq !== ui._toastSeq) return; // the action put up a toast of its own
      fadeOut(el);
    });
    return btn;
  }

  var wired = false;
  function wire(el) {
    if (wired) return;
    wired = true;
    el.addEventListener("pointerenter", function () { pause(el); });
    el.addEventListener("pointerleave", function () { setTimeout(function () { resume(el); }); });
    el.addEventListener("focusin", function () { pause(el); });
    el.addEventListener("focusout", function () { setTimeout(function () { resume(el); }); });
    el.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || !el.classList.contains("show")) return;
      e.stopPropagation();
      fadeOut(el);
    });
  }

  /**
   * Show a short notice at the foot of the screen.
   * @param {string} msg
   * @param {"error"|"success"|"notice"} [type]
   * @param {Object} [opts]
   * @param {number} [opts.duration] - ms on screen (default: from its length and type)
   * @param {{label:string, fn:Function}} [opts.action] - a button in the toast
   * @param {Array<{label:string, fn:Function}>} [opts.actions] - several
   * @param {Function} [opts.onHide] - called once it has gone
   */
  ui.toast = function (msg, type, opts) {
    var el = document.getElementById("ft-toast");
    if (!el || !msg) return;
    opts = opts || {};
    wire(el);
    clearTimeout(ui._toastTimer);
    clearTimeout(ui._toastHideTimer);
    // Which toast this is: a background tab runs the fade-in frame only once
    // it's seen again, by which time this toast may have had its time or been
    // replaced. It mustn't show up late then (or, without popovers, stay up).
    var seq = ui._toastSeq = (ui._toastSeq || 0) + 1;
    var prevHide = ui._toastOnHide;
    ui._toastOnHide = (prevHide || opts.onHide) ? function () {
      if (opts.onHide) opts.onHide();
      if (prevHide) prevHide();
    } : null;
    // an error is said straight away; set before the words change, so it applies to them
    el.setAttribute("aria-live", type === "error" ? "assertive" : "polite");
    el.textContent = msg;
    el.classList.remove("is-error", "is-success", "is-notice", "show", "has-action", "is-paused");
    if (type) el.classList.add("is-" + type);
    var acts = opts.actions || (opts.action ? [opts.action] : []);
    acts.forEach(function (act) { el.appendChild(actionButton(el, act, seq)); });
    if (acts.length) el.classList.add("has-action");
    var ms = lifetime(msg, type, acts, opts.duration);
    el.style.setProperty("--toast-ms", ms + "ms");
    try {
      if (el.showPopover && !el.matches(":popover-open")) el.showPopover();
    } catch (e) { /* popover unsupported: plain fixed element */ }
    requestAnimationFrame(function () {
      if (seq === ui._toastSeq && ui._toastTimer) el.classList.add("show");
    });
    run(el, ms);
  };
})();
