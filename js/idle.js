/**
 * idle.js — whether you're here or away, as the room sees it.
 *
 * Away is five minutes (IDLE_TIMEOUT) without mouse, keyboard or touch, or a
 * hidden tab; here again on the next touch, or when the tab shows.
 *
 * You're one person in every window you have open, and they all write one
 * record (users/<uid>/idle), so none of them speaks only for itself:
 * - Windows of this browser tell each other when they're used and when
 *   they're left (a BroadcastChannel, nothing over the network). One in use
 *   keeps the others from saying away, the popped-out chat (js/popout.js)
 *   included: it writes nothing itself, the room's window does.
 * - Another device that says away while you're using this one is put right as
 *   soon as this page hears of it, from the list of people it follows anyway.
 *
 * A hidden tab counts as away once it has stayed hidden HIDDEN_AWAY (a
 * minute) on a computer: every report reaches every browser in the room
 * (the database bills each), and a quick look at another tab isn't worth
 * two. On a touch screen it's at once: a phone that locks stops the page's
 * timers, so a later report might never be sent (and the bot's push
 * notifications go to people who are away). Leaving the page reports at once
 * everywhere.
 *
 * Depends on: constants.js (IDLE_TIMEOUT), firetable.js
 *   (ftapi.actions.changeIdleStatus, which skips repeats)
 */
(function () {
  var HIDDEN_AWAY = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? 0 : 60000;
  var PUT_RIGHT_EVERY = 3000; // a report the database refuses isn't sent straight back
  var used = Date.now();      // this window's last touch
  var elsewhere = 0;          // the last touch in another window of this browser
  var last = 0, putRight = 0, timer = null, hiding = null, channel = null;

  function report(isIdle) { ftapi.actions.changeIdleStatus(isIdle, 1); }
  function tell(what) {
    try { if (channel) channel.postMessage(what); } catch (e) { /* closing */ }
  }
  /** In use: this window in view and touched lately, or another one touched lately. */
  function here() {
    var since = Date.now() - IDLE_TIMEOUT;
    return (!document.hidden && used > since) || elsewhere > since;
  }

  /** Away once nothing has been touched for IDLE_TIMEOUT. */
  function wait() {
    clearTimeout(timer);
    var left = Math.max(used, elsewhere) + IDLE_TIMEOUT - Date.now();
    if (left > 0) timer = setTimeout(wait, left);
    else report(true);
  }
  function touched() {
    used = last = Date.now();
    tell("used");
    report(false);
    wait();
  }
  /** This window is hidden or going: away, unless another one is in use. */
  function leave() {
    clearTimeout(hiding);
    hiding = null;
    tell("left");
    if (document.hidden && !here()) report(true);
  }

  // input: dictation and some phone keyboards write without a key press; wheel: reading back through the chat
  ["mousemove", "keydown", "mousedown", "touchstart", "input", "wheel"].forEach(function (ev) {
    window.addEventListener(ev, function (e) {
      // mousemove fires constantly: at most once a second
      if (e.isTrusted && Date.now() - last >= 1000) touched();
    }, { passive: true, capture: true });
  });
  document.addEventListener("visibilitychange", function () {
    clearTimeout(hiding);
    hiding = null;
    if (!document.hidden) touched();
    else if (HIDDEN_AWAY) hiding = setTimeout(leave, HIDDEN_AWAY);
    else leave();
  });
  // the page going away (closed, or frozen in the background): no minute to wait
  window.addEventListener("pagehide", leave);
  document.addEventListener("freeze", leave);

  try { channel = new BroadcastChannel("firetable-in-use"); } catch (e) { /* an older browser: each window for itself */ }
  if (channel) channel.onmessage = function (e) {
    if (e.data === "used") {
      elsewhere = Date.now();
      report(false);
      wait();
    } else if (e.data === "left") {
      elsewhere = 0;
      if (!hiding && !here()) report(true); // (hidden less than a minute: its own timer says)
    }
  };

  // Another of your devices said away while this one is in use
  ftapi.events.on("usersChanged", function (users) {
    var me = ftapi.uid && users && users[ftapi.uid];
    if (!me || !me.idle || !me.idle.isIdle || !here() || Date.now() - putRight < PUT_RIGHT_EVERY) return;
    putRight = Date.now();
    report(false);
  });
  wait();
})();
