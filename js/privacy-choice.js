/**
 * privacy-choice.js — the Privacy page's own switch for Google Analytics on
 * this device (js/analytics.js), for a visitor with no account to open
 * Settings from.
 */
window.addEventListener("load", function () {
  "use strict";
  var line = document.getElementById("countVisits");
  if (!line) return;
  var words = line.querySelector("span"), button = line.querySelector("button");
  function show() {
    var counted = window.ftAnalytics, on = !!counted && counted.on();
    words.textContent = navigator.globalPrivacyControl === true
      ? "Google Analytics is off here: your browser asks sites not to track you."
      : "On this device, Google Analytics is " + (on ? "on." : "off.");
    button.hidden = !counted;
    button.textContent = on ? "Turn it off" : "Turn it on";
  }
  button.addEventListener("click", function () { window.ftAnalytics.set(!window.ftAnalytics.on()); });
  document.addEventListener("ft-analytics", show);
  show();
  line.hidden = false;
});
