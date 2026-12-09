/* The gameplay lens has one owner. Stage providers describe collision in world metres. */
(function (global) {
  'use strict';

  const clamp = (v,low,high) => Math.min(high,Math.max(low,v));
  const angle = a => Math.atan2(Math.sin(a),Math.cos(a));
  const factor = (rate,dt) => -Math.expm1(-rate*dt);
  const BODY = 1.05;
  const MODES = Object.freeze({
    Exploration:[1,0,.29], Walking:[1,0,.31], Sprinting:[1.10,5,.33],
    Combat:[1.07,4,.36], 'Lock-On':[1.06,5,.36], 'Boss Encounter':[1.15,8,.36],
    'Tight Space':[.83,1,.20], Jumping:[1.05,2,.26], Dodging:[1.02,2,.27],
    Climbing:[1.10,3,.15], 'Stair Traversal':[1,0,.24], Boat:[1,2,.14],
    Interaction:[.94,0,.20], Cinematic:[1,0,0], 'Developer NoClip':[1,0,0]
  });
  // Keep the existing nautical camera composed around the boat seat.
  const SEARCH = [
    [0,0,-1], [0,.25,1],[0,.25,-1],[0,-.23,1],[0,0,0],
    [.37,0,1],[-.37,0,1],[.65,.18,-1],[-.65,.18,-1],
    [1.02,0,1],[-1.02,0,1],[1.36,.34,0],[-1.36,.34,0],
    [1.84,.12,0],[-1.84,.12,0],[2.43,0,0],[-2.43,0,0],[Math.PI,.15,0]
  ];

  function modeFor(state) {
    if (state.cinematic) return 'Cinematic';
    if (state.boat) return 'Boat';
    if (state.interaction) return 'Interaction';
    if (state.climbing) return 'Climbing';
    if (state.dodging) return 'Dodging';
    if (state.airborne) return 'Jumping';
    if (state.lock) return 'Lock-On';
    if (state.boss) return 'Boss Encounter';
    if (state.combat) return 'Combat';
    if (state.stairs) return 'Stair Traversal';
    return state.running ? 'Sprinting' : state.moving ? 'Walking' : 'Exploration';
  }

  function bodyDistance(p,root) {
    return Math.hypot(p.x-root.x,p.z-root.z,Math.max(0,root.y+.20-p.y,p.y-root.y-2.25));
  }

  // A sphere/rounded box contact is the signed distance to the box minus the
  // sphere radius, evaluated in the box's own axes. Positive means clear.
  function clearance(x,y,z,b,rad) {
    if (b.cameraOBB) {
      const dx=x-b.cx,dz=z-b.cz;
      x=dx*b.c-dz*b.s;
      z=dx*b.s+dz*b.c;
      const u=Math.abs(x)-b.hx, v=Math.max(b.miny-y,y-b.maxy), w=Math.abs(z)-b.hz;
      return Math.hypot(Math.max(u,0),Math.max(v,0),Math.max(w,0))+Math.min(0,Math.max(u,v,w))-rad;
    }
    const u=Math.max(b.minx-x,x-b.maxx),v=Math.max(b.miny-y,y-b.maxy),w=Math.max(b.minz-z,z-b.maxz);
    return Math.hypot(Math.max(u,0),Math.max(v,0),Math.max(w,0))+Math.min(0,Math.max(u,v,w))-rad;
  }

  // The distance field is 1-Lipschitz. Advancing by its gap cannot cross a
  // rounded face, edge or corner, including paths shorter than one simulation step.
  function sweepBox(a,b,length,box,radius) {
    if (box.maxx<Math.min(a.x,b.x)-radius || box.minx>Math.max(a.x,b.x)+radius ||
        box.maxy<Math.min(a.y,b.y)-radius || box.miny>Math.max(a.y,b.y)+radius ||
        box.maxz<Math.min(a.z,b.z)-radius || box.minz>Math.max(a.z,b.z)+radius) return length;
    let x=a.x, z=a.z, ux=(b.x-a.x)/length, uz=(b.z-a.z)/length;
    const y=a.y, uy=(b.y-a.y)/length;
    let {minx,maxx,miny,maxy,minz,maxz}=box;
    if(box.cameraOBB) {
      const {c,s,cx,cz,hx,hz}=box;
      const dx=x-cx,dz=z-cz,rx=ux,rz=uz;
      x=dx*c-dz*s;z=dx*s+dz*c;ux=rx*c-rz*s;uz=rx*s+rz*c;
      minx=-hx;maxx=hx;minz=-hz;maxz=hz;
    }
    let t=0;
    for(let step=0;step<18;step++) {
      const px=x+ux*t,py=y+uy*t,pz=z+uz*t;
      const dx=px-clamp(px,minx,maxx),dy=py-clamp(py,miny,maxy),dz=pz-clamp(pz,minz,maxz);
      const d=Math.hypot(dx,dy,dz), gap=d-radius;
      if(gap<=.004) {
        if(step>0)return t;
        const sample=Math.min(.04,length);
        // The sweep starts in padding. A pivot leaving this convex shape
        // can use the segment when its endpoint is fully clear.
        const initial=clearance(a.x,a.y,a.z,box,radius);
        const rate=sample/length;
        const leaves=clearance(a.x+(b.x-a.x)*rate,a.y+(b.y-a.y)*rate,a.z+(b.z-a.z)*rate,box,radius)>initial+.002;
        return leaves&&clearance(b.x,b.y,b.z,box,radius)>.004 ? length : 0;
      }
      // The closest face/edge/corner defines a supporting plane. Intersect
      // that plane to advance conservatively, even on nearly parallel rays.
      const rate=-(dx*ux+dy*uy+dz*uz)/d;
      if(rate<=1e-6)return length;
      t+=gap/rate;
      if(t>=length)return length;
    }
    return t;
  }

  function boxIndex(cellSize=8) {
    const cache=new WeakMap();
    return (source,x,z,reach,out)=>{
      let data=cache.get(source);
      if (!data||data.size!==source.length) {
        const grid=new Map();
        const index=(i,j)=>i*65536+j;
        for (const b of source) {
          if (b.cameraIgnore) continue;
          for(let i=Math.floor(b.minx/cellSize);i<=Math.floor(b.maxx/cellSize);i++) {
            for(let j=Math.floor(b.minz/cellSize);j<=Math.floor(b.maxz/cellSize);j++) {
              const key=index(i,j);
              let cell=grid.get(key);
              if(!cell)grid.set(key,cell=[]);
              cell.push(b);
            }
          }
        }
        data={size:source.length,grid,seen:new Set()};cache.set(source,data);
      }
      const {grid,seen}=data;
      seen.clear();
      for(let i=Math.floor((x-reach)/cellSize);i<=Math.floor((x+reach)/cellSize);i++) {
        for(let j=Math.floor((z-reach)/cellSize);j<=Math.floor((z+reach)/cellSize);j++) {
          const cell=grid.get(i*65536+j);
          if(cell)for(const b of cell) if(!seen.has(b)){seen.add(b);out.push(b);}
        }
      }
      seen.clear();
    };
  }

  function create(T,camera) {
    const authored=camera.clone(false);
    const pivot=new T.Vector3(), desired=new T.Vector3(), actual=new T.Vector3(), aim=new T.Vector3();
    const endpoint=new T.Vector3(), probe=new T.Vector3(), prior=new T.Vector3(), forward=new T.Vector3();
    const closeLens=new T.Vector3();
    const boxes=[], surface={y:-Infinity,ceiling:Infinity};
    const result={length:0,clear:false,end:new T.Vector3(),obstacle:null};
    const fade={value:0}, eyeFade={value:0}, seenMaterials=new WeakSet();
    const fov=camera.fov;
    let initialized=false, handoff=false, mode='Exploration', requested='Exploration', picked=-1, age=0;
    let orbitYaw=0,orbitPitch=0,arm=0,shoulder=0,lastObstacle=null,lastRadius=0,lastFallback=false;
    let manualHold=0, softenedY=0;
    const heading=[0,0];

    function bindModel(model) {
      model.traverse(node=>{
        if (!node.isMesh) return;
        for(const mat of [].concat(node.material||[])) {
          if (seenMaterials.has(mat) || (!mat.isMeshStandardMaterial&&!mat.isMeshPhysicalMaterial)) continue;
          seenMaterials.add(mat);
          const previous=mat.onBeforeCompile, key=mat.customProgramCacheKey();
          mat.onBeforeCompile=function(shader,renderer) {
            previous.call(this,shader,renderer);
            shader.uniforms.sinLensFade=fade;
            shader.uniforms.sinEyeFade=eyeFade;
            shader.fragmentShader='uniform float sinLensFade; uniform float sinEyeFade;\n'+shader.fragmentShader.replace(
              '#include <clipping_planes_fragment>',
              '#include <clipping_planes_fragment>\nif(sinLensFade>0.0||sinEyeFade>0.0){float cover=max(sinEyeFade,sinLensFade*(1.0-smoothstep(0.40,1.25,length(vViewPosition))));if(cover>fract(dot(floor(gl_FragCoord.xy),vec2(0.75487766,0.5698403)))) discard;}'
            );
          };
          mat.customProgramCacheKey=()=>key+'|sin-lens-fade-v2';
          mat.needsUpdate=true;
        }
      });
    }

    function sweep(a,b,radius,world,feet,out) {
      const length=a.distanceTo(b);
      out.length=length;out.obstacle=null;
      if(length<1e-5){out.end.copy(a);return;}
      for(const box of boxes){
        const hit=sweepBox(a,b,length,box,radius);
        if(hit<out.length){out.length=hit;out.obstacle=box.tag||'architecture';}
      }
      const door=world?.doorFraction?.(a,b,radius) ?? 1;
      if(door*length<out.length){out.length=door*length;out.obstacle='moving door';}
      if(world?.surface) {
        const limit=out.length;
        for(let t=Math.min(.27,limit);t>0;t=Math.min(t+.27,limit)){
          probe.lerpVectors(a,b,t/length);
          // Probe the lens footprint on stepped floors and under sloping roofs.
          world.surface(probe.x,probe.z,feet,surface);
          if(probe.y<surface.y+radius||probe.y>surface.ceiling-radius){
            out.length=Math.max(0,t-.27);
            out.obstacle=probe.y<surface.y+radius?'floor':'ceiling';break;
          }
          if(t>=limit)break;
        }
      }
      out.end.lerpVectors(a,b,Math.max(0,out.length-(out.obstacle?.022:0))/length);
    }

    function evaluate(yaw,pitch,side,distance,radius,root,world) {
      const h=distance*Math.cos(pitch);
      endpoint.set(pivot.x-Math.sin(yaw)*h-Math.cos(yaw)*side,
        pivot.y+Math.sin(pitch)*distance,pivot.z-Math.cos(yaw)*h+Math.sin(yaw)*side);
      sweep(pivot,endpoint,radius,world,root.y,result);
      result.clear=bodyDistance(result.end,root)>=BODY;
      return result;
    }

    function autoHeading(yaw,pitch,dx,dz,dt,manual,forwardIntent,running,moving) {
      manualHold=manual ?.55:Math.max(0,manualHold-dt);
      heading[0]=yaw;heading[1]=pitch;
      if (!manualHold&&moving&&forwardIntent>0&&Math.hypot(dx,dz)>.06*dt) {
        heading[0]+=angle(Math.atan2(dx,dz)-yaw)*factor((running?3:1.55)*forwardIntent,dt);
        heading[1]+=(.22-pitch)*factor(.8,dt);
      }
      return heading;
    }

    function proposal(source,root,yaw,pitch,distance) {
      const h=distance*Math.cos(pitch);
      source.position.set(root.x-Math.sin(yaw)*h,root.y+1.30+Math.sin(pitch)*distance,root.z-Math.cos(yaw)*h);
      source.lookAt(root.x,root.y+1.42,root.z);
    }

    function followBoat({ root, yaw, pitch, distance=3.6, dt=1/60, snap=false, world, mode:next='Exploration',
      velocity=null, target=null, offset=0, focus=null, baseFov=fov }) {
      const settings=MODES[next]||MODES.Exploration;
      requested=next;
      dt=clamp(dt,0,.10);
      const joining=handoff&&actual.distanceToSquared(root)<100;
      handoff=false;
      if((!initialized&&!joining)||actual.distanceToSquared(root)>196)snap=true;
      const rootFocus=focus||root;
      softenedY=(snap||joining)?rootFocus.y:softenedY+(rootFocus.y-softenedY)*factor(next==='Boat'?9:17,dt);
      const anchorY=clamp(softenedY,rootFocus.y-.35,rootFocus.y+.35);
      pivot.set(rootFocus.x,anchorY+1.30,rootFocus.z);
      if(joining&&!snap){
        const dx=actual.x-pivot.x, dy=actual.y-pivot.y,dz=actual.z-pivot.z;
        const horizontal=Math.hypot(dx,dz);
        orbitYaw=horizontal>.05?Math.atan2(-dx,-dz):yaw;
        orbitPitch=clamp(Math.atan2(dy,horizontal),-.34,1.24);
        arm=Math.hypot(horizontal,dy);shoulder=0;initialized=true;
      }
      const dist=distance*settings[0];
      const targetFov=baseFov+settings[1];
      const lensFov=snap?targetFov:camera.fov+(targetFov-camera.fov)*factor(5,dt);
      const rad=Math.max(.24,Math.hypot(camera.near,camera.near*Math.tan(lensFov*Math.PI/360)*Math.hypot(1,camera.aspect))+.025);
      lastRadius=rad;
      const side=settings[2]+offset;
      const pt=clamp(pitch,-.34,1.24);
      boxes.length=0;
      world?.collect?.(root.x,root.y,root.z,dist+2,boxes);
      let v=evaluate(yaw,pt,side,dist,rad,root,world);
      desired.copy(endpoint);
      const directObstacle=v.obstacle;
      const directClear=v.clear&&!directObstacle;
      age=Math.max(0,age-dt);
      if(directClear&&(!age||snap)){picked=-1;}
      else if(!directClear){
        const c=picked<0?null:SEARCH[picked];
        const keep=c&&evaluate(yaw+c[0],clamp(pt+c[1],-.34,1.24),side*c[2],dist,rad,root,world);
        if(snap||!keep?.clear||age===0){
          let score=directClear?Infinity:-1000, index=-1;
          v=evaluate(yaw,pt,side,dist,rad,root,world);
          if(v.clear)score=5+v.length;
          for(let i=0;i<SEARCH.length;i++){
            const c=SEARCH[i];
            const sample=evaluate(yaw+c[0],clamp(pt+c[1],-.34,1.24),side*c[2],dist,rad,root,world);
            const cost=Math.abs(c[0])*.91+Math.abs(c[1])*.72+(c[2]<0?.19:0);
            const aimCost=target ? .34*Math.abs(angle(Math.atan2(target.x-sample.end.x,target.z-sample.end.z)-(yaw+c[0]))):0;
            const spaceBonus=Math.min(1.55,bodyDistance(sample.end,root))*.45;
            const s=(sample.clear?5:0)+sample.length+spaceBonus-cost-aimCost+(i===picked?.28:0);
            if(s>score){score=s;index=i;}
          }
          picked=index;age=.26;
        }
      }
      const goal=picked<0?null:SEARCH[picked];
      const goalYaw=yaw+(goal?.[0]||0), goalPitch=clamp(pt+(goal?.[1]||0),-.34,1.24), goalSide=side*(goal?.[2]??1);
      const nextYaw=snap?goalYaw:orbitYaw+angle(goalYaw-orbitYaw)*factor(10,dt);
      const nextPitch=snap?goalPitch:orbitPitch+(goalPitch-orbitPitch)*factor(11,dt);
      const nextSide=snap?goalSide:shoulder+(goalSide-shoulder)*factor(9,dt);
      v=evaluate(nextYaw,nextPitch,nextSide,dist,rad,root,world);
      let useYaw=nextYaw,usePitch=nextPitch,useSide=nextSide;
      if(!v.clear&&!snap){
        v=evaluate(orbitYaw,orbitPitch,shoulder,dist,rad,root,world);
        if(v.clear){useYaw=orbitYaw;usePitch=orbitPitch;useSide=shoulder;}
        else {useYaw=goalYaw;usePitch=goalPitch;useSide=goalSide;v=evaluate(useYaw,usePitch,useSide,dist,rad,root,world);}
      }
      orbitYaw=useYaw;orbitPitch=usePitch;shoulder=useSide;
      const reachable=pivot.distanceTo(v.end);
      lastObstacle=v.obstacle;
      arm=snap?reachable:Math.min(reachable,arm+(reachable-arm)*factor(4.8,dt));
      // Keep a clear endpoint while extending slowly; a purely upward escape
      // may need a longer arm than yesterday's low, tucked shoulder.
      if(v.clear){
        probe.lerpVectors(pivot,v.end,reachable?arm/reachable:0);
        if(bodyDistance(probe,root)<BODY)arm=reachable;
      }
      prior.copy(actual);
      endpoint.lerpVectors(pivot,v.end,reachable?arm/reachable:0);
      const canTransit=initialized&&!snap&&prior.distanceToSquared(endpoint)>1e-6;
      if(canTransit) {
        sweep(prior,endpoint,rad,world,root.y,result);
        const intermediate=bodyDistance(result.end,root);
        if(result.obstacle&&intermediate>=BODY){
          // Verify both the travel path and the new arm after damping.
          endpoint.copy(result.end);
          sweep(pivot,endpoint,rad,world,root.y,result);
          if(bodyDistance(result.end,root)>=BODY)endpoint.copy(result.end);
          else {evaluate(useYaw,usePitch,useSide,dist,rad,root,world);endpoint.copy(result.end);}
        }
      }
      sweep(pivot,endpoint,rad,world,root.y,result);
      actual.copy(result.end);
      lastObstacle=result.obstacle||lastObstacle||directObstacle;
      lastFallback=bodyDistance(actual,root)<BODY;
      if(lastFallback){
        // Use a head-height eye in a fully compressed corner, provided its
        // sphere fits. Never expand a minimum arm through a nearby wall.
        closeLens.copy(actual);
        for(let lift=.95;lift>.15;lift-=.2){
          endpoint.set(pivot.x+Math.sin(yaw)*.07,pivot.y+lift,pivot.z+Math.cos(yaw)*.07);
          sweep(pivot,endpoint,rad,world,root.y,result);
          if(!result.obstacle){closeLens.copy(result.end);break;}
        }
        actual.copy(closeLens);
      }
      arm=pivot.distanceTo(actual);
      fade.value=lastFallback?Math.min(1,fade.value+factor(32,dt)):fade.value*(1-factor(12,dt));
      mode=lastFallback||(picked>=0&&next!=='Boat'&&next!=='Boss Encounter'&&next!=='Lock-On')?'Tight Space':next;
      const lead=(next==='Sprinting'&&velocity)?Math.min(1.0,Math.hypot(velocity.x,velocity.z)*.18):0;
      aim.set(rootFocus.x-Math.cos(yaw)*side+Math.sin(yaw)*lead,
        anchorY+1.42,rootFocus.z+Math.sin(yaw)*side+Math.cos(yaw)*lead);
      if(target){
        aim.x+=(target.x-aim.x)*.31;
        aim.y+=(target.y-aim.y)*.36;
        aim.z+=(target.z-aim.z)*.31;
      }
      if(lastFallback)aim.set(actual.x+Math.sin(yaw)*4,actual.y-Math.tan(pt)*2,actual.z+Math.cos(yaw)*4);
      if(actual.distanceToSquared(aim)<.002)aim.z+=.2;
      if(Math.abs(lensFov-camera.fov)>.015){camera.fov=lensFov;camera.updateProjectionMatrix();}
      camera.position.copy(actual);
      camera.lookAt(aim);
      initialized=true;
      return true;
    }

    // Land rig: choose a safe *position*, then move the lens through free space.
    // The navigation solver never owns yaw input or the character's movement axes.
    const positions = [[0,0,1], [0,0,0], [0,0,-1], [0,.48,1], [0,-.42,1],
      [.29,0,1],[-.29,0,1],[.55,.32,.5],[-.55,.32,.5],[.9,-.20,.5],[-.9,-.20,.5],
      [1.22,.30,0],[-1.22,.30,0],[1.56,.44,0],[-1.56,.44,0],
      [2.06,.08,0],[-2.06,.08,0],[Math.PI,.12,0]];
    const goal=new T.Vector3(), free=new T.Vector3(), chosen=new T.Vector3(), step=new T.Vector3();
    const eye=new T.Vector3(), leg=new T.Vector3(), lensVel=new T.Vector3();
    const head=new T.Vector3(), torso=new T.Vector3(), previousRoot=new T.Vector3();
    const localGoal=new T.Vector3(), safeStep=new T.Vector3(), visibleStep=new T.Vector3();
    const priorView=new T.Quaternion();
    let activeSolver='authored', landRig='open', landCandidates=0, committed=0;
    let openTime=0, holdTime=0, replanAfter=0, hadRoot=false, eyeMode=false;
    function resetLand(){
      committed=0;openTime=0;holdTime=0;replanAfter=0;hadRoot=false;eyeMode=false;landCandidates=0;landRig='open';lensVel.set(0,0,0);
    }

    function roomAt(p,radius,world,feet){
      for(const b of boxes){
        if(p.x<b.minx-radius||p.x>b.maxx+radius||p.z<b.minz-radius||p.z>b.maxz+radius||
           p.y<b.miny-radius||p.y>b.maxy+radius)continue;
        if(clearance(p.x,p.y,p.z,b,radius)<.002)return false;
      }
      if(world?.surface){
        world.surface(p.x,p.z,feet,surface);
        if(p.y<surface.y+radius+.002||p.y>surface.ceiling-radius-.002)return false;
      }
      return true;
    }

    function bodyPath(a,b,rootMin){
      const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
      const count=Math.ceil(Math.hypot(dx,dy,dz)/.095);
      for(let i=1;i<count;i++){
        const t=i/count;
        leg.lerpVectors(a,b,t);
        if(bodyDistance(leg,rootMin)<BODY+.012)return false;
      }
      return bodyDistance(b,rootMin)>=BODY;
    }

    function connected(a,b,rootMin,radius,world){
      return sweepRoute(a,b,rootMin,radius,world)&&bodyPath(a,b,rootMin);
    }
    function sweepRoute(a,b,rootMin,radius,world){
      sweep(a,b,radius,world,rootMin.y,result);
      return !result.obstacle&&roomAt(b,radius,world,rootMin.y);
    }

    function followLand({root,yaw,pitch,distance=3.6,dt=1/60,snap=false,world,mode:next='Exploration',
      velocity=null,target=null,offset=0,focus=null,baseFov=fov}){
      const settings=MODES[next]||MODES.Exploration;
      dt=clamp(dt,0,.080);
      const joining=handoff&&actual.distanceToSquared(root)<100;
      if(!initialized&&!joining||actual.distanceToSquared(root)>196||hadRoot&&previousRoot.distanceToSquared(root)>36)snap=true;
      if(snap){resetLand();softenedY=(focus||root).y;}
      else if(joining)softenedY=(focus||root).y;
      handoff=false;
      previousRoot.copy(root);hadRoot=true;requested=next;
      const focusRoot=focus||root;
      softenedY+=(focusRoot.y-softenedY)*factor(17,dt);
      const py=clamp(softenedY,focusRoot.y-.30,focusRoot.y+.30);
      pivot.set(focusRoot.x,py+1.30,focusRoot.z);
      head.set(root.x,root.y+1.77,root.z);
      torso.set(root.x,root.y+1.06,root.z);
      const dist=distance*settings[0], side=settings[2]+offset;
      const pt=clamp(pitch,-.34,1.13);
      const targetFov=baseFov+settings[1];
      const lensFov=snap?targetFov:camera.fov+(targetFov-camera.fov)*factor(7,dt);
      // Circumscribe the camera and near-plane corners, independent of aspect.
      const rad=Math.max(.24,Math.hypot(camera.near,camera.near*Math.tan(lensFov*Math.PI/360)*Math.hypot(1,camera.aspect))+.034);
      lastRadius=rad;
      boxes.length=0;
      world?.collect?.(root.x,root.y,root.z,Math.max(dist+2,Math.min(14,actual.distanceTo(root)+.45)),boxes);
      landCandidates=0;
      const keep=!snap&&(initialized||joining)&&!eyeMode&&roomAt(actual,rad,world,root.y);
      if(keep&&bodyDistance(actual,root)<BODY){
        // Sîn can walk into the last valid camera position near a corner.
        // Eject locally from the body capsule instead of switching sides.
        const baseY=clamp(actual.y,root.y+.20,root.y+2.25);
        const dx=actual.x-root.x, dy=actual.y-baseY, dz=actual.z-root.z;
        const d=Math.hypot(dx,dy,dz);
        const yaw0=d>.001?Math.atan2(dx,dz):yaw+Math.PI;
        const rise=d>.001?dy*(BODY+.028)/d:0;
        const r=Math.sqrt((BODY+.028)**2-rise*rise);
        let nearest=.38**2;
        for(const side of [0,.15,-.15,.30,-.30]){
          localGoal.set(root.x+Math.sin(yaw0+side)*r,baseY+rise,root.z+Math.cos(yaw0+side)*r);
          const move=localGoal.distanceToSquared(actual);
          if(move<nearest&&sweepRoute(actual,localGoal,root,rad,world)){
            nearest=move;safeStep.copy(localGoal);
          }
        }
        if(nearest<.38**2){actual.copy(safeStep);lensVel.set(0,0,0);}
      }
      const wasValid=keep&&bodyDistance(actual,root)>=BODY;
      let best=-Infinity,winner=-1,winnerLength=0,hit=null;
      function candidate(i, direct=false) {
        landCandidates++;
        const [az,h,rail]=positions[i];
        const cy=yaw+az, d=dist*Math.cos(pt), s=side*rail;
        goal.set(pivot.x-Math.sin(cy)*d-Math.cos(cy)*s,
          pivot.y+dist*Math.sin(pt)+h,pivot.z-Math.cos(cy)*d+Math.sin(cy)*s);
        if(direct)desired.copy(goal);
        sweep(pivot,goal,rad,world,root.y,result);
        const sourceHit=result.obstacle;
        free.copy(result.end);
        const len=pivot.distanceTo(free);
        if(!roomAt(free,rad,world,root.y)||bodyDistance(free,root)<BODY+.018)return 0;
        const clear=!sourceHit && len>dist-.04;
        if(!direct||!clear||target){
          // Two differently placed visibility probes prevent choosing a shot
          // that can see the anchor but buries most of the hero behind a jamb.
          sweep(free,head,.035,world,root.y,result);
          const headClear=!result.obstacle;
          sweep(free,torso,.03,world,root.y,result);
          const torsoClear=!result.obstacle;
          if(!headClear&&!torsoClear)return 0;
          let vis=(headClear?.47:0)+(torsoClear?.31:0);
          if(target){sweep(free,target,.035,world,root.y,result);if(!result.obstacle)vis+=.55;}
          score(vis);
        }else score(.78);
        function score(vis){
          const continuity=wasValid?Math.min(3,actual.distanceTo(free))*.22:0;
          const hold=i===committed&&holdTime>0?.52:0;
          const desirability=Math.min(dist,len)*1.08+vis-Math.abs(az)*1.03-Math.abs(h)*.38-
            (rail<0?.32:rail===0?.08:0)-continuity+hold;
          if(desirability>best){best=desirability;winner=i;winnerLength=len;hit=sourceHit;chosen.copy(free);}
        }
        return clear?2:1;
      }
      const clearPreferred=candidate(0,true)===2;
      openTime=clearPreferred?openTime+dt:0;
      holdTime=Math.max(0,holdTime-dt);
      replanAfter=Math.max(0,replanAfter-dt);
      if(!clearPreferred||committed!==0&&openTime<.23){
        const retained=committed===0?false:candidate(committed);
        // Revalidate both the default and the current route every step. Scan
        // the fan only on entry, periodically, or when the route stops fitting.
        if(snap||!retained||replanAfter===0){
          for(let i=1;i<positions.length;i++)if(i!==committed)candidate(i);
          replanAfter=.11;
        }
      }
      if(winner>=0&&winner!==committed){committed=winner;holdTime=.32;}
      lastObstacle=hit;lastFallback=false;
      const priorEye=eyeMode;
      eyeMode=false;
      if(winner>=0){
        if(priorEye&&!snap&&roomAt(actual,rad,world,root.y)){
          // Keep Sîn hidden until a swept exit has moved the lens fully
          // outside the body. Opening a pocket must not cut across the room.
          const escape=step.copy(chosen).sub(actual).clampLength(0,dt*11).add(actual);
          if(sweepRoute(actual,escape,root,rad,world))actual.copy(escape);
          else{
            escape.copy(pivot).sub(actual).clampLength(0,dt*9).add(actual);
            if(sweepRoute(actual,escape,root,rad,world))actual.copy(escape);
          }
          eyeMode=bodyDistance(actual,root)<BODY;
          lastFallback=eyeMode;
          lensVel.set(0,0,0);
        }else if(wasValid){
          // Root-relative velocity feed-forward is bounded. A gently
          // velocity-damped free-space move eases out of a corner, never through it.
          const opening=winnerLength>pivot.distanceTo(actual)+.12;
          const rate=opening?8.2:16;
          step.copy(chosen).sub(actual).multiplyScalar(rate);
          if(velocity&&next!=='Dodging'&&next!=='Jumping'){
            step.x+=clamp(velocity.x,-3,3)*.20;
            step.z+=clamp(velocity.z,-3,3)*.20;
          }
          lensVel.lerp(step,factor(opening?12:23,dt));
          const maxDelta=Math.min(chosen.distanceTo(actual),dt*(opening?13:22));
          step.copy(lensVel).clampLength(0,maxDelta).add(actual);
          const seesHero=p=>sweepRoute(p,head,root,.04,world)||sweepRoute(p,torso,root,.035,world);
          if(connected(actual,step,root,rad,world)&&seesHero(step))actual.copy(step);
          else{
            // A safe destination is not a safe one-frame move. When a pillar
            // occludes the hero or a chord hits geometry, orbit locally around
            // the body rather than teleporting to a distant visible endpoint.
            // A transient loss of line of sight is safer than jumping the view.
            const shell=Math.hypot(actual.x-pivot.x,actual.z-pivot.z);
            const a=Math.atan2(actual.x-pivot.x,actual.z-pivot.z);
            const b=Math.atan2(chosen.x-pivot.x,chosen.z-pivot.z);
            const turn=angle(b-a), turnStep=clamp(turn,-6*dt,6*dt);
            const moveLimit=dt*14, y=actual.y+(chosen.y-actual.y)*factor(11,dt);
            const rAim=Math.hypot(chosen.x-pivot.x,chosen.z-pivot.z);
            const radiusStep=clamp(rAim-shell,-8*dt,8*dt);
            let safeScore=-Infinity, visibleScore=-Infinity;
            function route(az,r,height,preference=0){
              localGoal.set(pivot.x+Math.sin(a+az)*Math.max(.10,r),height,pivot.z+Math.cos(a+az)*Math.max(.10,r));
              localGoal.sub(actual).clampLength(0,moveLimit).add(actual);
              if(localGoal.distanceToSquared(actual)<1e-9||!connected(actual,localGoal,root,rad,world))return;
              const score=-localGoal.distanceTo(chosen)+preference;
              if(score>safeScore){safeScore=score;safeStep.copy(localGoal);}
              if(score>visibleScore&&seesHero(localGoal)){visibleScore=score;visibleStep.copy(localGoal);}
            }
            route(turnStep,shell+radiusStep,y,.04);
            route(turnStep,shell,y);
            route(turnStep*.65,shell-8*dt,y,.02);
            route(turnStep*.65,shell+8*dt,y);
            route(0,shell-8*dt,y);
            route(0,shell,y+6*dt);
            route(-turnStep*.75,shell,y,-.12);
            // An already obscured position must be allowed to move through
            // temporary occlusion, but keep a clear route whenever one fits.
            if(visibleScore>-Infinity)actual.copy(visibleStep);
            else if(safeScore>-Infinity)actual.copy(safeStep);
            lensVel.set(0,0,0);
          }
        }else{actual.copy(chosen);lensVel.set(0,0,0);}
      }else{
        // No third-person shot fits: a validated eye pocket is preferable
        // to pushing the lens through the wall or drawing Sîn over the view.
        let found=false;
        for(const y of [1.80,1.58,1.33,1.08]){
          for(const t of [.12,0,-.10]){
            eye.set(root.x+Math.sin(yaw)*t,root.y+y,root.z+Math.cos(yaw)*t);
            if(roomAt(eye,rad,world,root.y)&&sweepRoute(pivot,eye,root,rad,world)){found=true;break;}
          }
          if(found)break;
        }
        if(found&&!wasValid)actual.copy(eye);
        else if(!wasValid&&!found){
          // Extremely low ceilings may make the stock near plane impossible.
          // Keep the actual geometric check and search below the old pivot.
          // This does not invent a minimum distance through a wall.
          for(const y of [.95,.73,.50,.34]){
            eye.set(root.x,root.y+y,root.z);
            if(roomAt(eye,rad,world,root.y)){actual.copy(eye);found=true;break;}
          }
          if(!found&&snap)actual.copy(pivot);
        }
        eyeMode=!wasValid||bodyDistance(actual,root)<BODY;
        lastFallback=eyeMode;
        lastObstacle=eyeMode?'eye pocket':lastObstacle||'occluded';
        lensVel.set(0,0,0);
      }
      eyeFade.value=eyeMode?1:eyeFade.value*(1-factor(priorEye?18:13,dt));
      fade.value=0;
      arm=pivot.distanceTo(actual);
      landRig=eyeMode?'eye':winner>0||!clearPreferred?'constrained':openTime<.23?'recovering':'open';
      mode=(landRig==='constrained'||eyeMode)&&next!=='Lock-On'&&next!=='Boss Encounter'?'Tight Space':next;
      const lead=(next==='Sprinting'&&velocity)?Math.min(.78,Math.hypot(velocity.x,velocity.z)*.14):0;
      const lateral=eyeMode?0:clamp((actual.x-pivot.x)*-Math.cos(yaw)+(actual.z-pivot.z)*Math.sin(yaw),-Math.abs(side),Math.abs(side));
      aim.set(focusRoot.x-Math.cos(yaw)*lateral+Math.sin(yaw)*lead,py+1.43,focusRoot.z+Math.sin(yaw)*lateral+Math.cos(yaw)*lead);
      if(target&&!eyeMode){
        aim.x+=(target.x-aim.x)*.31;aim.y+=(target.y-aim.y)*.36;aim.z+=(target.z-aim.z)*.31;
      }
      if(eyeMode)aim.set(actual.x+Math.sin(yaw)*4,actual.y-Math.tan(pt)*2,actual.z+Math.cos(yaw)*4);
      if(actual.distanceToSquared(aim)<.002)aim.z+=.2;
      if(Math.abs(lensFov-camera.fov)>.01){camera.fov=lensFov;camera.updateProjectionMatrix();}
      priorView.copy(camera.quaternion);
      camera.position.copy(actual);camera.lookAt(aim);
      // Moving geometry can invalidate every reachable point in one frame.
      // If safety forces a relocation or a switch from the eye pocket, bound
      // the view turn as well; never feed this presentation angle to controls.
      if(!snap) {
        const delta=priorView.angleTo(camera.quaternion);
        const maxTurn=dt*(wasValid&&!priorEye?13:9);
        if(delta>maxTurn) camera.quaternion.slerp(priorView,1-maxTurn/delta);
      }
      initialized=true;
      return true;
    }

    function follow(opts){
      const boat=opts.mode==='Boat';
      const nextSolver=boat?'boat':'adaptive';
      if(activeSolver!==nextSolver){
        if(activeSolver!=='authored'){handoff=initialized;initialized=false;}
        resetLand();picked=-1;age=0;eyeFade.value=0;
        activeSolver=nextSolver;
      }
      return boat?followBoat(opts):followLand(opts);
    }

    function pose(position,target,state='Cinematic') {
      mode=requested=state; activeSolver='authored'; resetLand();
      initialized=false;handoff=true;picked=-1;age=0;actual.copy(position);
      fade.value=0;eyeFade.value=0;lastObstacle=null;lastFallback=false;
      camera.position.copy(position);
      if(target)camera.lookAt(target);
      if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
    }

    function adopt(source,state='Cinematic') {
      pose(source.position,null,state);
      camera.quaternion.copy(source.quaternion);
    }
    function capture() {
      authored.copy(camera,false);
      return authored;
    }
    function clipDraft(source,root,world) {
      const y=root.y+1.30;
      pivot.set(root.x,y,root.z);
      const radius=Math.max(.24,Math.hypot(camera.near,camera.near*Math.tan(camera.fov*Math.PI/360)*Math.hypot(1,camera.aspect))+.025);
      boxes.length=0;
      world?.collect?.(root.x,root.y,root.z,pivot.distanceTo(source.position)+radius,boxes);
      sweep(pivot,source.position,radius,world,root.y,result);
      if(bodyDistance(result.end,root)>=BODY)source.position.copy(result.end);
    }

    function authoredFollow(opts,source) {
      const d=forward.copy(source.position).sub(opts.root);
      d.y-=1.30;
      return follow({...opts,yaw:Math.atan2(-d.x,-d.z),pitch:Math.atan2(d.y,Math.hypot(d.x,d.z)),
        distance:Math.max(2.3,d.length()),target:opts.target});
    }
    const diagnostics=()=>({mode,requested,pivot:pivot.toArray(),desired:desired.toArray(),actual:camera.position.toArray(),
      target:aim.toArray(),obstacle:lastObstacle,radius:lastRadius,fallback:lastFallback,arm,objects:boxes.length,fov:camera.fov,solver:activeSolver,rig:activeSolver==='adaptive'?landRig:null,candidates:landCandidates});
    return {follow,autoHeading,proposal,clipDraft,bindModel,capture,pose,adopt,authoredFollow,diagnostics,
      reset(){initialized=false;handoff=false;picked=-1;age=0;manualHold=0;activeSolver='authored';resetLand();eyeFade.value=0;}};
  }

  const api={create,modeFor,boxIndex,clearance,sweepBox,bodyDistance};
  global.SinCamera=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
