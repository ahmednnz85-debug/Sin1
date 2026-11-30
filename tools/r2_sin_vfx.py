#!/usr/bin/env python3
"""Round 2: Sîn's combat VFX set (GoW-inspired frost + rage), written to vfx/effects/sin-axe.json.
Source of truth for the round-1 lunar set: vfx/effects/sin-axe.v1.json (kept, not loaded).
Every Sîn effect has a frost base and a *_RAGE twin (crimson / ember) the adapter plays during Spartan-style rage."""
import json, copy, os
ROOT = os.path.join(os.path.dirname(__file__), '..')
v1 = json.load(open(os.path.join(ROOT, 'vfx/effects/sin-axe.v1.json')))
E = {e['id']: copy.deepcopy(e) for e in v1['effects']}
ICE = [0.55, 0.82, 1.0]; EMBER = [1.0, 0.42, 0.12]

def frostify(e):
    e['palette'] = 'frost'
    for L in e['layers']:
        for k in ('ramp',):
            if L.get(k) == 'moon': L[k] = 'frost'
        if L.get('sparks') and L['sparks'].get('ramp') == 'moon': L['sparks']['ramp'] = 'frost'
        if L['type'] == 'light': L['color'] = ICE
        if L['type'] == 'decal': L['glowColor'] = [0.45, 0.78, 1.0]
    return e

def L(**k): return k
# ---- trails: white-hot ice edge, frost mist and falling ice crystals off the blade
for tid, mist in (('SIN_AXE_LIGHT_TRAIL', 18), ('SIN_AXE_COMBO_TRAIL', 24), ('SIN_AXE_HEAVY_TRAIL', 34)):
    e = frostify(E[tid])
    e['layers'].append(L(name='frost-mist', type='stream', at='weapon', weapon='axe', part='edge_edge', sprite='soft_glow', ramp='frost', rate=mist,
        life=[0.25, 0.5], size=[0.05, 0.09], sizeEnd=2.2, speed=[0.05, 0.25], dir='up', spread=120, gravity=-0.1, drag=2.5, intensity=0.55, fadeIn=0.08, fadeOut=0.7, soft=0.2))
    e['layers'].append(L(name='ice-crystals', type='stream', at='weapon', weapon='axe', part='edge_edge', sprite='spark_dot', ramp='frost', rate=mist * 1.3,
        life=[0.35, 0.8], size=[0.006, 0.014], speed=[0.2, 0.9], dir='outward', spread=180, gravity=3.5, drag=1.6, inheritWeapon=0.12, intensity=2.2, fadeOut=0.5, stretch=0.02, aspect=3, soft=0.02))
# ---- blade on armour / flesh: ice star flash, shard spray, frost mist puff
e = frostify(E['SIN_AXE_METAL_IMPACT'])
e['layers'] = [x for x in e['layers'] if x['name'] not in ('flash', 'glint')]
e['layers'][1:1] = [
    L(name='frost-star', type='sprite', sprite='r2_frost_burst', size=0.55, sizeEnd=1.15, life=0.16, fadeIn=0.01, fadeOut=0.75, intensity=1.5, soft=0.1, rotation='random'),
    L(name='core', type='sprite', sprite='spark_star', size=0.35, sizeEnd=0.12, life=0.09, fadeIn=0.0, fadeOut=0.6, intensity=2.2, soft=0.05)]
e['layers'].append(L(name='ice-shards', type='burst', sprite=['moon_shards', 'moon_shards_streak'], recolor=1, tint=[0.7, 0.9, 1.0], count=3, life=[0.18, 0.3], speed=[0.6, 1.6], dir='reflect', spread=50,
    size=[0.25, 0.45], sizeEnd=1.4, drag=3, intensity=1.1, fadeIn=0.02, fadeOut=0.7, dissolve=0.7, soft=0.2))
e['layers'].append(L(name='frost-puff', type='burst', sprite='soft_glow', ramp='frost', count=6, life=[0.3, 0.55], speed=[0.3, 1.1], dir='outward', size=[0.15, 0.25], sizeEnd=3, drag=3, intensity=0.5, fadeOut=0.7, soft=0.3))
# ---- axe into the ground: frost ring flat on the floor, icy cracks
e = frostify(E['SIN_AXE_GROUND_IMPACT'])
e['layers'].append(L(name='frost-ring', type='sprite', orient='plane', sprite='r2_frost_ring', size=0.6, sizeEnd=2.4, sizeCurve=0.5, life=0.4, fadeIn=0.01, fadeOut=0.7, intensity=1.2, soft=0.3, offset=[0.03, 0, 0]))
e['layers'].append(L(name='ice-spray', type='burst', sprite='spark_dot', ramp='frost', count=26, life=[0.3, 0.7], speed=[1.8, 4.5], dir='normal', spread=55, gravity=9.8, drag=1.0, bounce=0.3, size=[0.008, 0.02], stretch=0.03, aspect=4, intensity=2.4, fadeOut=0.5, soft=0.02))
# ---- the leaping cleave landing (finJ) / any big slam: GoW-scale frost detonation
e = frostify(E['SIN_AXE_FINISHER'])
for x in e['layers']:
    if x['name'] == 'crescent': x['sprite'] = 'r2_frost_slash'; x['size'] = 3.0
    if x['name'] == 'flash': x['sprite'] = 'r2_frost_burst'; x['size'] = 1.4; x['sizeEnd'] = 3.4
