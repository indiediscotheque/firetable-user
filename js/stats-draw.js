/**
 * stats-draw.js — the drawings of Discover's stats (js/discover-stats.js):
 * the week's days as bars, its hours as a clock, its genres as columns, the
 * top artists and DJs as ranked rows, and the numbers as tiles. Each one is
 * HTML (an SVG for the clock), drawn from plain numbers, with the room's own
 * colours (css/stats.css) in the dark and light looks alike.
 *
 * Every mark says what it is: pointed at or tabbed to, a tip shows its
 * numbers (one tip for the page, bindTips), and each drawing carries the same
 * numbers as a table for screen readers. Nothing here reads the database.
 *
 * Loaded with js/discover-stats.js, the first time Charts' week or You is
 * drawn (js/lazy.js, the stats-draw-js meta in index.html).
 */
firetable.statsDraw = (function () {
  "use strict";
  var DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

  function esc(s) { return firetable.utilities.htmlEscape(String(s == null ? "" : s)); }
  function num(x) { return Math.round(Number(x || 0)).toLocaleString("en-US"); }
  function ms(name) { return '<i class="material-symbols-outlined" aria-hidden="true">' + name + "</i>"; }
  function plural(n, one, many) { return num(n) + " " + (Math.round(n) === 1 ? one : many); }
  function max(list) { return list.reduce(function (m, x) { return Math.max(m, Number(x) || 0); }, 0); }
  function pctOf(x, of) { return of > 0 ? Math.max(0, Math.min(100, (Number(x) || 0) / of * 100)) : 0; }

  /** Seconds as words: "2 days, 4 h", "14 h 20 min", "45 min". */
  function duration(secs) {
    var mins = Math.round((Number(secs) || 0) / 60);
    if (mins < 60) return mins + " min";
    var h = Math.floor(mins / 60), m = mins % 60;
    if (h < 48) return h + " h" + (m ? " " + m + " min" : "");
    return Math.floor(h / 24) + " days, " + (h % 24) + " h";
  }

  /** How much more or less than before, as a chip: an arrow and the change in words, never colour alone. */
  function delta(now, before, what) {
    if (before == null || !isFinite(before) || before <= 0) return "";
    var d = Math.round((now - before) / before * 100);
    var cls = d === 0 ? "st-same" : d > 0 ? "st-up" : "st-down";
    var words = d === 0 ? "the same as " + what : Math.abs(d) + "% " + (d > 0 ? "more" : "fewer") + " than " + what;
    return '<span class="st-delta ' + cls + '" title="' + esc(words) + '">' + ms(d === 0 ? "trending_flat" : d > 0 ? "arrow_upward" : "arrow_downward") +
      "<span aria-hidden=\"true\">" + Math.abs(d) + '%</span><span class="sr-only">' + esc(words) + "</span></span>";
  }

  /** A table only screen readers see, with a drawing's numbers. */
  function table(caption, head, rows) {
    return '<table class="sr-only"><caption>' + esc(caption) + "</caption><thead><tr>" + head.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r) { return "<tr>" + r.map(function (c, i) { return i ? "<td>" + esc(c) + "</td>" : '<th scope="row">' + esc(c) + "</th>"; }).join("") + "</tr>"; }).join("") + "</tbody></table>";
  }

  /**
   * The numbers as tiles.
   * @param {Array<{label: string, value: string, sub?: string, delta?: string, href?: string}>} list
   */
  function tiles(list) {
    return '<div class="st-tiles">' + list.map(function (t) {
      var inner = '<span class="st-tlabel">' + esc(t.label) + '</span><span class="st-tvalue">' + esc(t.value) + (t.delta || "") + "</span>" +
        (t.sub ? '<span class="st-tsub">' + esc(t.sub) + "</span>" : "");
      return t.href ? '<a class="st-tile" href="' + t.href + '">' + inner + "</a>" : '<div class="st-tile">' + inner + "</div>";
    }).join("") + "</div>";
  }

  /** The legend of the days' bars: each series switches on and off. */
  function dayLegend(o) {
    var item = function (key, cls, label, on) {
      return '<button type="button" class="st-key ' + cls + '" data-stshow="' + key + '" aria-pressed="' + on + '"><span class="st-swatch" aria-hidden="true"></span>' + esc(label) + "</button>";
    };
    return '<div class="st-legend" role="group" aria-label="Show on the chart"><span class="st-key st-now st-fixed"><span class="st-swatch" aria-hidden="true"></span>' + esc(o.nowLabel) + "</span>" +
      (o.prev ? item("prev", "st-prev", o.prevLabel, o.show.prev) : "") +
      (o.avg ? item("avg", "st-avgkey", o.avgLabel, o.show.avg) : "") + "</div>";
  }

  /** One day's words, for its tip and for screen readers. */
  function dayWords(o, i) {
    var u = function (x) { return plural(x, o.unit[0], o.unit[1]); };
    return DAY_LONG[i] + ": " + u(o.now[i]) + (o.prev ? " · " + o.prevLabel.toLowerCase() + " " + num(o.prev[i]) : "") +
      (o.avg ? " · average " + (Math.round(o.avg[i] * 10) / 10).toLocaleString("en-US") : "");
  }

  /**
   * The week's days as bars: this week, the week before beside it, the average as a tick.
   * @param {{now: number[], prev?: number[], avg?: number[], unit: string[], nowLabel: string, prevLabel?: string, avgLabel?: string,
   *   show: {prev: boolean, avg: boolean}, pick?: number|null, pickable?: boolean, today?: number|null, title: string}} o
   */
  function days(o) {
    var top = Math.max(max(o.now), o.prev && o.show.prev ? max(o.prev) : 0, o.avg && o.show.avg ? max(o.avg) : 0, 1);
    var cols = o.now.map(function (v, i) {
      var words = dayWords(o, i);
      var bars = '<span class="st-bar st-now" style="--h:' + pctOf(v, top).toFixed(1) + '%"></span>' +
        (o.prev && o.show.prev ? '<span class="st-bar st-prev" style="--h:' + pctOf(o.prev[i], top).toFixed(1) + '%"></span>' : "") +
        (o.avg && o.show.avg ? '<span class="st-avg" style="--h:' + pctOf(o.avg[i], top).toFixed(1) + '%"></span>' : "");
      var label = '<span class="st-dlabel">' + DAY_NAMES[i] + "</span>";
      var cls = "st-day" + (o.pick === i ? " on" : "") + (o.today === i ? " st-today" : "");
      return o.pickable
        ? '<button type="button" class="' + cls + '" data-stday="' + i + '" data-tip="' + esc(words) + '" aria-pressed="' + (o.pick === i) + '" aria-label="' + esc(words) + '"><span class="st-bars">' + bars + "</span>" + label + "</button>"
        : '<div class="' + cls + '" tabindex="0" role="img" data-tip="' + esc(words) + '" aria-label="' + esc(words) + '"><span class="st-bars" aria-hidden="true">' + bars + "</span>" + label + "</div>";
    }).join("");
    return '<figure class="st-fig st-days"><figcaption class="st-figtitle">' + esc(o.title) + "</figcaption>" + dayLegend(o) +
      '<div class="st-dayrow"' + (o.pickable ? ' role="group" aria-label="Pick a day"' : "") + ">" + cols + "</div></figure>";
  }

  /** An annular wedge of the clock, from angle a0 to a1 (radians, 0 at the top) between radii r0 and r1. */
  function wedge(a0, a1, r0, r1) {
    var p = function (a, r) { return (100 + r * Math.sin(a)).toFixed(2) + " " + (100 - r * Math.cos(a)).toFixed(2); };
    return "M" + p(a0, r0) + " L" + p(a0, r1) + " A" + r1 + " " + r1 + " 0 0 1 " + p(a1, r1) + " L" + p(a1, r0) + " A" + r0 + " " + r0 + " 0 0 0 " + p(a0, r0) + "Z";
  }

  /** "5 AM", "12 PM": an hour on a 12-hour clock where the visitor's own clock is one, else "05:00". */
  function hourName(h) {
    var twelve = /am|pm/i.test(new Date(2026, 0, 1, 13).toLocaleTimeString());
    if (!twelve) return (h < 10 ? "0" : "") + h + ":00";
    return (h % 12 || 12) + (h < 12 ? " AM" : " PM");
  }

  /**
   * The day's hours as a clock (midnight at the top), the average as a ring of dots.
   * @param {{hours: number[], avg?: number[]|null, unit: string[], title: string, note?: string}} o
   */
  function clock(o) {
    var top = Math.max(max(o.hours), o.avg ? max(o.avg) : 0, 1);
    var R0 = 42, R1 = 94, step = Math.PI * 2 / 24, gap = 0.025;
    var busiest = o.hours.indexOf(max(o.hours));
    var parts = o.hours.map(function (v, h) {
      var r = R0 + (R1 - R0) * pctOf(v, top) / 100;
      var words = hourName(h) + ": " + plural(v, o.unit[0], o.unit[1]) + (o.avg ? " · average " + (Math.round(o.avg[h] * 10) / 10).toLocaleString("en-US") : "");
      return '<path class="st-hour' + (h === busiest && v ? " st-peak" : "") + '" d="' + wedge(h * step + gap, (h + 1) * step - gap, R0, Math.max(r, R0 + 1.5)) + '" data-tip="' + esc(words) + '"></path>';
    }).join("");
    var ring = "";
    if (o.avg) {
      var pts = o.avg.map(function (v, h) {
        var a = (h + 0.5) * step, r = R0 + (R1 - R0) * pctOf(v, top) / 100;
        return [(100 + r * Math.sin(a)).toFixed(2), (100 - r * Math.cos(a)).toFixed(2)];
      });
      ring = '<polygon class="st-ring" points="' + pts.map(function (p) { return p.join(","); }).join(" ") + '"></polygon>' +
        pts.map(function (p) { return '<circle class="st-ringdot" cx="' + p[0] + '" cy="' + p[1] + '" r="1.8"></circle>'; }).join("");
    }
    var marks = [[0, "00"], [6, "06"], [12, "12"], [18, "18"]].map(function (m) {
      var a = m[0] * step, r = R0 - 12;
      return '<text class="st-clocklabel" x="' + (100 + r * Math.sin(a)).toFixed(1) + '" y="' + (100 - r * Math.cos(a) + 3).toFixed(1) + '" text-anchor="middle">' + m[1] + "</text>";
    }).join("");
    var summary = max(o.hours) ? "Busiest at " + hourName(busiest) + ", " + plural(o.hours[busiest], o.unit[0], o.unit[1]) : "Nothing yet";
    return '<figure class="st-fig st-clock"><figcaption class="st-figtitle">' + esc(o.title) + "</figcaption>" +
      '<div class="st-clockwrap"><svg viewBox="0 0 200 200" class="st-clocksvg" role="img" aria-label="' + esc(o.title + ". " + summary) + '"><circle class="st-clockface" cx="100" cy="100" r="' + R1 + '"></circle>' + parts + ring + marks + "</svg>" +
      '<div class="st-clockside"><span class="st-tlabel">Busiest hour</span><span class="st-tvalue">' + esc(max(o.hours) ? hourName(busiest) : "None yet") + "</span>" +
      '<span class="st-tlabel">' + esc(o.unit[1].charAt(0).toUpperCase() + o.unit[1].slice(1)) + " then</span><span class=\"st-tvalue\">" + num(o.hours[busiest]) + "</span>" +
      (o.avg ? '<span class="st-key st-avgkey st-fixed"><span class="st-swatch st-dot" aria-hidden="true"></span>Average</span>' : "") +
      (o.note ? '<span class="st-note">' + esc(o.note) + "</span>" : "") + "</div></div>" +
      table(o.title, ["Hour", o.unit[1]].concat(o.avg ? ["Average"] : []), o.hours.map(function (v, h) { return [hourName(h), num(v)].concat(o.avg ? [String(o.avg[h])] : []); })) + "</figure>";
  }

  /**
   * Columns a week each, a colour a genre (in a fixed order, "Other" last and grey).
   * @param {{labels: string[], series: Array<{name: string, n: number[]}>, other?: number[], pick?: string|null, title: string, unit: string[]}} o
   */
  function stack(o) {
    var all = o.series.concat(o.other && max(o.other) ? [{ name: "Other", n: o.other, other: true }] : []);
    var totals = o.labels.map(function (_, i) { return all.reduce(function (s, g) { return s + (g.n[i] || 0); }, 0); });
    var top = Math.max(max(totals), 1);
    var cls = function (g, j) { return g.other ? "st-gother" : "st-g" + (j + 1); };
    var cols = o.labels.map(function (label, i) {
      var segs = all.map(function (g, j) {
        var v = g.n[i] || 0;
        if (!v) return "";
        var dim = o.pick && o.pick !== g.name ? " st-dim" : "";
        return '<span class="st-seg ' + cls(g, j) + dim + '" style="--h:' + pctOf(v, top).toFixed(2) + '%" data-tip="' + esc(g.name + ", " + label + ": " + plural(v, o.unit[0], o.unit[1])) + '"></span>';
      }).reverse().join("");
      return '<div class="st-scol" tabindex="0" data-tip="' + esc(label + ": " + plural(totals[i], o.unit[0], o.unit[1])) + '"><span class="st-sbars">' + segs + '</span><span class="st-dlabel">' + esc(label) + "</span></div>";
    }).join("");
    var legend = '<div class="st-legend st-glegend" role="group" aria-label="Pick a genre to follow">' + all.map(function (g, j) {
      return '<button type="button" class="st-key ' + cls(g, j) + '" data-stgenre="' + esc(g.name) + '" aria-pressed="' + (o.pick === g.name) + '"><span class="st-swatch" aria-hidden="true"></span>' + esc(g.name) + "</button>";
    }).join("") + "</div>";
    return '<figure class="st-fig st-stack"><figcaption class="st-figtitle">' + esc(o.title) + "</figcaption>" + legend +
      '<div class="st-srow" aria-hidden="true">' + cols + "</div>" +
      table(o.title, ["Genre"].concat(o.labels), all.map(function (g) { return [g.name].concat(g.n.map(num)); })) + "</figure>";
  }

  /**
   * Ranked rows with a bar for each one's share of the first.
   * @param {string} title
   * @param {Array<{name: string, href?: string, img?: string, n: number, sub?: string}>} items
   * @param {string[]} unit
   */
  function ranks(title, items, unit) {
    if (!items.length) return "";
    var top = Math.max(items[0].n, 1);
    return '<section class="st-ranks"><h3 class="st-figtitle">' + esc(title) + '</h3><ol class="st-ranklist">' + items.map(function (it, i) {
      var name = it.href ? '<a class="st-rname" href="' + it.href + '">' + esc(it.name) + "</a>" : '<span class="st-rname">' + esc(it.name) + "</span>";
      return '<li class="st-rank"><span class="st-rnum">' + (i + 1) + "</span>" +
        (it.img ? '<span class="st-rart" style="background-image:url(' + esc(it.img) + ')" aria-hidden="true"></span>' : "") +
        '<span class="st-rwords">' + name + (it.sub ? '<span class="st-rsub">' + esc(it.sub) + "</span>" : "") +
        '<span class="st-rbar" style="--w:' + pctOf(it.n, top).toFixed(1) + '%" aria-hidden="true"></span></span>' +
        '<span class="st-rcount">' + esc(plural(it.n, unit[0], unit[1])) + "</span></li>";
    }).join("") + "</ol></section>";
  }

  // ─── The tip ────────────────────────────────────────────────────────────
  var tipEl = null;
  function showTip(el) {
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.id = "stTip";
      tipEl.className = "st-tip";
      tipEl.setAttribute("aria-hidden", "true"); // the marks carry the same words for screen readers
      document.body.appendChild(tipEl);
    }
    tipEl.textContent = el.getAttribute("data-tip");
    tipEl.hidden = false;
    var r = el.getBoundingClientRect(), t = tipEl.getBoundingClientRect();
    var x = Math.max(8, Math.min(window.innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
    var y = r.top - t.height - 8 < 8 ? r.bottom + 8 : r.top - t.height - 8;
    tipEl.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
  }
  function hideTip() { if (tipEl) tipEl.hidden = true; }

  /** One tip for every mark under root (pointer and keyboard alike). */
  function bindTips(root) {
    if (!root || root._stTips) return;
    root._stTips = true;
    var over = function (e) {
      var el = e.target.closest && e.target.closest("[data-tip]");
      if (el && root.contains(el) && el.closest(".st")) showTip(el); else hideTip();
    };
    root.addEventListener("pointerover", over);
    root.addEventListener("focusin", over);
    root.addEventListener("pointerleave", hideTip);
    root.addEventListener("focusout", hideTip);
    root.addEventListener("scroll", hideTip, { passive: true, capture: true });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") hideTip(); });
  }

  return { days: days, clock: clock, stack: stack, ranks: ranks, tiles: tiles, delta: delta, duration: duration, table: table,
    bindTips: bindTips, hideTip: hideTip, num: num, plural: plural, hourName: hourName, DAY_NAMES: DAY_NAMES, DAY_LONG: DAY_LONG };
})();
