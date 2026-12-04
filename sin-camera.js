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
    const fade={value:0}, seenMaterials=new WeakSet();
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
            shader.fragmentShader='uniform float sinLensFade;\n'+shader.fragmentShader.replace(
              '#include <clipping_planes_fragment>',
              '#include <clipping_planes_fragment>\nif(sinLensFade>0.0){float cover=sinLensFade*(1.0-smoothstep(0.40,1.25,length(vViewPosition)));if(cover>fract(dot(floor(gl_FragCoord.xy),vec2(0.75487766,0.5698403)))) discard;}'
            );
          };
          mat.customProgramCacheKey=()=>key+'|sin-lens-fade-v1';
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

    function follow({ root, yaw, pitch, distance=3.6, dt=1/60, snap=false, world, mode:next='Exploration',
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

    function pose(position,target,state='Cinematic') {
      mode=requested=state;
      initialized=false;handoff=true;picked=-1;age=0;actual.copy(position);
      fade.value=0;lastObstacle=null;lastFallback=false;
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
      target:aim.toArray(),obstacle:lastObstacle,radius:lastRadius,fallback:lastFallback,arm,objects:boxes.length,fov:camera.fov});
    return {follow,autoHeading,proposal,clipDraft,bindModel,capture,pose,adopt,authoredFollow,diagnostics,
      reset(){initialized=false;handoff=false;picked=-1;age=0;manualHold=0;}};
  }

  const api={create,modeFor,boxIndex,clearance,sweepBox,bodyDistance};
  global.SinCamera=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
