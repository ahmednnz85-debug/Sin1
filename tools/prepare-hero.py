#!/usr/bin/env python3
"""Extract and verify the full Sîn asset for local development or Pages staging."""
import argparse
import json
import os
from pathlib import Path
import struct
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
HERO = 'Sin_Final_Enhanced.glb'
METADATA = 'Sin_Final_Animation_Data.json'


def inspect(model, metadata):
    magic, version, length, json_size, json_type = struct.unpack_from('<4sIII4s', model)
    if (magic, version, length, json_type) != (b'glTF', 2, len(model), b'JSON'):
        raise ValueError('Invalid Sîn GLB header')
    buffer_start = 20 + json_size
    bin_size, bin_type = struct.unpack_from('<I4s', model, buffer_start)
    gltf = json.loads(model[20:buffer_start])
    if bin_type != b'BIN\x00' or buffer_start + 8 + bin_size != len(model):
        raise ValueError('Invalid Sîn GLB binary chunk')
    if len(gltf['animations']) != 194 or [len(skin['joints']) for skin in gltf['skins']] != [70]:
        raise ValueError('Unexpected Sîn animation or skeleton count')
    if {mat['name'] for mat in gltf['materials']} != {'Sin_Babylonian', 'Axe'}:
        raise ValueError('Missing original Sîn materials')

    supplied = json.loads(metadata)
    names = [clip['name'] for clip in gltf['animations']]
    if len(set(names)) != 194 or names != [clip['name'] for clip in supplied['clips']]:
        raise ValueError('Sîn metadata does not match embedded clip names and order')
    for index, (animation, clip) in enumerate(zip(gltf['animations'], supplied['clips'])):
        inputs = [gltf['accessors'][sampler['input']] for sampler in animation['samplers']]
        duration = max(track['max'][0] for track in inputs) - min(track['min'][0] for track in inputs)
        if clip['index'] != index or abs(duration - clip['duration']) > 0.00006:
            raise ValueError(f'Metadata timing mismatch for {animation["name"]}')


def write(destination, data):
    if destination.is_file() and destination.read_bytes() == data:
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as output:
        temporary = Path(output.name)
        try:
            output.write(data)
            output.close()
            os.replace(temporary, destination)
        finally:
            temporary.unlink(missing_ok=True)


def prepare(destination):
    with zipfile.ZipFile(ROOT / 'assets' / 'Sin_Final_Enhanced.zip') as archive:
        model = archive.read(HERO)
        metadata = archive.read(METADATA)
    inspect(model, metadata)
    write(destination / HERO, model)
    write(destination / METADATA, metadata)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets-dir', type=Path, default=ROOT / 'assets')
    prepare(parser.parse_args().assets_dir)
