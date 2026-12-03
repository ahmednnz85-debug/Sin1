#!/usr/bin/env python3
"""Top-down plan of Irkalla_World from tools/irkalla-plan.cjs output (height.f32, walk.u8, plan.json).
   python3 tools/irkalla-plan-map.py <dir> [out.png]   — hillshade, water, walkable regions, the route, moorings, anchors, islands, sectors."""
import json, struct, sys, math
from PIL import Image, ImageDraw, ImageFont
import numpy as np
d = sys.argv[1]; out = sys.argv[2] if len(sys.argv) > 2 else d + '/plan.png'
plan = json.load(open(d + '/plan.json'))
F = plan.get('frame') or {'minX': -1200, 'maxX': 1200, 'minZ': -2000, 'maxZ': 0, 'cell': 4, 'nx': 601, 'nz': 501, 'sector': 200}
NX, NZ, C = F['nx'], F['nz'], F['cell']
h = np.fromfile(d + '/height.f32', dtype=np.float32).reshape(NZ, NX)
walk = np.fromfile(d + '/walk.u8', dtype=np.uint8).reshape(NZ, NX)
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
P = lambda x, z: ((x - F['minX']) * S, (z - F['minZ']) * S)   # north (z = minZ) at the top, as the reference map
for x in range(F['minX'], F['maxX'] + 1, F['sector']): dr.line([P(x, F['maxZ']), P(x, F['minZ'])], fill=(30, 30, 30), width=1)
for z in range(F['minZ'], F['maxZ'] + 1, F['sector']): dr.line([P(F['minX'], z), P(F['maxX'], z)], fill=(30, 30, 30), width=1)
try: font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 15)
except Exception: font = ImageFont.load_default()
route = plan.get('routeXZ')
if route: dr.line([P(x, z) for x, z in route], fill=(250, 250, 250), width=2)
for m in plan.get('mooringXZ', []):
    (sx, sz), (tx, tz) = m['shore'], m['tip']
    dr.line([P(sx, sz), P(tx, tz)], fill=(255, 200, 60), width=5 if m['kind'] == 'main' else 3)
anchors = plan.get('anchorXZ') or {'U1': (0, 0), 'U2': (-320, -180), 'A': (-768, -440), 'B': (-280, -600), 'C': (-20, -980), 'D': (60, -1304), 'E': (624, -1376),
           'U4': (848, -1100), 'G1': (600, -940), 'G2': (400, -800), 'G3': (440, -580), 'G4': (620, -500), 'G5': (800, -620), 'G6': (960, -500),
           'G7': (860, -340), 'U6': (860, -208), 'U7': (1080, -160)}
for k, (x, z) in anchors.items():
    if k == 'threshold': k = 'U1'
    px, pz = P(x, z)
    dr.ellipse([px - 6, pz - 6, px + 6, pz + 6], outline=(250, 235, 180), width=2)
    dr.text((px + 8, pz - 9), k, fill=(255, 245, 200), font=font, stroke_width=2, stroke_fill=(20, 20, 20))
for i in plan.get('islandXZ', []):
    if i['islet']: continue
    px, pz = P(*i['c'])
    dr.text((px - 8, pz - 22), i['id'], fill=(200, 235, 255), font=font, stroke_width=2, stroke_fill=(20, 20, 20))
w, dpt = F['maxX'] - F['minX'], F['maxZ'] - F['minZ']
title = 'IRKALLA_WORLD %s   %d x %d m   grid %d m   route %.0f m' % (plan.get('label', ''), w, dpt, F['sector'], plan['routeLength'])
if 'sailingAE' in plan: title += '   sailing A-E %.0f m' % plan['sailingAE']
if 'waterAreaKm2' in plan: title += '   water %.3f km2' % plan['waterAreaKm2']
dr.text((10, 8), title, fill=(255, 255, 255), font=font, stroke_width=2, stroke_fill=(0, 0, 0))
im.save(out)
print(out, im.size)
