/**
 * chart-share.js — a room chart as a picture or on another site, from
 * Discover's Share menu (js/discover.js shareChart, which loads this the
 * first time one is asked for; js/lazy.js, the chart-share-js meta).
 *
 * firetable.chartShare(how, o): how is "image" (1080 × 1350, for posts and
 * stories: js/chart-image.js draws it) or "embed" (the code for another site,
 * always showing the latest unless a chart was picked: js/chart-embed.js).
 * o: the chart's period, id, whether one was picked, its title, the room's
 * name, its page (credit) and its first ten rows ({t, a, plays, art}).
 */
firetable.chartShare = function (how, o) {
  "use strict";
  if (how === "image") {
    if (!o.rows.length) return firetable.ui.toast("This chart has no songs yet.");
    firetable.ui.toast("Making the image…");
    ftLazy.own("chart-image-js", "js/chart-image.js").then(function () {
      return firetable.chartImage({ title: o.title, file: "room-chart-" + (o.period === "all" ? "all-time" : o.id) + ".png", rows: o.rows });
    }).catch(function (err) {
      console.error("[firetable] the chart's image:", err);
      firetable.ui.toast("Couldn't make the image.", "error");
    });
    return;
  }
  var one = o.picked && o.period !== "all";
  var embed = {
    src: location.origin + "/embed/chart/?period=" + o.period + (one ? "&id=" + encodeURIComponent(o.id) : ""),
    credit: o.credit, name: o.room,
    note: one ? "It shows this chart." : "It always shows the latest " + (o.period === "all" ? "all-time chart" : o.period + "'s chart") + "."
  };
  ftLazy.own("chart-embed-js", "js/chart-embed.js").then(function () { firetable.chartEmbed(embed); }, function () {
    firetable.ui.toast("Couldn't load the code. Check your connection and try again.", "error");
  });
};
