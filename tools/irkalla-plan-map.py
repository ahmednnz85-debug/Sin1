#!/usr/bin/env python3
"""Top-down plan of Irkalla_World from tools/irkalla-plan.cjs output (height.f32, walk.u8, plan.json).
   python3 tools/irkalla-plan-map.py <dir> [out.png]   — hillshade, water, walkable regions, routes, anchors, sectors."""
import json, struct, sys, math
from PIL import Image, ImageDraw, ImageFont
import numpy as np
d = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else d + '/plan.png'
NX, NZ, C = 601, 501, 4
h = np.fromfile(d + '/height.f32', dtype=np.float32).reshape(NZ, NX)
walk = np.fromfile(d + '/walk.u8', dtype=np.uint8).reshape(NZ, NX)
plan = json.load(open(d + '/plan.json'))
# hillshade (sun from north-west)
gx = np.gradient(h, axis=1) / C; gz = np.gradient(h, axis=0) / C
nx, ny, nz = -gx, np.ones_like(h), gz
l = np.sqrt(nx * nx + ny * ny + nz * nz); nx /= l; ny /= l; nz /= l
sun = np.array([-0.55, 0.7, -0.45]); sun /= np.linalg.norm(sun)
shade = np.clip(nx * sun[0] + ny * sun[1] + nz * sun[2], 0, 1)
land = np.clip(h / 130, 0, 1)
r = (0.52 + 0.25 * land) * (0.45 + 0.65 * shade); g = (0.46 + 0.22 * land) * (0.45 + 0.65 * shade); b = (0.34 + 0.25 * land) * (0.45 + 0.65 * shade)
water = h < 0
r[water] = 0.22 + 0.02 * np.clip(-h[water], 0, 18) / 18; g[water] = 0.40 - 0.10 * np.clip(-h[water], 0, 18) / 18; b[water] = 0.50 - 0.05 * np.clip(-h[water], 0, 18) / 18
img = np.stack([r, g, b], -1)
west, east = walk == 1, walk == 2
img[west] = img[west] * 0.72 + np.array([0.55, 0.75, 0.45]) * 0.28
img[east] = img[east] * 0.72 + np.array([0.85, 0.65, 0.35]) * 0.28
im = Image.fromarray((np.clip(np.flipud(img), 0, 1) * 255).astype(np.uint8)).resize((NX * 2, NZ * 2), Image.BILINEAR)
dr = ImageDraw.Draw(im)
S = 2 / C
P = lambda x, z: ((x + 1200) * S, (2000 + z) * S)   # north (z = -2000) at the top, as the reference map
for k in range(13): dr.line([P(-1200 + 200 * k, 0), P(-1200 + 200 * k, -2000)], fill=(30, 30, 30), width=1)
for k in range(11): dr.line([P(-1200, -200 * k), P(1200, -200 * k)], fill=(30, 30, 30), width=1)
try: font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 15)
except Exception: font = ImageFont.load_default()
for k, a in plan['anchors'].items():
    pass
anchors = {'U1': (0, 0), 'U2': (-320, -180), 'A': (-768, -440), 'B': (-280, -600), 'C': (-20, -980), 'D': (60, -1304), 'E': (624, -1376),
           'U4': (848, -1100), 'G1': (600, -940), 'G2': (400, -800), 'G3': (440, -580), 'G4': (620, -500), 'G5': (800, -620), 'G6': (960, -500),
           'G7': (860, -340), 'U6': (860, -208), 'U7': (1080, -160)}
for k, (x, z) in anchors.items():
    px, pz = P(x, z)
    dr.ellipse([px - 6, pz - 6, px + 6, pz + 6], outline=(250, 235, 180), width=2)
    dr.text((px + 8, pz - 9), k, fill=(255, 245, 200), font=font, stroke_width=2, stroke_fill=(20, 20, 20))
dr.text((10, 8), 'IRKALLA_WORLD — phase 01 greybox plan (generated)   2400 × 2000 m   grid 200 m   river route %.0f m' % plan['routeLength'],
        fill=(255, 255, 255), font=font, stroke_width=2, stroke_fill=(0, 0, 0))
im.save(out)
print(out, im.size)