e['layers'] += [
    L(name='frost-ring', type='sprite', orient='plane', sprite='r2_frost_ring', size=0.8, sizeEnd=6.0, sizeCurve=0.45, life=0.6, fadeIn=0.01, fadeOut=0.75, intensity=1.5, soft=0.3, offset=[0.04, 0, 0]),
    L(name='frost-ring-2', type='sprite', orient='plane', sprite='r2_frost_ring', size=0.5, sizeEnd=3.6, sizeCurve=0.5, life=0.5, fadeIn=0.01, fadeOut=0.7, intensity=1.0, soft=0.3, offset=[0.05, 0, 0], start=0.08),
    L(name='ice-column', type='burst', sprite=['moon_shards', 'moon_shards_streak'], recolor=1, tint=[0.75, 0.92, 1.0], count=10, life=[0.4, 0.7], speed=[1.5, 3.5], dir='radial', lift=[0.6, 1.4],
      size=[0.5, 0.9], sizeEnd=1.6, drag=2.5, intensity=1.2, fadeIn=0.03, fadeOut=0.7, dissolve=0.7, soft=0.3),
    L(name='frost-fog', type='burst', sprite='soft_glow', ramp='frost', count=14, life=[0.8, 1.5], speed=[1.5, 3.8], dir='radial', lift=[0.0, 0.15], drag=2.4, size=[0.4, 0.7], sizeEnd=3.5, intensity=0.35, fadeIn=0.05, fadeOut=0.7, soft=0.5)]
for k in ('SIN_AXE_LUNAR_BURST', 'SIN_AXE_PARRY', 'SIN_AXE_CHARGE'): frostify(E[k])
for x in E['SIN_AXE_LUNAR_BURST']['layers']:
    if x['name'] == 'flash': x['sprite'] = 'r2_frost_burst'; x['size'] = 0.8; x['sizeEnd'] = 1.8

NEW = []
def eff(id, ar, en, duration, kind, layers, **k):
    d = dict(id=id, group='sin', ar=ar, en=en, duration=duration, palette='frost', kind=kind, layers=layers); d.update(k); NEW.append(d); return d
# ---- #94 whirlwind (Axe_Spin_Attack): the turn throws a ring of frost and ice around Sîn
eff('SIN_SPIN_WHIRL', 'دوامة الجليد (ضربة الدوران)', 'Whirlwind frost ring', 1.3, 'burst', [
    L(name='ring', type='sprite', orient='plane', sprite='r2_frost_ring', size=1.0, sizeEnd=4.6, sizeCurve=0.5, life=0.55, fadeIn=0.03, fadeOut=0.7, intensity=1.35, soft=0.3, offset=[0.05, 0, 0], start=0.05),
    L(name='slash-ring', type='sprite', orient='plane', sprite='r2_frost_slash', size=2.6, sizeEnd=3.4, life=0.4, fadeIn=0.03, fadeOut=0.7, intensity=1.0, spin=-540, rotation=0, offset=[0.9, 0, 0], soft=0.3, dissolve=0.6, start=0.02),
    L(name='wave', type='shockwave', kind='ring', ramp='frost', radius0=0.5, radius=3.6, life=0.5, intensity=1.1, start=0.05),
    L(name='mist', type='burst', sprite='soft_glow', ramp='frost', count=16, life=[0.5, 0.9], speed=[1.8, 3.8], dir='radial', lift=[0.05, 0.25], drag=2.6, size=[0.3, 0.5], sizeEnd=3, intensity=0.45, fadeOut=0.7, soft=0.4, start=0.04),
    L(name='shards', type='burst', sprite='spark_dot', ramp='frost', count=46, life=[0.35, 0.8], speed=[3.0, 7.0], dir='radial', lift=[0.2, 0.7], gravity=9.8, drag=1.0, bounce=0.3, size=[0.009, 0.022], stretch=0.035, aspect=4, intensity=2.4, fadeOut=0.5, soft=0.02, start=0.04),
    L(name='light', type='light', color=ICE, intensity=6, life=0.4, range=7, lift=1.0),
    L(name='shake', type='shake', amount=0.3, freq=26)])
