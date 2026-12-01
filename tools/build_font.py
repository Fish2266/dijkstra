"""Build the game's web font from the Minecraft-style font pack.

Run from the project root:  python3 tools/build_font.py
Reads the font definitions in _src/font (include/default.json, include/space.json) and the glyph sheets in
_src/textures/font, traces every glyph's pixels into outlines, and writes assets/fonts/pack-regular.woff2 and
pack-bold.woff2. Bold works like Minecraft's: each glyph is drawn again one pixel to the right.
Needs: pip install fonttools brotli pillow
"""
import json
import os
from PIL import Image
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

FONT_DIR = '_src/font'
TEX_DIR = '_src/textures'
OUT_DIR = 'assets/fonts'
UNIT = 128                 # font units per Minecraft font pixel
EM = 8 * UNIT              # one em = 8 font pixels, so 16px text draws each font pixel as 2 screen pixels
ASCENT, DESCENT = 7 * UNIT, 2 * UNIT


def resource(rid, folder, ext):
    """'minecraft:font/ascii.png' -> _src/textures/font/ascii.png"""
    return os.path.join(folder, rid.split(':', 1)[-1] + ext)


def load_providers(rid):
    """Flatten a font definition (following 'reference' providers) into a list of providers, in order."""
    data = json.load(open(resource(rid, FONT_DIR, '.json')))
    out = []
    for p in data['providers']:
        if p['type'] == 'reference':
            out += load_providers(p['id'])
        else:
            out.append(p)
    return out


def glyph_pixels(img, col, row, cw, ch):
    """Lit pixels of one cell as (x, y) with y counted down from the cell top, and the glyph's width."""
    px = img.load()
    lit = [(x, y) for y in range(ch) for x in range(cw) if px[col * cw + x, row * ch + y][3] > 0]
    width = max((x for x, _ in lit), default=-1) + 1
    return lit, width


def trace(pixels):
    """Outline of a set of unit squares (y up): returns closed loops of points, clockwise around filled areas."""
    edges = {}
    for x, y in pixels:
        for a, b in (((x, y + 1), (x + 1, y + 1)), ((x + 1, y + 1), (x + 1, y)), ((x + 1, y), (x, y)), ((x, y), (x, y + 1))):
            if (b, a) in edges:
                del edges[(b, a)]      # shared with a neighbouring pixel: not on the outline
            else:
                edges[(a, b)] = True
    nexts = {}
    for a, b in edges:
        nexts.setdefault(a, []).append(b)
    loops = []
    while nexts:
        start = next(iter(nexts))
        loop, p = [start], start
        while True:
            b = nexts[p].pop()
            if not nexts[p]:
                del nexts[p]
            if b == start:
                break
            loop.append(b)
            p = b
        # drop points in the middle of straight runs
        simple = [q for i, q in enumerate(loop)
                  if not ((loop[i - 1][0] == q[0] == loop[(i + 1) % len(loop)][0]) or
                          (loop[i - 1][1] == q[1] == loop[(i + 1) % len(loop)][1]))]
        loops.append(simple)
    return loops


def collect():
    """{char: (pixels in font-pixel coords, y up from baseline, advance in font pixels)}"""
    glyphs = {}
    for p in load_providers('minecraft:default'):
        if p['type'] == 'space':
            for c, adv in p['advances'].items():
                glyphs.setdefault(c, ([], adv, 1))
            continue
        if p['type'] != 'bitmap':
            continue
        img = Image.open(resource(p['file'], TEX_DIR, '')).convert('RGBA')
        rows = p['chars']
        cw, ch = img.width // len(rows[0]), img.height // len(rows)
        height, ascent = p.get('height', 8), p['ascent']
        scale = height / ch
        for r, line in enumerate(rows):
            for c, char in enumerate(line):
                if char in ('\0', ' ') or char in glyphs:
                    continue
                lit, width = glyph_pixels(img, c, r, cw, ch)
                if width == 0:
                    continue
                # Minecraft: advance = round(width * scale) + 1; pixels are `scale` font pixels tall/wide
                pix = [(x, ascent - (y + 1) * scale) for x, y in lit]
                glyphs[char] = (pix, int(0.5 + width * scale) + 1, scale)
    return glyphs


def build(glyphs, bold, family, style, path):
    order = ['.notdef'] + [f'uni{ord(c):04X}' if ord(c) <= 0xFFFF else f'u{ord(c):05X}' for c in glyphs]
    fb = FontBuilder(EM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({ord(c): n for c, n in zip(glyphs, order[1:])})
    outlines, metrics = {}, {}
    pen = TTGlyphPen(None)
    outlines['.notdef'] = pen.glyph()
    metrics['.notdef'] = (4 * UNIT, 0)
    for (char, (pix, adv, scale)), name in zip(glyphs.items(), order[1:]):
        pen = TTGlyphPen(None)
        # work on a grid of the glyph's own pixel size so traced edges line up exactly
        cells = {(round(x / scale), round(y / scale)) for x, y in pix}
        if bold:
            cells |= {(x + round(1 / scale), y) for x, y in cells}
        for loop in trace(cells):
            pen.moveTo((round(loop[0][0] * scale * UNIT), round(loop[0][1] * scale * UNIT)))
            for x, y in loop[1:]:
                pen.lineTo((round(x * scale * UNIT), round(y * scale * UNIT)))
            pen.closePath()
        outlines[name] = pen.glyph()
        lsb = min((round(x * UNIT) for x, _ in pix), default=0)
        metrics[name] = ((adv + (1 if bold and pix else 0)) * UNIT, lsb)
    fb.setupGlyf(outlines)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=ASCENT, descent=-DESCENT)
    fb.setupNameTable({'familyName': family, 'styleName': style})
    fb.setupOS2(sTypoAscender=ASCENT, sTypoDescender=-DESCENT, usWinAscent=ASCENT, usWinDescent=DESCENT,
                usWeightClass=700 if bold else 400)
    fb.setupPost()
    fb.font.flavor = 'woff2'
    fb.save(path)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    glyphs = collect()
    build(glyphs, False, 'Pack Font', 'Regular', os.path.join(OUT_DIR, 'pack-regular.woff2'))
    build(glyphs, True, 'Pack Font', 'Bold', os.path.join(OUT_DIR, 'pack-bold.woff2'))
    print(f'built {len(glyphs)} glyphs into {OUT_DIR}')


if __name__ == '__main__':
    main()
