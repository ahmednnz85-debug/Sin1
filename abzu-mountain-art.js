/* Abzu mountain art: surveyed folds and ravines, CC0 scanned cliff shells,
   and forest dressing. All coordinates are metres in the existing Abzu frame.
   Asset notices: assets/abzu/mountain-art-credits.txt.
   This layer does not own the walkable height field, boats or gameplay collision. */
(function (root) {
  'use strict';
  const KIT = 'assets/irkalla/u2/kit/';
  // Cross sections follow named landforms, not a noise field. Each cut has a
  // tapered head, a runoff trench, an exposed shoulder and an uphill bench.
  // [start x,z,end x,z, half-width, incision depth, shoulder height]
  const CUTS = Object.freeze([
    [-342,407,-293,341,19,7,5], [-296,456,-290,371,15,6,5], [-103,452,-44,329,22,9,6],
    [-321,248,-319,113,19,8,6], [-314,76,-234,39,20,7,7], [-227,53,-145,35,18,7,5],
    [-287,252,-183,284,18,8,5], [-159,265,-112,231,17,6,4],
    [170,220,290,211,20,8,6], [308,177,347,76,16,7,5], [337,78,328,-15,21,8,7],
    [181,-6,290,-30,19,7,6], [94,-42,146,-89,16,8,5],
    [-340,-273,-330,-133,17,9,7], [-333,-117,-266,-49,21,9,6],
    [-267,-311,-184,-282,18,7,5], [-112,-285,-58,-212,20,8,5],
    [-153,-356,-38,-409,19,7,4], [-82,-325,34,-288,18,7,6], [-28,-374,66,-416,16,7,5],
    [85,-406,173,-453,19,8,7], [269,-432,323,-362,22,10,7], [302,-369,339,-258,18,8,6],
    [272,-231,304,-200,19,7,5], [60,-269,126,-218,15,7,5],
    [21,303,147,368,22,9,6], [156,368,302,402,21,10,7], [313,301,335,241,18,9,7]
  ]);
  // Each composition is an intentionally offset group, facing its view from
  // land/lake. The hull is seated against the grid rather than stretched as a
  // row of pasted identical strips. Fourth value is target width.
  const SHELVES = Object.freeze([
    [-324,381,-160,23], [-309,441,-145,22], [-106,434,-65,24], [-77,337,-70,21],
    [-316,217,95,25], [-321,171,92,24], [-319,122,87,21], [-280,80,35,22], [-246,59,24,26],
    [-211,50,17,21], [-168,53,5,19], [-245,255,156,27], [-187,267,167,24], [-143,243,-30,20],
    [-184,2,103,30], [-140,-26,75,24], [-121,-53,66,19], [-116,-80,62,21],
    [104,332,-35,28], [123,292,-60,21], [168,257,-78,25], [219,215,-162,28], [282,204,-156,25],
    [317,163,-100,21], [331,127,-101,21], [329,78,-82,24],
    [323,34,-85,26], [302,-3,-46,22], [248,-13,-14,26], [202,-12,5,22], [173,-6,20,16],
    [-325,-121,108,24], [-324,-161,86,22], [-324,-206,95,24], [-324,-253,125,26],
    [-285,-268,156,20], [-248,-280,151,23], [-168,-276,-170,21], [-125,-264,-105,22],
    [-103,-231,-115,21], [-93,-196,-113,21], [-96,-162,-90,18],
    [-104,-385,20,27], [-65,-405,12,22], [-15,-389,-10,22], [26,-395,-9,22],
    [-124,-296,-35,16], [-51,-310,-42,18], [-6,-302,-2,16], [44,-290,-19,18],
    [86,-401,115,22], [126,-419,155,22], [185,-435,179,25], [233,-434,-162,24],
    [281,-412,-135,24], [291,-373,-90,25], [307,-335,-87,22], [304,-284,-81,25],
    [267,-235,-140,22], [130,-254,89,24], [105,-231,74,23], [82,-210,78,20]
  ]);
  const NAMES = ['namaqualand_cliff_01', 'mountainside', 'rock_face_02'];
  const SOURCE_SIZE = [[8.28,4.96,4.39], [10.21,10.52,5.25], [2.71,2.47,2.13]];
  const SOURCE_YAW = [.0985, .0758, -.1326];
  const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
  const smooth = (a,b,x) => { const t=clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };

  function carve(grid, world, { barrier, water, protectedDistance, originA1 }) {
    const {nx,nz,cell,h,walk,reserved,zone} = grid;
    const height = Float32Array.from(h), changed = new Uint8Array(h.length);
    let points=0, deepest=0, highest=0;
    for (const [ax,az,bx,bz,width,depth,rise] of CUTS) {
      const dx=bx-ax,dz=bz-az,L=Math.hypot(dx,dz), ix=dx/L, iz=dz/L, r=width*1.75;
      const i0=clamp(Math.floor((Math.min(ax,bx)-r-world.minX)/cell),1,nx-2);
      const i1=clamp(Math.ceil((Math.max(ax,bx)+r-world.minX)/cell),1,nx-2);
      const j0=clamp(Math.floor((Math.min(az,bz)-r-world.minZ)/cell),1,nz-2);
      const j1=clamp(Math.ceil((Math.max(az,bz)+r-world.minZ)/cell),1,nz-2);
      for(let j=j0;j<=j1;j++) for(let i=i0;i<=i1;i++){
        const k=j*nx+i,y=h[k]; if(zone[k]!==barrier || walk[k] || reserved[k] || y<8) continue;
        const x=world.minX+i*cell,z=world.minZ+j*cell;
        const mask=smooth(9,20,protectedDistance[k])*smooth(98,128,Math.hypot(x-originA1[0],z-originA1[1]));
        if(!mask) continue;
        const u=(x-ax)*ix+(z-az)*iz;
        if(u<=0||u>=L) continue;
        const across=((z-az)*ix-(x-ax)*iz)/width;
        const taper=smooth(0,L*.22,u)*(1-smooth(L*.76,L,u));
        const channel=-depth*(1-smooth(.07,.68,Math.abs(across)));
        const shoulder=rise*smooth(.36,.67,across)*(1-smooth(.87,1.54,across));
        const opposite=.28*rise*smooth(.34,.72,-across)*(1-smooth(.85,1.36,-across));
        const delta=clamp(height[k]-h[k]+mask*taper*smooth(8,22,y)*(channel+shoulder+opposite),-10,8);
        if(Math.abs(delta)<.015) continue;
        height[k]=h[k]+delta; if(!changed[k]) { changed[k]=1; points++; }
        deepest=Math.min(deepest,delta); highest=Math.max(highest,delta);
      }
    }
    const sample = (x,z) => {
      const u=clamp((x-world.minX)/cell,0,nx-1.001),v=clamp((z-world.minZ)/cell,0,nz-1.001);
      const i=Math.floor(u),j=Math.floor(v),k=j*nx+i,fx=u-i,fz=v-j;
      return (height[k]*(1-fx)+height[k+1]*fx)*(1-fz)+(height[k+nx]*(1-fx)+height[k+nx+1]*fx)*fz;
    };
    const at=(x,z) => {
      const i=Math.round((x-world.minX)/cell),j=Math.round((z-world.minZ)/cell);
      if(i<1||j<1||i>=nx-1||j>=nz-1) return -1;
      const k=j*nx+i;
      return !walk[k]&&!reserved[k]&&zone[k]!==water&&height[k]>7?k:-1;
    };
    return {height,changed,sample,at,stats:{points,deepest:+deepest.toFixed(2),highest:+highest.toFixed(2)}};
  }

  function composition(relief, keepOut) {
    const rocks=[],trees=[];
    const clear=(x,z)=>relief.at(x,z)>=0&&!keepOut(x,z);
    function seat(x,z,yaw,w,d) {
      const nx=Math.sin(yaw),nz=Math.cos(yaw), heights=[];
      for(const across of [-.49,0,.49]) for(const along of [-.48,0,.48]) {
        const px=x+nx*along*d+nz*across*w, pz=z+nz*along*d-nx*across*w;
        if(!clear(px,pz)) return null;
        heights.push(relief.sample(px,pz));
      }
      return heights;
    }
    for(const [index,[sx,sz,a,span]] of SHELVES.entries()) {
      const yaw=a*Math.PI/180, nx=Math.sin(yaw),nz=Math.cos(yaw);
      const kind=index%4===2?1:0, [w,h,d]=SOURCE_SIZE[kind], scale=span/w, depth=d*scale*.56;
      let used=false;
      for(const shift of [0,-4,-8,-13,5,10]) {
        const x=sx+nx*shift,z=sz+nz*shift, samples=seat(x,z,yaw,span,depth);
        if(!samples) continue;
        const back=(samples[0]+samples[3]+samples[6])/3,front=(samples[2]+samples[5]+samples[8])/3, val=relief.sample(x,z);
        if(Math.max(...samples)-Math.min(...samples)>span*1.25||front>back+7) continue;
        const y=Math.min(val-1.4,front+Math.max(.1,(back-front)*.20));
        rocks.push({x,y,z,yaw,kind,scale:[scale,scale*(kind===1?.82:1.13),depth/d]});
        // Recessed ledge pieces break the faces into weighted foreground and
        // upper relief without creating an even wall or dangling scan edges.
        if(index%3===1) {
          const lx=x+nz*span*.22-nx*depth*.34,lz=z-nx*span*.22-nz*depth*.34,ls=span*.38/SOURCE_SIZE[2][0];
          if(seat(lx,lz,yaw,span*.38,ls*.95)) rocks.push({x:lx,y:relief.sample(lx,lz)-1.1,z:lz,yaw:yaw-.2,kind:2,scale:[ls,ls*.78,ls*.68]});
        }
        for(const [t,off] of [[0,-.33],[1,.24]]) {
          const tx=x+nz*span*off-nx*(depth*.7+3+t*2),tz=z-nx*span*off-nz*(depth*.7+3+t*2);
          if(!clear(tx,tz)||trees.some(q=>Math.hypot(q.x-tx,q.z-tz)<7)) continue;
          const ty=relief.sample(tx,tz), baseline=[[1,0],[-1,0],[0,1],[0,-1]].map(([u,v])=>relief.sample(tx+u,tz+v));
          if(Math.max(...baseline)-Math.min(...baseline)>2.2) continue;
          const scale=.68+(index*7+t*3)%9*.075;
          trees.push({id:'abzu-range-tree-'+index+'-'+t,piece:'M1_Tree'+(1+(index+t)%3),x:tx,y:Math.min(ty,...baseline)-.5*scale,z:tz,yaw:yaw+t*1.7,s:scale});
        }
        used=true; break;
      }
      if(!used) continue;
    }
    return {rocks,trees};
  }

  function scanCover(mat,cover) {
    // This is a sparse mask over the authored albedo, not a generated
    // texture. The mesh retains its own normal map and rock cracks.
    mat.onBeforeCompile=sh=>{
      sh.uniforms.uAbzuScanGrass={value:cover};
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vAbzuScanP;')
        .replace('#include <project_vertex>',`
          vec4 scanP=vec4(transformed,1.);
          #ifdef USE_INSTANCING
          scanP=instanceMatrix*scanP;
          #endif
          vAbzuScanP=(modelMatrix*scanP).xyz;
          #include <project_vertex>`);
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`
        #include <common>
        varying vec3 vAbzuScanP;
        uniform sampler2DArray uAbzuScanGrass;
        float scanHash(vec2 p){return fract(sin(dot(p,vec2(113.1,281.3)))*43758.5453);}
        float scanPatch(vec2 p){
          vec2 k=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(scanHash(k),scanHash(k+vec2(1.,0.)),f.x),
                     mix(scanHash(k+vec2(0.,1.)),scanHash(k+1.),f.x),f.y);
        }`).replace('#include <map_fragment>',`
          #include <map_fragment>
          vec3 cragUp=normalize(cross(dFdx(vAbzuScanP),dFdy(vAbzuScanP)));
          float cragGreen=smoothstep(.23,.76,cragUp.y)*smoothstep(.28,.71,scanPatch(vAbzuScanP.xz/13.+vAbzuScanP.y/17.))*.79;
          vec3 turf=texture(uAbzuScanGrass,vec3(vAbzuScanP.xz*.122,5.)).rgb*vec3(.93,1.10,.83);
          diffuseColor.rgb=mix(diffuseColor.rgb,turf,cragGreen);`);
    };
    mat.customProgramCacheKey=()=> 'abzu-photoscan-grass-mask';
  }

  async function scans(T,renderer,asset,rocks,{mobile,cover}={}) {
    const loader=await root.SinIrkallaAssets.gltfLoader(T,renderer);
    const files=[...new Set(rocks.map(r=>r.kind))];
    const group=new T.Group(); group.name='ABZU_ScannedMountainShelves';
    const owners={geom:new Set(),mat:new Set(),tex:new Set()}, batches=[], o=new T.Object3D();
    const stats={meshes:0,visible:0,triangles:0,files:[],failed:[]};
    for(const kind of files){
      const url=KIT+NAMES[kind]+'.glb';
      try {
        const g=await loader.loadAsync(asset(url));
        g.scene.updateMatrixWorld(true);
        const levels=[];
        g.scene.traverse(m=>{
          if(!m.isMesh)return;
          const tag=/_LOD([0-3])$/.exec(m.name)||/_LOD([0-3])$/.exec(m.parent?.name||'');
          owners.geom.add(m.geometry);
          if(cover&&!owners.mat.has(m.material)) scanCover(m.material,cover);
          owners.mat.add(m.material);
          for(const value of Object.values(m.material))if(value?.isTexture)owners.tex.add(value);
          if(tag) levels[+tag[1]]={g:m.geometry,m:m.material,matrix:m.matrixWorld.clone()};
        });
        if(!levels[1]||!levels[2]||!levels[3])throw Error('missing scan LOD');
        const items=rocks.filter(r=>r.kind===kind).map(r=>{
          o.position.set(r.x,r.y,r.z);o.rotation.set(0,r.yaw-SOURCE_YAW[kind],0);o.scale.set(...r.scale);o.updateMatrix();
          return {r,matrix:o.matrix.clone()};
        });
        const groups=new Map();
        for(const it of items){
          const cell=Math.floor(it.r.x/130)+','+Math.floor(it.r.z/130);
          if(!groups.has(cell))groups.set(cell,[]);
          groups.get(cell).push(it);
        }
        for(const [cell,list] of groups) {
          const models=[mobile?levels[1]:levels[0]||levels[1],levels[2],levels[3]];
          const lm=models.map(({g,m,matrix},i)=>{
            const b=new T.InstancedMesh(g,m,list.length);b.name='ABZU_Scan_'+NAMES[kind]+'_'+cell+'_L'+i;b.receiveShadow=true;
            b.count=list.length;list.forEach((it,n)=>b.setMatrixAt(n,it.matrix.clone().multiply(matrix)));
            b.computeBoundingSphere(); b.count=0; b.visible=false; group.add(b);
            return {b,matrix,tri:(g.index?.count||g.attributes.position.count)/3};
          });
          batches.push({list,lm});
        }
        stats.files.push(url); stats.meshes+=items.length;
      } catch(e) { stats.failed.push(url+': '+e.message); }
    }
    const m=new T.Matrix4(), last={x:Infinity,z:Infinity};
    function update(x,z){
      if(Math.hypot(x-last.x,z-last.z)<6)return;
      last.x=x;last.z=z;stats.visible=stats.triangles=0;
      for(const {list,lm} of batches){
        for(const l of lm)l.b.count=0;
        for(const {r,matrix} of list){
          const d=Math.hypot(r.x-x,r.z-z);
          if(d>(mobile?470:620))continue;
          const l=lm[d<(mobile?45:56)?0:d<(mobile?140:175)?1:2];
          l.b.setMatrixAt(l.b.count++,m.multiplyMatrices(matrix,l.matrix)); stats.visible++; stats.triangles+=l.tri;
        }
        for(const l of lm){l.b.visible=l.b.count>0;if(l.b.visible)l.b.instanceMatrix.needsUpdate=true;}
      }
    }
    return {group,stats,update,dispose(){
      for(const x of [...owners.geom,...owners.mat,...owners.tex])x.dispose();
      for(const {lm} of batches)for(const {b} of lm)b.dispose();
      group.removeFromParent();
    }};
  }
  // Character-scale foliage for the mountain envelopes. The authored terrain
  // keeps all existing gameplay trunk positions; only their visible blockout
  // cones/cylinders are replaced. Sparse grove LODs use the existing GLBs.
  async function palm(T,asset) {
    const {scene}=await new T.GLTFLoader().loadAsync(asset('assets/palm.glb'));
    scene.updateMatrixWorld(true);
    const box=new T.Box3().setFromObject(scene);
    const center=box.getCenter(new T.Vector3());center.y=box.min.y;
    const height=box.max.y-box.min.y;
    if(height<.001)throw Error('palm is flat');
    const normalize=new T.Matrix4().makeScale(1/height,1/height,1/height).multiply(new T.Matrix4().makeTranslation(-center.x,-center.y,-center.z));
    const parts=[];
    scene.traverse(m=>{
      if(!m.isMesh)return;
      m.material.roughness=.86;
      m.material.alphaTest=.36;
      m.material.alphaToCoverage=false;
      parts.push({geometry:m.geometry,material:m.material,matrix:normalize.clone().multiply(m.matrixWorld)});
    });
    return parts;
  }
  function forest(T,entries,{palms,trees},mobile) {
    const group=new T.Group();group.name='ABZU_ActualSlopeForest';
    const o=new T.Object3D(), matrix=new T.Matrix4(), last={x:Infinity,z:Infinity};
    const rows=[],buckets=new Map(),stats={count:entries.length,visible:0,triangles:0};
    const factors=[1,1/1.67,1/2.07];
    for(const [x,y,z,h,turn,kind,landform] of entries) {
      const key=kind+':'+Math.floor(x/94)+':'+Math.floor(z/94);
      if(!buckets.has(key))buckets.set(key,{kind,list:[]});
      const k=h*factors[kind];
      o.position.set(x,y,z);o.rotation.set(0,turn,0);o.scale.setScalar(k);o.updateMatrix();
      buckets.get(key).list.push({x,z,landform,m:o.matrix.clone()});
    }
    for(const {kind,list} of buckets.values()) {
      const parts=kind===0?palms:trees[kind-1];
      if(!parts?.length)continue;
      const b=parts.map(p=>{
        const m=new T.InstancedMesh(p.geometry,p.material,list.length);
        m.name='ABZU_Forest_'+kind; m.receiveShadow=true;m.visible=false;
        group.add(m);
        return {m,base:p.matrix,tri:(p.geometry.index?.count||p.geometry.attributes.position.count)/3};
      });
      rows.push({list,b});
    }
    function update(x,z) {
      if(Math.hypot(x-last.x,z-last.z)<7)return;
      last.x=x;last.z=z;
      const candidates=[];
      for(const {list,b} of rows) {
        for(const p of b)p.m.count=0;
        for(const row of list) {
          const d=(row.x-x)**2+(row.z-z)**2;
          if(d<(mobile?350:425)**2)candidates.push({row,b,d:row.landform?d*.38:d});
        }
      }
      candidates.sort((a,b)=>a.d-b.d);
      stats.visible=stats.triangles=stats.mountainShrubs=0;
      const budget=mobile?220000:320000;
      for(const {row,b} of candidates) {
        const tris=b.reduce((n,p)=>n+p.tri,0);
        if(stats.triangles+tris>budget)continue;
        for(const p of b)p.m.setMatrixAt(p.m.count++,p.base?matrix.multiplyMatrices(row.m,p.base):row.m);
        stats.visible++;stats.triangles+=tris;if(row.landform)stats.mountainShrubs++;
      }
      for(const {b} of rows)for(const p of b){
        const m=p.m;m.visible=m.count>0;
        if(m.visible){m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere();}
      }
    }
    function dispose(){
      for(const {b} of rows)for(const p of b)p.m.dispose();
      for(const p of palms||[]){
        p.geometry.dispose();for(const v of Object.values(p.material))if(v?.isTexture)v.dispose();p.material.dispose();
      }
      group.removeFromParent();
    }
    return {group,stats,update,dispose};
  }
  const api={CUTS,SHELVES,carve,composition,scans,palm,forest,FILES:NAMES.map(n=>KIT+n+'.glb')};
  root.SinAbzuMountainArt=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='object'?window:globalThis);