# ---- leaping cleave take-off: frost puff and dust at the feet
eff('SIN_LEAP_TAKEOFF', 'انطلاق القفزة', 'Leap take-off', 1.0, 'burst', [
    L(name='ring', type='sprite', orient='plane', sprite='r2_frost_ring', size=0.6, sizeEnd=2.2, life=0.35, fadeIn=0.02, fadeOut=0.7, intensity=0.9, soft=0.3, offset=[0.04, 0, 0]),
    L(name='puff', type='burst', sprite='soft_glow', ramp='frost', count=8, life=[0.4, 0.7], speed=[0.8, 2.0], dir='radial', lift=[0.1, 0.4], drag=3, size=[0.25, 0.4], sizeEnd=2.5, intensity=0.4, fadeOut=0.7, soft=0.4),
    L(name='dust', type='burst', blend='alpha', sprite=['dust_0', 'dust_1', 'dust_2', 'dust_3'], ramp='dust', surfaceTint=True, tint=[0.3, 0.27, 0.24], count=7, life=[0.8, 1.4], speed=[0.8, 2.0], dir='radial', lift=[0.05, 0.25], drag=2.4, gravity=-0.1, size=[0.3, 0.5], sizeEnd=1.8, sizeCurve=0.6, spin=[-25, 25], intensity=0.5, fadeIn=0.06, fadeOut=0.65, dissolve=0.5, soft=0.35),
    L(name='shake', type='shake', amount=0.12, freq=22)])
# ---- rage: activation detonation and the aura that burns on Sîn while it lasts
eff('SIN_RAGE_ACTIVATE', 'تفعيل الغضب', 'Rage activation', 2.6, 'burst', [
    L(name='flash', type='sprite', sprite='r2_rage_burst', size=1.6, sizeEnd=5.5, sizeCurve=0.5, life=0.45, fadeIn=0.02, fadeOut=0.75, intensity=1.5, soft=0.3, offset=[1.1, 0, 0], start=0.0),
    L(name='pillar', type='sprite', sprite='r2_rage_flame', size=2.6, sizeEnd=3.4, life=1.0, fadeIn=0.08, fadeOut=0.6, intensity=1.3, rotation=0, offset=[1.2, 0, 0], soft=0.4, dissolve=0.6),
    L(name='ground-ring', type='sprite', orient='plane', sprite='r2_rage_burst', size=1.0, sizeEnd=7.0, sizeCurve=0.45, life=0.6, fadeIn=0.01, fadeOut=0.75, intensity=1.2, soft=0.3, offset=[0.05, 0, 0], start=0.02),
    L(name='wave', type='shockwave', kind='ring', ramp='rage', radius0=0.5, radius=7.0, life=0.75, intensity=1.3, start=0.02),
    L(name='embers', type='burst', sprite='spark_dot', ramp='rage', count=140, life=[0.6, 1.4], speed=[2.5, 7.5], dir='radial', lift=[0.3, 1.4], radius=0.4, gravity=1.5, drag=1.4, size=[0.01, 0.026], stretch=0.03, aspect=4, intensity=2.6, fadeOut=0.6, soft=0.02),
    L(name='flames', type='burst', sprite='r2_rage_flame', count=10, life=[0.5, 0.9], speed=[0.4, 1.2], dir='radial', lift=[1.0, 2.0], radius=0.5, shape='ring', size=[0.7, 1.1], sizeEnd=1.6, rotation=0, drag=2, intensity=1.1, fadeIn=0.05, fadeOut=0.7, dissolve=0.6, soft=0.3),
    L(name='smoke', type='burst', blend='alpha', sprite=['dust_0', 'dust_1', 'dust_2', 'dust_3'], ramp='dust', tint=[0.16, 0.07, 0.05], count=10, life=[1.2, 2.2], speed=[1.5, 3.2], dir='radial', lift=[0.05, 0.3], drag=2.2, gravity=-0.2, size=[0.5, 0.8], sizeEnd=2.4, sizeCurve=0.6, spin=[-20, 20], intensity=0.55, fadeIn=0.08, fadeOut=0.65, dissolve=0.5, soft=0.5, start=0.03),
    L(name='cracks', type='decal', sprite=['crack_star_plate', 'crack_radial_hole'], size=2.8, life=6, glow=1.0, glowColor=[1.0, 0.35, 0.1], glowTime=1.2, surfaces=['stone', 'sand']),
    L(name='light', type='light', color=EMBER, intensity=9, life=0.8, range=10, lift=1.2),
    L(name='shake', type='shake', amount=0.7, freq=22)])
