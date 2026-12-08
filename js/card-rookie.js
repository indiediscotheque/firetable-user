/**
 * card-rookie.js — the rookie card's marks, loaded the first time one is drawn
 * (js/cards.js). The hostbot stamps `rookie: true` on a DJ's first card ever,
 * printed during their first song in the room (lib/card-drops.js in
 * firetable-hostbot). In the spirit of rookie cards in sports and other
 * collectables: a gold foil frame, an "RC" shield and a "ROOKIE CARD" banner,
 * drawn over either card style once its pictures are in.
 */
(function () {
  var W = 225, H = 300;
  var GOLD = ["#8a6a1f", "#f7e08a", "#c9a227", "#fff4c2", "#a8801c"];

  /** A gold foil gradient across a box. */
  function foil(ctx, x, y, w, h) {
    var g = ctx.createLinearGradient(x, y, x + w, y + h);
    GOLD.forEach(function (c, i) { g.addColorStop(i / (GOLD.length - 1), c); });
    return g;
  }

  /**
   * The gold frame: a thick foil edge, and on the modern style a fine inner
   * line. The classic style's footer ("Printed …") runs along the very bottom,
   * so there the frame closes above it, and its number badge sits by the top
   * edge, so it has no inner line.
   */
  function frame(ctx, modern) {
    ctx.lineWidth = 4;
    ctx.strokeStyle = foil(ctx, 0, 0, W, H);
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

  /** The "RC" shield, with its top-left corner at x, y. */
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
    ctx.fillStyle = foil(ctx, x, y, w, h);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#5c4510";
    ctx.stroke();
    ctx.fillStyle = "#1a1408";
    ctx.font = "900 15px Inter, Helvetica, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("RC", x + w / 2, y + 21);
  }

  /** The "ROOKIE CARD" banner across the card, centred on y: a gold ribbon with notched ends. */
  function banner(ctx, y) {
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
    ctx.fillStyle = foil(ctx, x - notch, y - h / 2, w + notch * 2, h);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#5c4510";
    ctx.stroke();
    ctx.fillStyle = "#1a1408";
    ctx.font = "900 10px Inter, Helvetica, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("★  ROOKIE CARD  ★", W / 2, y + 3.5);
  }

  /**
   * Draw the rookie marks over a finished card.
   * @param {HTMLCanvasElement} canvas
   * @param {number} scale - what the card was drawn at (1: 225×300)
   * @param {boolean} modern - the "v2" style (else the classic one)
   */
  function rookie(canvas, scale, modern) {
    var ctx = canvas && canvas.getContext && canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    frame(ctx, modern);
    // clear of the name and number up top, and of each style's title strip
    if (modern) {
      shield(ctx, 24, 44);
      banner(ctx, 143);
    } else {
      shield(ctx, 10, 38);
      banner(ctx, 193);
    }
    ctx.restore();
  }

  firetable.cardRookie = rookie;
})();
