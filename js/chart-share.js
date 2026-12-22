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
 *
 * On an artist's page (o.artist: their name, o.slug: their page's) the same
 * two are for the artist: a picture of their most played songs here to post,
 * and a badge for their own site that links to their page.
 */
firetable.chartShare = function (how, o) {
  "use strict";
  if (how === "image") {
    if (!o.rows.length) return firetable.ui.toast(o.artist ? "No songs of theirs to show yet." : "This chart has no songs yet.");
    firetable.ui.toast("Making the image…");
    ftLazy.own("chart-image-js", "js/chart-image.js").then(function () {
      if (o.artist) return firetable.chartImage({ heading: o.artist, title: "Most played by the room's DJs", file: o.slug + "-indie-discotheque.png", rows: o.rows, foot: o.credit.replace(/^https?:\/\/(www\.)?/, "") });
      return firetable.chartImage({ title: o.title, file: "room-chart-" + (o.period === "all" ? "all-time" : o.id) + ".png", rows: o.rows });
    }).catch(function (err) {
      console.error("[firetable] the chart's image:", err);
      firetable.ui.toast("Couldn't make the image.", "error");
    });
    return;
  }
  var badge = o.artist && {
    heading: "A badge for " + o.artist, img: location.origin + "/img/badge.png", credit: o.credit, name: o.artist + " on " + o.room,
    note: "Made for the artist's own site or link page. It links to their songs here."
  };
  var one = o.picked && o.period !== "all";
  var embed = {
    src: location.origin + "/embed/chart/?period=" + o.period + (one ? "&id=" + encodeURIComponent(o.id) : ""),
    credit: o.credit, name: o.room,
    note: one ? "It shows this chart." : "It always shows the latest " + (o.period === "all" ? "all-time chart" : o.period + "'s chart") + "."
  };
  ftLazy.own("chart-embed-js", "js/chart-embed.js").then(function () { firetable.chartEmbed(badge || embed); }, function () {
    firetable.ui.toast("Couldn't load the code. Check your connection and try again.", "error");
  });
};
