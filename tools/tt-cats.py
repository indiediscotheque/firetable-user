#!/usr/bin/env python3
"""
Build the Turntable theme's cats (js/ttcat.js): deepcut.fm's customizable cat
avatar, its 32 heads, 32 visors and 32 bodies, from deepcut's own pictures
(/roommanager_assets/avatars/3000/, the same ones its cat maker shows). Never
deployed (tools/).

    pip install pillow
    python3 tools/tt-cats.py [/tmp/deepcut-cats]

deepcut draws each part as its own 138 x 192 picture, all on one canvas: the
body, the head over it, the visor over the head (fronts); the body and the
head (backs, no visor). That costs three requests a cat, and three more for
every click in its maker. Here each kind of part is one sheet instead, its 32
side by side, each cut to the box that kind covers across all 32 (the empty
canvas around it left out). The maker loads the three sheets of a side once,
and changing a part is only a new background position: nothing to wait for.
The room needs only the parts someone wears, so each part is also its own
small picture, cut to the same box: three a cat, shared by everyone in the
same part.

    img/tt/cat/<part>.webp       the maker's sheets
    img/tt/cat/<part>/<n>.webp   one part (n 1-32), for the room
    part: headfront, screenfront, bodyfront, headback, bodyback
    img/tt/cat/cats.json         the figure's box, each part's place in it, the face, the
                                 chin, and each part's version (its pictures' hash, for links)

The pictures are fetched once into the folder given (default /tmp/deepcut-cats).
"""
import hashlib
import json
import os
import sys
import urllib.request

from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else "/tmp/deepcut-cats"
HOST = "https://deepcut.live/roommanager_assets/avatars/3000/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "img", "tt", "cat")
COUNT = 32
GAP = 2  # transparent pixels between frames, so scaling never bleeds one into the next
PARTS = ["bodyfront", "headfront", "screenfront", "bodyback", "headback"]


def fetch(name):
    path = os.path.join(SRC, name + ".png")
    if not os.path.exists(path):
        os.makedirs(SRC, exist_ok=True)
        with urllib.request.urlopen(HOST + name + ".png", timeout=60) as r:
            data = r.read()
        with open(path, "wb") as f:
            f.write(data)
    return Image.open(path).convert("RGBA")


def union(boxes):
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def main():
    os.makedirs(OUT, exist_ok=True)
    frames = {p: [fetch(p + str(i)) for i in range(1, COUNT + 1)] for p in PARTS}
    # each part's box on deepcut's canvas: what any of its 32 covers
    box = {p: union([im.getbbox() for im in frames[p]]) for p in PARTS}
    out = {"count": COUNT, "gap": GAP, "v": {}}
    for side, parts in (("f", ["bodyfront", "headfront", "screenfront"]), ("b", ["bodyback", "headback"])):
        fig = union([box[p] for p in parts])
        out[side] = {"w": fig[2] - fig[0], "h": fig[3] - fig[1]}
        for p in parts:
            l, t, r, b = box[p]
            out[side][p[: -len("front")] if p.endswith("front") else p[: -len("back")]] = [l - fig[0], t - fig[1], r - l, b - t]
    for p in PARTS:
        l, t, r, b = box[p]
        w, h = r - l, b - t
        sheet = Image.new("RGBA", (COUNT * (w + GAP) - GAP, h))
        digest = hashlib.sha256()
        os.makedirs(os.path.join(OUT, p), exist_ok=True)
        for i, im in enumerate(frames[p]):
            part = im.crop(box[p])
            sheet.paste(part, (i * (w + GAP), 0))
            one = os.path.join(OUT, p, "%d.webp" % (i + 1))
            part.save(one, "WEBP", quality=88, method=6)
            with open(one, "rb") as f:
                digest.update(f.read())
        path = os.path.join(OUT, p + ".webp")
        sheet.save(path, "WEBP", quality=88, method=6)
        with open(path, "rb") as f:
            digest.update(f.read())
        out["v"][p] = digest.hexdigest()[:10]
    # the face (circle avatars): the head's square, a little in from its ears' tips, in the front's box
    hx, hy, hw, hh = out["f"]["head"]
    size = round(max(hw, hh) * 0.98)
    out["f"]["face"] = [round(hx + hw / 2 - size / 2), round(hy + hh / 2 - size / 2 + hh * 0.04), size]
    # where a DJ's laptop lid lines up: the visor's bottom, in % of the front's box
    sx, sy, sw, sh = out["f"]["screen"]
    out["f"]["chin"] = round((sy + sh + 6) / out["f"]["h"] * 100)
    with open(os.path.join(OUT, "cats.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print("cats:", COUNT, "of each part;", json.dumps({k: out[k] for k in ("f", "b")}))


if __name__ == "__main__":
    main()
