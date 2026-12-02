#!/usr/bin/env python3
"""Build the Hubur animation-only GLB with the same Mixamo retargeter as Sîn's other clips."""
import json
from pathlib import Path
import struct
import subprocess
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = {
    'BoatRow': 'Boat_Seated_Single_Oar_Paddling.fbx',
    'BoatBalance': 'Boat_Balance_Weight_Shift.fbx',
    'BoatRecovery': 'Boat_Balance_Recovery.fbx',
    'BoatBoard': 'Boat_Transition_Step_Up.fbx',
    'BoatExit': 'Boat_Transition_Hop_Down.fbx',
}


def rotations_only(source, destination):
    raw = source.read_bytes()
    json_size = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + json_size])
    old_bin = memoryview(raw)[28 + json_size:]
    by_accessor, by_view = {}, {}
    accessors, views, data = [], [], bytearray()

    def copy_accessor(index):
        if index in by_accessor:
            return by_accessor[index]
        accessor = dict(doc['accessors'][index])
        old_index = accessor['bufferView']
        if old_index not in by_view:
            view = dict(doc['bufferViews'][old_index])
            offset = view.get('byteOffset', 0)
            view['byteOffset'] = len(data)
            data.extend(old_bin[offset:offset + view['byteLength']])
            data.extend(bytes(-len(data) % 4))
            by_view[old_index] = len(views)
            views.append(view)
        accessor['bufferView'] = by_view[old_index]
        by_accessor[index] = len(accessors)
        accessors.append(accessor)
        return by_accessor[index]

    animations = [a for a in doc['animations'] if a['name'] in SOURCE]
    if len(animations) != len(SOURCE):
        raise ValueError('Retarget did not export all five boat clips')
    for animation in animations:
        channels, samplers = [], []
        for ch in animation['channels']:
            target = ch['target']
            bone = doc['nodes'][target['node']]['name']
            if target['path'] != 'rotation' or bone in ('root', 'weapon_r'):
                continue
            key = dict(animation['samplers'][ch['sampler']])
            key['input'] = copy_accessor(key['input'])
            key['output'] = copy_accessor(key['output'])
            channels.append({'target': target, 'sampler': len(samplers)})
            samplers.append(key)
        animation.update(channels=channels, samplers=samplers)
    doc.update(animations=animations, accessors=accessors, bufferViews=views, buffers=[{'byteLength': len(data)}])
    header = json.dumps(doc, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    destination.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(header) + len(data))
                            + struct.pack('<I4s', len(header), b'JSON') + header
                            + struct.pack('<I4s', len(data), b'BIN\0') + data)


def main():
    hero = ROOT / 'assets/Sin_Final_Enhanced.glb'
    if not hero.is_file():
        raise SystemExit('Run tools/prepare-hero.py to extract the original hero first.')
    with tempfile.TemporaryDirectory(prefix='sin-boat-') as working:
        work = Path(working)
        spec = {}
        with ZipFile(ROOT / 'assets/SIN_Boat_Animations.zip') as archive:
            for clip, name in SOURCE.items():
                src = work / name
                member = next(entry for entry in archive.namelist() if Path(entry).name == name)
                src.write_bytes(archive.read(member))
                spec[clip] = {'src': str(src), 'grip': 'open'}
        spec_path = work / 'spec.json'
        spec_path.write_text(json.dumps(spec))
        retargeted = work / 'motion.glb'
        subprocess.run(['blender', '-b', '-t', '2', '-P', str(ROOT / 'tools/mixamo/retarget.py'),
                        '--', str(hero), str(spec_path), str(retargeted)], check=True)
        rotations_only(retargeted, ROOT / 'assets/irkalla/boat-motion.glb')


if __name__ == '__main__':
    main()
