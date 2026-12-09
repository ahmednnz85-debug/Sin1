#!/usr/bin/env python3
"""Extract the authored vine patches from the uploaded pack, preserving UV and alpha
but dropping viewer transforms, unused LODs and the large normal map.
Only asset authoring needs Pillow; staging ships the generated portable GLB.
Run: python3 tools/abzu-m1-ivy.py
"""
from pathlib import Path
from io import BytesIO
import json
import struct
from PIL import Image

root = Path(__file__).resolve().parents[1]
source = (root / 'assets/low_poly_ivy.glb').read_bytes()
size, chunk = struct.unpack_from('<II', source, 12)
assert chunk == 0x4E4F534A
original = json.loads(source[20:20 + size])
binary = source[28 + size:]
out = bytearray()
doc = dict(asset=dict(version='2.0', generator='Sin1 ivy pack extractor'),
           scene=0, scenes=[dict(nodes=list(range(5)))], nodes=[], meshes=[], accessors=[], bufferViews=[])

def payload(view):
    p = view.get('byteOffset', 0)
    return binary[p:p + view['byteLength']]

def add_view(data, target=None):
    while len(out) % 4:
        out.append(0)
    view = dict(buffer=0, byteOffset=len(out), byteLength=len(data))
    if target is not None:
        view['target'] = target
    out.extend(data)
    doc['bufferViews'].append(view)
    return len(doc['bufferViews']) - 1

for name, index in [('Ivy_Canopy',4), ('Ivy_Drape',6), ('Ivy_CreviceA',0), ('Ivy_CreviceB',1), ('Ivy_CreviceC',2)]:
    src = original['meshes'][index]['primitives'][0]
    def accessor(i, target):
        a = original['accessors'][i].copy()
        v = original['bufferViews'][a['bufferView']]
        start = a.pop('byteOffset', 0)
        stride = v.get('byteStride') or {5123:2,5125:4}[a['componentType']]
        a['bufferView'] = add_view(payload(v)[start:start + a['count'] * stride], target)
        doc['accessors'].append(a)
        return len(doc['accessors']) - 1
    attrs = {k: accessor(src['attributes'][k], 34962) for k in ('POSITION', 'TEXCOORD_0')}
    mesh = len(doc['meshes'])
    doc['meshes'].append(dict(primitives=[dict(attributes=attrs, indices=accessor(src['indices'], 34963), material=0)]))
    doc['nodes'].append(dict(mesh=mesh, name=name))

# 1024×512 with untouched aspect and transparent, premultiplied-alpha resampling.
im = Image.open(BytesIO(payload(original['bufferViews'][original['images'][0]['bufferView']]))).convert('RGBA')
im.thumbnail((1024,512),Image.Resampling.LANCZOS)
png = BytesIO()
im.save(png, format='PNG', optimize=True)
doc['images'] = [dict(bufferView=add_view(png.getvalue()), mimeType='image/png')]
doc['samplers'] = [original['samplers'][0]]
doc['textures'] = [dict(source=0, sampler=0)]
doc['materials'] = [dict(name='AbzuIvyAlpha', alphaMode='MASK', alphaCutoff=.39, doubleSided=True,
    pbrMetallicRoughness=dict(baseColorTexture=dict(index=0), metallicFactor=0, roughnessFactor=.9))]
while len(out) % 4:
    out.append(0)
doc['buffers'] = [dict(byteLength=len(out))]
body = json.dumps(doc, separators=(',',':')).encode()
body += b' ' * (-len(body) % 4)
target = root / 'assets/abzu/m1/m1-cliff-ivy.glb'
target.write_bytes(struct.pack('<3I',0x46546C67,2,28+len(body)+len(out)) +
    struct.pack('<2I',len(body),0x4E4F534A) + body +
    struct.pack('<2I',len(out),0x004E4942) + out)
print(target.relative_to(root), target.stat().st_size, 'bytes')
