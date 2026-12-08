/**
 * card-art.js — the artwork on a trading card (js/cards.js): which part of
 * it fills a slot, and the smaller copies to fall back on.
 */
(function () {
  /**
   * The part of the artwork to show in a slot of the given shape (width ÷
   * height; square when left out), like CSS's object-fit: cover: the biggest
   * centred piece of that shape, so the art fills the slot and runs off its
   * edges rather than being stretched. A YouTube thumbnail is a 16:9 frame
   * (with black bars above and below on the 4:3 sizes), and on art tracks the
   * cover sits square in its middle with dark bars either side, so the piece
   * comes from that centre square: the cover fills the slot edge to edge.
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

  /** The artwork's address, then YouTube's smaller sizes of the same thumbnail to fall back on. */
  function artCandidates(url) {
    if (!url || typeof url !== "string") return [];
    var candidates = [url];
    var ytMatch = url.match(/ytimg\.com\/vi\/([^\/?#]+)/i);
    if (ytMatch && ytMatch[1]) {
      var base = "https://i.ytimg.com/vi/" + ytMatch[1] + "/";
      candidates.push(base + "hqdefault.jpg", base + "mqdefault.jpg", base + "default.jpg");
    }
    return candidates.filter(function (src, idx, arr) { return src && arr.indexOf(src) === idx; });
  }

  firetable.cardArt = { albumCrop: albumCrop, artCandidates: artCandidates };
})();
