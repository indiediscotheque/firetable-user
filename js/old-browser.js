/**
 * old-browser.js — tells someone their browser is too old for the site.
 *
 * The site's scripts are written for Safari 15.4 (2022) and the Chrome and
 * Firefox of its day (tools/minify.mjs). An older browser can't read them:
 * the first one stops, the rest fall over after it, and the page sits there
 * with nothing working and nothing said. js/telemetry.js notices (the first
 * error in a browser without what those all have) and loads this file, which
 * says so in a strip along the top of the page, with a way to close it.
 *
 * It has to run where nothing else does, so it uses only what every browser
 * has had since 2011 (no let, arrows, classList or template text), sets its
 * own look (the site's stylesheets may not have applied either), and is
 * minified as it's written (tools/minify.mjs OLD_BROWSERS: ES5, or the
 * deploy's check fails).
 */
(function () {
  "use strict";
  var ID = "oldBrowserNote";
  function show() {
    if (document.getElementById(ID) || !document.body) return;
    var note = document.createElement("div");
    note.id = ID;
    note.setAttribute("role", "status");
    var look = note.style;
    look.position = "fixed";
    look.left = "0";
    look.right = "0";
    look.top = "0";
    look.zIndex = "2147483647";
    look.padding = "12px 56px 12px 16px";
    look.background = "#000";
    look.color = "#fff";
    look.font = "16px/1.4 sans-serif";
    look.textAlign = "center";
    note.appendChild(document.createTextNode(
      "This browser is too old to run this page, so parts of it won't work. Updating the browser, or opening the page in a current one, puts that right."));
    var close = document.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", "Close this note");
    close.appendChild(document.createTextNode("×"));
    var c = close.style;
    c.position = "absolute";
    c.right = "4px";
    c.top = "4px";
    c.width = "44px";
    c.height = "44px";
    c.border = "0";
    c.background = "transparent";
    c.color = "#fff";
    c.font = "24px/1 sans-serif";
    c.cursor = "pointer";
    close.onclick = function () { if (note.parentNode) note.parentNode.removeChild(note); };
    note.appendChild(close);
    document.body.insertBefore(note, document.body.firstChild);
  }
  if (document.body) show();
  else document.addEventListener("DOMContentLoaded", show);
})();
