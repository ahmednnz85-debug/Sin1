/* M1 cliff ivy. Retains the imported model's silhouettes/UVs, but conforms
   its patches to the actual triangulated A1 rock, without new collision. */
(function (root) {
  'use strict';
  const FILE = 'assets/abzu/m1/m1-cliff-ivy.glb';
  const VARIANTS = ['Ivy_Canopy', 'Ivy_Drape', 'Ivy_CreviceA', 'Ivy_CreviceB', 'Ivy_CreviceC'];
  // [bank, v, top, width, drop, variant] in the arrival-local frame.
  // Canopies frame the Lamassu crowns; trails follow broken ledges into
  // recesses. The channel mouths, carved panels and promenade stay open.
  const RUNS = [
    [-1,-6.3,43.8,7.9,7.0,0], [-1,2,30.1,4.2,7.0,3], [-1,7.5,20.3,8.0,5.4,1],
    [-1,22.8,34.4,5.0,6.9,0], [-1,31.5,33.9,9.1,3.6,1], [-1,39,34.2,7.1,3.9,0],
    [-1,47.7,31.6,5.2,8.0,3], [-1,50,24,6,8.0,1], [-1,54.2,43.7,7.7,5.2,0],
    [-1,62,30,5.0,7.4,0], [-1,66.5,36.1,4.5,9.2,4], [-1,72,28.2,9.2,7.7,1],
    [-1,83.8,30.9,7.7,5.2,0], [-1,91.7,23.1,8.6,6.8,1], [-1,96.8,29,5.2,9.7,2],
    [-1,106.5,32.5,9.8,8,0], [-1,115.5,26.5,8.9,6.0,1], [-1,120.5,33.5,4.4,8.4,3],
    [-1,28.45,32.2,3.3,3.3,4], [-1,40.4,32.7,4.0,3.3,2], [-1,72.2,25.2,3.8,9.5,3],
    [-1,106.4,29.6,3.7,9.1,4], [-1,17.1,40.8,4.6,8.0,2],
    [1,-7.4,42.2,6.3,10.4,3], [1,9,32.5,8.9,5.1,1], [1,16,25.7,8.0,8.7,0],
    [1,25.6,34.4,8.3,7.6,1], [1,32.5,34.3,4.4,5.0,4], [1,39.9,33.1,7.3,3.6,0],
    [1,47,34.1,8.7,4.1,1], [1,54.5,36.3,5.6,5.5,0], [1,59.7,28.6,5.7,9.4,2],
    [1,65.8,26,8.2,6.6,1], [1,70.6,34,6.4,5.3,0], [1,76.8,31.5,5.5,7.9,3],
    [1,91.7,32.1,7.5,7.4,1], [1,99.9,24.8,9.4,6.7,0],
    [1,107.4,30.6,6.5,8.3,4], [1,115.4,21.7,9.5,5.7,1], [1,121,29.4,5.6,7.6,0],
    [1,41.2,32.8,3.4,3.4,2], [1,49.2,33.2,4.2,4.05,3], [1,67.8,24.2,3.6,8.3,4],
    [1,101,21.8,4.1,7.6,3], [1,74.8,36.3,4.1,8.9,4]
  ];
  const C = 3;
  const clamp = (x, a, b) => Math.max(a, Math.min(x,b));
  const key = (s, v, y) => s + ':' + v + ':' + y;
  // Visibility ray from the lake to either side, in (v,y). Index triangle
  // projections so it is a small bounded lookup per projected vertex.
  function cliffSampler(A, geo) {
    const p = geo.attributes.position, i = geo.index, cells = new Map();
    const uv = Array.from({ length:p.count }, (_,j) => {
      const [u,v] = A.UV(p.getX(j),p.getZ(j)); return [u,v,p.getY(j)];
    });
    for (let j=0;j<i.count;j+=3) {
      const a=uv[i.getX(j)], b=uv[i.getX(j+1)], c=uv[i.getX(j+2)];
      const s=Math.sign(a[0]+b[0]+c[0]);
      if (!s || [a,b,c].some(t=>t[0]*s<6)) continue; // never the back face across the axis
      const dv=b[1]-a[1], dy=b[2]-a[2], ev=c[1]-a[1], ey=c[2]-a[2], det=dv*ey-ev*dy;
      if (Math.abs(det)<1e-7) continue;
      const tri = { a,dv,dy,ev,ey,inv:1/det,du:b[0]-a[0],eu:c[0]-a[0] };
      for(let v=Math.floor(Math.min(a[1],b[1],c[1])/C); v<=Math.floor(Math.max(a[1],b[1],c[1])/C);v++) {
        for(let y=Math.floor(Math.min(a[2],b[2],c[2])/C);y<=Math.floor(Math.max(a[2],b[2],c[2])/C);y++) {
          const k=key(s,v,y);
          if(!cells.has(k)) cells.set(k,[]);
          cells.get(k).push(tri);
        }
      }
    }
    return (side,v,y)=>{
      let front=Infinity;
      for(const t of cells.get(key(side,Math.floor(v/C),Math.floor(y/C))) || []) {
        const x=v-t.a[1], z=y-t.a[2], b=(x*t.ey-z*t.ev)*t.inv, c=(z*t.dv-x*t.dy)*t.inv;
        if (b>=-1e-5 && c>=-1e-5 && b+c<=1.00001) front=Math.min(front,side*(t.a[0]+b*t.du+c*t.eu));
      }
      return Number.isFinite(front) ? side*front : null;
    };
  }
  const middle=(a,b)=>a.map((x,j)=>(x+b[j])*.5);
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function cut(a,b,c,emit,depth=0) {
    const n=Math.max(distance(a,b),distance(b,c),distance(c,a));
    if (n<=1.05 || depth===4) { emit(a,b,c); return; }
    const ab=middle(a,b), bc=middle(b,c), ca=middle(c,a), d=depth+1;
    cut(a,ab,ca,emit,d); cut(ab,b,bc,emit,d); cut(ca,bc,c,emit,d); cut(ab,bc,ca,emit,d);
  }
  function safe(A,side,v,y) {
    if(A.PLAN.cliffFalls.some(f=>f.side===side && Math.abs(v-f.v)<f.width*.65+1.5)) return false;
    return !A.PLAN.reliefs.some(r=>r.side===side && Math.abs(v-r.v)<10.2 && y>=r.y0-1 && y<r.y1+1.2);
  }
  async function load(T,asset) { return new T.GLTFLoader().loadAsync(asset(FILE)); }
  function release(lib) {
    const maps=new Set(), materials=new Set(), geometries=new Set();
    lib?.scene.traverse(o=>{ if(o.isMesh){ geometries.add(o.geometry); materials.add(o.material); if(o.material.map) maps.add(o.material.map); } });
    for(const g of geometries) g.dispose();
    for(const m of materials) m.dispose();
    for(const t of maps) t.dispose();
  }
  function build(T,A,geo,lib) {
    const sample=cliffSampler(A,geo);
    const source=new Map(); lib.scene.traverse(o=>{ if(o.isMesh) source.set(o.name,o); });
    const tex=source.get(VARIANTS[0]).material.map;
    const material=new T.MeshLambertMaterial({ name:'M1_CliffIvyCutout', map:tex, side:T.DoubleSide, alphaTest:.39,
      vertexColors:true, alphaToCoverage:true, emissive:0x24320f, emissiveMap:tex, emissiveIntensity:.11 });
    tex.anisotropy=4;
    const group=new T.Group(); group.name='ABZU_M1_CliffIvy';
    const batches=new Map(), stats={patches:0,triangles:0,batches:0,textureBytes:Math.round(1024*512*4*4/3),maxLiftM:0};
    for(const [r,[side,vc,top,w,h,form]] of RUNS.entries()) {
      const m=source.get(VARIANTS[form]), g=m.geometry, p=g.attributes.position, uv=g.attributes.uv;
      g.computeBoundingBox();
      const {min,max}=g.boundingBox, cx=(min.x+max.x)*.5;
      const list=Array.from({length:p.count},(_,j)=>{
        const t=(p.getZ(j)-min.z)/(max.z-min.z), f=(p.getX(j)-cx)/(max.x-min.x);
        const lean=Math.sin(r*2.73)*.33*w*(t*t);
        const lateral=f*w*(r%3===1?-1:1);
        const brokenLip=Math.sin(f*5.1+r)*.24+Math.sin(f*12.9-r)*.13;
        return [vc+lateral+lean,top-t*h+lateral*Math.sin(r*1.26)*.16+brokenLip,p.getY(j),uv.getX(j),uv.getY(j),t];
      });
      const id=side+':'+Math.floor(vc/30);
      if(!batches.has(id)) batches.set(id,{ pos:[],uv:[],col:[],idx:[],vertices:new Map() });
      const out=batches.get(id), before=out.idx.length;
      const tint=.78+.14*(.5+.5*Math.sin(r*2.7));
      function mapped(a) {
        const [v,y,d,s,t,f]=a, hit=safe(A,side,v,y)?sample(side,v,y):null;
        if(hit===null) return null;
        // Curl the leaf tips a little forward, keep the root cuff very close.
        const lift=clamp(.045+f*.16+d*.95,.026,.28), [x,z]=A.W(hit-side*lift,v);
        return [x,y,z,s,t,lift];
      }
      function add(v) {
        const id=v.slice(0,5).map(x=>Math.round(x*1e5)).join(',')+':'+r;
        if(out.vertices.has(id)) return out.vertices.get(id);
        const i=out.pos.length/3;
        out.vertices.set(id,i); out.pos.push(v[0],v[1],v[2]); out.uv.push(v[3],v[4]); out.col.push(tint*(form===0?.80:1),tint*(form===0?.71:.94),tint*(form===0?.49:.72));
        stats.maxLiftM=Math.max(stats.maxLiftM,v[5]); return i;
      }
      for(let j=0;j<g.index.count;j+=3) {
        cut(list[g.index.getX(j)],list[g.index.getX(j+1)],list[g.index.getX(j+2)],(a,b,c)=>{
          const pa=mapped(a), pb=mapped(b), pc=mapped(c);
          if(pa && pb && pc && Math.max(
            Math.hypot(pa[0]-pb[0],pa[2]-pb[2]),Math.hypot(pb[0]-pc[0],pb[2]-pc[2]),
            Math.hypot(pc[0]-pa[0],pc[2]-pa[2]))<3) out.idx.push(add(pa),add(pb),add(pc)); // no bridges across recess lips
        });
      }
      if(out.idx.length>before) stats.patches++;
    }
    for(const out of batches.values()) {
      if(!out.idx.length) continue;
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(out.pos,3));
      g.setAttribute('uv',new T.Float32BufferAttribute(out.uv,2));
      g.setAttribute('color',new T.Float32BufferAttribute(out.col,3));
      g.setIndex(out.idx); g.computeVertexNormals(); g.computeBoundingSphere();
      const m=new T.Mesh(g,material); m.receiveShadow=true; m.matrixAutoUpdate=false; group.add(m);
      stats.triangles+=out.idx.length/3; stats.batches++;
    }
    return { group, stats, dispose(){ group.removeFromParent(); group.traverse(o=>o.geometry?.dispose()); material.dispose(); release(lib); } };
  }
  const api={ load,build,release,cliffSampler,safe,RUNS,FILE,VARIANTS };
  root.SinAbzuM1Ivy=api;
  if(typeof module==='object' && module.exports) module.exports=api;
})(typeof window==='undefined'?globalThis:window);
