/**
 * popout.js — the chat in a window of its own.
 *
 * In the room (js/lazy.js loads this the first time "Pop out chat" is
 * pressed, on a computer's screen): opens ./?popout=chat#live in a small
 * window named "firetable-chat" (pressed again, it comes to the front), and
 * folds the room's own chat into a note, "Chat is in its own window", with a
 * button to bring it back. Closing that window brings it back too.
 *
 * In that window (?popout=chat: js/head.js set ftPopout, the "popout" class
 * and css/popout.css before the first paint; js/lazy.js loads this with the
 * page): the chat column fills the window, with the mentions, reactions and
 * the GIF picker as in the room. It plays nothing (js/player.js, js/settings.js)
 * and says nothing of its own about who's here, who's idle or who's on the
 * decks (js/firetable.js): the room's window does that, and counts typing here
 * as you being there (js/idle.js). Its title is "Chat · <room>".
 *
 * Depends on: state.js (firetable), head.js (ftPopout), ui.js (toast),
 *   config.js (ftconfigs)
 */
firetable.popout = (function () {
  "use strict";
  var NAME = "firetable-chat";
  var SIZE = "popup,width=420,height=720";
  var win = null, watch = 0, note = null;

  /** Load css/popout.css into the room's window (the pop-out window has it already). */
  function stylesheet() {
    if (document.getElementById("popout-css")) return;
    var meta = document.querySelector('meta[name="popout-css"]');
    var css = document.createElement("link");
    css.id = "popout-css";
    css.rel = "stylesheet";
    css.href = meta ? meta.content : "css/popout.css";
    document.head.appendChild(css);
  }

  /** The pop-out window's address: this site's page, Live, with ?popout=chat. */
  function address() {
    return new URL("./?popout=chat#live", document.baseURI).href;
  }

  // ── The room's window ──

  /** Fold the room's chat into the note (or unfold it). */
  function fold(on) {
    var box = document.getElementById("actualChat");
    document.documentElement.classList.toggle("chat-popped", on);
    if (on && box && !note) {
      box.insertAdjacentHTML("afterbegin", '<div id="chatPopped" role="status">' +
        '<i class="material-symbols-outlined" aria-hidden="true">pip</i>' +
        '<p>Chat is in its own window.</p>' +
        '<button type="button" class="butt graybutt small" id="chatPoppedBack">Bring it back</button></div>');
      note = document.getElementById("chatPopped");
      note.querySelector("#chatPoppedBack").addEventListener("click", back);
    }
    if (!on && note) { note.remove(); note = null; }
    if (!on) firetable.utilities.scrollToBottom();
  }

  /** The window was closed (by its own close button, or "Bring it back"). */
  function closed() {
    clearInterval(watch);
    watch = 0;
    win = null;
    fold(false);
  }

  /** "Bring it back": close the chat's window, and the room's chat is back. */
  function back() {
    if (win && !win.closed) win.close();
    closed();
    var box = document.getElementById("newchat");
    if (box && !box.disabled) box.focus();
  }

  /** "Pop out chat": open the window, or bring it to the front. */
  function open() {
    if (win && !win.closed) return win.focus();
    stylesheet();
    win = window.open(address(), NAME, SIZE);
    if (!win) {
      firetable.ui.toast("The browser stopped the chat's window opening. Allow pop-ups for this site, then try again.", "error");
      return;
    }
    fold(true);
    clearInterval(watch);
    watch = setInterval(function () { if (!win || win.closed) closed(); }, 1000);
    window.addEventListener("pagehide", function () { if (win && !win.closed) win.close(); }, { once: true });
  }

  // ── The pop-out window ──

  function title() {
    var room = (typeof ftconfigs !== "undefined" && (ftconfigs.roomNameShort || ftconfigs.roomName)) || "the room";
    return "Chat · " + room;
  }

  /** Start the pop-out window: its title, kept when the page tries to change it (js/discover.js). */
  function start() {
    if (!ftPopout) return;
    var want = title();
    document.title = want;
    var el = document.querySelector("title");
    if (el) new MutationObserver(function () { if (document.title !== want) document.title = want; }).observe(el, { childList: true, characterData: true, subtree: true });
  }

  return { open: open, back: back, start: start, address: address, title: title };
})();
