/**
 * keep-awake.js — the screen stays on while the app is in front.
 *
 * A phone left on the room dims after half a minute and locks soon after,
 * and a locked phone stops the music: the room's songs play in YouTube's and
 * SoundCloud's own players, which a browser pauses once the page is out of
 * sight. So while the page is the one in front (visible: not another tab,
 * not another app, not a locked screen), the browser is asked to keep the
 * screen on (the Screen Wake Lock API). It lets go by itself the moment the
 * page leaves the front, and is asked again when it's back.
 *
 * On by default in the installed app and on phones and tablets. In a
 * computer's browser tab it's off unless turned on, since there the music
 * plays on with the screen asleep, and a tab left open all day would keep
 * the monitor lit. Settings › Playback and display › "Keep the screen on"
 * changes it either way, on this device; its row is added here, so it costs
 * the first load nothing.
 *
 * Others can ask for the screen too, whatever the setting says: Discover's
 * full-screen player does while it's open (firetable.keepAwake.want("full",
 * true), js/discover-full.js). One lock is held for all of them.
 *
 * A browser may refuse (a battery saver, an iPhone's Low Power Mode, an
 * older browser that wants a tap first): asked again at the next tap or key,
 * no more than once in RETRY_MS, and Settings says it isn't allowed just now.
 *
 * init.js loads this once the page is up (two seconds in).
 *
 * Depends on: state.js (firetable), storage.js, install.js (isApp, isPhone)
 */
firetable.keepAwake = (function () {
  "use strict";

  /** This device's choice: "true" or "false"; none: the device's default (byDefault) */
  var KEY = "firetableKeepAwake";
  /** A refusal isn't asked about again sooner than this (ms) */
  var RETRY_MS = 20000;

  /** The browser's lock, while the screen is held */
  var lock = null;
  var asking = false;
  /** Who wants the screen on: "app" (the setting), "full" (Discover's full-screen player) */
  var wants = {};
  /** The last request was refused, and when; a retry waits for the next tap or key */
  var refused = false, refusedAt = 0, armed = false;

  function supported() {
    return !!(navigator.wakeLock && navigator.wakeLock.request);
  }

  /** The installed app, or a phone or tablet: there a sleeping screen is a locked device, and the music stops. */
  function byDefault() {
    var i = firetable.install;
    return !!i && (i.isApp() || i.isPhone());
  }

  /** Is "Keep the screen on" on, on this device? */
  function on() {
    var raw = localStorage[KEY];
    return raw === "true" || (raw !== "false" && byDefault());
  }

  function wanted() {
    return Object.keys(wants).some(function (k) { return wants[k]; });
  }

  function letGo() {
    var held = lock;
    lock = null;
    if (held) held.release().catch(function () { /* gone already */ });
  }

  /** Ask again at the next tap or key (a browser that refused may allow it then). */
  function retryOnTouch() {
    if (armed) return;
    armed = true;
    var again = function () {
      if (Date.now() - refusedAt < RETRY_MS) return; // just refused: a later tap asks
      armed = false;
      document.removeEventListener("pointerdown", again, true);
      document.removeEventListener("keydown", again, true);
      sync();
    };
    document.addEventListener("pointerdown", again, true);
    document.addEventListener("keydown", again, true);
  }

  function setRefused(now) {
    if (refused === now) return;
    refused = now;
    render();
  }

  /** Hold the screen when someone wants it and the page is in front; let go otherwise. */
  function sync() {
    if (!supported()) return;
    if (!wanted() || document.visibilityState !== "visible") return letGo();
    if (lock || asking) return;
    asking = true;
    navigator.wakeLock.request("screen").then(function (held) {
      asking = false;
      lock = held;
      setRefused(false);
      held.addEventListener("release", function () {
        if (lock !== held) return; // let go here
        // the browser took it back: the page left the front (asked again when it returns), or a battery saver came on
        lock = null;
        retryOnTouch();
      });
      sync(); // no longer wanted, or the page left meanwhile
    }, function () {
      asking = false;
      refusedAt = Date.now();
      setRefused(document.visibilityState === "visible" && wanted());
      retryOnTouch();
    });
  }

  /**
   * Ask for the screen to stay on, or stop asking, for one reason.
   * @param {string} why - who's asking ("full": Discover's full-screen player)
   * @param {boolean} yes
   */
  function want(why, yes) {
    wants[why] = !!yes;
    sync();
  }

  /** The setting as it stands (and the switch showing it). */
  function apply() {
    render();
    want("app", on());
  }

  /**
   * Turn "Keep the screen on" on or off, on this device.
   * @param {boolean} yes
   */
  function set(yes) {
    localStorage[KEY] = yes ? "true" : "false";
    apply();
  }

  /** Settings › Playback and display: its switch, after "Disable media playback" (added once). */
  function row() {
    var box = document.getElementById("keepAwakeToggle");
    if (box) return box;
    var media = document.getElementById("mediaDisableToggle");
    var line = media && media.closest(".settingline");
    if (!line) return null;
    line.insertAdjacentHTML("afterend",
      '<div class="settingline"><input type="checkbox" id="keepAwakeToggle" name="keepAwakeToggle" aria-describedby="keepAwakeHint">' +
      '<label for="keepAwakeToggle">Keep the screen on</label></div>' +
      '<p class="settingHint" id="keepAwakeHint"></p>');
    box = document.getElementById("keepAwakeToggle");
    box.addEventListener("change", function () { set(box.checked); });
    return box;
  }

  /** The switch and the line under it say how things stand. */
  function render() {
    var box = row(), hint = document.getElementById("keepAwakeHint");
    if (!box || !hint) return;
    box.disabled = !supported();
    box.checked = supported() && on();
    hint.textContent = !supported() ? "This browser can't keep the screen on."
      : refused && on() ? "This device isn't allowing it just now: a battery saver or Low Power Mode turns it off."
      : "While the room is the app or tab in front, this device's screen won't dim or lock.";
  }

  document.addEventListener("visibilitychange", sync);
  window.addEventListener("pageshow", function (e) { if (e.persisted) sync(); }); // back from the browser's page cache
  // installed while it was open: it's the app now, and its default is on
  try { window.matchMedia("(display-mode: standalone)").addEventListener("change", apply); } catch (e) { /* an older browser: the next visit */ }
  apply();

  return {
    want: want, set: set, on: on, supported: supported,
    /** Is the screen being held on right now? */
    held: function () { return !!lock; }
  };
})();
