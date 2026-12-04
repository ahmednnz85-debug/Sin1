#!/usr/bin/env python3
"""Bake the flat Hubur swatches into one KTX2 array: grass, moss, mud, then their NRH layers."""
import argparse
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'assets/F611C9E6-3538-4EBA-A2B5-3B9F0C301BC1.PNG'
OUT = ROOT / 'assets/irkalla/u3/hubur-ground.ktx2'
SIZE = 512
# Interior pixels of the three flat panels at the bottom of the uploaded sheet.
SWATCHES = [(23, 643, 498, 1005), (532, 643, 998, 1005), (1040, 643, 1510, 1005)]


def periodic(image):
    """Blend reflected samples across each opposite edge without a mirrored centre."""
    for axis in (0, 1):
        img = np.swapaxes(image, axis, 0).copy()
        width = 52
        ramp = (0.5 * np.cos(np.linspace(0, np.pi / 2, width)) ** 2)[:, None, None]
        lo, hi = img[:width].copy(), img[-width:][::-1].copy()
        img[:width] = lo * (1 - ramp) + hi * ramp
        img[-width:] = (hi * (1 - ramp) + lo * ramp)[::-1]
        image = np.swapaxes(img, axis, 0)
    return image


def layers(source, index, rect):
    im = source.crop(rect).resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    rgb = np.asarray(im, dtype=np.float32) / 255
    # Reduce broad illumination baked into the artwork. Preserve colour and fine texture.
    illumination = np.array(im.convert('L').filter(ImageFilter.GaussianBlur(21)), dtype=np.float32) / 255
    rgb *= np.clip((np.mean(illumination) + .12) / (illumination + .12), .74, 1.28)[:, :, None]
    rgb = periodic(rgb)
    rgb = np.clip(rgb, 0, 1)
    value = rgb @ np.array([.23, .64, .13])
    smooth = (np.roll(value, 1, 0) + np.roll(value, -1, 0) + np.roll(value, 1, 1) + np.roll(value, -1, 1) + 4 * value) / 8
    # The previews contain unrelated, very small normal/roughness tiles. Derive a restrained
    # detail normal and dielectric roughness from the exact periodic swatch being sampled.
    height = np.clip(.5 + (smooth - np.mean(smooth)) * [1.13, 1.24, .94][index], .04, .96)
    nx = np.clip((np.roll(height, 1, 1) - np.roll(height, -1, 1)) * 3.0, -.65, .65)
    ny = np.clip((np.roll(height, 1, 0) - np.roll(height, -1, 0)) * 3.0, -.65, .65)
    rough = np.clip([.83, .75, .46][index] + (smooth - np.mean(smooth)) * [.32, .50, .60][index], .31, .94)
    nrh = np.stack((nx * .5 + .5, ny * .5 + .5, rough, height), axis=2)
    return [Image.fromarray(np.uint8(layer * 255 + .5)) for layer in (rgb, nrh)]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--basisu', required=True)
    args = parser.parse_args()
    source = Image.open(SOURCE).convert('RGB')
    assert source.size == (1536, 1024)
    with tempfile.TemporaryDirectory() as name:
        files = [[], []]
        for index, rect in enumerate(SWATCHES):
            for kind, layer in enumerate(layers(source, index, rect)):
                file = Path(name) / f'{kind}-{index}.png'
                layer.save(file)
                files[kind].append(str(file))
        OUT.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run([args.basisu, '-tex_type', '2darray', '-force_alpha', '-ktx2', '-uastc', '-uastc_level', '2', '-uastc_rdo_l', '1.3',
                        '-linear', '-mipmap', '-output_file', str(OUT), *files[0], *files[1]], check=True)
