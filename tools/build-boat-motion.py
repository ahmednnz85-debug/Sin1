#!/usr/bin/env python3
"""Build the Hubur animation-only GLB with the same Mixamo retargeter as Sîn's other clips."""
import argparse
import json
import shutil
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


# Carnegie Mellon University Graphics Lab Motion Capture Database, subject
# 111 trial 31, 120 Hz, "Stepping up / stepping down". Free game/product use.
# https://mocap.cs.cmu.edu/ (never distribute or resell raw/converted mocap data standalone).
CMU_TRIMS = {'BoatBoardForward': (1120, 1416), 'BoatExitForward': (1768, 2036)}


def read_glb(path):
    raw = path.read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    return json.loads(raw[20:20 + size]), raw[28 + size:]


def append_forward(base, source, destination):
    doc, data = read_glb(base)
    candidate, raw = read_glb(source)
    data = bytearray(data)
    nodes = {node.get('name'): i for i, node in enumerate(doc['nodes'])}
    accessors, views = {}, {}

    def copy_accessor(index):
        if index in accessors:
            return accessors[index]
        a = dict(candidate['accessors'][index])
        vi = a['bufferView']
        if vi not in views:
            v = dict(candidate['bufferViews'][vi])
            offset = v.get('byteOffset', 0)
            v['byteOffset'] = len(data)
            data.extend(raw[offset:offset + v['byteLength']])
            data.extend(bytes(-len(data) % 4))
            views[vi] = len(doc['bufferViews'])
            doc['bufferViews'].append(v)
        a['bufferView'] = views[vi]
        accessors[index] = len(doc['accessors'])
        doc['accessors'].append(a)
        return accessors[index]

    doc['animations'] = [a for a in doc['animations'] if a['name'] not in CMU_TRIMS]
    clips = {a['name']: a for a in candidate['animations']}
    for name in CMU_TRIMS:
        new = {'name': name, 'channels': [], 'samplers': [], 'extras': {
            'boatTransition': {'lead': 'l', 'start': 0, 'end': 1},
            'source': 'CMU Graphics Lab motion capture database, subject 111 trial 31',
            'sourceUrl': 'https://mocap.cs.cmu.edu/',
        }}
        for channel in clips[name]['channels']:
            target = channel['target']
            bone = candidate['nodes'][target['node']]['name']
            if target['path'] != 'rotation' or bone in ('root', 'weapon_r'):
                continue
            if bone not in nodes:
                raise ValueError(f'CMU retarget did not match rig bone {bone}')
            sampler = dict(clips[name]['samplers'][channel['sampler']])
            sampler['input'] = copy_accessor(sampler['input'])
            sampler['output'] = copy_accessor(sampler['output'])
            new['channels'].append({'target': {'node': nodes[bone], 'path': 'rotation'},
                                    'sampler': len(new['samplers'])})
            new['samplers'].append(sampler)
        if len(new['channels']) < 20:
            raise ValueError(f'Incomplete retargeted motion: {name}')
        doc['animations'].append(new)
    doc['buffers'][0]['byteLength'] = len(data)
    header = json.dumps(doc, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    destination.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(header) + len(data))
                            + struct.pack('<I4s', len(header), b'JSON') + header
                            + struct.pack('<I4s', len(data), b'BIN\0') + data)


def bake_forward(work, hero, asf, amc, base, destination):
    # Use fixed simple temp filenames for the retarget spec, not shell syntax.
    shutil.copyfile(asf, work / '111.asf')
    shutil.copyfile(amc, work / '111_31.amc')
    spec = work / 'cmu.json'
    spec.write_text(json.dumps({
        name: {'src': f'{work}/111_31.amc#{lo}:{hi}:111.asf', 'grip': 'open'}
        for name, (lo, hi) in CMU_TRIMS.items()
    }))
    source = work / 'cmu-retargeted.glb'
    subprocess.run(['blender', '-b', '-t', '2', '-P', str(ROOT / 'tools/boat-cmu-source.py'),
                    '--', str(hero), str(spec), str(source)], check=True)
    append_forward(base, source, destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--hero', type=Path, default=ROOT / 'assets/Sin_Final_Enhanced.glb')
    parser.add_argument('--cmu-asf', type=Path)
    parser.add_argument('--cmu-amc', type=Path)
    parser.add_argument('--base', type=Path,
                        help='Original animation pack; preserve its existing Mixamo tracks verbatim')
    parser.add_argument('--output', type=Path, default=ROOT / 'assets/irkalla/boat-motion.glb')
    args = parser.parse_args()
    hero = args.hero
    if bool(args.cmu_asf) != bool(args.cmu_amc) or (args.base and not args.cmu_asf):
        parser.error('CMU retarget needs both --cmu-amc and --cmu-asf; --base is for adding CMU')
    if not hero.is_file():
        raise SystemExit('Run tools/prepare-hero.py to extract the original hero first.')
    with tempfile.TemporaryDirectory(prefix='sin-boat-') as working:
        work = Path(working)
        if args.base:
            if {a['name'] for a in read_glb(args.base)[0]['animations']} & CMU_TRIMS.keys():
                parser.error('--base must be the original five-clip pack, without the CMU tracks')
            bake_forward(work, hero, args.cmu_asf, args.cmu_amc, args.base, args.output)
            return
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
        if args.cmu_amc:
            base = work / 'mixamo-motion.glb'
            rotations_only(retargeted, base)
            bake_forward(work, hero, args.cmu_asf, args.cmu_amc, base, args.output)
        else:
            rotations_only(retargeted, args.output)


if __name__ == '__main__':
    main()
