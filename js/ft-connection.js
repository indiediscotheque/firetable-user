/**
 * ft-connection.js — when this page's connection to the database is open.
 *
 * Firebase's free plan gives the room's database 100 connections at once and
 * 10 GB of downloads a month. Every open page of the site holds a connection
 * and is sent everything that happens in the room, whoever is looking. Four
 * kinds of page held one for nobody, so they wait (the Firebase SDK keeps what
 * the page asked to follow, and asks for it when the connection opens):
 *
 * - A robot's (a search engine, a link preview, a scripted browser): it reads
 *   the page as it came, and the library's pages come filled in
 *   (tools/plain-pages.mjs). The sitemap lists thousands of them, and each
 *   one a search engine opened read the room's whole state from the database.
 *   The first touch, key or mouse move connects, so a person whose browser
 *   was taken for a robot waits a moment at most.
 * - A library page someone new lands on (/music/..., on a device that has
 *   never signed in): the page is there already, filled in, and the room's
 *   state is wanted once there's somebody to see it, so it waits for the same
 *   first touch, key or mouse move, or a minute in view. Not every robot
 *   says it's one: on December 29, 2026 a crawler going through the library
 *   under ordinary browsers' names (about 85 pages an hour, 100 KB each)
 *   downloaded more in a day than everyone in the room.
 * - One opened in a tab nobody has looked at yet (or prerendered), on a
 *   device that has never signed in: it connects when it's first shown.
 * - A guest's, hidden for half an hour, that the room can't sound on (the
 *   browser holds its sound back until a tap, or it isn't playing Live): it
 *   lets go, and connects again and catches up when it's looked at.
 *
 * A member's page is never held: being in the room is being connected, and
 * signing in opens a waiting connection at once. Anything that goes wrong
 * here leaves the connection open, as it always was.
 *
 * A connection that's wanted and hasn't come after fifteen seconds (the
 * network blocks the database, or it's down) is said on the page, with a way
 * to try again (js/load-note.js); the SDK keeps trying, and the note goes when
 * it gets through.
 *
 * ftapi.connection.start() runs from ftapi.init, before anything is followed.
 * Depends on: firetable.js (ftapi)
 */
