"""Draw the PNG app icons (two ledger lines and a tick) with no image library:  python tools/make_icons.py"""
import math, os, struct, zlib

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'icons')
BG, WHITE, GOLD = (31, 111, 124), (255, 255, 255), (255, 210, 122)
# strokes on a 512 grid: colour, then the points of the line
STROKES = [(WHITE, [(150, 176), (362, 176)]), (WHITE, [(150, 268), (262, 268)]), (GOLD, [(196, 362), (248, 410), (364, 282)])]


def dist(px, py, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - a[0] - t * dx, py - a[1] - t * dy)


def draw(name, size, scale):
    k = 512 / size / scale
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            px, py = (x + .5 - size / 2) * k + 256, (y + .5 - size / 2) * k + 284
            c = BG
            for colour, pts in STROKES:
                d = min(dist(px, py, a, b) for a, b in zip(pts, pts[1:]))
                m = max(0, min(1, (20 - d) / k + .5))
                if m:
                    c = tuple(round(o + (n - o) * m) for o, n in zip(c, colour))
            rows.extend(c)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    with open(os.path.join(OUT, name), 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(rows), 9)) + chunk(b'IEND', b''))


for args in (('icon-192.png', 192, 1.05), ('icon-512.png', 512, 1.05), ('icon-maskable-512.png', 512, .85), ('apple-touch-icon.png', 180, 1.05)):
    draw(*args)
