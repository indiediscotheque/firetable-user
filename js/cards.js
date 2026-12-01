/**
 * cards.js — DJ card rendering on HTML5 Canvas.
 *
 * DJ cards are collectible items showing a song that was played, the DJ who
 * played it, album art, and a unique card number. They can be shared in chat
 * or gifted to the current DJ.
 *
 * Special card styles are selected via data.special (classic, id8, id9, v2).
 */

firetable.actions = firetable.actions || {};

// (The card case — your collection, its filters, featured cards, the larger
// view and gifting — is js/card-case.js, loaded the first time the case or a
// card's larger view opens: its stand-ins are in js/lazy.js.)

/**
 * Fetch card data from the server and render it on a canvas.
 * Used when a card is shared in chat.
 * @param {string} cardid - Card key
 * @param {string} chatid - Chat element ID (for the canvas target)
 */
firetable.actions.showCard = function (cardid, chatid) {
  ftapi.lookup.card(cardid, function (data) {
    firetable.actions.displayCard(data, chatid);
  });
};

/**
 * Render a DJ card onto a canvas element.
 *
 * Layout (225×300px):
 * - Top bar: DJ name + coloured circle with card number
 * - Centre: Avatar image overlaid on gradient
 * - Accent stripe: Card metadata (number, temperature)
 * - Bottom: Song title, artist, album art thumbnail, date
 *
 * @param {Object} data - Card data from the server
 * @param {string} data.djname - DJ's display name
 * @param {string} data.djid - DJ's user ID
 * @param {string} data.title - Song title
 * @param {string} data.artist - Artist name
 * @param {string} data.image - Album art URL
 * @param {Object} data.colors - {color, txt} accent colours
 * @param {number} data.cardnum - Unique card serial number
 * @param {string} data.num - Display number (single digit on circle badge)
 * @param {number} data.temp - "Max operating temperature" gag value
 * @param {number} data.date - Timestamp when the card was created
 * @param {string} [data.set] - Robohash set stamped at printing (cards before data.avs)
 * @param {string} [data.avs] - The DJ's avatar when it was printed (AVATAR_STYLES; "bouletmaton": their own, data.bm)
 * @param {string} [data.bm] - The DJ's Bouletmaton when it was printed (with avs "bouletmaton")
 * @param {string|boolean} [data.special] - Card style key: false/empty (classic), "id8", "id9", or "v2"
 * @param {string} chatid - Suffix for the canvas element ID ("cardMaker" + chatid)
 * @param {{scale: number}} [opts] - Draw at this many times the 225×300 size
 */