ftapi.connection = (function () {
  "use strict";
  // who names itself a robot ("Googlebot/2.1", "bingbot", "GPTBot", "Bytespider", "facebookexternalhit")
  var ROBOT = /bot\b|crawl|spider|slurp|lighthouse|pagespeed|preview|externalhit|GoogleOther|Google-InspectionTool|Mediapartners/i;
  var NOT_ROBOT = /cubot/i; // a phone maker
  // (a screen reader or a switch can press something with none of the first five; not "focusin": a script moving the focus counts as trusted)
  var PERSON = ["pointerdown", "pointermove", "keydown", "touchstart", "wheel", "click"];
  var C = {
    idleAfter: 30 * 60000, // a guest's hidden page lets go after this long
    lateAfter: 15000,      // no connection this long after it was wanted: the page says so
    readAfter: 60000,      // a library page someone new landed on connects by itself after this long in view
    why: null              // why it's waiting: "robot", "landed", "unseen" or "idle"; null while it's open
  };
  var local = false;  // the database is on this computer (the test emulators): a scripted browser there is a test
  var waiting = [];   // whenOpen()'s promises
  var idleTimer = null;

  function hasAccount() {
    try { return !!localStorage.getItem("ft-has-account"); } catch (e) { return false; } // js/auth-forms.js AUTH_KNOWN_KEY
  }
  /** @returns {boolean} this browser names itself a robot (js/telemetry.js asks too: a robot's page isn't a visit) */
  C.named = function () {
    var ua = navigator.userAgent || "";
    return ROBOT.test(ua) && !NOT_ROBOT.test(ua);
  };
  /** @returns {boolean} this browser says it's a robot, or is driven by a script */
  C.robot = function () {
    return C.named() || (!!navigator.webdriver && !local);
  };
  /** @returns {boolean} the page is one of the library's, filled in by the deploy (tools/plain-pages.mjs): there's something to read without the database */
  function landed() {
    return location.pathname.indexOf("/music/") === 0 && !!document.querySelector("#dBrowse[data-prerendered]");
  }
  /** Someone reading without touching anything: connected after a while in view. */
  function reading() {
    setTimeout(function () {
      if (C.why !== "landed") return;
      if (document.hidden) reading(); else open();
    }, C.readAfter);
  }
  /**
   * The room sounds on this page, or would the moment a song comes on: Live
   * is what it plays and the browser lets it. (A quiet room counts: a tab left
   * open to hear when someone starts stays connected.)
   */
  function hearing() {
    var d = window.firetable && firetable.discover;
    var live = d && d.state ? d.state().listening : true;
    return !!live && !document.body.classList.contains("media-blocked");
  }

  function hold(why) {
    if (C.why || ftapi.uid) return;
    C.why = why;
    ftapi.db().goOffline();
  }
  /**
   * For the search engines it knows by name (Google, Bing, Yandex, Baidu,
   * DuckDuckGo, Yahoo), the Firebase SDK doesn't connect: it reads everything
   * the page follows by a request each, about thirty a page, and those can't
   * be held. It decides by the browser's name the first time the database is
   * used, so that first use (the hold itself) happens with the name out of
   * sight: the robot gets the ordinary connection, which waits. If the
   * browser won't have its name covered, the SDK reads as it always did.
   */
  function unnamed(firstUse) {
    var covered = false;
    try {
      Object.defineProperty(navigator, "userAgent", { get: function () { return "Mozilla/5.0"; }, configurable: true });
      covered = true;
    } catch (e) { /* as it always was */ }
    try { firstUse(); } finally { if (covered) delete navigator.userAgent; }
  }
  function open() {
    if (!C.why) return;
    C.why = null;
    ftapi.db().goOnline();
    waiting.splice(0).forEach(function (go) { go(); });
  }
  /** @returns {boolean} the connection is waiting for a person */
  C.held = function () { return !!C.why; };
  /** Resolves once the connection is open (at once when it is): for reads that would otherwise give up waiting and take a dearer way. */
  C.whenOpen = function () {
    return C.why ? new Promise(function (go) { waiting.push(go); }) : Promise.resolve();
  };

  function person(e) {
    if (!e.isTrusted) return;
    PERSON.forEach(function (type) { window.removeEventListener(type, person, true); });
    if (C.why === "robot" || C.why === "landed") open();
  }
  function untilPerson() {
    PERSON.forEach(function (type) { window.addEventListener(type, person, { capture: true, passive: true }); });
  }
  function idle() {
    if (!document.hidden || ftapi.uid || C.why) return;
    if (hearing()) { idleTimer = setTimeout(idle, C.idleAfter); return; } // listening in the background: asked again later
    hold("idle");
  }
  function seen() {
    clearTimeout(idleTimer);
    if (document.hidden) {
      if (!ftapi.uid && !C.why) idleTimer = setTimeout(idle, C.idleAfter);
    } else if (C.why === "unseen" || C.why === "idle") open();
  }

  /** Say so when the first connection doesn't come (".info/connected" is the SDK's own word: nothing is downloaded for it). */
  function tellIfLate() {
    var here = false;
    ftapi.db().ref(".info/connected").on("value", function (snap) {
      here = snap.val() === true;
      if (here && window.ftLoadNote) window.ftLoadNote.hide();
    });
    C.whenOpen().then(function () {
      setTimeout(function () {
        if (here || C.why) return;
        ftLazy.own("load-note-js", "js/load-note.js").then(function () {
          if (!here) window.ftLoadNote.show("Can't reach the room yet. Still trying: check your connection, or a blocker that may be stopping it.");
        }, function () { /* offline altogether */ });
      }, C.lateAfter);
    });
  }

  /** From ftapi.init, right after the Firebase app is made. */
  C.start = function (config) {
    try {
      local = /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(String((config && config.databaseURL) || ""));
      // signed in (now, or restored from an earlier visit): never held
      firebase.app("firetable").auth().onAuthStateChanged(function (user) {
        if (!user) return;
        clearTimeout(idleTimer);
        open();
      });
      if (C.robot()) {
        unnamed(function () { hold("robot"); });
        untilPerson();
      } else if (hasAccount()) { /* a member's device: open */
      } else if (document.prerendering || document.hidden) hold("unseen");
      else if (landed()) {
        hold("landed");
        untilPerson();
        reading();
      }
      document.addEventListener("visibilitychange", seen);
      document.addEventListener("prerenderingchange", seen);
      window.addEventListener("pageshow", seen); // back from the browser's page cache
      tellIfLate();
    } catch (e) {
      console.warn("[firetable] the connection opens as usual:", e && e.message);
      try { open(); } catch (e2) { /* it was never held */ }
    }
  };
  return C;
})();
