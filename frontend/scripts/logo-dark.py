"""Builds public/logo-dark.png from public/logo.png for the dark theme.

Black outlines become the dark-mode text colour, white fills become the
dark header colour, and the white "dogtag" lettering (white regions ringed by
the blue banner), the banner and the red stars are kept. Needs Pillow:
  python3 frontend/scripts/logo-dark.py frontend/public/logo.png frontend/public/logo-dark.png
"""
import sys
from collections import deque
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
LINE = (0xE7, 0xEE, 0xF5)   # dark-mode text colour
FILL = (0x15, 0x26, 0x3A)   # dark-mode card / header colour
im = Image.open(src).convert("RGBA")
w, h = im.size
px = im.load()

def neutral(p):
    r, g, b, a = p
    return max(r, g, b) - min(r, g, b) < 24

def whiteish(p):
    return p[3] > 0 and neutral(p) and min(p[:3]) > 200

# Group white pixels into regions; a region whose surroundings are mostly
# coloured (the blue banner) is the "dogtag" lettering and stays white.
seen = [[False] * w for _ in range(h)]
keep = set()
for y in range(h):
    for x in range(w):
        if seen[y][x] or not whiteish(px[x, y]):
            continue
        comp, edge_col, edge_all = [], 0, 0
        q = deque([(x, y)]); seen[y][x] = True
        while q:
            cx, cy = q.popleft(); comp.append((cx, cy))
            for nx, ny in ((cx+1, cy), (cx-1, cy), (cx, cy+1), (cx, cy-1)):
                if not (0 <= nx < w and 0 <= ny < h):
                    continue
                p = px[nx, ny]
                if whiteish(p):
                    if not seen[ny][nx]:
                        seen[ny][nx] = True; q.append((nx, ny))
                elif p[3] > 0:
                    edge_all += 1
                    if not neutral(p):
                        edge_col += 1
        if edge_all and edge_col / edge_all > 0.6:
            keep.update(comp)

out = Image.new("RGBA", (w, h))
op = out.load()
for y in range(h):
    for x in range(w):
        r, g, b, a = px[x, y]
        if a == 0 or (x, y) in keep or not neutral((r, g, b, a)):
            op[x, y] = (r, g, b, a)
            continue
        t = (r + g + b) / 765  # 0 = black outline, 1 = white fill
        op[x, y] = tuple(round(LINE[i] + (FILL[i] - LINE[i]) * t) for i in range(3)) + (a,)
out.save(dst, optimize=True)
print("kept", len(keep), "white pixels as lettering")