firetable.actions.displayCard = function (data, chatid, opts) {
  firetable.debug && console.log("display card");
  var scale = (opts && opts.scale) || 1;
  var original = scale === 1 ? JSON.parse(JSON.stringify(data)) : null; // before colours are adjusted below

  function finishCardRender() {
    // a card in the case (js/card-case.js, there once the case has opened)
    if (firetable.actions.markCardRendered) firetable.actions.markCardRendered(chatid);
  }

  // ── Normalize colours ──
  var defaultScheme = false;
  if (data.colors) {
    if (data.colors.color === "#fff" || data.colors.color === "#7f7f7f") {
      data.colors.color = firetable.orange;
      data.colors.txt = "#000";
      defaultScheme = true;
    }
  }

  // ── Default album art fallback ──
  if (data.image === "img/idlogo.png" && ftconfigs.defaultAlbumArtUrl.length) {
    data.image = ftconfigs.defaultAlbumArtUrl;
  }

  // The avatar the card was printed with: the room's style then (avs), and
  // with Bouletmaton the DJ's own then (bm). Cards printed before avs kept
  // only their Robohash set, drawn as it was (even one the room no longer offers).
  var cardStyle = firetable.utilities.normalizeAvatarStyle(data.avs);
  var set = /^set\d+$/.test(String(data.set || "")) ? data.set : "set1";
  var canvas = document.getElementById('cardMaker' + chatid);
  if (!canvas || !canvas.getContext) return;
  // Keep what it was drawn from, so "View larger" can redraw it sharply
  if (original) canvas.cardData = original;
  // Bigger avatars when drawing larger (2× is plenty, and the avatar server
  // rate-limits big images)
  var avatarPx = function (px) { var n = Math.round(px * Math.min(scale, 2)); return n + "x" + n; };
  /** The card's avatar picture at a size: a URL, or (Bouletmaton) a promise of one. */
  var avatarSrc = function (size) {
    if (cardStyle === "bouletmaton" && Bouletmaton.isCode(data.bm)) return Bouletmaton.picture(data.bm, parseInt(size, 10) || 256);
    if (cardStyle === "bouletmaton") return firetable.utilities.avatarURL(data.djid, data.djname, size, DEFAULT_AVATAR_STYLE, true); // no Bouletmaton stamped: a robot
    if (cardStyle) return firetable.utilities.avatarURL(data.djid, data.djname, size, cardStyle, true);
    return AVATAR_BASE_URL + data.djid + data.djname + ".png?size=" + size + "&set=" + set;
  };
  /** Point an image at the card's avatar. */
  var setAvatarSrc = function (img, size) {
    Promise.resolve(avatarSrc(size)).then(function (src) { img.src = src; }, function () { if (img.onerror) img.onerror(); });
  };
  /**
   * Load the DJ's avatar; if the big one fails (rate limit, offline), use the
   * normal size, and if that fails too, carry on without it (image = null).
   */
  var loadAvatar = function (px, onDone) {
    var img = new Image();
    var tries = [avatarPx(px)];
    if (scale !== 1) tries.push(px + "x" + px);
    img.onload = function () { onDone(img); };
    img.onerror = function () {
      if (tries.length) setAvatarSrc(img, tries.shift());
      else onDone(null);
    };
    setAvatarSrc(img, tries.shift());
  };

  var ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0); // all drawing below is in 225×300 units
  ctx.clearRect(0, 0, 225, 300);
  var accentColor = (data.colors && data.colors.color) || firetable.orange;
  var accentText = (data.colors && data.colors.txt) || "#fff";
  var accentRgb = firetable.utilities.hexToRGB(accentColor) || { r: 244, g: 129, b: 11 };
  var specialName = (data.special === false || data.special === null || typeof data.special === "undefined")
    ? ""
    : String(data.special).toLowerCase().trim();
  var isV2Theme = specialName === "v2";
  var anniversary = specialName === "id8" ? "id8" : (specialName === "id9" ? "id9" : "");
  var heroX = 16;
  var heroY = 16;
  var heroW = 193;
  var heroH = 150;

  /**
   * The part of the artwork to show in a slot of the given shape (width ÷
   * height; square when left out), like CSS's object-fit: cover: the
   * biggest centred piece of that shape, so the art is zoomed in or out to
   * fill the slot and runs off its edges rather than being stretched. A
   * YouTube thumbnail is a 16:9 frame (with black bars above and below on
   * the 4:3 sizes), and on art tracks the cover sits square in its middle
   * with dark bars either side, so the piece comes from that centre square:
   * the cover fills the slot edge to edge, with no bars at its sides.
   */
  function albumCrop(image, ratio) {
    var w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    var r = ratio || 1, frameY = 0, frameH = h, frameW = w, yt = /ytimg\.com/i.test(image.src);
    if (yt && w / h < 16 / 9 - 0.05) {
      frameH = w * 9 / 16; // the video frame inside the letterbox bars
      frameY = (h - frameH) / 2;
    }
    if (yt) frameW = Math.min(w, frameH); // the cover, centred in the frame
    var cropW = Math.min(frameW, frameH * r), cropH = cropW / r;
    return { x: (w - cropW) / 2, y: frameY + (frameH - cropH) / 2, w: cropW, h: cropH };
  }

  /** Draw the artwork into a slot, cropped to its shape (never stretched). */
  function drawArt(c, image, x, y, w, h) {
    var crop = albumCrop(image, w / h);
    c.drawImage(image, crop.x, crop.y, crop.w, crop.h, x, y, w, h);
  }

  // ── Classic card theme (default, id8, id9) ─────────────────────────────
  if (!isV2Theme) {
    // Base layers
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 225, 300);

    ctx.fillStyle = defaultScheme ? "#fff" : accentColor;
    ctx.fillRect(1, 30, 223, 175);

    var legGrd = ctx.createLinearGradient(0, 0, 0, 175);
    legGrd.addColorStop(0, "rgba(0,0,0,0.75)");
    legGrd.addColorStop(1, "rgba(0,0,0,0.55)");
    ctx.fillStyle = legGrd;
    ctx.fillRect(1, 30, 223, 175);

    ctx.fillStyle = accentColor;
    ctx.fillRect(1, 205, 223, 10);

    ctx.fillStyle = "#151515";
    ctx.fillRect(1, 216, 223, 75);

    // DJ name
    ctx.fillStyle = "#eee";
    ctx.font = "700 11px Helvetica, Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(data.djname, 10, 20);

    // Footer
    ctx.font = "400 8px Helvetica, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Printed " + firetable.utilities.format_date(data.date) + " | " + ftconfigs.roomNameShort, 112.5, 299);

    // Title + artist
    ctx.fillStyle = "#eee";
    ctx.font = "700 10px Helvetica, Arial, sans-serif";
    ctx.textAlign = "left";
    var legacyLinez = firetable.utilities.wrapText(ctx, data.title, 66, 240, 160, 15);
    ctx.font = "400 8px Helvetica, Arial, sans-serif";
    firetable.utilities.wrapText(ctx, data.artist, 66, 253 + (15 * legacyLinez), 160, 15);

    // Card info strip
    ctx.fillStyle = accentText;
    ctx.font = "400 9px Helvetica, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Card No. " + data.cardnum + " | DJ Card | Max Operating Temp " + data.temp + "\u00b0", 112.5, 214);

    // Num badge
    ctx.beginPath();
    ctx.arc(205, 15, 12, 0, 2 * Math.PI, false);
    ctx.fillStyle = accentColor;
    ctx.fill();
    ctx.fillStyle = accentText;
    ctx.font = "700 15px Helvetica, Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(String(data.num || ""), 200.5, 20);

    // Standard legacy image loader: avatar then album art
    var legacyDoImages = function () {
      loadAvatar(175, function (legAvatar) {
        if (!ctx) return;
        if (legAvatar) ctx.drawImage(legAvatar, 20, 30, 175, 175);
        if (data.image) {
          var legAlbum = new Image();
          legAlbum.onload = function () {
            if (!ctx) return;
            drawArt(ctx, this, 10, 230, 50, 50); // the classic 50×50 album slot
            ctx = null;
            finishCardRender();
          };
          legAlbum.onerror = function () {
            ctx = null;
            finishCardRender();
          };
          legAlbum.src = data.image;
        } else {
          ctx = null;
          finishCardRender();
        }
      });
    };

    // Legacy special edition overlays
    if (anniversary === "id8") {
      ctx.fillStyle = accentColor;
      ctx.fillRect(1, 30, 223, 10);
      ctx.fillStyle = accentText;
      ctx.font = "400 10px Helvetica, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Celebrating 8 Years of Indie Discotheque", 112.5, 38);

      var legCake = new Image();
      legCake.onload = function () {
        var c = canvas.getContext('2d');
        if (!c) return;
        c.drawImage(this, 10, 50, 35, 35);
        var legEight = new Image();
        legEight.onload = function () {
          var c2 = canvas.getContext('2d');
          if (!c2) return;
          c2.drawImage(this, 180, 50, 35, 35);
          legacyDoImages();
        };
        legEight.src = 'img/8.png';
      };
      legCake.src = 'img/cake.png';

    } else if (anniversary === "id9") {
      ctx.fillStyle = accentColor;
      ctx.fillRect(1, 30, 223, 10);
      ctx.fillStyle = accentText;
      ctx.font = "400 10px Helvetica, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Celebrating 9 Years of Indie Discotheque", 112.5, 38);

      var legArnold = new Image();
      legArnold.onload = function () {
        var c = canvas.getContext('2d');
        if (!c) return;
        c.drawImage(this, 5, 50, 45, 45);
        var legRobot = new Image();
        legRobot.onload = function () {
          var c2 = canvas.getContext('2d');
          if (!c2) return;
          c2.save();
          c2.translate(75 * 0.5, 75 * 0.5);
          c2.rotate(0.959931);
          c2.translate(-75 * 0.5, -75 * 0.5);
          c2.drawImage(this, 125, -81, 75, 75);
          c2.restore();
          var legId9 = new Image();
          legId9.onload = function () {
            var c3 = canvas.getContext('2d');
            if (!c3) return;
            c3.drawImage(this, 25, 40, 170, 170);
            var legAlbum2 = new Image();
            legAlbum2.onload = function () {
              var c4 = canvas.getContext('2d');
              if (!c4) return;
              drawArt(c4, this, 10, 230, 50, 50);
              ctx = null;
              finishCardRender();
            };
            legAlbum2.onerror = function () {
              ctx = null;
              finishCardRender();
            };
            legAlbum2.src = data.image;
          };
          legId9.src = 'img/id9.png';
        };
          setAvatarSrc(legRobot, avatarPx(110));
      };
      legArnold.src = 'img/arnold.png';

    } else {
      legacyDoImages();
    }

    return;
  }
  // ── End legacy card theme ─────────────────────────────────────────────

  function roundedRect(x, y, width, height, radius) {
    var r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function fillRoundedRect(x, y, width, height, radius, color) {
    roundedRect(x, y, width, height, radius);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function strokeRoundedRect(x, y, width, height, radius, color, lineWidth) {
    roundedRect(x, y, width, height, radius);
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function withRoundedClip(x, y, width, height, radius, drawFn) {
    ctx.save();
    roundedRect(x, y, width, height, radius);
    ctx.clip();
    drawFn();
    ctx.restore();
  }

  function drawTopLogo() {
    var slotX = 20;
    var slotY = 19;
    var slotH = 20;
    var padX = 4;
    var padY = 3;
    var logo = new Image();

    logo.onload = function () {
      var c = canvas.getContext('2d');
      if (!c) return;
      var logoRatio = logo.naturalWidth / logo.naturalHeight;
      var drawH = slotH - (padY * 2);
      var drawW = drawH * logoRatio;
      var drawX = slotX + padX;
      var drawY = slotY + padY;

      c.drawImage(logo, drawX, drawY, drawW, drawH);
    };
    logo.src = 'img/idlogo2.png';
  }

  function drawBaseCard() {
    var bg = ctx.createLinearGradient(0, 0, 225, 300);
    bg.addColorStop(0, "#08090d");
    bg.addColorStop(0.5, "#151925");
    bg.addColorStop(1, "#050608");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 225, 300);

    fillRoundedRect(8, 8, 209, 284, 20, "#0c1018");

    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(118, 8);
    ctx.lineTo(217, 8);
    ctx.lineTo(217, 114);
    ctx.closePath();
    ctx.fill();

    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    ctx.moveTo(8, 230);
    ctx.lineTo(94, 292);
    ctx.lineTo(8, 292);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    strokeRoundedRect(8, 8, 209, 284, 20, "rgba(255,255,255,0.08)", 1);
    strokeRoundedRect(13, 13, 199, 274, 16, "rgba(" + accentRgb.r + "," + accentRgb.g + "," + accentRgb.b + ",0.45)", 1.25);

    fillRoundedRect(heroX, heroY, heroW, heroH, 18, "#0b0d12");
    strokeRoundedRect(heroX, heroY, heroW, heroH, 18, "rgba(255,255,255,0.12)", 1);

    var heroOverlay = ctx.createLinearGradient(heroX, heroY, heroX, heroY + heroH);
    heroOverlay.addColorStop(0, "rgba(0,0,0,0.18)");
    heroOverlay.addColorStop(0.72, "rgba(0,0,0,0.01)");
    heroOverlay.addColorStop(1, "rgba(0,0,0,0.82)");
    fillRoundedRect(heroX, heroY, heroW, heroH, 18, heroOverlay);

    fillRoundedRect(16, 199, 193, 60, 16, "#11151f");
    fillRoundedRect(16, 252, 193, 32, 10, "rgba(255,255,255,0.06)");

    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(16, 155);
    ctx.lineTo(194, 155);
    ctx.lineTo(178, 190);
    ctx.lineTo(16, 190);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = accentText;
    ctx.font = "700 18px Inter, Helvetica, Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(data.djname, 24, 185);

    ctx.fillStyle = "rgba(255,255,255,0.56)";
    ctx.font = "600 12px Inter, Helvetica, Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(firetable.utilities.format_date(data.date), 24, 278);

    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = "700 24px Inter, Helvetica, Arial, sans-serif";
    ctx.fillText(data.temp + "°", 203, 278);
    ctx.textAlign = "left";    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = "700 13px Inter, Helvetica, Arial, sans-serif";
    var linez = firetable.utilities.wrapText(ctx, data.title, 24, 207, 118, 14);
    ctx.fillStyle = "rgba(255,255,255,0.62)";
    ctx.font = "400 9px Open Sans, Helvetica, Arial, sans-serif";
    firetable.utilities.wrapText(ctx, data.artist, 24, 220 + (linez * 14), 118, 11);
  }

  function drawHeroImage(image, backgroundImage, onDone) {
    withRoundedClip(heroX, heroY, heroW, heroH, 18, function () {
      if (backgroundImage) {
        ctx.save();
        ctx.globalAlpha = 0.95;
        drawArt(ctx, backgroundImage, heroX, heroY, heroW, heroH); // cover, not stretched

        var bgShade = ctx.createLinearGradient(heroX, heroY, heroX, heroY + heroH);
        bgShade.addColorStop(0, "rgba(6,10,14,0.2)");
        bgShade.addColorStop(0.5, "rgba(6,10,14,0.34)");
        bgShade.addColorStop(1, "rgba(6,10,14,0.78)");
        ctx.fillStyle = bgShade;
        ctx.fillRect(heroX, heroY, heroW, heroH);

        ctx.globalAlpha = 0.18;
        ctx.fillStyle = accentColor;
        ctx.fillRect(heroX, heroY, heroW, heroH);
        ctx.restore();
      }

      var accentGlow = ctx.createRadialGradient(heroX + heroW * 0.82, heroY + 18, 10, heroX + heroW * 0.82, heroY + 18, 120);
      accentGlow.addColorStop(0, "rgba(" + accentRgb.r + "," + accentRgb.g + "," + accentRgb.b + ",0.48)");
      accentGlow.addColorStop(1, "rgba(" + accentRgb.r + "," + accentRgb.g + "," + accentRgb.b + ",0)");
      ctx.fillStyle = accentGlow;
      ctx.fillRect(heroX, heroY, heroW, heroH);

      var shade = ctx.createLinearGradient(heroX, heroY, heroX, heroY + heroH);
      shade.addColorStop(0, "rgba(6,10,14,0.08)");
      shade.addColorStop(0.58, "rgba(6,10,14,0.22)");
      shade.addColorStop(1, "rgba(6,10,14,0.9)");
      ctx.fillStyle = shade;
      ctx.fillRect(heroX, heroY, heroW, heroH);

      if (!image) return; // avatar didn't load
      var imageRatio = image.naturalWidth / image.naturalHeight;
      var heroRatio = heroW / heroH;
      var drawW;
      var drawH;
      var drawX;
      var drawY;

      if (imageRatio > heroRatio) {
        drawW = heroW;
        drawH = drawW / imageRatio;
      } else {
        drawH = heroH;
        drawW = drawH * imageRatio;
      }

      drawX = heroX + ((heroW - drawW) / 2);
      drawY = heroY + (heroH - drawH);

      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.35)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 8;
      ctx.drawImage(image, drawX, drawY, drawW, drawH);
      ctx.restore();
    });

    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(heroX + 18, heroY + heroH - 24);
    ctx.lineTo(heroX + heroW - 18, heroY + heroH - 24);
    ctx.stroke();
    ctx.restore();

    onDone && onDone();
  }

  function drawAlbumBadge(image) {
    var albumX = 152;
    var albumY = 198;
    var albumW = 50;

    ctx.save();
    ctx.translate(albumX + 25, albumY + 25);
    ctx.rotate(-0.06);
    ctx.translate(-(albumX + 25), -(albumY + 25));
    fillRoundedRect(albumX - 3, albumY - 3, albumW + 6, 56, 12, "rgba(0,0,0,0.45)");
    fillRoundedRect(albumX, albumY, albumW, 50, 10, "rgba(255,255,255,0.08)");
    strokeRoundedRect(albumX, albumY, albumW, 50, 10, "rgba(255,255,255,0.22)", 1);
    withRoundedClip(albumX, albumY, albumW, 50, 10, function () {
      drawArt(ctx, image, albumX, albumY, albumW, 50);
      var stickerShade = ctx.createLinearGradient(albumX, albumY, albumX, albumY + 50);
      stickerShade.addColorStop(0, "rgba(255,255,255,0.12)");
      stickerShade.addColorStop(1, "rgba(0,0,0,0.22)");
      ctx.fillStyle = stickerShade;
      ctx.fillRect(albumX, albumY, albumW, 50);
    });
    ctx.restore();
  }

  function drawSpecialOverlay() {
    if (anniversary === "id8") {
      fillRoundedRect(28, 52, 169, 18, 9, "rgba(0,0,0,0.52)");
      ctx.fillStyle = "#fff5d6";
      ctx.font = "700 8px Inter, Helvetica, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("EIGHT YEAR ANNIVERSARY EDITION", 112.5, 64.5);

      var cake = new Image();
      cake.onload = function () {
        var c = canvas.getContext('2d');
        if (!c) return;
        c.drawImage(this, 24, 76, 30, 30);
        var eight = new Image();
        eight.onload = function () {
          var c2 = canvas.getContext('2d');
          if (!c2) return;
          c2.drawImage(this, 171, 76, 30, 30);
        };
        eight.src = 'img/8.png';
      };
      cake.src = 'img/cake.png';
    } else if (anniversary === "id9") {
      fillRoundedRect(28, 52, 169, 18, 9, "rgba(0,0,0,0.52)");
      ctx.fillStyle = "#e9f7ff";
      ctx.font = "700 8px Inter, Helvetica, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("NINE YEAR ANNIVERSARY EDITION", 112.5, 64.5);

      var arnold = new Image();
      arnold.onload = function () {
        var c = canvas.getContext('2d');
        if (!c) return;
        c.drawImage(this, 22, 78, 44, 44);
        var bgImg = new Image();
        bgImg.onload = function () {
          var c2 = canvas.getContext('2d');
          if (!c2) return;
          c2.save();
          c2.drawImage(this, 144, 72, 68, 68);
          c2.restore();
        };
        bgImg.src = 'img/id9.png';
      };
      arnold.src = 'img/arnold.png';
    }
  }

  drawBaseCard();

  // ── Image Drawing ─────────────────────────────────────────────────────
  function buildAlbumImageCandidates(url) {
    if (!url || typeof url !== "string") return [];
    var candidates = [url];
    var ytMatch = url.match(/ytimg\.com\/vi\/([^\/?#]+)/i);
    if (ytMatch && ytMatch[1]) {
      var base = "https://i.ytimg.com/vi/" + ytMatch[1] + "/";
      candidates.push(base + "hqdefault.jpg");
      candidates.push(base + "mqdefault.jpg");
      candidates.push(base + "default.jpg");
    }
    return candidates.filter(function (src, idx, arr) {
      return src && arr.indexOf(src) === idx;
    });
  }

  function drawAlbumImage(onDone) {
    var candidates = buildAlbumImageCandidates(data.image);
    if (!candidates.length) {
      onDone && onDone(null);
      return;
    }

    var idx = 0;
    function tryNext() {
      if (idx >= candidates.length) {
        onDone && onDone(null);
        return;
      }
      var src = candidates[idx++];
      var albumImg = new Image();
      albumImg.onload = function () {
        if (!ctx) return;
        drawAlbumBadge(this);
        onDone && onDone(this);
      };
      albumImg.onerror = tryNext;
      albumImg.src = src;
    }

    tryNext();
  }

  /**
   * Default image loader: draws avatar + album art thumbnail.
   */
  var doImages = function () {
    var avatarImg = null;
    var albumImg = null;
    var waiting = 2; // the avatar and the album art

    /**
     * Draw the hero once both pictures have loaded (or failed), never before:
     * the album art is its background, and an avatar that's already cached
     * (the turntable theme shows it on stage) would otherwise win the race
     * and leave the background out.
     */
    function settled() {
      if (--waiting) return;
      drawHeroImage(avatarImg, albumImg, function () {
        fillRoundedRect(160, 157, 40, 40, 22, "rgba(23,23,23,0.85)");
        ctx.textAlign = "center";
        ctx.fillStyle = accentColor;
        ctx.font = "700 24px Inter, Helvetica, Arial, sans-serif";
        ctx.fillText(String(data.num || "").slice(0, 2), 180, 185);
        drawTopLogo();
        ctx.fillStyle = "white";
        ctx.font = "600 14px Inter, Helvetica, Arial, sans-serif";
        ctx.textAlign = "right";
        ctx.fillText("#" + data.cardnum, 198, 34);
        drawSpecialOverlay();
        ctx = null; // release context
        finishCardRender();
      });
    }

    loadAvatar(175, function (img) {
      avatarImg = img; // null: draw the card without it
      settled();
    });
    drawAlbumImage(function (img) {
      albumImg = img; // null: draw the card without it
      settled();
    });
  };

  // All modern-theme variants use the same image pipeline.
  doImages();
};
