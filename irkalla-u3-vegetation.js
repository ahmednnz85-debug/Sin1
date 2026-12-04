/* Hubur decoration, in the existing terrain's local metres. Nothing here participates in collision. */
(function (root) {
  'use strict';
  const TILE = 56, REACH = 39;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const random = (i, j, seed) => {
    let n = Math.imul(i + seed * 113, 0x45d9f3b) ^ Math.imul(j - seed * 17, 0x27d4eb2d);
    n = Math.imul(n ^ n >>> 16, 0x45d9f3b);
    return ((n ^ n >>> 16) >>> 0) / 4294967296;
  };
  function noise(x, z, size, seed) {
    x /= size; z /= size;
    const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
    const a = random(i,j,seed), b = random(i+1,j,seed), c = random(i,j+1,seed), d = random(i+1,j+1,seed);
    return (a + (b-a)*u)*(1-v) + (c+(d-c)*u)*v;
  }

  // A distance field from the grid edges that actually cross the water plane. This also
  // measures interior shorelines in basin B, which the channel centreline cannot describe.
  async function shoreline(I, grid, yieldFrame) {
    const {nx, nz, cell, h} = grid, {minX, water} = I.WORLD;
    const D = new Float32Array(nx*nz).fill(REACH*REACH);
    const radius = Math.ceil(REACH/cell);
    const mark = (a, b, i, j, di, dj) => {
      if ((a > water) === (b > water)) return;
      const t = (water-a)/(b-a), gx = i+di*t, gz=j+dj*t;
      if (I.waterAt(minX+gx*cell, -gz*cell).sd > 14) return;
      for (let m=Math.max(0,j-radius);m<=Math.min(nz-1,j+radius);m++) {
        const z2 = ((m-gz)*cell)**2;
        for (let n=Math.max(0,i-radius);n<=Math.min(nx-1,i+radius);n++) {
          const k=m*nx+n, d2=((n-gx)*cell)**2+z2;
          if (d2 < D[k]) D[k]=d2;
        }
      }
    };
    for (let j=0;j<nz;j++) {
      for (let i=0;i<nx;i++) {
        const k=j*nx+i, a=h[k];
        if (i<nx-1) mark(a,h[k+1],i,j,1,0);
        if (j<nz-1) mark(a,h[k+nx],i,j,0,1);
      }
      if (yieldFrame && j%28===27) await yieldFrame();
    }
    for (let k=0;k<D.length;k++) D[k]=Math.sqrt(D[k]);
    return {
      D,
      at(x,z) {
        const gx=(x-minX)/cell, gz=-z/cell, i=Math.floor(gx), j=Math.floor(gz);
        if (i<0 || j<0 || i>=nx-1 || j>=nz-1) return REACH;
        const u=gx-i,v=gz-j,k=j*nx+i;
        return (D[k]*(1-u)+D[k+1]*u)*(1-v)+(D[k+nx]*(1-u)+D[k+nx+1]*u)*v;
      }
    };
  }
  function islandAt(I,x,z) {
    for (const island of I.ISLANDS) {
      const dx=x-island.c[0], dz=z-island.c[1], c=Math.cos(island.rot), s=Math.sin(island.rot);
      if (Math.hypot((dx*c-dz*s)/island.r[0], (dx*s+dz*c)/island.r[1])<1.08) return island;
    }
    return null;
  }
  function groundWeights(distance, height, slope, island, patch) {
    const shore = 1-smooth(22+7*patch, 34+4*patch, distance);
    const bank = shore*(1-smooth(9+5*patch, 21, height));
    const near = Math.max(island ? .98 : 0, bank);
    const soil = smooth(-1.6, -.45, height) * (1-smooth(.24, 1.25+patch*.5, height)) *
      Math.max(island? .84:0, (1-smooth(5, 14, distance)));
    const roots = smooth(-.05,.85,height) * near;
    const grass = roots*(island? .82+.18*patch : .52+.45*patch)*(1-smooth(.29,.86,slope));
    const moss = roots*(island? .66 : .39+.39*patch) * (1-smooth(.82,1.55,slope));
    return [grass, moss, soil * (1-smooth(.55,1.30,slope)*.66)];
  }

  function blockers(I, comp, avoid) {
    const cell=32, bins=new Map(), key=(i,j)=>i+8192*j;
    function register(cx,cz,r,test) {
      for (let j=Math.floor((cz-r)/cell);j<=Math.floor((cz+r)/cell);j++) {
        for (let i=Math.floor((cx-r)/cell);i<=Math.floor((cx+r)/cell);i++) {
          const k=key(i,j);
          if (!bins.has(k)) bins.set(k,[]);
          bins.get(k).push(test);
        }
      }
    }
    function round(x,z,r) { register(x,z,r+2,(a,b,p)=>Math.hypot(a-x,b-z)<r+p); }
    function box(b,pad) {
      const c=Math.cos(b.yaw||0),s=Math.sin(b.yaw||0);
      register(b.cx,b.cz,Math.hypot(b.hx,b.hz)+pad+2,(x,z,p)=>{
        const dx=x-b.cx,dz=z-b.cz;
        return Math.abs(dx*c-dz*s)<b.hx+pad+p && Math.abs(dx*s+dz*c)<b.hz+pad+p;
      });
    }
    for (const m of I.PLAN.landmarks.moorings) {
      box(m.b, 1.35);
      round(m.shore[0],m.shore[1],m.kind==='main'?5:3);
    }
    for (const b of I.PLAN.solids) if (Number.isFinite(b.hx)) box(b,.55);
    for (const p of comp.pieces.concat(avoid || [])) {
      if (p.kind === 'crest' || p.y > 15) continue;
      const w=p.w || p.h, d=p.d || p.h*.7;
      if (w && d) box({cx:p.cx??p.x,cz:p.cz??p.z,hx:w*.50,hz:d*.44,yaw:Math.atan2(p.fx||0,p.fz||1)},.25);
    }
    for (const p of [...comp.ruins,...comp.relics,...comp.blocks,...comp.emergent]) {
      if (p.y>16) continue;
      round(p.x,p.z, Math.max(.85, (p.s || p.sx || p.scale || 1)*(p.name==='Arch'?2.8:1.6)));
    }
    for (const {pts} of I.PATHS) for (let i=1;i<pts.length;i++) {
      const [x,z,,wa]=pts[i-1], [ex,ez,,wb]=pts[i], dx=ex-x, dz=ez-z, l2=dx*dx+dz*dz;
      if (!l2) continue;
      const w=Math.max(wa,wb);
      register((x+ex)/2,(z+ez)/2,Math.sqrt(l2)/2+w+2,(a,b,p)=>{
        const t=clamp(((a-x)*dx+(b-z)*dz)/l2,0,1);
        return Math.hypot(a-x-t*dx,b-z-t*dz)<p+wa+t*(wb-wa);
      });
    }
    return (x,z,p) => (bins.get(key(Math.floor(x/cell),Math.floor(z/cell)))||[]).some(test=>test(x,z,p));
  }

  async function plan(I, grid, comp, field, settings={}) {
    const forbidden = blockers(I,comp,settings.avoid), chunks = new Map();
    const H=(x,z)=>settings.surface?.(x,z,0)??I.sampleGrid(grid,x,z);
    const groves=new Map(I.ISLANDS.map((island,i)=>{
      const angle=.57+i*1.81;
      const points=Array.from({length:island.islet?2:4},(_,n)=>{
        const theta=angle+n*2.39, r=n===0?.16:n%2===0?.47:.37;
        return [island.c[0]+Math.cos(theta)*island.r[0]*r, island.c[1]+Math.sin(theta)*island.r[1]*r];
      });
      return [island,points];
    }));
    function add(plant) {
      const a=Math.floor(plant.x/TILE), b=Math.floor(plant.z/TILE), key=a+8192*b;
      if (!chunks.has(key)) chunks.set(key,{x:(a+.5)*TILE,z:(b+.5)*TILE,plants:[]});
      chunks.get(key).plants.push(plant);
    }
    function put(i,j,step,kind,seed) {
      const x=(i+.13+.74*random(i,j,seed))*step, z=-(j+.13+.74*random(i,j,seed+1))*step;
      const dist=field.at(x,z);
      if (dist>=37) return;
      const island=islandAt(I,x,z);
      if ((!island && dist>=33) || settings.excludes?.(x,z,1)) return;
      const y=H(x,z);
      if (y<(kind==='reed'?-.24:.10) || y>(island?10:15)) return;
      const dx=(H(x+.55,z)-H(x-.55,z))/1.1, dz=(H(x,z+.55)-H(x,z-.55))/1.1;
      const slope=Math.hypot(dx,dz), patch=.62*noise(x,z,25,3)+.38*noise(x,z,8,8);
      if (slope>(kind==='reed'?.78:kind==='shrub'?.54:.76)) return;
      const wet=(1-smooth(2.4,8+4*patch,dist))*(1-smooth(.9,3.25,y));
      const [grass, moss] = groundWeights(dist,y,slope,island,patch);
      let grove=0;
      if (kind==='shrub' && island) for (const [a,b] of groves.get(island)) {
        const r=island.islet?7:12;
        grove=Math.max(grove, 1-smooth(1.7,r,Math.hypot(x-a,z-b)));
      }
      const chance = kind==='reed' ? wet * smooth(.14,.55,patch) * (island?1:.93) :
        kind==='shrub' ? Math.max(grass,moss) * Math.max(grove,smooth(.26,.70,patch)*.57) * smooth(.12,1.65,y) :
          Math.max(grass, moss*.5)*(island?1:smooth(.15,.52,patch));
      if (random(i,j,seed+2)>chance) return;
      const pick=random(i,j,seed+3);
      const name=kind==='reed' ? ['ReedA','ReedB','ReedC'][Math.floor(pick*3)] :
        kind==='grass' ? (pick>.74 && patch>.39 ? 'Tussock' : 'Grass') : 'Shrub';
      const scale=name==='Grass' ? .90+.45*pick : name==='Tussock' ? 1.15+.66*pick :
        kind==='reed' ? 1.58+1.42*random(i,j,seed+4) : (island ? 1.30+.93*grove : 1.16)+.71*pick;
      const rise=name==='Grass' ? 1.85 : kind==='shrub' ? 1.38+.24*grove : 1;
      const radius=(kind==='reed'?.40:name==='Shrub'?1.12:name==='Tussock'?.81:1.8)*scale;
      if (forbidden(x,z,radius)) return;
      if (kind!=='reed' && Math.min(H(x+radius,z),H(x-radius,z),H(x,z+radius),H(x,z-radius)) < -.04) return;
      const tint = .84+.24*random(i,j,seed+6), yaw=6.283*random(i,j,seed+5);
      const plant={name,kind,x,y,z,dx,dz,scale,yaw,tint,rise,lean:kind==='grass'?.88:.23,island:island?.id||null,dist};
      add(plant);
      // Tillers make uneven clumps from actual shoreline roots. Each new stem
      // takes its own height and clears the same structures as the parent stalk.
      if (kind==='reed' && (island || patch>.42)) {
        const count=patch>.52 ? 3 : 2;
        for(let n=0;n<count;n++){
          const angle=yaw+n*2.39, r=.31+.29*n;
          const px=x+Math.cos(angle)*r,pz=z+Math.sin(angle)*r,py=H(px,pz);
          if(py<-.24 || py>3.25 || Math.abs(py-y)>.38 || forbidden(px,pz,.40*scale) || settings.excludes?.(px,pz,1)) continue;
          add({...plant,x:px,y:py,z:pz,scale:scale*(.77+.075*n),yaw:angle,tint:tint*(.95+.025*n),dist:field.at(px,pz)});
        }
      }
    }
    for (const [kind,step,seed] of [['grass',2.42,30],['reed',1.52,51],['shrub',4.2,73]]) {
      for (let j=0;j<Math.ceil(I.WORLD.depth/step);j++) {
        for (let i=Math.floor(I.WORLD.minX/step);i<Math.ceil(I.WORLD.maxX/step);i++) put(i,j,step,kind,seed);
        if (settings.yieldFrame && j%45===44) await settings.yieldFrame();
      }
    }
    // Low golden clusters on the island shoulders. Keep them separated from the
    // tall shrub groves and plant each root on an individually checked terrace.
    for (const [index,island] of I.ISLANDS.entries()) {
      const groups=island.islet?2:3;
      for(let group=0;group<groups;group++){
        const heading=.83+index*1.47+group*2.39;
        const x=island.c[0]+Math.cos(heading)*island.r[0]*.60;
        const z=island.c[1]+Math.sin(heading)*island.r[1]*.58;
        let placed=0;
        for(let attempt=0;attempt<19 && placed<(island.islet?2:3);attempt++){
          const angle=heading+attempt*2.399, offset=attempt*.37;
          const px=x+Math.cos(angle)*offset,pz=z+Math.sin(angle)*offset;
          const py=H(px,pz), dx=(H(px+.55,pz)-H(px-.55,pz))/1.1,dz=(H(px,pz+.55)-H(px,pz-.55))/1.1;
          if(islandAt(I,px,pz)!==island || py<.52 || Math.hypot(dx,dz)>.59 ||
             forbidden(px,pz,1.35) || settings.excludes?.(px,pz,1)) continue;
          const tint=.94+.10*random(index,group,attempt+81);
          add({name:'Lupine',kind:'flower',x:px,y:py,z:pz,dx,dz,scale:.80+.47*random(index,attempt,group+89),
            rise:1.07,lean:.18,yaw:angle,tint,island:island.id,dist:field.at(px,pz)});
          placed++;
        }
      }
    }
    return [...chunks.values()];
  }

  const RANGE={Grass:120,Tussock:158,ReedA:194,ReedB:194,ReedC:194,Shrub:215,Lupine:175};
  const NEAR={Grass:31,Tussock:43,ReedA:44,ReedB:44,ReedC:44,Shrub:59,Lupine:47};
  const UPLOAD=480, MAIN_TRIANGLES=186000, REFLECTION_TRIANGLES=31000;
  function create(T, group, scene, chunks, options) {
    const wind={value:0}, batches=new Map(), mats=new Set(), created=[];
    const variant=new Map();
    const colour=new T.Color(), matrix=new T.Matrix4(), tilt=new T.Quaternion(), yaw=new T.Quaternion();
    const up=new T.Vector3(0,1,0), normal=new T.Vector3(), pos=new T.Vector3(), scale=new T.Vector3(), ball=new T.Sphere();
    const counts={planned:chunks.reduce((acc,t)=>acc+t.plants.length,0),tiles:chunks.length, islands:{}, lupines:0, main:0, mirror:0, triangles:0, reflectionTriangles:0, calls:0};
    for (const c of chunks) for (const p of c.plants) {
      if(p.island) counts.islands[p.island]=(counts.islands[p.island]||0)+1;
      if(p.name==='Lupine') counts.lupines++;
    }
    for (const node of scene.children) {
      const match=/^(Grass|Tussock|Reed[A-C]|Shrub|Lupine)_([01])$/.exec(node.name);
      if (!match) continue;
      const [,name,lod]=match, meshes=[];
      node.traverse(o=>{if(o.isMesh) meshes.push(o);});
      variant.set(node.name, {name,lod:+lod,meshes, triangles:meshes.reduce((n,m)=>n+(m.geometry.index?.count||m.geometry.attributes.position.count)/3,0)});
    }
    for (const v of variant.values()) {
      const add = reflect=>{
        const capacity=v.name==='Lupine'?64:UPLOAD;
        const list=v.meshes.map((part,i)=>{
          const m=part.material;
          if (!mats.has(m)) {
            const baseline=m.onBeforeCompile;
            m.onBeforeCompile=shader=>{
              baseline.call(m,shader);
              shader.uniforms.huburWind=wind;
              shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float huburWind;')
                .replace('#include <begin_vertex>',`#include <begin_vertex>
                  #ifdef USE_INSTANCING
                    vec2 rootXZ=instanceMatrix[3].xz;
                    float reach=max(position.y,0.0);
                    float breeze=sin(huburWind*1.36+dot(rootXZ,vec2(.17,.096)))+
                      .26*sin(huburWind*2.42+dot(rootXZ,vec2(.33,-.18)));
                    transformed.xz+=vec2(.052,.030)*reach*reach*breeze;
                  #endif`);
              // Leaves transmit the sky's fill even when the bank shadows their front faces.
              // Use the authored colour so that the backlit silhouettes still read as foliage.
              if (m.alphaTest>0) shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
                vec3 leafFill=diffuseColor.rgb*${m.name==='Hubur_Yellow_Lupine'?'vec3(.84,.87,.61)':'vec3(.63,.91,.54)'};
                outgoingLight=max(outgoingLight,leafFill);
                #include <opaque_fragment>
              `);
            };
            if (m.alphaTest>0) m.alphaTest=Math.min(m.alphaTest,(m.name==='shrub_04'||m.name==='Hubur_Yellow_Lupine')?.40:.29);
            m.customProgramCacheKey=()=> 'hubur-riparian-wind-v1';
            mats.add(m);
          }
          const mesh=new T.InstancedMesh(part.geometry,m,capacity);
          mesh.name='U3_Riparian_'+v.name+'_'+v.lod+(reflect?'_mirror_':'_')+i;
          mesh.userData.noReflect=true;
          mesh.count=0; mesh.frustumCulled=false;
          mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
          mesh.setColorAt(0,colour.setRGB(1,1,1));
          mesh.instanceColor.setUsage(T.DynamicDrawUsage);
          if(reflect) mesh.layers.set(options.reflectionLayer);
          group.add(mesh); created.push(mesh);
          return mesh;
        });
        batches.set(v.name+'_'+v.lod+(reflect?'R':''),{list, n:0,tris:v.triangles,capacity});
      };
      add(false);
      if (v.lod===1 && (v.name.startsWith('Reed') || v.name==='Shrub' || v.name==='Lupine')) add(true);
    }
    function write(p,b,y) {
      if (!b || b.n>=b.capacity) return false;
      normal.set(-p.dx*p.lean,1,-p.dz*p.lean).normalize();
      tilt.setFromUnitVectors(up,normal).multiply(yaw.setFromAxisAngle(up,p.yaw));
      matrix.compose(pos.set(p.x,y-(p.kind==='grass'?.06:.045),p.z),tilt,scale.set(p.scale,p.scale*p.rise,p.scale));
      colour.setRGB(p.tint*1.02,p.tint,p.tint*.92);
      for (const m of b.list) { m.setMatrixAt(b.n,matrix);m.setColorAt(b.n,colour); }
      b.n++;
      return true;
    }
    return {
      counts,
      tick(dt){wind.value=(wind.value+dt)%1200;},
      cull(cam,frustum,mirrorFrustum) {
        for (const b of batches.values()) b.n=0;
        let tris=0,reflection=0, main=0, mirror=0, calls=0;
        const candidates=chunks.map(c=>({c,d:Math.hypot(c.x-cam.x,c.z-cam.z)})).filter(v=>v.d<243).sort((a,b)=>a.d-b.d);
        for (const {c} of candidates) for (const p of c.plants) {
          const d=Math.hypot(p.x-cam.x,(p.y-cam.y)*.82,p.z-cam.z);
          if (d>=RANGE[p.name] || (d>NEAR[p.name]*1.8 && p.kind==='grass' && random(Math.round(p.x*7),Math.round(p.z*7),19) < .44)) continue;
          const y=options.surface?.(p.x,p.z)??p.y;
          if (Math.abs(y-p.y)>(p.kind==='reed'?.65:.55) || y<(p.kind==='reed'?-.33:.04)) continue;
          ball.center.set(p.x,y+.55*p.scale*p.rise,p.z); ball.radius=2.0*p.scale*Math.max(1,p.rise*.6)+.4;
          if(tris<MAIN_TRIANGLES && frustum.intersectsSphere(ball)){
            const b=batches.get(p.name+'_'+(d<NEAR[p.name]?0:1));
            if (b && tris+b.tris<=MAIN_TRIANGLES && write(p,b,y)) {tris+=b.tris;main++;}
          }
          if (mirrorFrustum && reflection<REFLECTION_TRIANGLES && d<110 && p.kind!=='grass' && mirrorFrustum.intersectsSphere(ball)) {
            const b=batches.get(p.name+'_1R');
            if (b && reflection+b.tris<=REFLECTION_TRIANGLES && write(p,b,y)) {reflection+=b.tris;mirror++;}
          }
        }
        for (const b of batches.values()) for (const m of b.list) {
          m.count=b.n;
          if (!b.n) continue;
          calls++;
          for (const [attribute,stride] of [[m.instanceMatrix,16],[m.instanceColor,3]]) {
            attribute.clearUpdateRanges(); attribute.addUpdateRange(0,b.n*stride); attribute.needsUpdate=true;
          }
        }
        Object.assign(counts,{main,mirror,triangles:tris,reflectionTriangles:reflection,calls});
      },
      dispose(){ for(const m of created){m.removeFromParent();m.dispose();} }
    };
  }

  const api={shoreline,groundWeights,islandAt,blockers,plan,create};
  root.SinHuburPlants=api;
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
