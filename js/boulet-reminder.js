/**
 * boulet-reminder.js — "You're a robot here": a small card in the chat for
 * a member who hasn't built a Bouletmaton while the room's avatars are
 * Bouletmatons. It takes its own place under the messages, so it covers
 * nothing and moves nothing, and it stays until it's answered: built, or put away with "Not
 * now", which is remembered for good on this device (Profile still has the
 * builder). Not beside a new member's first steps (js/first-steps.js): the
 * next visit, then.
 *
 * js/avatar-builder.js loads it the first time it's wanted, and calls
 * refresh() whenever what it depends on changes. Until December 2026 this was
 * a notice at the foot of the screen, over a phone's chat box, player and
 * tabs for 20 seconds, on every visit.
 *
 * Depends on: firetable.js (ftapi), helpers.js (avatarURL), avatar-builder.js
 */
firetable.bouletReminder = (function () {
  "use strict";
  var KEY = "firetableBouletNo"; // who put it away on this device: {uid: 1}
  var el = null, styled = false;

  function answered() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }

  function css() {
    if (styled) return;
    styled = true;
    var sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "#bouletReminder { flex: none; display: flex; align-items: center; gap: var(--pad2); margin: var(--pad2) var(--pad2) 0; padding: var(--pad2) var(--pad2) var(--pad2) var(--pad3); background: var(--color-bg-s2); border: 1px solid var(--color-border); border-radius: var(--radius-md); }" +
      "#bouletReminder img { flex: none; width: 2.5rem; height: 2.5rem; border-radius: 50%; background: var(--color-bg-t2); object-fit: cover; }" +
      "#bouletReminder p { flex: 1; min-width: 0; margin: 0; color: var(--color-text-muted); font-size: var(--fs-meta); line-height: 1.35; }" +
      "#bouletReminder b { display: block; color: var(--color-text-light); font-size: var(--fs-body); font-weight: 600; }" +
      "#bouletReminder .butt { flex: none; min-height: 2.75rem; padding: 0 var(--pad3); white-space: nowrap; }" +
      "#bouletReminder .linkButton { flex: none; min-height: 2.75rem; padding: 0 var(--pad1); white-space: nowrap; }"
    );
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);
  }

  function remove() {
    if (el) el.remove();
    el = null;
  }

  function notNow() {
    var no = answered();
    no[ftapi.uid] = 1;
    try { localStorage.setItem(KEY, JSON.stringify(no)); } catch (e) { /* private window: for this visit */ }
    remove();
    var box = document.getElementById("newchat");
    if (box && !box.disabled && matchMedia("(pointer: fine)").matches) box.focus({ preventScroll: true }); // the button that had the focus is gone
  }

  function draw() {
    var wrap = document.getElementById("chatsWrap");
    if (!wrap || el) return;
    css();
    el = document.createElement("section");
    el.id = "bouletReminder";
    el.setAttribute("aria-label", "Your avatar");
    el.innerHTML = '<img alt="" width="40" height="40"><p><b>You\'re a robot here</b>Build a Bouletmaton and it\'s your avatar.</p>' +
      '<button type="button" class="butt darkbutt" data-boulet="build">Build it</button><button type="button" class="linkButton" data-boulet="no">Not now</button>';
    el.querySelector("img").src = firetable.utilities.avatarURL(ftapi.uid, ftapi.uname || "", "110x110");
    el.addEventListener("click", function (e) {
      var b = e.target.closest("[data-boulet]");
      if (!b) return;
      if (b.getAttribute("data-boulet") === "build") firetable.ui.openBouletBuilder(true);
      else notNow();
    });
    wrap.after(el); // under the messages, so none of them moves
  }

  ftapi.events.on("loggedOut", remove);
  return {
    /** Show it, or take it away, as things are now. */
    refresh: function () {
      var wanted = ftapi.uid && firetable.avatars.shown() && firetable.myBoulet === null &&
        !answered()[ftapi.uid] && !document.getElementById("firstSteps");
      if (wanted) draw(); else remove();
    }
  };
})();