eff('SIN_RAGE_AURA', 'هالة الغضب', 'Rage aura (loop)', 1.0, 'aura', [
    L(name='flames', type='stream', at='bones', sprite='r2_rage_flame', rate=34, life=[0.3, 0.55], size=[0.22, 0.4], sizeEnd=1.5, speed=[0.4, 1.0], dir='up', spread=25, gravity=-1.2, drag=1.5, rotation=0, intensity=0.85, fadeIn=0.12, fadeOut=0.7, dissolve=0.7, soft=0.2),
    L(name='embers', type='stream', at='bones', sprite='spark_dot', ramp='rage', rate=40, life=[0.5, 1.1], size=[0.007, 0.016], speed=[0.4, 1.4], dir='up', spread=60, gravity=-1.0, drag=1.2, intensity=2.4, fadeOut=0.6, stretch=0.02, aspect=3, soft=0.02),
    L(name='heat', type='stream', at='bones', sprite='soft_glow', ramp='rage', rate=16, life=[0.25, 0.45], size=[0.2, 0.32], sizeEnd=1.8, speed=[0.1, 0.3], dir='up', spread=40, drag=2, intensity=0.35, fadeIn=0.1, fadeOut=0.7, soft=0.3),
    L(name='ground', type='stream', at='socket', socket='root', sprite='r2_rage_burst', orient='plane', rate=2.5, life=[0.7, 0.9], size=[1.4, 1.6], sizeEnd=2.4, intensity=0.35, fadeIn=0.2, fadeOut=0.6, rotation='random', soft=0.3, offset=[0.04, 0, 0])],
    loop=True, followSocket=True)

def rageify(src):
    r = copy.deepcopy(src); r['id'] = src['id'] + '_RAGE'; r['palette'] = 'rage'; r['ar'] = src['ar'] + ' (غضب)'; r['en'] = src['en'] + ' (rage)'
    for x in r['layers']:
        for k in ('ramp',):
            if x.get(k) in ('frost', 'moon', 'spark'): x[k] = 'rage'
        if x.get('sparks') and x['sparks'].get('ramp') in ('frost', 'moon', 'spark'): x['sparks']['ramp'] = 'rage'
        sp = x.get('sprite')
        sw = lambda s: s.replace('r2_frost_slash', 'r2_rage_slash').replace('r2_frost_burst', 'r2_rage_burst').replace('r2_frost_ring', 'r2_rage_burst')
        if isinstance(sp, str): x['sprite'] = sw(sp)
        elif isinstance(sp, list): x['sprite'] = [sw(s) for s in sp]
        if isinstance(x.get('sprite'), (str, list)) and not str(x.get('sprite')).count('r2_') and x.get('blend') != 'alpha' and x['type'] in ('sprite', 'burst', 'stream') and not x.get('ramp'):
            x['recolor'] = 1; x['tint'] = [1.0, 0.5, 0.2]          # lunar shapes burn orange-red
        if x['type'] == 'light': x['color'] = EMBER
        if x['type'] == 'decal': x['glowColor'] = [1.0, 0.35, 0.1]
        if x['type'] in ('sprite', 'burst') and 'intensity' in x: x['intensity'] = round(x['intensity'] * 1.15, 3)
        if x['type'] == 'shake': x['amount'] = round(x['amount'] * 1.25, 3)
    return r

SIN = [E[k] for k in ['SIN_AXE_LIGHT_TRAIL', 'SIN_AXE_HEAVY_TRAIL', 'SIN_AXE_COMBO_TRAIL', 'SIN_AXE_FINISHER', 'SIN_AXE_METAL_IMPACT', 'SIN_AXE_GROUND_IMPACT', 'SIN_AXE_LUNAR_BURST', 'SIN_AXE_PARRY', 'SIN_AXE_CHARGE']]
SIN += [n for n in NEW if not n['id'].startswith('SIN_RAGE')]
out = SIN + [rageify(e) for e in SIN] + [n for n in NEW if n['id'].startswith('SIN_RAGE')]
json.dump({'set': 'sin-axe', 'note': "Sîn's combat VFX, round 2 (GoW-inspired): frost base (white-hot core, ice cyan, deep blue) and a *_RAGE twin of every effect (white-yellow core, orange, crimson). Ramps 'frost' / 'rage' (vfx-ramps-r2.png), sprites r2_* (source/round2). Generated by tools/r2_sin_vfx.py from sin-axe.v1.json; the lunar round-1 set stays in sin-axe.v1.json.",
           'effects': out}, open(os.path.join(ROOT, 'vfx/effects/sin-axe.json'), 'w'), ensure_ascii=False, indent=1)
print(len(out), 'effects')
