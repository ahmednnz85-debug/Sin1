/* Ganzir's transit chamber. Coordinates are local to the existing raised room. */
(function(root){
  'use strict';
  const PATH = 'assets/irkalla/u7/';
  const url = key => root.__sinAsset ? root.__sinAsset(PATH+key) : PATH+key;
  const STEPS = [
    { front:6.90, back:12.90, width:10.8, top:.14 },
    { front:7.38, back:12.90, width:10.4, top:.27 },
    { front:7.90, back:12.90, width:10, top:.40 }
  ];
  // The room faces +Z. The player's right when entering is local -X.
  const PIECES = [
    ['Column',[[-6.60,2.15,1.44,12.9,1.44],[6.60,2.15,1.44,12.9,1.44],
      [-5.50,11.7,1.52,12.9,1.52],[5.50,11.7,1.52,12.9,1.52]]],
    ['Obelisk',[[-6.27,5.92,1.39,4.65,1.39],[6.27,5.92,1.39,4.65,1.39],
      [-5.79,8.83,1.11,3.55,1.11],[5.79,8.83,1.11,3.55,1.11]]],
    ['Brazier',[[-3.97,7.48,1.05,1.37,1.05],[3.97,7.48,1.05,1.37,1.05]]],
    ['Console',[[-3.82,4.95,1.78,1.27,1.07,.28]]]
  ];
  const MACHINE = { z:10.58, width:8.74, y:.40, yaw:Math.PI/2, front:9.66, depth:2.95 };
  // U8: the energy surface sits on the authored disc (measured z 10.02-10.08,
  // centre y 3.75, radius ~2.1). Treads climb the plinth to its lower lip.
  const GATE = { plane:10.0, centreY:3.75, radius:2.12, lane:1.0 };
  const GATE_TREADS = [
    { front:8.42, back:8.78, width:2.6, top:.66 },
    { front:8.78, back:9.36, width:2.2, top:.93 },
    { front:9.36, back:9.80, width:1.6, top:1.25 },
    { front:9.80, back:10.95, width:1.3, top:1.58, hidden:true }
  ];
  function localSupport(x,z) {
    for(let i=GATE_TREADS.length-1;i>=0;i--){
      const p=GATE_TREADS[i];
      if (z>=p.front&&z<p.back&&Math.abs(x)<=p.width/2) return p.top;
    }
    for(let i=STEPS.length-1;i>=0;i--){
      const p=STEPS[i];
      if (z>=p.front&&z<=p.back&&Math.abs(x)<=p.width/2) return p.top;
    }
    return 0;
  }
  function hitVolumes(shape, room, offset) {
    const boxes=[];
    for (const [name,placements] of PIECES) for(const [x,z,w,h,d,yaw=0] of placements){
      const y=room+localSupport(x,z);
      const b=shape(x,offset+z,w*.47,d*.47,y,y+h+(name==='Obelisk'?.7:0),yaw);
      b.tag='transit '+name.toLowerCase();boxes.push(b);
    }
    // The engraved disc stays inert. This slab keeps Sîn and the lens ahead
    // of its volume while leaving circulation down either side of the dais.
    // U8: the sealed slab stands until the machine is activated. Then two
    // jambs keep the ring's sides solid and leave the lane through the lower
    // lip; the stopper behind the surface is reached only during the crossing.
    const seal=shape(0,offset+MACHINE.z,MACHINE.width*.49,MACHINE.depth/2,room+MACHINE.y,room+8.4);
    seal.tag='transit gate seal';seal.gate='sealed';boxes.push(seal);
    const half=MACHINE.width*.49, jamb=(half-GATE.lane)/2;
    for(const sign of [-1,1]){
      const b=shape(sign*(GATE.lane+jamb),offset+MACHINE.z,jamb,MACHINE.depth/2,room+MACHINE.y,room+8.4);
      b.tag='transit gate jamb';b.gate='open';boxes.push(b);
    }
    const back=shape(0,offset+GATE.plane+1.05,GATE.lane,.42,room+MACHINE.y,room+8.4);
    back.tag='transit gate stopper';back.gate='open';boxes.push(back);
    return boxes;
  }

  async function load(T,renderer) {
    const [ktx,decoder]=await Promise.all([root.SinIrkallaAtmosphere.ktx2(T,renderer),root.SinIrkallaAssets.decoder()]);
    const loader=new T.GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(decoder);
    const textures={
      stone:'transit-stone.ktx2','stone-n':'transit-stone-n.ktx2',
      brick:'transit-brick.ktx2','brick-n':'transit-brick-n.ktx2',
      reliefs:'transit-reliefs.ktx2','reliefs-n':'transit-reliefs-n.ktx2'
    };
    const jobs=[loader.loadAsync(url('transit-machine.glb')),loader.loadAsync(url('transit-furniture.glb')),
      fetch(url('transit-atlas.json')).then(r=>{if(!r.ok)throw Error('Ganzir transit atlas '+r.status);return r.json();}),
      ...Object.values(textures).map(file=>ktx.loadAsync(url(file)))];
    const done=await Promise.allSettled(jobs);
    const values=done.map(r=>r.value);
    const dispose=()=>{
      const geometries=new Set(), materials=new Set(), textures=new Set(values.slice(3).filter(Boolean));
      for(const asset of values.slice(0,2))asset?.scene.traverse(o=>{
        if(o.geometry)geometries.add(o.geometry);
        const list=Array.isArray(o.material)?o.material:[o.material];
        for(const m of list)if(m){
          materials.add(m);
          for(const t of Object.values(m))if(t?.isTexture)textures.add(t);
        }
      });
      geometries.forEach(g=>g.dispose());
      materials.forEach(m=>m.dispose());
      textures.forEach(t=>t.dispose());
    };
    const failure=done.find(x=>x.status==='rejected');
    if(failure){dispose();throw failure.reason;}
    return { machine:values[0].scene,furniture:values[1].scene, atlas:values[2],
      maps:Object.fromEntries(Object.keys(textures).map((label,i)=>[label,values[i+3]])),dispose };
  }

  // Three local shader effects share a clock. The ring is a layered electric
  // filament over the authored disk. The smoke and flames are bounded quads.
  const effectVertex = `
    varying vec2 vUv;
    void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
  `;
  const effectFragment = `
    uniform float time, style, phase, gain;
    varying vec2 vUv;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.54);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 s=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),s.x),mix(hash(i+vec2(0,1)),hash(i+1.),s.x),s.y);}
    void main(){
      vec2 p=vUv*2.-1.;
      float opacity=0., white=0.;
      if(style<.5){
        float r=length(p), a=atan(p.y,p.x);
        float t=a+time*.42;
        float ripple=sin(t*9.+sin(a*6.-time)*1.4)*.040+sin(a*22.-time*2.5)*.015;
        float branch=sin(a*15.+time*1.7)*.075;
        float d0=abs(r-.83-ripple), d1=abs(r-.80+ripple+branch);
        float arc0=exp(-d0*54.),arc1=exp(-d1*66.)*(.35+.65*pow(.5+.5*sin(a*8.-time*2.),2.));
        opacity=(exp(-d0*11.)*.18+arc0*.42+arc1*.25)*(1.-smoothstep(.91,1.,r));
        white=max(arc0,arc1)*.60;
      }else if(style<1.5){
        float h=vUv.y,t=time+phase,s=1.-h;
        float warp=(noise(vec2(h*6.-t*1.7,t*.42))-0.5)*h*.75;
        float center=abs(p.x+warp);
        float core=1.-smoothstep(.03,.09+s*.32,center);
        float plume=noise(vec2(p.x*4.7+t*.23,h*8.-t*2.7));
        float tongues=pow(max(0.,plume-.24),1.2)*core;
        opacity=tongues*smoothstep(0.,.09,h)*(1.-smoothstep(.45,.99,h))*2.05;
        white=opacity*s*.83;
      }else if(style<2.5){
        float clouds=noise(vUv*vec2(7.,3.)+vec2(time*.11,-time*.12+phase));
        opacity=pow(clouds,1.45)*(.16+.15*sin(time*.4+phase))*
          smoothstep(0.,.13,vUv.x)*(1.-smoothstep(.87,1.,vUv.x))*sin(vUv.y*3.14159);
      }else{
        float reflection=max(0.,1.-length(p))*(.76+.24*noise(vec2(p.x*8.,p.y*60.+time*.5)));
        opacity=reflection*reflection*.32;
      }
      vec3 violet=mix(vec3(.45,.058,1.),vec3(1.,.71,1.),white);
      gl_FragColor=vec4(violet,opacity*gain);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;

  function mount(T,parent,asset,leaves=[]) {
    const machine=asset.machine.getObjectByName('Transit_Machine');
    if(!machine || PIECES.some(([name])=>!asset.furniture.getObjectByName('Transit_'+name))) {
      throw Error('Ganzir transit pack is missing a selected object');
    }
    const geos=new Set(), mats=new Set(), instances=[], linings=[];
    const room=new T.Group(); room.name='U7_TransitDressing';parent.add(room);
    const {maps,atlas}=asset;
    const mat=(parameters)=>{const m=new T.MeshStandardMaterial(parameters);mats.add(m);return m;};
    for(const [name,t] of Object.entries(maps)){
      t.colorSpace=name.endsWith('-n')?T.NoColorSpace:T.SRGBColorSpace;
      t.anisotropy=4;
      if(!name.startsWith('reliefs')) t.wrapS=t.wrapT=T.RepeatWrapping;
      t.needsUpdate=true;
    }
    const stone=mat({map:maps.stone,normalMap:maps['stone-n'],roughness:.4,metalness:.16,color:0xf5eaff});
    const wall=mat({map:maps.brick,normalMap:maps['brick-n'],roughness:.66,metalness:.09,color:0xf0e9ff});
    const ornaments=mat({map:maps.reliefs,normalMap:maps['reliefs-n'],emissiveMap:maps.reliefs,
      emissive:0x463555,emissiveIntensity:.20,roughness:.58,metalness:.14,polygonOffset:true,polygonOffsetFactor:-1});
    function geometry(g){geos.add(g);return g;}
    function surface(name,x,y,z,w,h,rx,ry,material,repeatX=1,repeatY=1,target=room) {
      const g=geometry(new T.PlaneGeometry(w,h));
      const uv=g.getAttribute('uv');
      for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*repeatX,uv.getY(i)*repeatY);
      const o=new T.Mesh(g,material);o.name=name;
      o.position.set(x,y,z);o.rotation.set(rx,ry,0,'YXZ');target.add(o);
      return o;
    }
    const panels=new Map();
    function panel(key,x,y,z,w,rx=0,ry=0,repeat=1,disc=false) {
      const [u,v,a,b]=atlas.panels[key], height=w*b/a/repeat;
      const id=[key,w,repeat,disc].join('/');
      let batch=panels.get(id);
      if (!batch) {
        const g=geometry(disc?new T.CircleGeometry(w/2,64):new T.PlaneGeometry(w/repeat,height));
        const uv=g.getAttribute('uv');
        for(let i=0;i<uv.count;i++){
          uv.setXY(i,(u+.65+uv.getX(i)*(a-1.3))/atlas.size,
            1-(v+b-.65-uv.getY(i)*(b-1.3))/atlas.size);
        }
        panels.set(id,batch={g,matrices:[]});
      }
      const o=new T.Object3D();o.rotation.set(rx,ry,0,'YXZ');
      for(let i=0;i<repeat;i++){
        const shift=w*((i+.5)/repeat-.5);
        o.position.set(x+Math.cos(ry)*shift,y,z-Math.sin(ry)*shift);
        o.updateMatrix();batch.matrices.push(o.matrix.clone());
      }
    }
    surface('Transit_Polished_Stone',0,.009,7,16,14,-Math.PI/2,0,stone,8,7);
    surface('Transit_Engraved_East_Wall',-7.993,7,7,14,14,0,Math.PI/2,wall,6,6);
    surface('Transit_Engraved_West_Wall',7.993,7,7,14,14,0,-Math.PI/2,wall,6,6);
    surface('Transit_Back_Wall',0,7,13.991,16,14,0,Math.PI,wall,7,6);
    for(const sign of [-1,1]){
      surface('Transit_Entry_Return',sign*6.48,7,.647,3.02,14,0,0,wall,1.5,6);
      panel('palmTrim',sign*6.47,.73,.650,2.96,0,0);
      panel('cuneiform',sign*6.47,7.16,.650,2.96,0,0);
      surface('Transit_Entry_Reveal',sign*5.065,6.0,.38,.74,12,0,-sign*Math.PI/2,wall,.26,5);
    }
    surface('Transit_Entry_Lintel',0,13.13,.425,10.16,1.73,0,0,wall,4,1);
    panel('rosetteTrim',0,12.35,.428,10.10,0,0,3);
    for(const leaf of leaves){
      const lining=new T.Group();lining.name='U7_TransitLeafLining';leaf.add(lining);linings.push(lining);
      surface('Transit_Sliding_Leaf',0,6,.269,5.012,12,0,0,wall,2.18,5.18,lining);
      for(const sign of [-1,1])
        surface('Transit_Leaf_Edge',sign*2.508,6,.011,.516,12,0,sign*Math.PI/2,wall,.23,5.18,lining);
      const edges = [['palmTrim',.67],['cuneiform',6.9],['rosetteTrim',11.59]];
      for(const [key,y] of edges){
        const [u,v,w,h]=atlas.panels[key];
        const piece=surface('Transit_Leaf_'+key,0,y,.272,4.88,4.88*h/w,0,0,ornaments,1,1,lining);
        const uv=piece.geometry.attributes.uv;
        for(let i=0;i<uv.count;i++)uv.setXY(i,(u+.65+uv.getX(i)*(w-1.3))/atlas.size,
          1-(v+h-.65-uv.getY(i)*(h-1.3))/atlas.size);
      }
    }
    surface('Transit_Ceiling',0,13.993,7,16,14,Math.PI/2,0,stone,8,7);
    for(const x of [-1,1]){
      const ry=x===1?-Math.PI/2:Math.PI/2, facing=-x;
      for(const [key,y,w,n] of [['palmTrim',.72,13.8,3],['cuneiform',6.75,13.8,3],
        ['rosetteTrim',7.28,13.8,3],['palmTrim',10.8,13.8,3]])panel(key,x*7.983,y,7,w,0,ry,n);
      panel(x<0?'lamassuEast':'lamassuWest',x*7.97,4.55,9.5,4.68,0,ry);
      panel('votive',x*7.97,4.45,4.7,1.36,0,ry);
      // narrow inlaid strips flank the centre without reducing the walking path
      for(const z of [1.42,4.16,6.90])panel('palmTrim',x*2.95,.021,z,2.735,-Math.PI/2,facing*Math.PI/2);
      for(const z of [3.25,7,10.75])panel('coffer',x*4,13.98,z,2.5,Math.PI/2,0);
      panel('cuneiform',x*5.8,4.5,13.975,3.95,0,Math.PI);
    }
    panel('wingedSun',0,10.3,13.975,7.8,0,Math.PI);
    panel('cuneiform',0,12.0,13.98,15.75,0,Math.PI,3);
    panel('medallion',0,.028,3.95,3.90,-Math.PI/2,0,1,true);
    for(const p of STEPS){
      surface('Transit_Stone_Tread',0,p.top+.006,(p.front+p.back)/2,p.width,p.back-p.front,-Math.PI/2,0,stone,5,3);
      const i=STEPS.indexOf(p), prev=STEPS[i-1]?.top||0;
      surface('Transit_Tread_Riser',0,(p.top+prev)/2,p.front,p.width,p.top-prev,0,Math.PI,wall,5,.22);
      panel('rosetteTrim',0,(p.top+prev)/2,p.front-.008,p.width,0,Math.PI,5);
      for(const s of [-1,1])surface('Transit_Platform_Flank',s*p.width/2,(p.top+prev)/2,(p.front+p.back)/2,
        p.back-p.front,p.top-prev,0,s*Math.PI/2,wall,3,.25);
    }

    for(const p of GATE_TREADS.filter(p=>!p.hidden)){
      const i=GATE_TREADS.indexOf(p), prev=GATE_TREADS[i-1]?.top ?? STEPS[STEPS.length-1].top;
      surface('Transit_Gate_Tread',0,p.top+.004,(p.front+p.back)/2,p.width,p.back-p.front,-Math.PI/2,0,stone,p.width/2,(p.back-p.front)/2);
      surface('Transit_Gate_Riser',0,(p.top+prev)/2,p.front-.002,p.width,p.top-prev,0,Math.PI,wall,p.width/2,.24);
      for(const s of [-1,1])surface('Transit_Gate_Flank',s*p.width/2,(p.top+.40)/2,(p.front+p.back)/2,
        p.back-p.front,p.top-.40,0,s*Math.PI/2,wall,(p.back-p.front)/2,.3);
    }

    function addBatch(geo,material,matrices,name){
      const mesh=new T.InstancedMesh(geo,material,matrices.length);
      mesh.name=name;matrices.forEach((m,i)=>mesh.setMatrixAt(i,m));
      mesh.computeBoundingBox();mesh.computeBoundingSphere();room.add(mesh);instances.push(mesh);
    }
    function placeFurniture(name,placements){
      const source=asset.furniture.getObjectByName('Transit_'+name);
      source.updateMatrixWorld(true);
      const box=new T.Box3().setFromObject(source), size=box.getSize(new T.Vector3()), center=box.getCenter(new T.Vector3());
      const offset=new T.Matrix4().makeTranslation(-center.x,-box.min.y,-center.z);
      const poses=placements.map(([x,z,w,h,d,yaw=0])=>{
        const p=new T.Object3D();
        p.position.set(x,localSupport(x,z)+.017,z);
        p.rotation.y=Math.PI+yaw;p.scale.set(w/size.x,h/size.y,d/size.z);p.updateMatrix();
        return p.matrix.multiply(offset);
      });
      source.traverse(o=>{if(o.isMesh){
        const gem=o.material.name==='Amethyst_Gem_Emissive';
        const sourceMatrix=o.matrixWorld.clone();
        if(gem&&name==='Obelisk'){
          const low=new T.Box3().setFromObject(o).min.y;
          const stretch=new T.Matrix4().makeScale(1,1.85,1);
          stretch.elements[13]=-.85*low;
          sourceMatrix.premultiply(stretch);
          o.material.emissiveIntensity=.82;
          o.material.roughness=.31;
        }
        const matrices=poses.map(p=>p.clone().multiply(sourceMatrix));
        addBatch(o.geometry,o.material,matrices,'U7_Transit_'+name);
      }});
    }

    const portal=new T.Group();portal.name='U7_CosmicGate_Frame';room.add(portal);
    const model=asset.machine;
    const sourceYaw=2*Math.atan2(machine.quaternion.y,machine.quaternion.w);
    model.rotation.y=MACHINE.yaw-sourceYaw;
    model.updateMatrixWorld(true);
    const box=new T.Box3().setFromObject(model), size=box.getSize(new T.Vector3()), center=box.getCenter(new T.Vector3());
    const scale=MACHINE.width/size.x;
    model.scale.setScalar(scale);
    model.position.set(-center.x*scale,MACHINE.y-box.min.y*scale,MACHINE.z-center.z*scale);
    portal.add(model);
    for(const [name,placements] of PIECES) placeFurniture(name,placements);
    for(const {g,matrices} of panels.values())addBatch(g,ornaments,matrices,'U7_Transit_Engraving');

    const time={value:0};
    const effectPlane=geometry(new T.PlaneGeometry(1,1));
    function fx(name,style,phase,x,y,z,w,h,ry=0){
      const material=new T.ShaderMaterial({name,vertexShader:effectVertex,fragmentShader:effectFragment,
        uniforms:{time,style:{value:style},phase:{value:phase},gain:{value:1}},side:T.DoubleSide,transparent:true,
        blending:T.AdditiveBlending,depthWrite:false});
      mats.add(material);
      const mesh=new T.Mesh(effectPlane,material);
      mesh.position.set(x,y,z);mesh.scale.set(w,h,1);mesh.rotation.y=ry;room.add(mesh);
      return mesh;
    }
    const filaments=fx('Transit animated portal filaments',0,0,0,3.92,MACHINE.front,6.26,6.26);
    PIECES.find(([name])=>name==='Brazier')[1].forEach(([x,z,,h],i)=>{
      const y=localSupport(x,z)+h+.58;
      fx('Transit brazier flame',1,i*3,x,y,z,1.28,1.32,.04);
      fx('Transit brazier flame',1,i*3+.37,x,y,z,1.28,1.32,Math.PI/2);
    });
    fx('Transit low fog',2,0,0,.40,9.36,14,.73);
    fx('Transit low fog',2,2,0,.37,6.4,14,.66);

    const violetFloor=fx('Transit portal sheen',3,0,0,.034,5.86,6.9,6.1);
    violetFloor.rotation.x=-Math.PI/2;
    const purple=new T.PointLight(0xa85aff,10.6,13,1.42);
    purple.position.set(0,4.25,8.2);room.add(purple);
    const fill=new T.PointLight(0xffd6be,8.2,18,1.48);
    fill.position.set(.9,6.7,3.35);room.add(fill);
    const bounce=new T.PointLight(0x7c8eff,4.8,15,1.5);
    bounce.position.set(-4.4,4,9.7);room.add(bounce);
    // U8 activation hooks: per-gem materials so the altar and the four
    // obelisk crystals pulse separately (four meshes replace one batch).
    const gems={altar:null,obelisks:[]};
    for(const mesh of [...instances]){
      if(mesh.material.name!=='Amethyst_Gem_Emissive')continue;
      mesh.geometry.computeBoundingBox();
      const list=[];
      for(let i=0;i<mesh.count;i++){
        const m=new T.Matrix4();mesh.getMatrixAt(i,m);
        const material=mesh.material.clone();mats.add(material);
        material.emissiveIntensity=.82;
        const single=new T.Mesh(mesh.geometry,material);single.name=mesh.name+'_Gem'+i;
        single.matrixAutoUpdate=false;single.matrix.copy(m);room.add(single);
        const box=mesh.geometry.boundingBox.clone().applyMatrix4(m), c=box.getCenter(new T.Vector3());
        list.push({mesh:single,material,box,tip:new T.Vector3(c.x,box.max.y,c.z),centre:c});
      }
      mesh.removeFromParent();mesh.dispose();instances.splice(instances.indexOf(mesh),1);
      if(mesh.name==='U7_Transit_Console')gems.altar=list[0];
      else gems.obelisks.push(...list);
    }
    const consolePlacement=PIECES.find(([name])=>name==='Console')[1][0];
    let surge=1;
    const anchors={ gems, gate:{...GATE,centre:new T.Vector3(0,GATE.centreY,GATE.plane)},
      medallion:new T.Vector3(0,.028,3.95), consoleYaw:consolePlacement[5]||0,
      consoleDepth:consolePlacement[4], room, ornaments, lights:{purple,fill,bounce},
      filaments:filaments.material.uniforms.gain, sheen:violetFloor.material.uniforms.gain,
      setSurge(v){surge=v;}, geometry, material:m=>{mats.add(m);return m;} };
    return {
      anchors,
      tick(dt) { time.value+=Math.min(dt,.05)*surge; },
      dispose() {
        room.removeFromParent();linings.forEach(lining=>lining.removeFromParent());instances.forEach(m=>m.dispose());
        geos.forEach(g=>g.dispose());mats.forEach(m=>m.dispose());asset.dispose();
      }
    };
  }

  const api={load,mount,localSupport,hitVolumes,GATE,GATE_TREADS,MACHINE};
  root.SinGanzirTransit=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
