/**
 * load-note.js — says the page can't start, or can't reach the room, with a
 * way to try again: a strip along the top of the page. Loaded only then:
 * - by js/telemetry.js, when one of the scripts every page starts with
 *   didn't load (the page would sit there half drawn, with nothing said);
 * - by js/ft-connection.js, when the database hasn't answered a while after
 *   the page asked for it; the strip goes by itself once it does.
 *
 * The site's other scripts and styles may be what's missing, so it uses none
 * of them. Like js/old-browser.js it's written, and minified, for any browser
 * (tools/minify.mjs OLD_BROWSERS).
 */
(function () {
  "use strict";
  var ID = "loadNote";

  function button(text, name, done) {
    var b = document.createElement("button");
    b.type = "button";
    if (name) b.setAttribute("aria-label", name);
    b.appendChild(document.createTextNode(text));
    b.onclick = done;
    var look = b.style;
    look.minWidth = "44px";
    look.minHeight = "44px";
    look.marginLeft = "12px";
    look.padding = "0 16px";
    look.border = "1px solid #fff";
    look.borderRadius = "22px";
    look.background = "transparent";
    look.color = "#fff";
    look.font = "inherit";
    look.cursor = "pointer";
    return b;
  }
  function hide() {
    var note = document.getElementById(ID);
    if (note && note.parentNode) note.parentNode.removeChild(note);
  }
  /** @param {string} text - what didn't load, in a sentence or two */
  function show(text) {
    if (!document.body) { document.addEventListener("DOMContentLoaded", function () { show(text); }); return; }
    if (document.getElementById(ID)) return;
    var note = document.createElement("div");
    note.id = ID;
    note.setAttribute("role", "alert");
    var look = note.style;
    look.position = "fixed";
    look.left = "0";
    look.right = "0";
    look.top = "0";
    look.zIndex = "2147483647";
    look.padding = "8px 16px";
    look.background = "#000";
    look.color = "#fff";
    look.font = "16px/1.4 sans-serif";
    look.textAlign = "center";
    note.appendChild(document.createTextNode(text));
    note.appendChild(button("Try again", "", function () { location.reload(); }));
    var close = button("×", "Close this note", hide);
    close.style.border = "0";
    close.style.marginLeft = "0";
    note.appendChild(close);
    document.body.insertBefore(note, document.body.firstChild);
  }
  window.ftLoadNote = { show: show, hide: hide };
})();
