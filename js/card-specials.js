/**
 * card-specials.js — the marks of a special card, loaded the first time one is
 * drawn (js/cards.js), over either card style once its pictures are in. The
 * hostbot stamps them when it prints a card (lib/card-drops.js in
 * firetable-hostbot):
 *
 * - `rookie: true`, a DJ's first card ever: in the spirit of rookie cards in
 *   sports and other collectables, a gold foil frame, an "RC" shield and a
 *   "ROOKIE CARD" banner.
 * - `auto`, why a card printed by itself: a banner of its own, each in its own
 *   colours. "fresh" (a song new to the room): FIRST PLAY, in mint. "hot" (the
 *   night's most fired song): HOT STREAK · N🔥 (`fires`), in flame.
 *   "milestone" (a DJ's 100th song here, 250th, …): Nth SONG (`milestone`), in
 *   platinum. "anniversary": N YEARS since the DJ's first set (`anniv`), in
 *   rose. "surprise" and a supermod's !printcard have none.
 * - `foil: true` (1 in 50 cards, any kind): a holographic rainbow sheen over
 *   the whole card.
 *
 * There's one banner: a rookie card's takes the place of any other. The foil
 * goes with anything, under the marks, so they stay crisp.
 */
(function () {
  var W = 225, H = 300;
  var FONT = "Inter, Helvetica, Arial, sans-serif";

  // each kind's foil (a gradient's stops), its ink (the words) and its edge
  var SCHEMES = {
    rookie: { foil: ["#8a6a1f", "#f7e08a", "#c9a227", "#fff4c2", "#a8801c"], ink: "#1a1408", edge: "#5c4510" },
    fresh: { foil: ["#0b5e52", "#8ff7dc", "#22c4a2", "#e0fff6", "#119c80"], ink: "#03231c", edge: "#063f36" },
    hot: { foil: ["#9c1606", "#ffb347", "#f25a1d", "#ffe08a", "#c62a0a"], ink: "#2a0500", edge: "#5e0c02" },
    milestone: { foil: ["#5a6578", "#f4f7fb", "#a9b5c8", "#ffffff", "#7a879c"], ink: "#101828", edge: "#2f3a4b" },
    anniversary: { foil: ["#7a1550", "#ffa6d5", "#e0529b", "#ffe3f2", "#a8286c"], ink: "#2c0419", edge: "#4c0a30" }
  };

  /** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 100th, 1,000th. */
  function ordinal(n) {
    n = Math.floor(Number(n));
    var tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] || "th";
    return n.toLocaleString("en-US") + tail;
  }

  /**
   * What a card's banner says, and in whose colours: the rookie's, else its
   * `auto` kind's; null for a card without one.
   * @param {Object} data - the card
   * @returns {{kind: string, text: string}|null}
   */
  function bannerOf(data) {
    var n;
    if (!data) return null;
    if (data.rookie) return { kind: "rookie", text: "★  ROOKIE CARD  ★" };
    switch (data.auto) {
      case "fresh": return { kind: "fresh", text: "★  FIRST PLAY  ★" };
      case "hot":
        n = Number(data.fires);
        return { kind: "hot", text: n > 0 ? "HOT STREAK · " + n + "🔥" : "HOT STREAK 🔥" };
      case "milestone":
        n = Number(data.milestone);
        return { kind: "milestone", text: "★  " + (n > 0 ? ordinal(n) + " SONG" : "MILESTONE") + "  ★" };
      case "anniversary":
        n = Number(data.anniv);
        return { kind: "anniversary", text: "★  " + (n > 0 ? n + (n === 1 ? " YEAR" : " YEARS") : "ANNIVERSARY") + "  ★" };
    }
    return null;
  }

  /** A foil gradient across a box, in a scheme's colours. */
  function foil(ctx, stops, x, y, w, h) {
    var g = ctx.createLinearGradient(x, y, x + w, y + h);
    stops.forEach(function (c, i) { g.addColorStop(i / (stops.length - 1), c); });
    return g;
  }

  /**
   * The rookie's gold frame: a thick foil edge, and on the modern style a fine
   * inner line. The classic style's footer ("Printed …") runs along the very
   * bottom, so there the frame closes above it, and its number badge sits by
   * the top edge, so it has no inner line.
   */
  function frame(ctx, modern) {
    ctx.lineWidth = 4;
    ctx.strokeStyle = foil(ctx, SCHEMES.rookie.foil, 0, 0, W, H);
    if (modern) {
      ctx.strokeRect(2, 2, W - 4, H - 4);
      ctx.lineWidth = 0.75;
      ctx.strokeStyle = "rgba(255,244,194,0.7)";
      ctx.strokeRect(6, 6, W - 12, H - 12);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(2, H);
    ctx.lineTo(2, 2);
    ctx.lineTo(W - 2, 2);
    ctx.lineTo(W - 2, H);
    ctx.moveTo(2, 289);
    ctx.lineTo(W - 2, 289);
    ctx.stroke();
  }

  /** The rookie's "RC" shield, with its top-left corner at x, y. */
  function shield(ctx, x, y) {
    var w = 30, h = 36;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h * 0.55);
    ctx.quadraticCurveTo(x + w, y + h * 0.85, x + w / 2, y + h);
    ctx.quadraticCurveTo(x, y + h * 0.85, x, y + h * 0.55);
    ctx.closePath();
    ctx.fillStyle = foil(ctx, SCHEMES.rookie.foil, x, y, w, h);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = SCHEMES.rookie.edge;
    ctx.stroke();
    ctx.fillStyle = SCHEMES.rookie.ink;
    ctx.font = "900 15px " + FONT;
    ctx.textAlign = "center";
    ctx.fillText("RC", x + w / 2, y + 21);
  }

  /** A banner across the card, centred on y: a foil ribbon with notched ends, in a scheme's colours. */
  function banner(ctx, y, scheme, text) {
    var x = 22, w = W - 44, h = 17, notch = 7;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.moveTo(x - notch, y - h / 2);
    ctx.lineTo(x + w + notch, y - h / 2);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w + notch, y + h / 2);
    ctx.lineTo(x - notch, y + h / 2);
    ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = foil(ctx, scheme.foil, x - notch, y - h / 2, w + notch * 2, h);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1;
    ctx.strokeStyle = scheme.edge;
    ctx.stroke();
    ctx.fillStyle = scheme.ink;
    ctx.font = "900 10px " + FONT;
    ctx.textAlign = "center";
    ctx.fillText(text, W / 2, y + 3.5);
  }

  /**
   * The foil: rainbow bands at a slant, twice across, mixed into the card so
   * its picture and words show through (soft light on what's bright, a faint
   * tint on what's dark), and two streaks of light catching it.
   */
  function sheen(ctx) {
    var hues = [0, 40, 70, 130, 190, 240, 290, 340, 360, 40, 70, 130, 190, 240, 290, 340, 360];
    var bands = ctx.createLinearGradient(0, 0, W, H);
    hues.forEach(function (h, i) { bands.addColorStop(i / (hues.length - 1), "hsl(" + h + ",100%,62%)"); });
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = bands;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.14;
    ctx.fillRect(0, 0, W, H);
    // the light: soft-edged white streaks across the bands
    ctx.globalAlpha = 1;
    [[0.18, 0.32], [0.58, 0.18]].forEach(function (s) {
      var g = ctx.createLinearGradient(0, H, W, 0);
      g.addColorStop(Math.max(0, s[0] - 0.08), "rgba(255,255,255,0)");
      g.addColorStop(s[0], "rgba(255,255,255," + s[1] + ")");
      g.addColorStop(Math.min(1, s[0] + 0.08), "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    });
    ctx.restore();
  }

  /**
   * Draw a special card's marks over the finished card.
   * @param {HTMLCanvasElement} canvas
   * @param {number} scale - what the card was drawn at (1: 225×300)
   * @param {boolean} modern - the "v2" style (else the classic one)
   * @param {Object} data - the card: rookie, auto (with fires, milestone, anniv), foil
   */
  function draw(canvas, scale, modern, data) {
    var ctx = canvas && canvas.getContext && canvas.getContext("2d");
    if (!ctx || !data) return;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (data.foil) sheen(ctx);
    if (data.rookie) {
      frame(ctx, modern);
      // clear of the name and number up top
      if (modern) shield(ctx, 24, 44);
      else shield(ctx, 10, 38);
    }
    var b = bannerOf(data);
    // clear of each style's title strip
    if (b) banner(ctx, modern ? 143 : 193, SCHEMES[b.kind], b.text);
    ctx.restore();
  }

  firetable.cardSpecials = draw;
  draw.bannerOf = bannerOf;
  draw.ordinal = ordinal;
})();
