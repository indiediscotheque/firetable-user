/**
 * chart-embed.js — a chart on another site (Discover's chart → Share → Put it
 * on your site): the code to paste, with Copy and a preview. Loaded the first
 * time it's asked for (js/discover.js embedDialog says which chart).
 *
 * Depends on: state.js (firetable), helpers.js (htmlEscape), ui.js (toast),
 *   css/share.css
 */
/** The sharing dialogs' stylesheet (css/share.css), once. */
firetable.shareCss = firetable.shareCss || function () {
  if (document.getElementById("share-css")) return;
  var meta = document.querySelector('meta[name="share-css"]');
  var link = document.createElement("link");
  link.id = "share-css";
  link.rel = "stylesheet";
  link.href = meta ? meta.content : "css/share.css";
  document.head.appendChild(link);
};

/**
 * @param {Object} o
 * @param {string} o.src - the embed's address (/embed/chart/?period=…)
 * @param {string} o.credit - the chart's page, linked under it
 * @param {string} o.name - the room's name
 * @param {string} o.note - which chart it shows ("It shows this chart.")
 * @param {string} [o.img] - instead of a chart, a picture that links to o.credit (an artist's badge)
 * @param {string} [o.heading] - the dialog's title
 */
firetable.chartEmbed = function (o) {
  "use strict";
  firetable.shareCss();
  var esc = function (s) { return firetable.utilities.htmlEscape(String(s == null ? "" : s)); };
  // a line of credit under it, a real link to this chart's page (a link inside the frame doesn't count as one from their site)
  var code = '<iframe src="' + o.src + '" width="400" height="640" style="border:0;border-radius:8px" title="' + esc(o.name) + ' chart" loading="lazy"></iframe>' +
    '\n<p style="margin:4px 0 0;font:12px sans-serif"><a href="' + esc(o.credit) + '">' + esc(o.name) + " chart</a></p>";
  if (o.img) code = '<a href="' + esc(o.credit) + '"><img src="' + esc(o.img) + '" width="240" height="64" alt="' + esc(o.name) + '" style="border:0"></a>';
  var dlg = document.getElementById("dEmbedBox");
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = "dEmbedBox";
    dlg.setAttribute("aria-labelledby", "dEmbedTitle");
    document.body.appendChild(dlg);
    dlg.addEventListener("click", function (e) {
      if (e.target.closest(".closeModal") || e.target === dlg) return dlg.close();
      if (e.target.closest(".d-copycode")) {
        var text = dlg.querySelector("textarea").value;
        var done = function () { firetable.ui.toast("Code copied", "success"); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { dlg.querySelector("textarea").select(); });
        else dlg.querySelector("textarea").select();
      }
    });
  }
  dlg.innerHTML = '<div class="modalBox"><div class="modalHeader"><h2 id="dEmbedTitle">' + esc(o.heading || "Put the chart on your site") + "</h2>" +
    '<button type="button" class="butt graybutt iconbutt closeModal" title="Close" aria-label="Close"><i class="material-symbols-outlined" aria-hidden="true">close</i></button></div>' +
    '<div class="modalContent d-embed"><p>Paste this where ' + (o.img ? "the badge" : "the chart") + " should go. " + esc(o.note) + (o.img ? "" : " Each song links back here.") + "</p>" +
    '<textarea readonly rows="4" aria-label="The code">' + esc(code) + "</textarea>" +
    '<button type="button" class="butt d-copycode">Copy the code</button>' +
    (o.img ? '<img src="' + esc(o.img) + '" width="240" height="64" alt="Preview" />' : '<iframe src="' + esc(o.src) + '" width="400" height="640" title="Preview" loading="lazy"></iframe>') + "</div></div>";
  if (!dlg.open) dlg.showModal();
};
