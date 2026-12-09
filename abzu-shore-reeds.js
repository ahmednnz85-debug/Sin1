/* Abzu riparian beds. Original Nicholas-3D reeds and SXuno cattails (CC BY 4.0).
   Visual dressing only: never alters the riverbed, collision or boat graph. */
(function(root) {
  'use strict';
  const FILES={
    reeds:'assets/irkalla/u3/hubur-plants.glb',
    cattails:'assets/cattail_plant.glb'
  };
  const REED=['ReedA','ReedB','ReedC'];
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const hash=(a,b,c)=>{
    let k=Math.imul(a+41,0x1b873593)^Math.imul(b+17,0x85ebca6b)^Math.imul(c+5,0xc2b2ae35);
    k=Math.imul(k^(k>>>16),0x7feb352d); k=Math.imul(k^(k>>>15),0x846ca68b);
    return ((k^(k>>>16))>>>0)/4294967296;
  };
  function segment2(x,z,ax,az,bx,bz){
    const u=bx-ax,v=bz-az;
    const t=clamp(((x-ax)*u+(z-az)*v)/(u*u+v*v||1),0,1);
    return (x-ax-t*u)**2+(z-az-t*v)**2;
  }
  function within(x,z,b,pad){
    if(!b)return false;
    if(b.disc||b.r!==undefined)return (x-b.cx)**2+(z-b.cz)**2<(b.r+pad)**2;
    const u=x-b.cx,v=z-b.cz,c=b.c??1,s=b.s??0;
    return Math.abs(u*c-v*s)<b.hx+pad&&Math.abs(u*s+v*c)<b.hz+pad;
  }
  function keepout(mooring=[],routes=[],origin=[0,0],colliders=[]){
    const way=routes.flatMap(({points})=>points.slice(1).map(([x,z],i)=>
      [points[i][0]-origin[0],points[i][1]-origin[1],x-origin[0],z-origin[1]]));
    // Only architecture at the wetline. Path and walk locks are checked separately.
    const blocking=colliders.filter(b=>b.y0<3.2&&b.y1>-.8);
    return (x,z)=>{
      if(way.some(l=>segment2(x,z,...l)<7.5**2))return true;
      if(mooring.some(m=>within(x,z,m.b,6)||within(x,z,m.basin,2.4)||
        (x-m.approach[0])**2+(z-m.approach[1])**2<22**2||
        segment2(x,z,...m.root,...m.approach)<10**2))return true;
      return blocking.some(b=>within(x,z,b,1.25));
    };
  }

  // Sample distance along a closed polygon independent of vertex density.
  function perimeter(ring) {
    const spans=[];let length=0;
    for(let i=0;i<ring.length;i++){
      const [x,z]=ring[i],[tx,tz]=ring[(i+1)%ring.length],l=Math.hypot(tx-x,tz-z);
      if(l<.001)continue;
      spans.push({x,z,ux:(tx-x)/l,uz:(tz-z)/l,l,at:length});length+=l;
    }
    return {length,spans};
  }
  function plan({world,water,surface,zone,waterZone,walk=()=>false,reserved=()=>false,mooring=[],routes=[],routeOrigin=[0,0],extra=[],colliders=[],obstructed=()=>false}){
    const skip=keepout(mooring,routes,routeOrigin,colliders), patches=[], used=new Set();
    const loops=[water.outer,...water.holes,...extra];
    for(const [li,loop] of loops.entries()){
      const {length,spans}=perimeter(loop);if(!spans.length)continue;
      let corner=0;
      for(let step=0;step*7.2<length;step++){
        const along=step*7.2+hash(li,step,1)*3.6;if(along>=length)break;
        while(corner+1<spans.length&&along>=spans[corner+1].at)corner++;
        const e=spans[corner], gap=along-e.at;
        const sx=e.x+e.ux*gap,sz=e.z+e.uz*gap;
        const raw=hash(li,Math.floor(step/3),4), contrast=hash(li,step,5);
        const feature=li===0 && ((sz>255&&sz<365&&sx>-130&&sx<25)||(sz>200&&sz<260&&sx<-60&&sx>-125));
        const stand=feature?.66+raw*.34:raw;
        // Linked beds with intentional alternating breaks; no uninterrupted ring.
        if(raw<(feature?.23:.16)||contrast<(feature?.05:.12))continue;
        const plants=[];
        for(let j=0;j<(feature?42:24);j++){
          const u=(hash(step,j,li+6)*2-1)*(1.85+2.1*stand);
          const bx=sx+e.ux*u,bz=sz+e.uz*u;
          // Follow the actual wetline, not the authored coarse shoreline
          // polygon; an interpolated lip can be sub-metre at cliff feet.
          const sway=hash(step,j,li+8)-.5;
          const offsets=[-10,-8.4,-7.3,-6.4,-5.55,-4.8,-4.1,-3.38,-2.7,-2.05,-1.48,-.98,-.48,0,.48,.98,1.48,2.05,2.7,3.38,4.1,4.8,5.55,6.4,7.3,8.4,10];
          let seat=null, best=Infinity;
          for(const d0 of offsets){
            const d=d0+sway*.62,x=bx-e.uz*d,z=bz+e.ux*d;
            if(x<world.minX+1||x>world.maxX-1||z<world.minZ+1||z>world.maxZ-1||walk(x,z))continue;
            const y=surface(x,z);if(!(y>=-1.38&&y<=.68))continue;
            const wet=zone(x,z)===waterZone;
            if(!wet&&reserved(x,z))continue;
            const key=Math.round(x/.48)+','+Math.round(z/.48);
            if(used.has(key)||skip(x,z)||obstructed(x,y,z))continue;
            const range=[surface(x+.39,z),surface(x-.39,z),surface(x,z+.39),surface(x,z-.39)];
            // Even in a notch the roots must remain in shallow ground,
            // rather than stuck to a steeper wall above the water.
            const steep=Math.max(...range)-Math.min(...range);
            if(steep>3.7||(!wet&&steep>1.45))continue;
            const quality=Math.abs(y-((feature?.10:-.42)+.67*hash(step,j,li+9)))+Math.abs(d)*.025+steep*.13;
            if(quality<best){best=quality;seat={x,y:y-.054,z,key,wet};}
          }
          if(!seat)continue;
          used.add(seat.key);delete seat.key;
          // Cattails cluster in shallow wet pockets rather than alternating
          // every second stem. Reeds mix three authored flower silhouettes.
          const kind=stand>.59&&j%(feature?3:5)===0&&seat.y>(feature?-1.04:-.72)?'Cattail':REED[Math.floor(hash(li,step*23+j,10)*3)];
          const s=(feature?3.30:2.05)+hash(li,step*23+j,11)*1.41+stand*.53;
          plants.push({...seat,kind,scale:kind==='Cattail'?s*.94:s,yaw:hash(li,step*23+j,12)*Math.PI*2,
            tint:.80+.20*hash(li,step*23+j,13)});
          if(plants.length>=(feature?19:9)+Math.round(6*stand))break;
        }
        if(plants.length)patches.push(...plants);
      }
    }
    return patches;
  }

  // Three no longer implements the source asset's spec-gloss extension.
  // The source uses zero specular and separate RGB diffuse maps. Repackage
  // only JSON in-memory, retaining all meshes, normals and original textures.
  function pbrCattail(source) {
    const src=new DataView(source), n=src.getUint32(12,true);
    if(src.getUint32(0,true)!==0x46546c67||src.getUint32(16,true)!==0x4e4f534a)throw new Error('Invalid cattail GLB');
    const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(source,20,n)));
    const ext='KHR_materials_pbrSpecularGlossiness';
    for(const m of doc.materials){
      const s=m.extensions?.[ext];if(!s)continue;
      m.pbrMetallicRoughness={baseColorFactor:s.diffuseFactor,baseColorTexture:s.diffuseTexture,
        metallicFactor:0,roughnessFactor:m.normalTexture?.index !== undefined ? .94 : .81};
      delete m.extensions[ext];if(!Object.keys(m.extensions).length)delete m.extensions;
    }
    for(const k of ['extensionsUsed','extensionsRequired'])if(doc[k]){
      doc[k]=doc[k].filter(e=>e!==ext);if(!doc[k].length)delete doc[k];
    }
    const json=new TextEncoder().encode(JSON.stringify(doc)), padded=(json.length+3)&~3;
    const next=new ArrayBuffer(20+padded+source.byteLength-20-n), dst=new DataView(next), bytes=new Uint8Array(next);
    dst.setUint32(0,0x46546c67,true);dst.setUint32(4,2,true);dst.setUint32(8,next.byteLength,true);
    dst.setUint32(12,padded,true);dst.setUint32(16,0x4e4f534a,true);
    bytes.fill(0x20,20,20+padded);bytes.set(json,20);
    bytes.set(new Uint8Array(source,20+n),20+padded);
    return next;
  }
  async function mount(T,{renderer,asset=x=>x,plants,mobile=false}){
    const group=new T.Group();group.name='ABZU_ShoreReedBeds';
    const stats={planned:plants.length,visible:0,cattails:0,triangles:0,calls:0,warning:[]};
    if(!plants.length)return {group,stats,update(){},dispose(){}};
    const loader=await root.SinIrkallaAssets.gltfLoader(T,renderer);
    const source=[
      loader.loadAsync(asset(FILES.reeds)),
      fetch(asset(FILES.cattails)).then(r=>{if(!r.ok)throw Error('cattail '+r.status);return r.arrayBuffer();})
        .then(b=>loader.parseAsync(pbrCattail(b),''))
    ];
    const owned=await Promise.allSettled(source);
    for(const [i,r] of owned.entries())if(r.status==='rejected')stats.warning.push(String(r.reason?.message??r.reason)+' ('+Object.values(FILES)[i]+')');
    const mats=new Set(), gltfGeo=new Set(), tex=new Set(), posed=new Set(), batches=new Map();
    const position=new T.Vector3(), scale=new T.Vector3(), q=new T.Quaternion(), matrix=new T.Matrix4(), colour=new T.Color(), up=new T.Vector3(0,1,0);
    const time={value:0}, triangulate=g=>(g.index?.count||g.attributes.position.count)/3;
    for(const r of owned)if(r.value)r.value.scene.traverse(o=>{
      if(o.geometry)gltfGeo.add(o.geometry);
      for(const m of [].concat(o.material||[])){mats.add(m);for(const x of Object.values(m))if(x?.isTexture)tex.add(x);}
    });
    function add(name,parts,limit,transform=null){
      if(!parts.length)return;
      const list=parts.map(p=>{
        const geom=transform?p.geometry.clone().applyMatrix4(transform.clone().multiply(p.matrixWorld)):p.geometry;
        if(transform)posed.add(geom);
        const m=p.material;
        m.onBeforeCompile=shader=>{
          shader.uniforms.abzuReedWind=time;
          shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float abzuReedWind;')
            .replace('#include <begin_vertex>',`#include <begin_vertex>
#ifdef USE_INSTANCING
  float bend = pow(clamp(position.y, 0., 1.), 1.8);
  vec2 base = instanceMatrix[3].xz;
  float w = sin(abzuReedWind*1.55 + dot(base,vec2(.22,.13)));
  transformed.xz += vec2(.043,.024)*bend*w;
#endif`);
        };
        m.customProgramCacheKey=()=> 'abzu-reedbed-v1';
        if(m.alphaTest>0)m.alphaTest=Math.min(m.alphaTest,.34);
        const i=new T.InstancedMesh(geom,m,limit);
        i.name='ABZU_ShoreBed_'+name;i.count=0;i.frustumCulled=false;i.userData.noReflect=true;
        i.instanceMatrix.setUsage(T.DynamicDrawUsage);group.add(i);
        return i;
      });
      batches.set(name,{list,n:0,limit,tris:list.reduce((n,m)=>n+triangulate(m.geometry),0)});
    }
    const meshes=x=>{const list=[];x?.traverse(o=>{if(o.isMesh)list.push(o);});return list;};
    const reed=owned[0].value?.scene;
    if(reed)for(const n of REED)for(let l=0;l<=1;l++)add(n+'_'+l,meshes(reed.getObjectByName(n+'_'+l)),l===0?170:330);
    const cattail=owned[1].value?.scene;
    if(cattail){
      cattail.updateMatrixWorld(true);
      const box=new T.Box3().setFromObject(cattail),center=box.getCenter(new T.Vector3());
      const fit=new T.Matrix4().makeTranslation(-center.x,-box.min.y,-center.z);
      add('Cattail',meshes(cattail),mobile?75:110,fit);
    }
    let lastX=Infinity,lastZ=Infinity,first=true;
    function update(x,z,dt=0){
      time.value=(time.value+clamp(Number(dt)||0,0,.2))%1200;
      if(!first&&Math.hypot(lastX-x,lastZ-z)<5)return;
      first=false;lastX=x;lastZ=z;
      for(const b of batches.values())b.n=0;
      const limit=mobile?121000:183000, radius=mobile?188:255;
      let visible=0,cattails=0,triangles=0,calls=0;
      const near=plants.map(p=>({p,d:(x-p.x)**2+(z-p.z)**2})).filter(v=>v.d<radius*radius).sort((a,b)=>a.d-b.d);
      for(const {p,d} of near){
        const high=d<(mobile?43:58)**2?0:1;
        const key=p.kind==='Cattail'?'Cattail':p.kind+'_'+high;
        let b=batches.get(key);
        if(p.kind==='Cattail'&&(d>(mobile?77:105)**2||!b||b.n>=b.limit||triangles+b.tris>limit*.80))
          b=batches.get('ReedB_'+high);
        if(!b||b.n>=b.limit||triangles+b.tris>limit)continue;
        matrix.compose(position.set(p.x,p.y,p.z),q.setFromAxisAngle(up,p.yaw),scale.set(p.scale*.93,p.scale,p.scale*.93));
        colour.setRGB(p.tint*.99,p.tint,p.tint*.91);
        for(const m of b.list){m.setMatrixAt(b.n,matrix);m.setColorAt(b.n,colour);}
        b.n++;visible++;triangles+=b.tris;
        if(b===batches.get('Cattail'))cattails++;
      }
      for(const b of batches.values())for(const m of b.list){
        m.count=b.n;m.visible=b.n>0;if(!b.n)continue;
        m.instanceMatrix.needsUpdate=true;m.instanceColor.needsUpdate=true;calls++;
      }
      Object.assign(stats,{visible,cattails,triangles,calls});
    }
    return {group,stats,update,dispose(){
      for(const b of batches.values())for(const m of b.list){m.removeFromParent();m.dispose();}
      posed.forEach(g=>g.dispose());gltfGeo.forEach(g=>g.dispose());mats.forEach(m=>m.dispose());tex.forEach(t=>t.dispose());
      group.removeFromParent();
    }};
  }
  const api={FILES,keepout,plan,pbrCattail,mount};
  root.SinAbzuShoreReeds=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
