/**
 * first-steps.js — a new member's first steps, over the chat: say hi, add
 * songs, take a turn on the decks. Each is ticked once it's done, however it
 * was done; the last one (or its ×) puts the card away for good.
 *
 * Only for an account signing in for the first time ever (no users/<uid>/
 * joined yet), on the device it was made on: js/lazy.js loads this then, and
 * again while localStorage "firetableFirstSteps" ({uid, done}) has steps left. It reads
 * nothing from the database: everything comes from what the page follows
 * anyway (the chat, the open playlist, the decks and the waitlist).
 *
 * Depends on: firetable.js (ftapi), ui.js (hopOn), nav-state.js, helpers.js
 */
firetable.firstSteps = (function () {
  "use strict";
  var KEY = "firetableFirstSteps";
  var STEPS = [
    { id: "hi", icon: "forum", title: "Say hi", text: "Everyone here reads the chat.", label: "Say hi" },
    { id: "songs", icon: "library_add", title: "Add songs", text: "Bring a playlist from YouTube or SoundCloud, or search. You DJ from here.", label: "Add songs" },
    { id: "decks", icon: "headphones", title: "Take a turn", text: "Hop on the decks and your next song plays for everyone.", label: "Hop on" }
  ];
  var state = null, el = null;

  function css() {
    var sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "#firstSteps { flex: none; max-height: 60%; overflow: auto; margin: 0 var(--pad2) var(--pad2); padding: var(--pad3); background: var(--color-bg-s2); border: 1px solid var(--color-border); border-radius: var(--radius-md); }" +
      "#firstSteps header { display: flex; align-items: center; justify-content: space-between; gap: var(--pad2); }" +
      "#firstSteps h2 { margin: 0; font-size: var(--fs-title); font-weight: 600; color: var(--color-text-light); }" +
      "#firstSteps ol { display: grid; gap: var(--pad2); margin: var(--pad2) 0 0; padding: 0; list-style: none; }" +
      "#firstSteps li { display: grid; grid-template-columns: 1.5rem 1fr auto; align-items: center; gap: var(--pad2); }" +
      "#firstSteps li > i { font-size: 1.25rem; color: var(--color-text-muted); }" +
      "#firstSteps li b { display: block; color: var(--color-text-light); font-size: var(--fs-body); font-weight: 600; }" +
      "#firstSteps li span { display: block; color: var(--color-text-muted); font-size: var(--fs-meta); line-height: 1.35; }" +
      "#firstSteps li .butt { min-height: 2.75rem; padding: 0 var(--pad3); white-space: nowrap; }" +
      "#firstSteps li.done > i { color: var(--color-success); }" +
      "#firstSteps li.done b { font-weight: 400; color: var(--color-text-muted); }"
    );
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private window: for this visit */ }
  }

  function close() {
    try { localStorage.removeItem(KEY); } catch (e) { /* nothing kept */ }
    state = null;
    if (el) el.remove();
    el = null;
  }

  function row(step) {
    var done = state.done.indexOf(step.id) !== -1;
    return '<li class="' + (done ? "done" : "") + '" data-step="' + step.id + '"><i class="material-symbols-outlined" aria-hidden="true">' + (done ? "check_circle" : step.icon) + "</i>" +
      "<div><b>" + step.title + (done ? '<span class="sr-only">, done</span>' : "") + "</b>" + (done ? "" : "<span>" + step.text + "</span>") + "</div>" +
      (done ? "" : '<button type="button" class="butt darkbutt" data-first="' + step.id + '">' + step.label + "</button>") + "</li>";
  }

  function draw() {
    if (!state) return;
    var wrap = document.getElementById("chatsWrap");
    if (!wrap) return;
    if (!el) {
      el = document.createElement("section");
      el.id = "firstSteps";
      el.setAttribute("aria-labelledby", "firstStepsTitle");
      el.addEventListener("click", press);
    }
    el.innerHTML = '<header><h2 id="firstStepsTitle">New here? Three things to try</h2>' +
      '<button type="button" class="butt graybutt iconbutt" data-first="close" aria-label="Put these away"><i class="material-symbols-outlined" aria-hidden="true">close</i></button></header>' +
      "<ol>" + STEPS.map(row).join("") + "</ol>";
    if (el.nextElementSibling !== wrap) wrap.before(el);
    if (firetable.bouletReminder) firetable.bouletReminder.refresh(); // one card at a time: this one
  }

  /** A step is done (by its button or any other way). */
  function did(id) {
    if (!state || state.done.indexOf(id) !== -1) return;
    state.done.push(id);
    if (window.ftAnalytics) window.ftAnalytics.event("first_step", { step: id }); // which, never whose (js/analytics.js)
    if (state.done.length === STEPS.length) {
      close();
      firetable.ui.toast("That's everything. Enjoy the room!", "success");
      return;
    }
    save();
    draw();
  }

  var hasSongs = function () { return !!ftapi.queue && Object.keys(ftapi.queue).length > 0; };

  var DO = {
    close: close,
    hi: function () {
      var box = document.getElementById("newchat");
      if (!box.value) {
        box.value = "Hi! I'm new here.";
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    },
    songs: function () {
      firetable.nav.setMobileTab("mm-playlists");
      if (!hasSongs()) firetable.importer.open();
    },
    decks: function () {
      if (hasSongs()) return firetable.actions.hopOn();
      firetable.ui.toast("Add a song or two first: the decks play from your playlist.");
    }
  };

  function press(e) {
    var b = e.target.closest("[data-first]");
    if (b) DO[b.getAttribute("data-first")]();
  }

  function follow() {
    var up = function (list) {
      if (state && list && Object.keys(list).some(function (k) { return list[k] && list[k].id === ftapi.uid; })) did("decks");
    };
    ftapi.events.on("newChat", function (m) { if (state && m && m.id === ftapi.uid && !/^!/.test(m.txt || "")) did("hi"); });
    ftapi.events.on("playlistChanged", function () { if (state && hasSongs()) did("songs"); });
    ftapi.events.on("tableChanged", up);
    ftapi.events.on("waitlistChanged", up);
    ftapi.events.on("loggedOut", function () { state = null; if (el) el.remove(); el = null; });
  }

  var following = false;
  return {
    /** Show the steps `uid` has left (js/lazy.js, once they're signed in). */
    start: function (uid) {
      try { state = JSON.parse(localStorage.getItem(KEY)); } catch (e) { state = null; }
      if (!state || state.uid !== uid) state = { uid: uid, done: [] };
      save(); // the next visit isn't a first sign-in
      if (!following) {
        following = true;
        css();
        follow();
      }
      if (hasSongs()) did("songs"); // a visitor's crate came along
      draw();
    }
  };
})();
