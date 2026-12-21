/**
 * consent.js — "May we count your visit?", asked where the law wants a yes
 * before Google Analytics sets its cookies (js/analytics.js loads this for a
 * visitor whose clock is set to Europe and who hasn't answered yet; nobody
 * else downloads it). Until there's an answer nothing of Google's loads. No is
 * as easy as yes, and either is kept on this device; Settings › Privacy
 * changes it later.
 *
 * It isn't in the way: nothing behind it is blocked, and it doesn't take the
 * focus. It needs nothing of the site's, since the About, Privacy and Terms
 * pages load it too.
 */
(function () {
  "use strict";
  if (!window.ftAnalytics || document.getElementById("ft-consent")) return;

  // (--pb-h: the player and the phone's tabs along the bottom, js/discover.js)
  var sheet = new CSSStyleSheet();
  sheet.replaceSync(
    "#ft-consent { position: fixed; z-index: 90; inset: auto 1rem calc(1rem + var(--pb-h, 0px) + env(safe-area-inset-bottom, 0px)) 1rem; box-sizing: border-box; max-width: 30rem; margin: 0 auto; padding: 1rem;" +
    " color: var(--color-text); background: var(--color-bg-t3); border-radius: var(--radius-md); font-size: 0.875rem; line-height: 1.45; text-align: left;" +
    " box-shadow: 0 0.75rem 2rem -0.5rem var(--shadow-color), 0 0 0 1px rgba(var(--ink-rgb), 0.12); }" +
    "#ft-consent h2 { margin: 0 0 0.25rem; font-size: 1rem; font-weight: 600; color: var(--color-text-light); }" +
    "#ft-consent p { margin: 0 0 0.75rem; }" +
    "#ft-consent a { color: inherit; text-decoration: underline; }" +
    "#ft-consent div { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }" +
    "#ft-consent button { min-height: 2.75rem; padding: 0 1rem; border: 0; border-radius: var(--radius-md); font: inherit; font-weight: 600; cursor: pointer; color: var(--color-text-light); background: rgba(var(--ink-rgb), 0.12); }" +
    "#ft-consent button:hover { background: rgba(var(--ink-rgb), 0.2); }" +
    "#ft-consent button:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }"
  );
  document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);

  var box = document.createElement("section");
  box.id = "ft-consent";
  box.setAttribute("aria-labelledby", "ft-consentTitle");
  box.innerHTML = '<h2 id="ft-consentTitle">May we count your visit?</h2>' +
    '<p>Google Analytics tells us how many people come by and which pages they open. It sets cookies, so it\'s up to you. <a href="/privacy">Privacy Policy</a></p>' +
    '<div><button type="button" data-count="no">No</button><button type="button" data-count="yes">Yes</button></div>';

  function close() {
    document.removeEventListener("ft-analytics", close);
    box.remove();
  }

  box.addEventListener("click", function (e) {
    var button = e.target.closest("[data-count]");
    if (!button) return;
    window.ftAnalytics.set(button.getAttribute("data-count") === "yes");
    close();
  });
  // answered in Settings meanwhile
  document.addEventListener("ft-analytics", close);

  document.body.appendChild(box);
})();
