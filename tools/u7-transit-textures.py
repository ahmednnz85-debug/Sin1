"""Crop the uploaded motif sheets and bake the Ganzir room's GPU textures."""
import argparse
import json
import pathlib
import subprocess
import tempfile
from PIL import Image, ImageFilter
import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--basisu', default='basisu')
args = parser.parse_args()
assets = pathlib.Path('assets')
out = assets/'irkalla/u7'
relief = Image.open(assets/'خامات غرفة الانتقال.JPG').convert('RGB')
palace = Image.open(assets/'خامات القصر .JPG').convert('RGB')

# Rectangles measured on a 950 px wide projection of each source sheet.
# Include the bevelled frames and stop before the black gutter.
def detail(sheet, rect):
    w, h = sheet.size
    x0, y0, x1, y1 = rect
    return sheet.crop((round(x0*w/950), round(y0*h/713), round(x1*w/950), round(y1*h/713)))

panels = {
    'lamassuWest': (relief,(23,43,253,185)),
    'lamassuEast': (relief,(694,43,929,185)),
    'wingedSun': (relief,(298,50,652,187)),
    'cuneiform': (relief,(15,307,299,354)),
    'votive': (relief,(355,374,433,528)),
    'palmTrim': (relief,(378,616,936,652)),
    'rosetteTrim': (relief,(320,671,616,692)),
    'starTrim': (palace,(317,668,471,702)),
    'medallion': (palace,(17,264,239,481)),
    'coffer': (palace,(163,143,273,257)),
    'rug': (palace,(336,7,464,130)),
}
atlas = Image.new('RGB',(1024,1024))
meta = {}
x = y = 8
row_h = 0
for name,(sheet,r) in panels.items():
    img = detail(sheet,r)
    img.thumbnail((418,320),Image.Resampling.LANCZOS)
    w,h = img.size
    pad = 6
    if x+w+pad > 1024:
        x=8
        y+=row_h+16
        row_h=0
    if y+h+pad > 1024:
        raise ValueError('The trimmed panels do not fit the atlas')
    edge = Image.fromarray(np.pad(np.asarray(img),((pad,pad),(pad,pad),(0,0)),mode='edge'))
    atlas.paste(edge,(x-pad,y-pad))
    meta[name] = [x,y,w,h]
    x+=w+16
    row_h=max(row_h,h)

def periodic(img, size):
    a = np.asarray(img.resize((size,size),Image.Resampling.LANCZOS),dtype=np.float32).copy()
    # Match opposite edges over six percent of a tile. The middle retains the
    # authored brick and stone details instead of mirroring an entire tile.
    for axis in (0,1):
        v = np.swapaxes(a,0,axis)
        for i in range(size//16):
            f = .5 * (.5 + .5*np.cos(np.pi*i/(size//16)))
            lo,hi=v[i].copy(),v[-i-1].copy()
            v[i]=lo+(hi-lo)*f
            v[-i-1]=hi+(lo-hi)*f
    return Image.fromarray(a.clip(0,255).astype('uint8'))

def normal(img, strength, wrap=False):
    data=np.asarray(img.filter(ImageFilter.GaussianBlur(.8)),dtype=np.float32)/255
    # Lift the ochre relief above the indigo recessed fields in the supplied artwork.
    h=data@np.array([.48,.42,.10],dtype=np.float32)
    h+=np.clip(data[:,:,0]-data[:,:,2],0,.6)*.35
    if wrap:
        dx=(np.roll(h,-1,axis=1)-np.roll(h,1,axis=1))*.5
        dy=(np.roll(h,-1,axis=0)-np.roll(h,1,axis=0))*.5
    else:
        dy,dx=np.gradient(h)
    vec=np.stack([-strength*dx,strength*dy,np.ones_like(h)],-1)
    vec/=np.linalg.norm(vec,axis=-1,keepdims=True)
    return Image.fromarray(((vec*.5+.5)*255).astype('uint8'))

def encode(temp, name, im, data=False, repeated=False):
    dest = out/('transit-'+name+'.ktx2')
    source = temp/(name+'.png')
    # Directly loaded KTX2 textures do not support WebGL's UNPACK_FLIP_Y.
    # Upload the variant pre-flipped so conventional Three.js plane UVs apply.
    im.transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(source)
    mode = ['-uastc','-uastc_level','2','-linear'] if data else ['-q','245','-srgb']
    subprocess.run([args.basisu,'-ktx2','-mipmap',*([] if repeated else ['-mip_clamp']),*mode,
                    '-output_file',str(dest),str(source)],check=True,stdout=subprocess.DEVNULL)

with tempfile.TemporaryDirectory() as d:
    d=pathlib.Path(d)
    for name,rect in [('stone',(14,8,164,129)),('brick',(183,8,318,130))]:
        tiled=periodic(detail(palace,rect),256)
        encode(d,name,tiled,repeated=True)
        encode(d,name+'-n',normal(tiled,2.4,True),data=True,repeated=True)
    encode(d,'reliefs',atlas)
    encode(d,'reliefs-n',normal(atlas,3.5),data=True)
(out/'transit-atlas.json').write_text(json.dumps({'size':1024,'panels':meta},indent=2)+'\n')
