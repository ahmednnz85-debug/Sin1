/* U8: the activation of Ganzir's transit machine and Sîn's crossing.
   Room-local coordinates are the transit chamber frame of irkalla-u7-transit.js:
   +Z runs from the secret partition to the gate, local -X is the player's right.
   Scene A (once): the altar right of the gate wakes the four obelisks, their thin
   beams meet above the floor medallion and one beam opens the ring.
   Scene B (once): stepping through the energy surface ripples it, the lens
   watches from the room and the shot cuts to black before the Abzu. */
(function(root){
  'use strict';
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  const sstep=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
  // Seconds after the palm meets the crystal.
  const CUE = Object.freeze({
    crystals:[.55,.85,1.15,1.45], crane:[.6,1.95],
    beams:[2.05,2.3,2.55,2.8], grow:.34, main:3.45, mainGrow:.3,
    fade:[4.9,6.0], lift:6.15, liftFor:.75, back:[6.2,7.6]
  });
  const ARRIVE = CUE.main+CUE.mainGrow;
  const TRIGGER = 2.3, STANCE = 1.02, SAFE = 1.26, SIDE = .14, LEAN = .34;
  const PALM_SKIN = .022, NODE_Y = 2.2, CROSS_SPEED = .6, CROSS_DEPTH = .5;
  const BEYOND_HOLD = 1.4;   // s of full black before the next chapter takes over (the water sound has gone)
  const STEADY = { surge:1.5, ornaments:.32, purple:13.6, filaments:1.35, sheen:1.4, altar:1.3, obelisk:1.25, hum:.05 };

  const billboardVertex = `
    uniform float size; varying vec2 vUv;
    void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(0.,0.,0.,1.); mv.xy+=position.xy*size;
      gl_Position=projectionMatrix*mv; }`;
  const glowFragment = `
    uniform float intensity, time, spikes; varying vec2 vUv;
    void main(){ vec2 p=vUv*2.-1.; float r=length(p);
      float core=exp(-r*r*18.), halo=exp(-r*4.2)*.55;
      float star=spikes*(exp(-abs(p.x)*38.)+exp(-abs(p.y)*38.))*exp(-r*2.6)*(.8+.2*sin(time*9.));
      float a=(core*1.2+halo+star)*(1.-smoothstep(.82,1.,r))*intensity;
      vec3 c=mix(vec3(.55,.16,1.),vec3(1.,.86,1.),clamp(core*1.4,0.,1.));
      gl_FragColor=vec4(c,a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  // A ribbon between two room points, widened across the view direction.
  const beamVertex = `
    uniform vec3 a, b; uniform float width; varying vec2 vUv;
    void main(){ vUv=vec2(position.x,position.y);
      vec3 pa=(modelMatrix*vec4(a,1.)).xyz, pb=(modelMatrix*vec4(b,1.)).xyz;
      vec3 p=mix(pa,pb,position.x), along=pb-pa;
      vec3 side=normalize(cross(along,cameraPosition-p)+vec3(1e-5,0.,0.));
      p+=side*position.y*width;
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
  const beamFragment = `
    uniform float alpha, time, len, core; varying vec2 vUv;
    void main(){ float y=abs(vUv.y);
      float hot=exp(-y*y*core), glow=exp(-y*3.2)*.42;
      float flow=.82+.18*sin(vUv.x*len*9.-time*26.);
      float head=smoothstep(.0,.04,vUv.x)*(1.+.8*smoothstep(.9,1.,vUv.x));
      float o=(hot+glow)*flow*head*alpha;
      vec3 c=mix(vec3(.56,.15,1.),vec3(1.,.9,1.),clamp(hot*1.15,0.,1.));
      gl_FragColor=vec4(c,o);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  const surfaceVertex = `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
  // Transparent moving energy with a tunnel read; the hit ripple spreads from
  // the point where Sîn's body meets the surface.
  const surfaceFragment = `
    uniform float time, amount, hitT; uniform vec2 hit; varying vec2 vUv;
    void main(){ vec2 p=vUv*2.-1.; float r=length(p), a=atan(p.y,p.x);
      float depth=.42/(r+.10)-time*.55;
      float swirl=.5+.5*sin(a*3.+depth*5.2+sin(depth*1.7+time*.6));
      float lanes=pow(.5+.5*sin(depth*9.-a*2.),5.);
      float rim=exp(-abs(r-.93)*24.);
      float d=distance(p,hit);
      float wave=hitT<9.?sin(d*30.-hitT*11.)*exp(-hitT*1.25)*exp(-d*2.4):0.;
      float lift=max(0.,wave)*.8+(hitT<9.?exp(-d*d*14.)*exp(-hitT*.9)*.5:0.);
      vec3 deep=vec3(.035,.006,.085), violet=vec3(.50,.13,1.), white=vec3(.98,.82,1.);
      vec3 c=mix(deep,violet,swirl*.48+lanes*.30+(1.-r)*.08)+white*(lanes*.08+rim*.28+lift*.45);
      float o=amount*(.46+.30*r+lanes*.10+lift*.35)*(1.-smoothstep(.965,1.,r));
      gl_FragColor=vec4(c,clamp(o,0.,.92));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  const wrapFragment = `
    uniform float intensity, time; varying vec2 vUv;
    void main(){ vec2 p=vUv*2.-1.; float d=length(p*vec2(1.,1.));
      float ring=exp(-pow((d-.78)*9.,2.))*(.7+.3*sin(atan(p.y,p.x)*7.+time*14.));
      float o=ring*intensity*(1.-smoothstep(.95,1.,d));
      gl_FragColor=vec4(mix(vec3(.6,.2,1.),vec3(1.,.9,1.),ring*.5),o);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;

  function create(T, anchors, opts={}) {
    const room=anchors.room, gems=anchors.gems, gate=anchors.gate;
    if(!gems.altar || gems.obelisks.length!==4) throw Error('Ganzir transit activation needs the altar and four obelisk crystals');
    const group=new T.Group(); group.name='U8_TransitActivation'; room.add(group);
    const owned=[], time={value:0};
    const keep=x=>{owned.push(x);return x;};
    const add=(T.AdditiveBlending);
    // obelisk order: near right, far right, far left, near left (a readable sweep)
    const rank=g=>g.tip.x<0?(g.tip.z<7?0:1):(g.tip.z>7?2:3);
    const order=[...gems.obelisks].sort((p,q)=>rank(p)-rank(q));
    const node=new T.Vector3(0,NODE_Y,anchors.medallion.z);
    const gateCentre=gate.centre.clone();
    // ---- stance in front of the altar (the crystal sits before the left shoulder)
    const yaw0=anchors.consoleYaw, F=new T.Vector3(Math.sin(yaw0),0,Math.cos(yaw0));
    const Lf=new T.Vector3(Math.cos(yaw0),0,-Math.sin(yaw0)), front=F.clone().negate();
    const gem=gems.altar, gemC=gem.centre;
    const contact=new T.Vector3(gemC.x,gem.box.max.y,gemC.z).addScaledVector(front,.05);
    const stanceAt=d=>new T.Vector3(gemC.x,0,gemC.z).addScaledVector(front,d).addScaledVector(Lf,-SIDE);
    const stance=stanceAt(STANCE), safe=stanceAt(SAFE);
    // ---- effects
    const quad=keep(new T.PlaneGeometry(2,2));
    function glow(at,size,spikes=0){
      const m=keep(new T.ShaderMaterial({vertexShader:billboardVertex,fragmentShader:glowFragment,transparent:true,
        depthWrite:false,blending:add,uniforms:{size:{value:size},intensity:{value:0},time,spikes:{value:spikes}}}));
      const o=new T.Mesh(quad,m);o.position.copy(at);o.frustumCulled=false;o.visible=false;o.renderOrder=3;group.add(o);
      return o;
    }
    const ribbon=keep(new T.PlaneGeometry(1,2,10,1)); ribbon.translate(.5,0,0);
    function beam(width,core){
      const m=keep(new T.ShaderMaterial({vertexShader:beamVertex,fragmentShader:beamFragment,transparent:true,depthWrite:false,
        blending:add,side:T.DoubleSide,uniforms:{a:{value:new T.Vector3()},b:{value:new T.Vector3()},width:{value:width},
        alpha:{value:0},time,len:{value:1},core:{value:core}}}));
      const o=new T.Mesh(ribbon,m);o.frustumCulled=false;o.visible=false;o.renderOrder=4;group.add(o);
      return o;
    }
    const altarGlow=glow(contact.clone().setY(gem.box.max.y+.03),.42,1);
    const tipGlows=order.map(g=>glow(g.tip.clone().setY(g.tip.y+.02),.5,1));
    const beams=order.map(()=>beam(.09,120));
    const mainBeam=beam(.2,60);
    const nodeGlow=glow(node,.6,1);
    const surfaceMat=keep(new T.ShaderMaterial({vertexShader:surfaceVertex,fragmentShader:surfaceFragment,transparent:true,
      depthWrite:false,side:T.DoubleSide,uniforms:{time,amount:{value:0},hit:{value:new T.Vector2(9,9)},hitT:{value:99}}}));
    const surface=new T.Mesh(keep(new T.CircleGeometry(gate.radius,64)),surfaceMat);
    surface.name='U8_GateEnergySurface';surface.position.set(0,gate.centreY,gate.plane-.015);surface.rotation.y=Math.PI;
    surface.visible=false;surface.renderOrder=2;group.add(surface);
    const wrapMat=keep(new T.ShaderMaterial({vertexShader:surfaceVertex,fragmentShader:wrapFragment,transparent:true,depthWrite:false,
      blending:add,side:T.DoubleSide,uniforms:{intensity:{value:0},time}}));
    const wrap=new T.Mesh(quad,wrapMat);wrap.name='U8_CrossingWrap';wrap.visible=false;wrap.renderOrder=5;group.add(wrap);

    // ---- state
    let phase=opts.active?'open':'idle', gateState=opts.active?'open':'sealed', t=0, tc=-1, crossT=0, blackT=0;
    let activations=0, crossings=0, prevZ=null, hum=null, water=null, overlay=null, clip=null;
    const camStart={p:new T.Vector3(),q:new T.Quaternion()}, shotP=new T.Vector3(), shotL=new T.Vector3();
    const tmpP=new T.Vector3(), tmpL=new T.Vector3(), tmpQ=new T.Quaternion(), wideQ=new T.Quaternion(), W=new T.Vector3();
    const measure={error:null,gap:null,samples:[],jitter:null};
    let rig=null, saved=null, ctxRef=null, weight=0, steady=opts.active?1:0, t0Reach=0;
    const toWorld=(v,out=W)=>room.localToWorld(out.copy(v));
    const heroLocal=hero=>room.worldToLocal(hero.getWorldPosition(new T.Vector3()));
    function worldYaw(dir){
      const a=room.localToWorld(new T.Vector3()), b=room.localToWorld(dir.clone());
      return Math.atan2(b.x-a.x,b.z-a.z);
    }
    function placeHero(hero,local){
      const w=room.localToWorld(local.clone());
      if(hero.parent) hero.parent.worldToLocal(w);
      hero.position.x=w.x;hero.position.z=w.z;
    }
    // ---- sound: procedural, through the shared Ganzir audio context
    let noise=null;
    function ac(){ try{const c=opts.audio?.();return c&&c.state==='running'?c:null;}catch(_){return null;} }
    function noiseBuffer(c){
      if(noise&&noise.sampleRate===c.sampleRate)return noise;
      noise=c.createBuffer(1,c.sampleRate*2,c.sampleRate);
      const d=noise.getChannelData(0);let last=0;
      for(let i=0;i<d.length;i++){last=(last+.02*(Math.random()*2-1))/1.02;d[i]=last*3.5;}
      return noise;
    }
    function tone(c,type,f0,f1,dur,peak,at=0,dest=c.destination){
      const o=c.createOscillator(),g=c.createGain(),t0=c.currentTime+.01+at;
      o.type=type;o.frequency.setValueAtTime(f0,t0);o.frequency.exponentialRampToValueAtTime(f1,t0+dur);
      g.gain.setValueAtTime(.0001,t0);g.gain.exponentialRampToValueAtTime(peak,t0+.025);
      g.gain.exponentialRampToValueAtTime(.0001,t0+dur);o.connect(g).connect(dest);o.start(t0);o.stop(t0+dur+.05);
    }
    function sfx(kind,i=0){
      const c=ac(); if(!c) return;
      if(kind==='touch'){
        for(const [f,g] of [[196,.16],[293.7,.10],[392,.07],[587.3,.035]]) tone(c,'sine',f,f*1.002,2.6,g);
        tone(c,'sine',74,38,.55,.34);
      } else if(kind==='crystal') tone(c,'sine',523.25*Math.pow(1.122,i),523.25*Math.pow(1.122,i)*1.01,1.1,.06);
      else if(kind==='beam'){ tone(c,'triangle',700+i*90,1250+i*90,.32,.035); tone(c,'sine',1400+i*120,1800,.25,.02); }
      else if(kind==='main'){
        tone(c,'sine',62,34,1.6,.38); tone(c,'sawtooth',220,90,.9,.05);
        const s=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain(),t0=c.currentTime+.01;
        s.buffer=noiseBuffer(c);f.type='lowpass';f.frequency.setValueAtTime(1600,t0);f.frequency.exponentialRampToValueAtTime(140,t0+1.4);
        g.gain.setValueAtTime(.0001,t0);g.gain.exponentialRampToValueAtTime(.42,t0+.05);g.gain.exponentialRampToValueAtTime(.0001,t0+1.6);
        s.connect(f).connect(g).connect(c.destination);s.start(t0);s.stop(t0+1.7);
      }
    }
    function startHum(){
      const c=ac(); if(!c||hum) return;
      const out=c.createGain(),f=c.createBiquadFilter();out.gain.value=0;f.type='lowpass';f.frequency.value=240;
      const oscs=[[55,'sawtooth',.5],[55.6,'sawtooth',.5],[110.3,'sine',.35]].map(([fr,type,g])=>{
        const o=c.createOscillator(),k=c.createGain();o.type=type;o.frequency.value=fr;k.gain.value=g;o.connect(k).connect(f);o.start();return o;});
      f.connect(out).connect(c.destination);hum={c,out,oscs,level:0};
    }
    function startWater(){
      const c=ac(); if(!c||water) return;
      const s=c.createBufferSource(),f=c.createBiquadFilter(),out=c.createGain(),lfo=c.createOscillator(),depth=c.createGain();
      const low=c.createOscillator(),lowG=c.createGain();
      s.buffer=noiseBuffer(c);s.loop=true;f.type='lowpass';f.frequency.value=420;f.Q.value=.8;
      lfo.frequency.value=.23;depth.gain.value=160;lfo.connect(depth).connect(f.frequency);
      low.type='sine';low.frequency.value=46;lowG.gain.value=.22;low.connect(lowG).connect(out);
      out.gain.value=0;s.connect(f).connect(out).connect(c.destination);s.start();lfo.start();low.start();
      water={c,out,nodes:[s,lfo,low],level:0};
    }
    function level(snd,target,dt,rate){
      if(!snd) return;
      snd.level+=clamp(target-snd.level,-dt*rate,dt*rate);
      snd.out.gain.setTargetAtTime(snd.level,snd.c.currentTime,.05);
    }
    function stopSound(snd){ if(!snd) return; try{(snd.oscs||snd.nodes).forEach(n=>n.stop());snd.out.disconnect();}catch(_){} }
    // ---- palm on the crystal: two-bone arm IK with the palm turned down
    function rigOf(hero){
      if(rig&&rig.hero===hero) return rig;
      const map=root.SinHero?.resolveRig?.(hero); const by=n=>hero.getObjectByName(n);
      if(!map?.left?.upperarm) return null;
      rig={hero,up:map.left.upperarm,low:map.left.lowerarm,hand:map.left.hand,mid:map.left.palm||map.left.hand,
        index:by('index_01_l'),pinky:by('pinky_01_l'),spine:by('spine_02'),spine1:by('spine_01'),
        clav:by('clavicle_l')||by('shoulder_l')};
      return rig;
    }
    const v1=new T.Vector3(),v2=new T.Vector3(),v3=new T.Vector3(),v4=new T.Vector3(),v5=new T.Vector3();
    const q1=new T.Quaternion(),q2=new T.Quaternion(),q3=new T.Quaternion(),m1=new T.Matrix4(),m2=new T.Matrix4();
    function setWorldQ(bone,worldQ){bone.parent.getWorldQuaternion(q3).invert();bone.quaternion.copy(q3.multiply(worldQ));bone.updateMatrixWorld(true);}
    function swing(bone,from,to,w){
      bone.getWorldQuaternion(q1);q2.setFromUnitVectors(from.normalize(),to.normalize()).multiply(q1);
      bone.parent.getWorldQuaternion(q3).invert();const local=q3.multiply(q2);bone.quaternion.slerp(local,w);bone.updateMatrixWorld(true);
    }
    function palmFrame(r,outN,outF){
      const hp=r.hand.getWorldPosition(v1), mid=r.mid.getWorldPosition(v2);
      outF.subVectors(mid,hp).normalize();
      const side=(r.index&&r.pinky)?r.index.getWorldPosition(v3).sub(r.pinky.getWorldPosition(v4)):v3.set(0,1,0);
      outN.crossVectors(outF,side).normalize();   // left hand: palm side
      return outN;
    }
    function palmSkin(r,out){
      const hp=r.hand.getWorldPosition(v1), mid=r.mid.getWorldPosition(v2);
      const n=palmFrame(r,v5,new T.Vector3());
      return out.copy(hp).lerp(mid,.48).addScaledVector(n,PALM_SKIN);
    }
    function pose(hero,w){
      const r=rigOf(hero); if(!r||w<=.001) return;
      hero.updateMatrixWorld(true);
      saved=[r.spine1,r.spine,r.clav,r.up,r.low,r.hand].filter(Boolean).map(b=>[b,b.quaternion.clone()]);
      const fW=room.localToWorld(v4.copy(F)).sub(room.localToWorld(v5.set(0,0,0))).normalize().clone();
      const lW=new T.Vector3(0,1,0).cross(fW).normalize();          // hero's left
      if(r.spine1){ r.spine1.getWorldQuaternion(q1); q2.setFromAxisAngle(lW,LEAN*.45*w).multiply(q1); setWorldQ(r.spine1,q2); }
      if(r.spine){ r.spine.getWorldQuaternion(q1); q2.setFromAxisAngle(lW,LEAN*w).multiply(q1); setWorldQ(r.spine,q2); }
      if(r.clav){
        const cp=r.clav.getWorldPosition(new T.Vector3()), sp=r.up.getWorldPosition(new T.Vector3());
        const aim=room.localToWorld(contact.clone()).sub(cp); aim.y+=.06;
        swing(r.clav,sp.sub(cp),aim,w*.5);
      }
      // desired hand orientation: palm down (slightly forward), fingers forward and a little outward
      const n0=new T.Vector3(),f0=new T.Vector3(); palmFrame(r,n0,f0); f0.addScaledVector(n0,-f0.dot(n0)).normalize();
      const n1=new T.Vector3(0,-1,0).addScaledVector(fW,.15).normalize();
      const f1=fW.clone().multiplyScalar(Math.cos(.3)).addScaledVector(lW,Math.sin(.3)); f1.addScaledVector(n1,-f1.dot(n1)).normalize();
      m1.makeBasis(f0,n0,v1.crossVectors(f0,n0)); m2.makeBasis(f1,n1,v2.crossVectors(f1,n1));
      const dq=new T.Quaternion().setFromRotationMatrix(m2.multiply(m1.transpose()));
      const handQ0=r.hand.getWorldQuaternion(new T.Quaternion());
      const handQ1=dq.clone().multiply(handQ0);
      const hp=r.hand.getWorldPosition(new T.Vector3()), mid=r.mid.getWorldPosition(new T.Vector3());
      const offset=mid.sub(hp).multiplyScalar(.48).applyQuaternion(dq);
      const C=room.localToWorld(contact.clone());
      const wrist=C.addScaledVector(n1,-PALM_SKIN).sub(offset);
      // two bones, elbow biased up and out so the forearm clears the altar lip
      const a=r.up.getWorldPosition(new T.Vector3()), b=r.low.getWorldPosition(new T.Vector3()), c=r.hand.getWorldPosition(new T.Vector3());
      const u=b.clone().sub(a), L1=u.length(), L2=c.distanceTo(b);
      const axis=wrist.clone().sub(a), len=clamp(axis.length(),Math.abs(L1-L2)+.002,L1+L2-.003); axis.normalize();
      const pole=new T.Vector3(0,.55,0).addScaledVector(lW,.7).addScaledVector(fW,-.3);
      const across=pole.addScaledVector(axis,-pole.dot(axis)).normalize();
      const along=(L1*L1-L2*L2+len*len)/(2*len);
      const elbow=a.clone().addScaledVector(axis,along).addScaledVector(across,Math.sqrt(Math.max(0,L1*L1-along*along)));
      swing(r.up,u,elbow.sub(a),w);
      const e2=r.low.getWorldPosition(new T.Vector3());
      swing(r.low,r.hand.getWorldPosition(new T.Vector3()).sub(e2),a.clone().addScaledVector(axis,len).sub(e2),w);
      setWorldQ(r.hand,handQ0.slerp(handQ1,w));
      if(w>.999){
        const skin=palmSkin(r,new T.Vector3()), want=room.localToWorld(contact.clone());
        measure.error=skin.distanceTo(want); measure.gap=skin.y-want.y;
        if(phase==='activate'&&tc>.2&&tc<CUE.lift){ measure.samples.push(skin.toArray()); if(measure.samples.length>400) measure.samples.shift(); }
      }
    }
    function restorePose(){ if(!saved) return; for(const [b,q] of saved) b.quaternion.copy(q); saved=null; }
    // ---- hero clip for the crossing (geometry past the surface is not drawn)
    function clipHero(hero,on){
      if(on&&!clip){
        opts.enableClipping?.();
        room.updateWorldMatrix(true,false);
        const plane=new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(0,0,-1),new T.Vector3(0,0,gate.plane)).applyMatrix4(room.matrixWorld);
        clip={plane,list:[]};
        hero.traverse(o=>{ if(!o.isMesh&&!o.isSkinnedMesh) return; for(const m of [].concat(o.material)) if(m&&!clip.list.some(x=>x[0]===m)){ clip.list.push([m,m.clippingPlanes]); m.clippingPlanes=[plane]; } });
      } else if(!on&&clip){ for(const [m,planes] of clip.list) m.clippingPlanes=planes; clip=null; }
    }
    function blackout(opacity){
      if(typeof document==='undefined') return;
      if(!overlay&&opacity>0){
        overlay=document.createElement('div');overlay.id='u8-transit-black';
        overlay.style.cssText='position:fixed;inset:0;background:#000;pointer-events:none;z-index:2147483000;opacity:0';
        document.body.appendChild(overlay);
      }
      if(overlay){ overlay.style.opacity=String(opacity); if(opacity<=0){overlay.remove();overlay=null;} }
    }
    // ---- effect levels for a time after contact (and the steady open gate)
    function levels(){
      const k=steady, after=tc>=0;
      const flash=after&&tc>=ARRIVE?Math.exp(-(tc-ARRIVE)*1.6):0, on=after&&tc>=ARRIVE?1:k;
      const touch=after?3.0*Math.exp(-tc*2.4):0;
      const sustain=after?1-sstep((tc-5.6)/1.2):0;
      gem.material.emissiveIntensity=.82+(STEADY.altar-.82)*on+touch+(after?sustain*(.55+.45*Math.sin(tc*6.3))*.9:0);
      altarGlow.visible=k>0||after; altarGlow.material.uniforms.intensity.value=Math.min(1.6,.35*on+touch*.4+(after?sustain*.35:0));
      order.forEach((g,i)=>{
        const lit=after?tc-CUE.crystals[i]:-1;
        const pulse=lit>=0?2.6*Math.exp(-lit*3)+1.4*(1-sstep((tc-CUE.fade[0])/1.4)):0;
        g.material.emissiveIntensity=.82+(STEADY.obelisk-.82)*Math.max(on,lit>=0?sstep(lit/.3):0)+pulse;
        const glowI=lit>=0?Math.min(1.5,.4+pulse*.45):.4*on;
        tipGlows[i].visible=glowI>.01; tipGlows[i].material.uniforms.intensity.value=glowI;
      });
      const fade=1-sstep((tc-CUE.fade[0])/(CUE.fade[1]-CUE.fade[0]));
      let arrived=0;
      order.forEach((g,i)=>{
        const grow=after?clamp((tc-CUE.beams[i])/CUE.grow,0,1):0, o=beams[i];
        o.visible=grow>0&&fade>0;
        if(!o.visible) return;
        if(grow>=1) arrived++;
        const u=o.material.uniforms; u.a.value.copy(g.tip); u.b.value.copy(g.tip).lerp(node,sstep(grow)); u.alpha.value=fade*Math.min(1,grow*3);
        u.len.value=g.tip.distanceTo(node);
      });
      const nodeI=after?(arrived/4)*1.1+(tc>=CUE.main?1.2*Math.exp(-(tc-CUE.main)*2.2):0):0;
      nodeGlow.visible=nodeI*fade>.01; nodeGlow.material.uniforms.intensity.value=Math.min(1.8,nodeI*fade);
      nodeGlow.material.uniforms.size.value=.45+.35*(arrived/4)+.4*(tc>=CUE.main?Math.exp(-(tc-CUE.main)*2):0);
      const mg=after?clamp((tc-CUE.main)/CUE.mainGrow,0,1):0, mfade=1-sstep((tc-CUE.fade[0]-.2)/(CUE.fade[1]-CUE.fade[0]));
      mainBeam.visible=mg>0&&mfade>0;
      if(mainBeam.visible){const u=mainBeam.material.uniforms;u.a.value.copy(node);u.b.value.copy(node).lerp(gateCentre,mg);u.alpha.value=mfade;u.len.value=node.distanceTo(gateCentre);}
      anchors.setSurge(1+(STEADY.surge-1)*on+4*flash);
      anchors.ornaments.emissiveIntensity=.20+(STEADY.ornaments-.20)*on+.95*flash;
      anchors.lights.purple.intensity=10.6+(STEADY.purple-10.6)*on+18*flash+(after&&tc<ARRIVE?order.reduce((s,_,i)=>{const l=tc-CUE.crystals[i];return s+(l>=0?2.2*Math.exp(-l*3):0);},0)+touch*1.5:0);
      anchors.filaments.value=1+(STEADY.filaments-1)*on+1.5*flash;
      anchors.sheen.value=1+(STEADY.sheen-1)*on+2.5*flash;
      const amount=Math.max(k,after?sstep((tc-ARRIVE)/1.1):0);
      surfaceMat.uniforms.amount.value=amount; surface.visible=amount>.001;
      return {arrived,fade};
    }
    // ---- camera shots (room space)
    function sideShot(){
      const head=stance.clone().setY(1.35);
      shotP.copy(stance).addScaledVector(F,1.7).addScaledVector(Lf,1.9).setY(2.2);
      shotL.copy(head).lerp(contact,.55).setY(1.3);
    }
    const WIDE_P=new T.Vector3(4.6,12.5,.9), WIDE_L=new T.Vector3(.5,3.0,8);
    const CROSS_P=new T.Vector3(2.9,2.6,7.5), CROSS_L=new T.Vector3(-.15,2.45,gate.plane);
    function look(camera,p,l){ camera.position.copy(toWorld(p,tmpP)); camera.lookAt(toWorld(l,tmpL)); }
    function frame(camera,safeFollow){
      if(phase==='idle'||phase==='open'||phase==='done'||phase==='fadein'||phase==='settle') return false;
      room.updateWorldMatrix(true,false);
      if(phase==='cross'||phase==='black'||phase==='beyond'){
        const k=sstep(crossT/.45), push=sstep(crossT/2.4)*.5;
        look(camera,v1.copy(CROSS_P).lerp(CROSS_L,.0+push*.12),CROSS_L);
        if(k<1){ tmpQ.copy(camera.quaternion); camera.position.lerpVectors(camStart.p,camera.position,k); camera.quaternion.copy(camStart.q).slerp(tmpQ,k); }
        return true;
      }
      sideShot();
      if(phase==='walk'||phase==='reach'){
        const k=sstep(t/1.7);
        look(camera,shotP,shotL); tmpQ.copy(camera.quaternion);
        camera.position.lerpVectors(camStart.p,camera.position,k); camera.quaternion.copy(camStart.q).slerp(tmpQ,k);
        return true;
      }
      // activate / return
      const c=sstep((tc-CUE.crane[0])/(CUE.crane[1]-CUE.crane[0]));
      v1.copy(shotP).lerp(WIDE_P,c); v1.y+=Math.sin(c*Math.PI)*.8;
      v2.copy(shotL).lerp(WIDE_L,c);
      look(camera,v1,v2);
      if(tc>=CUE.back[0]){
        wideQ.copy(camera.quaternion); const from=v3.copy(camera.position);
        safeFollow();
        const r=sstep((tc-CUE.back[0])/(CUE.back[1]-CUE.back[0]));
        tmpQ.copy(camera.quaternion); camera.position.lerpVectors(from,camera.position,r); camera.quaternion.copy(wideQ).slerp(tmpQ,r);
      }
      return true;
    }
    // ---- per frame, after the hero animation
    function update(dt,ctx,x,y,z){
      ctxRef=ctx; time.value+=Math.min(dt,.05);
      room.updateWorldMatrix(true,false);
      const hero=ctx?.hero;
      if(phase==='idle'&&gateState==='sealed'&&hero&&ctx.camera&&ctx.chapterCinematicAllowed!==false){
        const dx=x-stance.x, dz=z-stance.z, ahead=(x-gemC.x)*front.x+(z-gemC.z)*front.z;
        if(Math.hypot(dx,dz)<TRIGGER&&ahead>.55&&Math.abs(y)<.35){
          phase='walk';t=0;tc=-1;activations++;
          camStart.p.copy(ctx.camera.position);camStart.q.copy(ctx.camera.quaternion);
          ctx.onEncounterInput?.(); measure.samples.length=0;
        }
      }
      if(phase==='walk'){
        t+=dt;
        const speed=Math.min(1.25,(ctx.fighter?.speeds?.().walk||1.2)*.85);
        const d=Math.hypot(stance.x-x,stance.z-z), step=Math.min(d,speed*dt);
        const dir=new T.Vector3(stance.x-x,0,stance.z-z).normalize();
        if(d>.004) placeHero(hero,new T.Vector3(x+dir.x*step,y,z+dir.z*step));
        const end=worldYaw(new T.Vector3(contact.x-stance.x,0,contact.z-stance.z)), walkYaw=d>.05?worldYaw(dir):end;
        const want=Math.atan2(Math.sin(end-walkYaw),Math.cos(end-walkYaw))*(1-clamp((d-.05)/.4,0,1))+walkYaw;
        const cur=hero.rotation.y, turn=Math.atan2(Math.sin(want-cur),Math.cos(want-cur));
        ctx.setFacing?.(cur+turn*(1-Math.exp(-dt*9)));
        if(d<=.004&&Math.abs(turn)<.03){ ctx.setFacing?.(end); phase='reach'; weight=0; t0Reach=t; }
      } else if(phase==='reach'){
        t+=dt; weight=sstep((t-t0Reach)/1.25);
        if(weight>=1){ phase='activate'; tc=0; sfx('touch'); }
      } else if(phase==='activate'){
        const before=tc; tc+=dt;
        order.forEach((_,i)=>{ if(before<CUE.crystals[i]&&tc>=CUE.crystals[i]) sfx('crystal',i); if(before<CUE.beams[i]&&tc>=CUE.beams[i]) sfx('beam',i); });
        if(before<CUE.main&&tc>=CUE.main) sfx('main');
        if(before<ARRIVE&&tc>=ARRIVE) startHum();
        weight=1-sstep((tc-CUE.lift)/CUE.liftFor);
        if(tc>=CUE.lift){ const s=sstep((tc-CUE.lift)/.9); placeHero(hero,stance.clone().lerp(safe,s)); }
        if(tc>=CUE.back[1]){
          phase='settle'; t=0; gateState='open'; steady=1; weight=0; tc=-1; placeHero(hero,safe);
          const s=measure.samples; if(s.length>2){ const mean=[0,1,2].map(k=>s.reduce((a,p)=>a+p[k],0)/s.length);
            measure.jitter=Math.max(...s.map(p=>Math.hypot(p[0]-mean[0],p[1]-mean[1],p[2]-mean[2]))); }
          ctx.setFacing?.(hero.rotation.y);
          try{opts.onActive?.();}catch(e){console.warn('[U8 transit] save',e);}
        }
      }
      if(phase==='settle'){ t+=dt; placeHero(hero,safe); if(t>=.6) phase='open'; }
      if(phase==='activate'||phase==='reach') pose(hero,weight);
      // Scene B: the front of the body meets the surface inside the opening.
      if(phase==='open'&&gateState==='open'&&hero){
        const front=z+.18;
        if(prevZ!==null&&prevZ+.18<gate.plane&&front>=gate.plane&&Math.abs(x)<gate.lane&&y>1.2&&ctx.chapterCinematicAllowed!==false){
          phase='cross';crossT=0;crossings++;
          camStart.p.copy(ctx.camera.position);camStart.q.copy(ctx.camera.quaternion);
          ctx.onEncounterInput?.();
          const chest=new T.Vector3(x,y+1.0,gate.plane); surface.worldToLocal(room.localToWorld(chest));
          surfaceMat.uniforms.hit.value.set(chest.x/gate.radius,chest.y/gate.radius); surfaceMat.uniforms.hitT.value=0;
          clipHero(hero,true); startWater();
        }
      }
      if(phase==='beyond'){ crossT+=dt; blackT+=dt; blackout(1); }
      if(phase==='cross'||phase==='black'){
        crossT+=dt; surfaceMat.uniforms.hitT.value=crossT;
        if(phase==='cross'){
          const zz=Math.min(gate.plane+CROSS_DEPTH+.02,z+CROSS_SPEED*dt);
          placeHero(hero,new T.Vector3(x,y,zz));
          const through=clamp((zz+.18-gate.plane)/(CROSS_DEPTH+.18),0,1);
          wrap.visible=true; wrap.position.set(x,y+.82,gate.plane-.03); wrap.scale.set(.44*(1-.25*through),.98*(1-.12*through),1);
          wrapMat.uniforms.intensity.value=Math.sin(Math.PI*clamp(through*1.1,0,1))*.85;
          if(zz>=gate.plane+CROSS_DEPTH){ phase='black'; blackT=0; blackout(1); wrap.visible=false; }
        } else {
          blackT+=dt;
          // the next chapter, when there is one, takes over at full black: the room is never seen again
          if(opts.onCrossed&&blackT>=BEYOND_HOLD&&blackT-dt<BEYOND_HOLD){
            let next=false; try{ next=opts.onCrossed()===true; }catch(e){ console.warn('[U8 transit] next chapter',e); }
            if(next){
              clipHero(hero,false); gateState='done'; phase='beyond';
              try{ root.dispatchEvent?.(new root.CustomEvent('sin:transit-crossed',{detail:{beyond:true}})); }catch(_){}
            }
          }
          if(phase==='black'&&blackT>=2.2&&blackT-dt<2.2){
            clipHero(hero,false);
            const back=new T.Vector3(0,.40,7.85); placeHero(hero,back);
            const h=room.localToWorld(back.clone()); if(hero.parent) hero.parent.worldToLocal(h); hero.position.y=h.y;
            ctx.setFacing?.(worldYaw(new T.Vector3(0,0,1))); gateState='done';
            try{ root.dispatchEvent?.(new root.CustomEvent('sin:transit-crossed')); }catch(_){}
            phase='fadein';
          }
        }
      }
      if(phase==='fadein'){ blackT+=dt; blackout(1-sstep((blackT-2.4)/.9)); if(blackT>=3.3){ blackout(0); phase='done'; } }
      if(phase!=='black'&&phase!=='fadein'&&phase!=='cross'&&wrap.visible) wrap.visible=false;
      levels();
      // sound beds
      const inRoom=z>-1&&z<14.5&&Math.abs(x)<8.5;
      level(hum,phase==='cross'?.012:phase==='black'||phase==='beyond'||phase==='fadein'&&blackT<2.4?0:(gateState!=='sealed'&&steady&&inRoom?STEADY.hum:0)*(phase==='activate'?sstep((tc-ARRIVE)/1.5):1),dt,.05);
      level(water,phase==='cross'?.34:phase==='black'&&blackT<1.4?.34:0,dt,phase==='cross'?.3:.26);
      if(water&&phase!=='cross'&&water.level<=0&&blackT>1.4){ stopSound(water); water=null; }
      prevZ=(phase==='open')?z:null;
    }
    if(opts.active) levels();
    return {
      update, frame, restorePose,
      active:()=>phase!=='idle'&&phase!=='open'&&phase!=='done',
      gateState:()=>gateState==='open'?'open':'sealed',
      inspect(camera){
        const pts=[...order.map(g=>g.tip),gateCentre,node].map(p=>{const w=room.localToWorld(p.clone());return camera?w.project(camera).toArray().map(n=>+n.toFixed(3)):w.toArray();});
        return { phase, gate:gateState, t:+t.toFixed(2), tc:+tc.toFixed(2), crossT:+crossT.toFixed(2), activations, crossings,
          weight:+weight.toFixed(3), palmError:measure.error, palmGap:measure.gap, palmJitter:measure.jitter, samples:measure.samples.length,
          beams:beams.map(b=>b.visible?+b.material.uniforms.alpha.value.toFixed(3):0), main:mainBeam.visible?+mainBeam.material.uniforms.alpha.value.toFixed(3):0,
          node:nodeGlow.visible, surface:+surfaceMat.uniforms.amount.value.toFixed(3), black:overlay?+overlay.style.opacity:0,
          clipped:!!clip, stance:stance.toArray(), safe:safe.toArray(), contact:contact.toArray(), tips:order.map(g=>g.tip.toArray()),
          plane:gate.plane, projected:pts };
      },
      dispose(){
        restorePose(); clipHero(null,false); blackout(0); stopSound(hum); stopSound(water); hum=water=null;
        group.removeFromParent(); owned.forEach(x=>x.dispose());
      }
    };
  }
  const api={create,CUE,TRIGGER,STANCE};
  root.SinGanzirActivation=api;
  if(typeof module==='object'&&module.exports) module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
