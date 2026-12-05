#!/usr/bin/env python3
"""Crop the two authored palace sheets and pack the hall's UV atlas."""
import json, os, subprocess, tempfile
from pathlib import Path
from PIL import Image, ImageEnhance

P = Path('assets/irkalla/u7')
SOURCE = [Image.open(Path('assets') / name).convert('RGB') for name in
          ('خامات القصر .JPG', 'خامات القصر 2.JPG')]


def clip(layer, rect):
    image = SOURCE[layer]
    l, t, r, b = rect
    return image.crop((round(l * image.width/1000), round(t * image.height/750),
                       round(r * image.width/1000), round(b * image.height/750)))


def compress(image, name, work):
    src = work / (name + '.png')
    image.save(src)
    subprocess.run([os.environ.get('BASISU', 'basisu'), '-ktx2', '-srgb', '-mipmap',
                    '-q', '245', '-output_file', str(P/(name+'.ktx2')), str(src)],
                   check=True, stdout=subprocess.DEVNULL)


# Coordinates in a 1000 × 750 view of the corresponding original sheet.
# Atlas cells are isolated by a 6 px extruded edge on every side.
ornaments = [
    ('lamassu', 0, (657, 11, 816, 131), 388, 256),
    ('star', 0, (358, 10, 490, 133), 256, 256),
    ('inscription', 0, (509, 10, 638, 134), 380, 256),
    ('lions', 1, (20, 209, 328, 315), 440, 162),
    ('wings', 1, (354, 209, 659, 315), 440, 162),
    ('border', 1, (270, 569, 494, 610), 430, 96),
    ('glyphs', 1, (688, 208, 980, 317), 480, 135),
    ('rosettes', 1, (20, 568, 251, 612), 440, 90),
    ('edge', 1, (271, 630, 494, 662), 434, 81),
    ('cofferWing', 0, (583, 150, 701, 270), 226, 226),
    ('cofferRosette', 0, (171, 149, 288, 270), 226, 226),
    ('cofferStar', 0, (31, 149, 152, 270), 226, 226),
    ('soffit', 0, (831, 706, 986, 731), 240, 168),

]
slots = [(12,12),(416,12),(686,12),(12,285),(469,285),(12,464),
         (475,464),(12,614),(470,614),(12,725),(258,725),(504,725),(750,725)]


def grade(image, saturation, channels):
    # Keep the authored gold and mortar detail while bringing the blue into
    # the charcoal/umber palette of the reference.
    image = ImageEnhance.Color(image).enhance(saturation)
    return Image.merge('RGB', tuple(channel.point(lambda value,gain=gain: min(255,round(value*gain)))
                                   for channel,gain in zip(image.split(),channels)))


def door_leaf(work):
    # One composition for both halves. Their UV seam moves with the stone.
    door = Image.new('RGB',(512,640))
    stone = grade(clip(1,(224,12,388,183)),.47,(.87,.76,.75)).resize((128,128),Image.Resampling.LANCZOS)
    for y in range(0,640,128):
        for x in range(0,512,128):
            tile = stone.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if (x//128)%2 else stone
            door.paste(tile,(x,y))
    inset = grade(clip(0,(190,9,333,134)),.33,(.79,.65,.70)).resize((310,320),Image.Resampling.LANCZOS)
    door.paste(inset,(101,164));door.paste(inset.crop((0,0,310,66)),(101,484))
    glyphs = grade(clip(0,(510,10,635,135)),.56,(1.03,.93,.80)).resize((62,158),Image.Resampling.LANCZOS)
    for x in (22,428):
        for y in (161,319): door.paste(glyphs,(x,y))
    edge = grade(clip(0,(833,703,985,731)),.69,(.89,.79,.73))
    for x in (94,410):
        door.paste(edge.transpose(Image.Transpose.ROTATE_90).resize((11,398)),(x,157))
    for y in (152,543):
        door.paste(edge.resize((327,11)),(94,y))
    crown = grade(clip(1,(356,211,657,318)),.68,(.99,.88,.74))
    door.paste(crown.resize((438,104),Image.Resampling.LANCZOS),(37,24))
    footer = grade(clip(1,(687,214,979,316)),.57,(.84,.77,.67))
    door.paste(footer.resize((310,47),Image.Resampling.LANCZOS),(101,565))
    star = grade(clip(0,(499,615,558,681)),.80,(1.24,1.08,.83)).resize((137,154),Image.Resampling.LANCZOS)
    alpha = star.convert('L').point(lambda value: max(0,min(255,(value-11)*9)))
    door.paste(star,(187,225),alpha)
    compress(door,'throne-door',work)


def main(work):
    for name, source, rect in (
        ('floor', 1, (225, 12, 388, 183)),
        ('stone', 1, (424, 12, 590, 183)),
        ('brick', 0, (191, 8, 335, 134)),
    ):
        image = clip(source, rect).resize((512,512), Image.Resampling.LANCZOS)
        gains = (1.10,.94,.79) if name=='brick' else (1.02,.91,.81)
        compress(grade(image,.64,gains), 'throne-'+name, work)
    door_leaf(work)

    width, height = 1088, 976
    atlas = Image.new('RGB', (width,height), (28,20,23))
    mapping = {}
    for (name, layer, rect, w, h), (x, y) in zip(ornaments, slots):
        tile = grade(clip(layer, rect),.70,(1.09,.98,.82)).resize((w,h), Image.Resampling.LANCZOS)
        atlas.paste(tile.resize((w+12,h+12), Image.Resampling.BILINEAR), (x-6,y-6))
        atlas.paste(tile, (x,y))
        mapping[name] = [x/width, (y+h)/height, (x+w)/width, y/height]
    compress(atlas, 'throne-reliefs', work)
    (P/'throne-atlas.json').write_text(json.dumps(mapping, indent=2)+'\n')


with tempfile.TemporaryDirectory(prefix='sin-throne-maps-') as work:
    main(Path(work))
