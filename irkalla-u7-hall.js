/* Authored Ganzir hall kit. Meshes and maps derive from the three palace uploads. */
(function (root) {
  'use strict';
  const PATH = 'assets/irkalla/u7/';
  const url = name => root.__sinAsset ? root.__sinAsset(PATH+name) : PATH+name;
  const NAMES = ['Throne','Column','LamassuLeft','LamassuRight','Brazier','Banner','Balustrade','Lintel'];
  const RAILS = [[13.8,5.55],[20.7,5.8],[28.6,5.8],[34.5,5.5]];
  const RAIL_X = 4.55, RAIL_DEPTH = .74, RAIL_HEIGHT = 1.44;

  async function load(T, renderer) {
    const [ktx, decoder] = await Promise.all([root.SinIrkallaAtmosphere.ktx2(T,renderer),root.SinIrkallaAssets.decoder()]);
    const loader = new T.GLTFLoader().setMeshoptDecoder(decoder).setKTX2Loader(ktx);
    const jobs = [loader.loadAsync(url('throne-architecture.glb')),
      fetch(url('throne-atlas.json')).then(response=>{
        if(!response.ok) throw Error('Ganzir hall atlas '+response.status);
        return response.json();
      }), ...['floor','stone','brick','reliefs','door'].map(name=>ktx.loadAsync(url('throne-'+name+'.ktx2')))];
    const results = await Promise.allSettled(jobs);
    const [asset, atlas, floor, stone, brick, reliefs, door] = results.map(result=>result.value);
    const geometries = new Set(), materials = new Set(), textures = new Set([floor,stone,brick,reliefs,door].filter(Boolean));
    asset?.scene.traverse(object=>{
      if (!object.isMesh) return;
      geometries.add(object.geometry); materials.add(object.material);
      for (const value of Object.values(object.material)) if (value?.isTexture) textures.add(value);
    });
    function dispose() {
      geometries.forEach(geometry=>geometry.dispose());
      materials.forEach(material=>material.dispose());
      textures.forEach(texture=>texture.dispose());
    }
    const failure=results.find(result=>result.status==='rejected');
    if (failure) { dispose(); throw failure.reason; }
    for (const texture of [floor,stone,brick]) {
      texture.wrapS=texture.wrapT=T.RepeatWrapping;
      texture.anisotropy=4;
    }
    const models=Object.fromEntries(NAMES.map(name=>[name,asset.scene.getObjectByName(name)]));
    if(NAMES.some(name=>!models[name]?.isMesh)) {dispose();throw Error('Incomplete Ganzir hall architecture pack');}
    return {models,atlas,floor,stone,brick,reliefs,door,dispose};
  }

  function mount(T, hall, leaves, kit, layout) {
    const {VEST,HALL,HALL_W,HALL_H,PARTITION,DAIS_D,DAIS_W,DAIS_H,DAIS_FRONT,STAIR_FRONT,STAIR_W,STEPS,TREAD,RISE,THRONE_Z,THRONE_KIT_Z,THRONE_DEPTH}=layout;
    const rootGroup=new T.Group();
    rootGroup.name='U7_AuthoredThroneHall';
    hall.add(rootGroup);
    const ownedGeometries=[], instances=[], surfaces=[];
    const materials={
      floor: new T.MeshStandardMaterial({map:kit.floor,color:0xcfb7a7,roughness:.77,metalness:.024}),
      stone: new T.MeshStandardMaterial({map:kit.stone,color:0xcdad91,roughness:.79,metalness:.05}),
      brick: new T.MeshStandardMaterial({map:kit.brick,color:0xc5ad9b,roughness:.82,metalness:.05}),
      relief: new T.MeshStandardMaterial({map:kit.reliefs,color:0xf2cfa5,roughness:.76,metalness:.06,
        emissive:0x160f0e,emissiveIntensity:.25}),
      ceiling: new T.MeshStandardMaterial({map:kit.reliefs,color:0xba997e,roughness:.89,metalness:.035,
        emissive:0x251912,emissiveIntensity:.24}),
      door: new T.MeshStandardMaterial({map:kit.door,color:0xfbe0b7,roughness:.81,metalness:.08,
        emissive:0x251811,emissiveIntensity:.34})
    };
    const quad = new T.PlaneGeometry();
    const placement = new T.Object3D(), work = new T.Vector3();
    const drafts=new Map();
    function panel(parent, material, x,y,z, width,height, options={}) {
      const {yaw=0, floor=false, ceiling=false, tile, repeat=[1,1], trim, turn=false}=options;
      let byMaterial=drafts.get(parent);
      if(!byMaterial) drafts.set(parent,byMaterial=new Map());
      let draft=byMaterial.get(material);
      if(!draft) byMaterial.set(material,draft={points:[],uvs:[],indices:[]});
      const [l,b,r,t]=tile?kit.atlas[tile]:[0,0,repeat[0],repeat[1]];
      const [u0,u1]=trim||[0,1], ul=T.MathUtils.lerp(l,r,u0), ur=T.MathUtils.lerp(l,r,u1);
      const first=draft.points.length/3;
      placement.position.set(x,y,z);
      placement.rotation.set(floor?-Math.PI/2:ceiling?Math.PI/2:0,yaw,0);
      placement.scale.set(width,height,1); placement.updateMatrix();
      for(let i=0;i<4;i++){
        work.fromBufferAttribute(quad.attributes.position,i).applyMatrix4(placement.matrix);
        draft.points.push(work.x,work.y,work.z);
      }
      if(turn) draft.uvs.push(ul,b,ul,t,ur,b,ur,t);
      else draft.uvs.push(ul,t,ur,t,ul,b,ur,b);
      draft.indices.push(first,first+2,first+1,first+2,first+3,first+1);
    }

    for(const material of new Set(Object.values(kit.models).map(o=>o.material))){
      material.color.multiplyScalar(.73);
      material.metalness*=.82;
    }

    function props(name, poses) {
      const {geometry,material}=kit.models[name];
      geometry.computeBoundingBox();
      const bounds=geometry.boundingBox, dim=bounds.getSize(new T.Vector3());
      const pivot=bounds.getCenter(new T.Vector3()); pivot.y=bounds.min.y;
      const mesh=new T.InstancedMesh(geometry,material,poses.length);
      mesh.name='U7_Authored'+name;
      const origin=new T.Vector3();
      for(let i=0;i<poses.length;i++){
        const [x,y,z,w,h,d,yaw=0]=poses[i];
        placement.scale.set(w/dim.x,h/dim.y,d/dim.z);
        placement.rotation.set(0,yaw,0);
        origin.copy(pivot).multiply(placement.scale).applyQuaternion(placement.quaternion);
        placement.position.set(x,y,z).sub(origin);
        placement.updateMatrix();
        mesh.setMatrixAt(i,placement.matrix);
      }
      mesh.computeBoundingBox(); mesh.computeBoundingSphere();
      rootGroup.add(mesh);instances.push(mesh);
    }

    panel(rootGroup,materials.floor,0,.014,VEST+HALL/2,HALL_W,HALL,{floor:true,repeat:[7.8,11.7]});
    panel(rootGroup,materials.stone,0,HALL_H-.028,VEST+HALL/2,HALL_W,HALL,{ceiling:true,repeat:[8,13]});
    const coffers=['cofferWing','cofferRosette','cofferStar'];
    for(let row=0;row<9;row++){
      const z=VEST+2.8+row*5.25;
      for(let col=-2;col<=2;col++){
        const accent=coffers[(row+Math.abs(col))%coffers.length];
        panel(rootGroup,materials.ceiling,col*5.35,HALL_H-.045,z,4.40,4.50,{ceiling:true,tile:accent});
      }
      for(const side of [-1,1]){
        const beam=side*13.30, lower=20.54;
        panel(rootGroup,materials.brick,beam,lower,z,2.28,5.26,{ceiling:true,repeat:[.72,1.63]});
        panel(rootGroup,materials.ceiling,beam,lower-.014,z,1.48,5.23,{ceiling:true,tile:'soffit',turn:true});
        panel(rootGroup,materials.ceiling,beam-side*1.14,lower+.72,z,5.25,1.44,
          {yaw:-side*Math.PI/2,tile:'glyphs'});
      }
    }
    panel(rootGroup,materials.floor,0,DAIS_H+.018,DAIS_FRONT+DAIS_D/2,DAIS_W,DAIS_D,{floor:true,repeat:[4,3.5]});
    panel(rootGroup,materials.relief,0,.023,VEST+5.6,3.2,3.2,{floor:true,tile:'star'});
    for(const v of [21.1,27.7,34.3]) panel(rootGroup,materials.relief,0,.023,v,.88,.88,{floor:true,tile:'star'});
    for(let i=0;i<STEPS;i++){
      const v=STAIR_FRONT+TREAD*i, y=RISE*(i+1);
      panel(rootGroup,materials.floor,0,y+.013,v+TREAD/2,STAIR_W,TREAD,{floor:true,repeat:[2.3,.10]});
      panel(rootGroup,materials.stone,0,y-RISE/2,v-.011,STAIR_W,RISE,{yaw:Math.PI,repeat:[2.7,.16]});
    }

    const col=[], lamps=[], flags=[], rails=[];
    for(const sign of [-1,1]){
      const sideYaw=-sign*Math.PI/2;
      const x=sign*15.99, rail=sign*RAIL_X;
      panel(rootGroup,materials.brick,x,11,VEST+HALL/2,HALL,HALL_H,{yaw:sideYaw,repeat:[13,6.4]});
      panel(rootGroup,materials.stone,x-sign*.018,1.3,VEST+HALL/2,HALL,2.6,{yaw:sideYaw,repeat:[12,1.0]});
      for(const z of [12.25,18.35,24.45,30.55,36.65,42.75,48.85]){
        panel(rootGroup,materials.relief,x-sign*.031,3.7,z,6.1,1.85,{yaw:sideYaw,tile:'lions'});
        panel(rootGroup,materials.relief,x-sign*.032,16.02,z,6.1,1.64,{yaw:sideYaw,tile:'glyphs'});
        panel(rootGroup,materials.relief,x-sign*.034,19.03,z,6.1,.66,{yaw:sideYaw,tile:'border'});
        panel(rootGroup,materials.relief,x-sign*.036,5.01,z,6.1,.37,{yaw:sideYaw,tile:'edge'});
      }
      for (const z of [16.35,28.40,40.45,50.50])
        panel(rootGroup,materials.relief,x-sign*.04,8.33,z,7.28,5.82,{yaw:sideYaw,tile:'lamassu'});
      for(let v=VEST+.4;v<STAIR_FRONT-.5;v+=3.2){
        const depth=Math.min(3.2,STAIR_FRONT-v);
        panel(rootGroup,materials.relief,sign*3.52,.025,v+depth/2,.59,depth,
          {floor:true,tile:'border',turn:true});
      }
      const facadeX=sign*10.56;
      panel(rootGroup,materials.brick,facadeX,11,PARTITION-.65,10.84,21.98,{yaw:Math.PI,repeat:[3,6]});
      panel(rootGroup,materials.relief,facadeX,13.42,PARTITION-.68,10.49,3.55,{yaw:Math.PI,tile:'lions'});
      panel(rootGroup,materials.relief,sign*5.34,DAIS_H+6.1,PARTITION-.61,.56,12.18,
        {yaw:Math.PI,tile:'inscription',trim:[.10,.27]});
      panel(rootGroup,materials.relief,sign*5.77,1.18,DAIS_FRONT-.023,4.23,2.14,{yaw:Math.PI,tile:'lions'});

      for(let i=0;i<6;i++) col.push([sign*12.35,0,12.2+i*5.12,3.46,19.85,3.46,-sign*.11]);
      for(const v of [14.2,25.6,37.0,45.3]) {
        const onDais=v>DAIS_FRONT;
        lamps.push([sign*(onDais?5.49:5.57),onDais?DAIS_H:0,v,1.57,onDais?2.13:2.33,1.57]);
      }
      for(const v of [15.1,26.2,36.3,43.8])
        flags.push([sign*9.3,6.6,v,2.53,7.8,.77,sign*.055]);
      for(const [z,length] of RAILS) rails.push([rail,0,z,length,RAIL_HEIGHT,RAIL_DEPTH,sign*Math.PI/2]);
    }
    panel(rootGroup,materials.relief,0,DAIS_H+12.26,PARTITION-.46,10.64,.65,{yaw:Math.PI,tile:'rosettes'});
    panel(rootGroup,materials.brick,0,18.2,PARTITION-.431,10.17,7.58,{yaw:Math.PI,repeat:[3.15,2.55]});
    panel(rootGroup,materials.relief,0,17.90,PARTITION-.458,9.95,3.54,{yaw:Math.PI,tile:'wings'});

    for(let i=0;i<leaves.length;i++){
      panel(leaves[i],materials.door,0,6,-.357,5.005,11.994,
        {yaw:Math.PI,trim:i===0?[.5,1]:[0,.5]});
    }

    quad.dispose();
    for(const [parent,list] of drafts) for(const [mat,{points,uvs,indices}] of list){
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.Float32BufferAttribute(points,3));
      geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
      geometry.setIndex(indices);geometry.computeVertexNormals();
      const surface=new T.Mesh(geometry,mat);surface.name='U7_HallSurface';
      parent.add(surface);surfaces.push(surface);ownedGeometries.push(geometry);
    }
    props('Throne',[[0,DAIS_H,THRONE_KIT_Z,4.49,3.75,THRONE_DEPTH]]);
    props('LamassuLeft',[[-5.65,DAIS_H,THRONE_Z-.75,2.46,5.34,2.5,.16]]);
    props('LamassuRight',[[5.65,DAIS_H,THRONE_Z-.75,2.46,5.34,2.5,-.12]]);
    props('Column',col);
    props('Brazier',lamps);
    props('Banner',flags);
    props('Balustrade',rails);
    props('Lintel',[[0,18.41,13,24.4,2.34,2.0],[0,18.41,25,24.4,2.34,2.0],
      [0,18.41,37,24.4,2.34,2.0],[0,18.41,46,24.4,2.34,2.0]]);

    const vapourTime={value:0};
    const vapourGeometry=new T.PlaneGeometry();
    const vapourMaterial=new T.ShaderMaterial({
      uniforms:{time:vapourTime},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      vertexShader:`
        varying vec2 curlUv;
        varying float phase;
        void main(){
          curlUv=uv;
          vec4 center=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
          phase=instanceMatrix[3].z*.69+instanceMatrix[3].x;
          center.xy+=position.xy*vec2(1.44,2.28);
          gl_Position=projectionMatrix*center;
        }`,
      fragmentShader:`
        uniform float time;
        varying vec2 curlUv;
        varying float phase;
        void main(){
          float h=curlUv.y, t=time+phase, f=h/.59;
          float wave=sin(h*13.1-t*4.)+.48*sin(h*22.2+t*2.93);
          float d=abs(curlUv.x-.5-wave*h*.145);
          float flameWidth=mix(.28,.038,clamp(f,0.,1.));
          float flicker=.64+.36*sin(h*16.8+t*5.7)*sin(h*12.4-t*3.2);
          float core=(1.-smoothstep(.021,flameWidth,d))*smoothstep(.01,.13,h)*
            (1.-smoothstep(.37,.66,h))*flicker;
          float smoke=(1.-smoothstep(.02,.25,d))*smoothstep(.24,.45,h)*
            (1.-smoothstep(.59,.99,h))*(.30+.70*flicker);
          vec3 amber=vec3(1.,.61,.32), rose=vec3(.82,.29,.63), lilac=vec3(.53,.22,.63);
          vec3 tone=mix(amber,rose,smoothstep(.09,.41,h));
          tone=mix(tone,lilac,smoothstep(.38,.82,h));
          gl_FragColor=vec4(tone,core*.88+smoke*.20);
          #include <colorspace_fragment>
        }`
    });
    const flames=lamps.concat([-1,1].map(side=>[side*1.57,DAIS_H,THRONE_KIT_Z-.53,1,2.01,1]));
    const vapour=new T.InstancedMesh(vapourGeometry,vapourMaterial,flames.length);
    vapour.name='U7_BrazierVapour';vapour.frustumCulled=false;
    flames.forEach(([x,y,z,,height],i)=>{
      placement.position.set(x,y+height+.78,z);placement.rotation.set(0,0,0);
      placement.scale.set(1,1,1);placement.updateMatrix();vapour.setMatrixAt(i,placement.matrix);
    });
    rootGroup.add(vapour);

    const propMaterials=new Set(instances.map(mesh=>mesh.material));
    const ownedMaterials=Object.values(materials);
    return {
      clip(planes) {
        for(const mat of [...ownedMaterials,...propMaterials]) mat.clippingPlanes=planes;
        vapour.visible=!planes;
      },
      tick(dt) {vapourTime.value+=dt;},
      dispose() {
        surfaces.forEach(mesh=>mesh.removeFromParent());
        ownedGeometries.forEach(geometry=>geometry.dispose());
        ownedMaterials.forEach(material=>material.dispose());
        instances.forEach(instance=>instance.dispose());
        vapour.dispose();vapourGeometry.dispose();vapourMaterial.dispose();
        rootGroup.removeFromParent();kit.dispose();
      }
    };
  }

  function dust(T, parent, floor, partition) {
    const positions=new Float32Array(72*3), seeds=new Float32Array(72);
    for(let i=0;i<seeds.length;i++){
      const u=Math.sin(29.4*i+.8), v=Math.sin(71.1*i+.2);
      positions.set([u*4.85,floor+.04+v*v*8.3,partition-.29],i*3);
      seeds[i]=(i*.6180339887)%1;
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(positions,3));
    geometry.setAttribute('seed',new T.BufferAttribute(seeds,1));
    const time={value:0};
    const material=new T.ShaderMaterial({
      uniforms:{time},transparent:true,depthWrite:false,
      vertexShader:`
        uniform float time;
        attribute float seed;
        varying float alpha;
        void main(){
          float life=clamp((time-seed*.92)/(2.5+seed),0.,1.);
          vec3 p=position;
          p.x+=sign(p.x)*life*(.4+seed*1.4);
          p.y=max(2.45,p.y-life*3.5)+sin(seed*49.)*life*.47;
          p.z-=life*(.5+1.7*seed);
          vec4 eye=modelViewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*eye;
          gl_PointSize=clamp((71.+life*63.)/max(1.,-eye.z),2.,19.);
          alpha=smoothstep(.0,.16,life)*(1.-smoothstep(.55,1.,life))*.30;
        }`,
      fragmentShader:`
        varying float alpha;
        void main(){
          float r=length(gl_PointCoord*2.-1.);
          gl_FragColor=vec4(.67,.53,.45,alpha*(1.-smoothstep(.10,1.,r)));
          #include <colorspace_fragment>
        }`
    });
    const cloud=new T.Points(geometry,material);
    cloud.name='U7_OpeningDust';cloud.frustumCulled=false;parent.add(cloud);
    return {
      update(t){time.value=t;},
      dispose(){cloud.removeFromParent();geometry.dispose();material.dispose();}
    };
  }

  // Unlock on an input in Ganzir or on the checkpoint resume button.
  let audio = null, noiseBuffer = null;
  function primeSound() {
    const Context=root.AudioContext||root.webkitAudioContext;
    if(!Context) return;
    try {
      audio ||= new Context();
      if(audio.state==='suspended') audio.resume().catch(()=>{});
    } catch (_) {}
  }
  function armSound() {
    if (!root.addEventListener||audio?.state==='running') return ()=>{};
    const activate=()=>{primeSound();remove();};
    const remove=()=>{
      root.removeEventListener('pointerdown',activate,true);
      root.removeEventListener('keydown',activate,true);
    };
    root.addEventListener('pointerdown',activate,true);
    root.addEventListener('keydown',activate,true);
    return remove;
  }

  function stoneSound() {
    primeSound();
    if(!audio) return null;
    if(!noiseBuffer) {
      noiseBuffer=audio.createBuffer(1,audio.sampleRate,audio.sampleRate);
      const samples=noiseBuffer.getChannelData(0);
      for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;
    }
    const air=audio.createBufferSource(), roll=audio.createOscillator(), filter=audio.createBiquadFilter();
    const grit=audio.createGain(), low=audio.createGain();
    const now=audio.currentTime+.015;
    air.buffer=noiseBuffer;air.loop=true; filter.type='lowpass';
    filter.frequency.setValueAtTime(370,now);filter.frequency.exponentialRampToValueAtTime(132,now+2.95);
    grit.gain.setValueAtTime(.001,now);grit.gain.linearRampToValueAtTime(.43,now+.20);
    grit.gain.exponentialRampToValueAtTime(.20,now+2.4);grit.gain.exponentialRampToValueAtTime(.001,now+3.46);
    roll.type='sine';roll.frequency.setValueAtTime(83,now);roll.frequency.exponentialRampToValueAtTime(37,now+.87);
    low.gain.setValueAtTime(.001,now);low.gain.linearRampToValueAtTime(.30,now+.14);
    low.gain.exponentialRampToValueAtTime(.001,now+2.95);
    air.connect(filter).connect(grit).connect(audio.destination); roll.connect(low).connect(audio.destination);
    air.start(now);roll.start(now);air.stop(now+3.47);roll.stop(now+3.0);
    return ()=>{try{air.stop();roll.stop();}catch(_){}};
  }

  root.SinGanzirHall=Object.freeze({load,mount,dust,primeSound,armSound,stoneSound,audio:()=>{primeSound();return audio;},RAILS,RAIL_X,RAIL_DEPTH,RAIL_HEIGHT});
  if(typeof module==='object'&&module.exports) module.exports=root.SinGanzirHall;
})(typeof window!=='undefined'?window:globalThis);
