import json, struct, numpy as np
CT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def read(path):
    b=open(path,'rb').read()
    jl=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+jl])
    off=20+jl; bl=struct.unpack('<I',b[off:off+4])[0]; bin_=b[off+8:off+8+bl]
    return j,bin_
def acc(j,bin_,i):
    a=j['accessors'][i]; bv=j['bufferViews'][a['bufferView']]
    dt=np.dtype(CT[a['componentType']]); n=NC[a['type']]
    stride=bv.get('byteStride',0) or dt.itemsize*n
    start=bv.get('byteOffset',0)+a.get('byteOffset',0)
    raw=np.frombuffer(bin_,dtype=np.uint8,count=stride*(a['count']-1)+dt.itemsize*n,offset=start)
    arr=np.lib.stride_tricks.as_strided(raw.view(np.uint8),shape=(a['count'],n*dt.itemsize),strides=(stride,1)).copy().view(dt).reshape(a['count'],n)
    if a.get('normalized'):
        if dt==np.int8: arr=np.maximum(arr/127.0,-1)
        elif dt==np.uint8: arr=arr/255.0
        elif dt==np.int16: arr=np.maximum(arr/32767.0,-1)
        elif dt==np.uint16: arr=arr/65535.0
    return arr.astype(np.float32) if arr.dtype!=np.uint32 and a['type']!='SCALAR' else arr
def image(j,bin_,i):
    bv=j['bufferViews'][j['images'][i]['bufferView']]
    return bin_[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']]
def prims(j,bin_):
    out=[]
    for mi,m in enumerate(j['meshes']):
        for pi,p in enumerate(m['primitives']):
            d={'mesh':mi,'prim':pi,'name':m['name'],'material':p['material'],'mode':p.get('mode',4)}
            for k,v in p['attributes'].items(): d[k]=acc(j,bin_,v)
            d['indices']=acc(j,bin_,p['indices']).reshape(-1).astype(np.int64)
            out.append(d)
    return out

def depth_image(v, idx, W=600, zr=None, xr=None, yr=None):
    from PIL import Image, ImageDraw
    xr = xr or (float(v[:,0].min()), float(v[:,0].max())); yr = yr or (float(v[:,1].min()), float(v[:,1].max()))
    zr = zr or (float(v[:,2].min()), float(v[:,2].max()))
    H=int(W*(yr[1]-yr[0])/(xr[1]-xr[0]))
    im=Image.new('RGB',(W,H),(0,0,60)); d=ImageDraw.Draw(im)
    X=lambda x:(x-xr[0])/(xr[1]-xr[0])*(W-1); Y=lambda y:(yr[1]-y)/(yr[1]-yr[0])*(H-1)
    zn=np.clip((v[:,2]-zr[0])/(zr[1]-zr[0]),0,1)
    t=idx.reshape(-1,3); order=np.argsort(v[t].max(1)[:,2])
    for tri in t[order]:
        pts=[(X(v[k,0]),Y(v[k,1])) for k in tri]; c=int(255*zn[tri].mean()); d.polygon(pts,fill=(c,c,c))
    # grid lines every 0.1
    for gx in np.arange(np.ceil(xr[0]*10)/10, xr[1], 0.1):
        d.line([(X(gx),0),(X(gx),H)],fill=(255,0,0) if abs(gx)<1e-6 or abs(round(gx*10)%5)==0 else (90,0,0))
    for gy in np.arange(np.ceil(yr[0]*10)/10, yr[1], 0.1):
        d.line([(0,Y(gy)),(W,Y(gy))],fill=(0,255,0) if abs(round(gy*10)%5)==0 else (0,90,0))
    return im
