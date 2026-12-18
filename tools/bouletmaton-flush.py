#!/usr/bin/env python3
"""
Make the Bouletmaton's drawings (img/bouletmaton/) that should reach the
bottom of the picture reach it, so every Bouletmaton sits flush on the DJ
table and in the trading cards. Never deployed (tools/).

The finished picture's bottom edge is the drawings' bottom row (626, the
Bouletmaton's canvas: js/bouletmaton.js). Most bodies run off it, cut by the
edge, but a few stop short of it, in every skin tone, and show the background
through a gap under the shirt:

- cor2 (the t-shirt) and cor11 end 5-7px early in a soft, ragged edge: the
  shirt is carried straight down from its last whole row, like the rest.
- cor4 and cor22 end 5-8px early with only a few strokes (a sleeve's
  outline, the crest) reaching the edge: the shirt is carried down under them.
- cor21 and cor23-27 end 2-7px early in a closing hem stroke: the hem is
  moved down so its last solid row is the picture's last, as the bodies whose
  hem reaches the edge have it (cor18, cor28, cor32...), and the shirt above
  is carried down to meet it.

Long hair 23 (in each of the 12 colours) reaches the bottom too, but hair is
drawn lifted 15px (js/bouletmaton.js HAIR_LIFT), so it ended in a flat cut
15px above the edge. Its bottom 30 rows are drawn out to 45, making it 641px
tall: lifted, it ends on the edge (the picture draws each drawing at its own
height, as it does the in-hand ones that hang lower).

cor61 (a neck with no body), cor18 (which narrows to the edge) and hair 4 (which tapers to a point) end above
the edge on purpose and are left alone. Run it again and it changes nothing.

    pip install pillow numpy
    python3 tools/bouletmaton-flush.py
"""
import os

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "img", "bouletmaton")
H = 626  # the Bouletmaton's canvas: every drawing's bottom row is H - 1
SKINS, COLOURS = 4, 12
HAIR_LIFT = 15

# body: (last whole row of the shirt, hem stroke rows (its soft top edge, its
# last solid row), or None, or KEEP: the drawing's opaque strokes below the
# shirt's last row stay, over the shirt carried down; its soft edge doesn't)
KEEP = "keep"
BODIES = {
    2: (614, None),
    4: (617, KEEP),
    11: (614, None),
    22: (620, KEEP),
    21: (612, (613, 617)),
    23: (616, (617, 622)),
    24: (616, (617, 622)),
    25: (616, (617, 622)),
    26: (616, (617, 622)),
    27: (616, (617, 621)),
}
HAIR = {23: 596}  # long hair reaching the edge: the first row of the stretch drawn out by HAIR_LIFT


def row(im, y):
    return im.crop((0, y, im.width, y + 1))


def solid(im):
    """Which pixels are solid (an alpha over half), as a bool array."""
    return np.asarray(im.convert("RGBA").getchannel("A")) > 128


def reaches_bottom(im, ref):
    """Is the drawing's last row about as wide as the shirt's last whole row (already flush)?"""
    s = solid(im)
    return s[im.height - 1].sum() >= 0.9 * s[ref].sum()


def flush_body(path, ref, hem):
    """Carry the shirt down from row `ref`, with its hem (if any) on the bottom edge."""
    im = Image.open(path)
    if im.height != H or reaches_bottom(im, ref):
        return False
    out = im.copy()  # same mode and palette: rows are copied, no colour changes
    fill_to = H  # rows ref+1 .. fill_to-1 repeat the shirt's last whole row
    if hem and hem != KEEP:
        top, last = hem
        shift = H - 1 - last
        out.paste(im.crop((0, top, im.width, last + 1)), (0, top + shift))
        fill_to = top + shift
    line = row(im, ref)
    for y in range(ref + 1, fill_to):
        out.paste(line, (0, y))
    if hem == KEEP:  # the strokes that already reached the edge go back on top
        below = (0, ref + 1, im.width, H)
        strokes = np.asarray(im.crop(below).convert("RGBA").getchannel("A")) == 255
        out.paste(im.crop(below), below[:2], Image.fromarray(strokes))
    out.save(path, optimize=True, **({"transparency": im.info["transparency"]} if "transparency" in im.info else {}))
    return True


def lengthen_hair(path, start):
    """Draw rows start..H-1 out by HAIR_LIFT, so the lifted hair still ends on the edge."""
    im = Image.open(path)
    if im.height != H:
        return False
    rgba = im.convert("RGBA")
    # stretched with premultiplied alpha, so the strokes' edges don't halo
    band = rgba.crop((0, start, im.width, H)).convert("RGBa")
    band = band.resize((im.width, H + HAIR_LIFT - start), Image.LANCZOS).convert("RGBA")
    out = Image.new("P", (im.width, H + HAIR_LIFT))
    out.putpalette(im.getpalette())
    out.paste(im.crop((0, 0, im.width, start)), (0, 0))  # the rows above, untouched
    out.paste(Image.fromarray(nearest(im, np.asarray(band)), "P"), (0, start))
    out.save(path, optimize=True, transparency=im.info["transparency"])
    return True


def nearest(im, rgba):
    """Each pixel of `rgba` as the index of the closest colour in `im`'s own palette (with its alpha)."""
    pal = np.array(im.getpalette(), dtype=np.int32).reshape(-1, 3)
    trns = im.info["transparency"]
    alpha = np.full(len(pal), 255, dtype=np.int32)
    if isinstance(trns, bytes):
        alpha[:len(trns)] = list(trns)
    else:
        alpha[trns] = 0
    entries = np.concatenate([pal, alpha[:, None]], axis=1)
    px = rgba.reshape(-1, 4).astype(np.int32)
    # premultiplied, so every fully clear pixel is the same colour, whatever its RGB
    pre = lambda c: np.concatenate([c[:, :3] * c[:, 3:] // 255, c[:, 3:]], axis=1)
    d = ((pre(px)[:, None, :] - pre(entries)[None, :, :]) ** 2).sum(axis=2)
    return d.argmin(axis=1).astype(np.uint8).reshape(rgba.shape[:2])


def main():
    changed = []
    for skin in range(1, SKINS + 1):
        for n, (ref, hem) in BODIES.items():
            p = os.path.join(ROOT, "peau%d" % skin, "cor%d.png" % n)
            if flush_body(p, ref, hem):
                changed.append(p)
    for colour in range(1, COLOURS + 1):
        for n, start in HAIR.items():
            p = os.path.join(ROOT, "coul%d" % colour, "coi%d.png" % n)
            if lengthen_hair(p, start):
                changed.append(p)
    for p in changed:
        print("flush:", os.path.relpath(p, ROOT))
    print("%d drawing(s) changed" % len(changed))


if __name__ == "__main__":
    main()
