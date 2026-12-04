/* U5 — seven authored gateways on the kingdom's existing gate landmarks. */
(function(root) {
  'use strict';
  const BASE = 'assets/irkalla/u5/';
  const OPEN_DISTANCE = 31, CLOSE_DISTANCE = 44, DETAIL_IN = 114, DETAIL_OUT = 158;
  const MOTIONS = ['Open_Inward','Close_Inward','Open_Outward','Close_Outward'];
  // Metres in the uploaded models: façade width/height/depth, hinge x and sill height.
  const SOURCE = [
    [5.40,4.99,1.47,.704,.560], [5.53,4.87,1.56,.861,.490], [4.98,5.03,1.43,.844,.333],
    [5.25,4.66,1.43,.966,.315], [5.78,6.04,1.69,1.001,.613], [6.30,5.82,1.60,1.001,.543],
    [9.19,6.50,1.75,.966,.683]
  ];
  const HEIGHT = [22,22,23,22,25,25,29];
  const WALL = 'Sacred_Tree_Procession_Wall', RELIEF = 'Winged_Sun_Relief_Wall', TOWER = 'Battered_Corner_Tower';
  const STANDARD = 'Crimson_Sun_Standard', FIRE = 'Brazier_With_Fire', COLUMN = 'Column_Broken_Tall';
  const clamp = (t,a,b) => Math.min(b,Math.max(a,t));
  const lerp = (a,b,t) => a+(b-a)*t;
  const smooth = (a,b,t) => { t=clamp((t-a)/(b-a),0,1);return t*t*(3-2*t); };
  const prefix = index => 'Gate_' + String(index).padStart(2,'0') + '_';
  const rotate = (yaw,x,z) => [x*Math.cos(yaw)+z*Math.sin(yaw),z*Math.cos(yaw)-x*Math.sin(yaw)];
  function dimensions(index) {
    const [w,h,d,hinge,sill] = SOURCE[index-1];
    const sx = 36/w, sy = HEIGHT[index-1]/h, sz = 7.7/d;
    return { sx,sy,sz, opening:hinge*sx, sill, hinge };
  }
  function exclusions(I) {
    const gates=I.PLAN.landmarks.gates.map(g=>({...g,c:Math.cos(g.yaw),s:Math.sin(g.yaw)}));
    const spine=I.PATHS.filter(p=>p.id.startsWith('U5-')).flatMap((p,i)=>i ? p.pts.slice(1) : p.pts.slice(2));
    const segments=spine.slice(1).map(([x,z],i)=>{
      const [ax,az]=spine[i], dx=x-ax,dz=z-az;
      return {ax,az,dx,dz,len2:dx*dx+dz*dz};
    });
    return (x,z,pad=0)=>{
      for (const g of gates) {
        const dx=x-g.x,dz=z-g.z, u=dx*g.c-dz*g.s,v=dx*g.s+dz*g.c;
        if (Math.hypot(Math.max(Math.abs(u)-19,0),Math.max(Math.abs(v)-24,0)) < pad+2) return true;
      }
      for (const {ax,az,dx,dz,len2} of segments) {
        const sx=x-ax,sz=z-az,t=clamp((sx*dx+sz*dz)/len2,0,1);
        if (Math.hypot(sx-t*dx,sz-t*dz)<11+pad) return true;
      }
      return false;
    };
  }
  function roadPlan(I,T) {
    const path = I.PATHS.filter(p=>p.id.startsWith('U5-')).flatMap((p,i)=>i ? p.pts.slice(1) : p.pts);
    const [x0,z0] = path.at(-1);
    const [x1,z1] = I.PATHS.find(p=>p.id==='U6-ramp').pts[1];
    path.push([lerp(x0,x1,.27),lerp(z0,z1,.27),0,14]);
    const xmin = Math.floor(Math.min(...path.map(p=>p[0]))-16), zmin = Math.floor(Math.min(...path.map(p=>p[1]))-16);
    const w = Math.ceil(Math.max(...path.map(p=>p[0]))+16-xmin), d = Math.ceil(Math.max(...path.map(p=>p[1]))+16-zmin);
    const n = 512, bytes = new Uint8Array(n*n*4);
    for (let k=1; k<path.length; k++) {
      const [ax,az,,aw] = path[k-1], [bx,bz,,bw] = path[k], dx=bx-ax,dz=bz-az, len2=dx*dx+dz*dz;
      const i0=clamp(Math.floor((Math.min(ax,bx)-15-xmin)/w*n),0,n-1), i1=clamp(Math.ceil((Math.max(ax,bx)+15-xmin)/w*n),0,n-1);
      const j0=clamp(Math.floor((Math.min(az,bz)-15-zmin)/d*n),0,n-1), j1=clamp(Math.ceil((Math.max(az,bz)+15-zmin)/d*n),0,n-1);
      for (let j=j0; j<=j1; j++) for (let i=i0; i<=i1; i++) {
        const x=xmin+(i+.5)/n*w,z=zmin+(j+.5)/n*d;
        const t=clamp(((x-ax)*dx+(z-az)*dz)/len2,0,1);
        const dist=Math.hypot(x-ax-t*dx,z-az-t*dz), half=clamp(lerp(aw,bw,t)*.56,6.5,11.2);
        const alpha=(1-smooth(half+.3,half+2.4,dist))*.97;
        const edge=smooth(half-1.9,half-.6,dist)*(1-smooth(half+.4,half+1.25,dist));
        const offset=(j*n+i)*4;
        bytes[offset+1]=Math.max(bytes[offset+1],Math.round(edge*240));
        bytes[offset+3]=Math.max(bytes[offset+3],Math.round(alpha*255));
      }
    }
    const plan = new T.DataTexture(bytes,n,n);
    plan.magFilter=T.LinearFilter; plan.minFilter=T.LinearMipmapLinearFilter; plan.generateMipmaps=true; plan.needsUpdate=true;
    return { plan, planRect:[xmin,zmin,w,d] };
  }

  function create(T,ctx) {
    const I=root.SinIrkalla, assets=root.SinIrkallaAssets, floor=(x,z)=>I.sampleGrid(ctx.grid,x,z);
    const group=new T.Group(); group.name='U5_Seven_Gates';
    const actor=I.PLAN.landmarks.gates.map(g=>{
      const fit=dimensions(g.index), anchor=new T.Group();
      anchor.name=g.id; anchor.position.set(g.x,floor(g.x,g.z)-fit.sill*fit.sy+.025,g.z);
      anchor.rotation.y=g.yaw+Math.PI; anchor.scale.set(fit.sx,fit.sy,fit.sz);
      group.add(anchor);
      return {g,fit,anchor,detail:null,far:null,pending:null,mixer:null,clips:new Map(),
        hinges:[],doors:[],target:false,fraction:0,side:'Inward',active:null};
    });
    const boxes=[], props=[], batches=[], held=[], warm=new Set(), flame=new Map();
    const curtains=actor.flatMap(a=>a.g.walls);
    const worldFrustum=new T.Frustum(), view=new T.Matrix4(), sphere=new T.Sphere();
    const eye=new T.Vector3(), p=new T.Vector3(), scale=new T.Vector3(), q=new T.Quaternion(), transform=new T.Matrix4();
    const up=new T.Vector3(0,1,0);
    const state={phase:'idle',detailed:[],walls:0,shown:0,error:null};
    let loadJob=null, loader=null, shared=null, lodGeo=null, mask=null, disposed=false, active=false, epoch=0, time=0, clock=0;
    let xFocus=0,zFocus=0;
    const url=path=>root.__sinAsset ? root.__sinAsset(path) : path;
    function addProp(name,x,y,z,yaw,w,h,d,coarse=false) { props.push({name,x,y,z,yaw,w,h,d,coarse}); }
    function localGate(g,x,z) { return rotate(-g.yaw,x-g.x,z-g.z); }
    function mountProps() {
      for (const {g,fit} of actor) {
        g.walls.forEach((wall,i)=>{
          const side=i===0 ? -1 : 1, len=wall.hx*2, h=wall.y1-wall.y0;
          const count=Math.ceil(len/19), span=len/count;
          for (let j=0;j<count;j++) {
            const along=side*(-len/2+span*(j+.5)), [dx,dz]=rotate(wall.yaw,along,0);
            addProp(j===0 && (g.index===1 || g.index===7) ? RELIEF : WALL,wall.cx+dx,wall.y0,wall.cz+dz,
              wall.yaw+Math.PI,span+1.5,h,4.8);
          }
          const [dx,dz]=rotate(wall.yaw,side*(wall.hx-.8),0), x=wall.cx+dx,z=wall.cz+dz;
          addProp(TOWER,x,Math.min(floor(x,z)-1.8,wall.y0+2),z,wall.yaw+Math.PI,7.2,h+2.5,7);
          const [ex,ez]=rotate(wall.yaw,side*(wall.hx+11),0);
          const endX=wall.cx+ex,endZ=wall.cz+ez, endFloor=floor(endX,endZ);
          if (endFloor > .3) {
            const bottom=Math.min(endFloor-2,wall.y0);
            addProp(WALL,endX,bottom,endZ,wall.yaw+Math.PI,23,Math.max(11,wall.y1-bottom-3),4.8);
            boxes.push(box(endX,endZ,11.5,2.15,bottom,Math.max(endFloor+5,wall.y1-3),wall.yaw,'u5-return'));
          }
        });
        for (const side of [-1,1]) {
          const details = [1,4,7].includes(g.index) || side===-1;
          if (!details) continue;
          const [dx,dz]=rotate(g.yaw,side*Math.max(12,fit.opening+4),-8.5);
          const x=g.x+dx,z=g.z+dz,y=floor(x,z);
          addProp(FIRE,x,y-.2,z,g.yaw+.25*side,2.05,3.15,2.05);
          boxes.push(box(x,z,.82,.82,y-.25,y+1.48,g.yaw,'u5-brazier'));
        }
        if ([2,4,6].includes(g.index)) {
          const [dx,dz]=rotate(g.yaw,14,-2.6);
          addProp(STANDARD,g.x+dx,g.y+4,g.z+dz,g.yaw+Math.PI,3.5,8.6,.66);
        }
        if (g.index===7) {
          const [dx,dz]=rotate(g.yaw,-13,-15);
          addProp(COLUMN,g.x+dx,floor(g.x+dx,g.z+dz)-.32,g.z+dz,g.yaw,1.5,3.4,1.47);
        }
      }
      const paths=I.PATHS.filter(p=>p.id.startsWith('U5-'));
      for (const index of [1,4,7]) {
        const points=paths[index-1].pts, [x,z,,width]=points.at(-1), [a,b]=points.at(-2);
        const length=Math.hypot(x-a,z-b), sx=(x-a)/length,sz=(z-b)/length;
        for (const side of [-1,1]) {
          const px=x-sx*16+sz*width*.72*side,pz=z-sz*16-sx*width*.72*side;
          const levels=[-6,0,6].map(d=>floor(px+sx*d,pz+sz*d));
          const low=Math.min(...levels), high=Math.max(...levels);
          if (high-low>3.2) continue;
          // Short retaining returns flank the processional approach. Follow its
          // grade with the existing rubble-stone wall rather than flattening it.
          const yaw=Math.atan2(-sz,sx)+(side>0?Math.PI:0);
          addProp(WALL,px,low-.8,pz,yaw,13,high-low+2.4,1.8,true);
          boxes.push(box(px,pz,6.2,.65,low-.8,high+1.5,yaw,'u5-road-return'));
        }
      }
    }
    function box(cx,cz,hx,hz,y0,y1,yaw,tag) { return {cx,cz,hx,hz,y0,y1,yaw,c:Math.cos(yaw),s:Math.sin(yaw),tag}; }
    mountProps();

    function disposeModel(scene, materials=true) {
      const seen=new Set(), maps=new Set();
      scene.traverse(o=>{
        if (!o.isMesh) return;
        seen.add(o.geometry);
        if (materials) for (const m of [o.material].flat()) {
          seen.add(m);
          for (const value of Object.values(m)) if (value?.isTexture) maps.add(value);
        }
      });
      for (const value of seen) value.dispose();
      for (const value of maps) value.dispose();
    }
    function assign(scene, library) {
      const discarded=new Set();
      const swap=m=>{
        const material=library.get(m.name);
        if (!material) throw Error('U5 material missing: '+m.name);
        discarded.add(m); return material;
      };
      scene.traverse(o=>{ if (o.isMesh) o.material=Array.isArray(o.material) ? o.material.map(swap) : swap(o.material); });
      for (const m of discarded) m.dispose();
    }
    function kitMaterials(scene) {
      const found=new Map();
      scene.traverse(o=>{ if (o.isMesh) for (const m of [o.material].flat()) found.set(m.name,m); });
      return found;
    }
    function batchProps(walls,furniture,low) {
      for (const name of new Set(props.map(p=>p.name))) {
        const entries=props.filter(p=>p.name===name);
        const source=walls.getObjectByName(name)||furniture.getObjectByName(name);
        const lo=low.getObjectByName(name);
        const sourceBox=new T.Box3().setFromObject(source,true);
        const size=sourceBox.getSize(new T.Vector3()), offset=sourceBox.getCenter(new T.Vector3());
        const origin=source.getWorldPosition(new T.Vector3());
        offset.sub(origin); offset.y=sourceBox.min.y-origin.y;
        const tiers=lo ? [source,lo] : [source];
        for (const [level,template] of tiers.entries()) {
          const inv=template.matrixWorld.clone().invert();
          template.traverse(o=>{
            if (!o.isMesh) return;
            const matrix=inv.clone().multiply(o.matrixWorld);
            const mesh=new T.InstancedMesh(o.geometry,o.material,entries.length);
            mesh.name='U5_'+name+'_LOD'+level; mesh.count=0; mesh.visible=false;
            mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.receiveShadow=true; mesh.userData.noReflect=true;
            for (const m of [o.material].flat()) if (m.name.startsWith('Fire_Emissive')) flame.set(m,m.emissiveIntensity);
            const nodes=entries.map(pr=>{
              const sx=pr.w/size.x,sy=pr.h/size.y,sz=pr.d/size.z;
              const [ox,oz]=rotate(pr.yaw,offset.x*sx,offset.z*sz);
              p.set(pr.x-ox,pr.y-offset.y*sy,pr.z-oz);
              const model=new T.Matrix4().compose(p,q.setFromAxisAngle(up,pr.yaw),scale.set(sx,sy,sz)).multiply(matrix);
              return {...pr,model,r:Math.hypot(pr.w,pr.h,pr.d)*.54};
            });
            batches.push({mesh,nodes,level,hasLow:!!lo,visible:null});
            group.add(mesh);
          });
        }
      }
      state.walls=props.filter(p=>p.name===WALL || p.name===RELIEF).length;
    }
    function releaseDetail(a) {
      if (!a.detail) return;
      a.mixer.stopAllAction(); a.mixer.uncacheRoot(a.detail);
      disposeModel(a.detail,false); a.detail.removeFromParent(); a.detail=null;
      a.hinges.length=0; a.doors.length=0; a.active=null; a.mixer=null; a.clips.clear();
      a.target=false; a.fraction=0;
      if (a.far) a.far.visible=true;
    }
    function retire() {
      epoch++;
      for (const a of actor) { releaseDetail(a); a.far?.removeFromParent(); a.far=null; a.pending=null; }
      for (const b of batches.splice(0)) { b.mesh.dispose(); b.mesh.removeFromParent(); }
      if (shared) {
        disposeModel(shared.materials);
        disposeModel(shared.horizon,false);
        for (const obj of shared.detached) disposeModel(obj,false);
      }
      if (lodGeo) disposeModel(lodGeo,false);
      shared=null; lodGeo=null; flame.clear();
      ctx.material().userData.setU5Ground(null);
      mask?.plan.dispose(); mask=null;
      for (const key of held.splice(0)) assets.release(key);
      group.removeFromParent(); warm.clear(); state.detailed=[]; state.shown=0;
    }
    async function load() {
      state.phase='loading'; state.error=null;
      const ticket=epoch, renderer=ctx.renderer();
      loader=await assets.gltfLoader(T,renderer);
      if (ticket!==epoch || disposed) return;
      const hold=(key,promise)=>{held.push(key);return promise;};
      const results=await Promise.allSettled([
        ...['materials','horizon','wall-lod'].map(n=>loader.loadAsync(url(BASE+n+'.glb'))),
        hold('city-walls',assets.cityModel(T,renderer,'walls')),
        hold('city-furniture',assets.cityModel(T,renderer,'furniture')),
        hold('city-atlas',assets.cityAtlas(T)),
        hold('city-reliefs',assets.cityReliefs(T))
      ]);
      const [materials,horizon,low,walls,furniture,atlas]=results.map(r=>r.value);
      if (disposed || !active || results.some(r=>r.status==='rejected')) {
        for (const g of [materials,horizon,low]) if (g) disposeModel(g.scene);
        if (!disposed && active) throw results.find(r=>r.status==='rejected').reason;
        retire(); if (!disposed) state.phase='idle'; return;
      }
      shared={materials:materials.scene,horizon:horizon.scene,library:kitMaterials(materials.scene),detached:[]};
      lodGeo=low.scene;
      assign(horizon.scene,shared.library);
      assign(lodGeo,kitMaterials(walls.scene));
      lodGeo.updateMatrixWorld(true);
      for (const a of actor) {
        const item=horizon.scene.children.find(o=>o.name.startsWith(prefix(a.g.index)));
        if (!item) throw Error('U5 missing horizon gate '+a.g.id);
        item.position.set(0,0,0); item.traverse(o=>{ if(o.isMesh) o.userData.noReflect=true; });
        a.anchor.add(item); a.far=item; shared.detached.push(item);
      }
      batchProps(walls.scene,furniture.scene,lodGeo);
      mask=roadPlan(I,T);
      ctx.material().userData.setU5Ground({...mask,atlas:atlas.texture,paving:atlas.paving});
      ctx.root.add(group); group.updateMatrixWorld(true);
      state.phase='ready'; refresh(xFocus,zFocus); cull(xFocus,zFocus,null);
    }
    function near(a) {
      const ticket=epoch;
      a.pending=loader.loadAsync(url(BASE+'gate-'+a.g.index+'.glb')).then(result=>{
        if (ticket!==epoch || !warm.has(a) || disposed) { disposeModel(result.scene); return; }
        assign(result.scene,shared.library);
        const item=result.scene.children[0];
        item.position.set(0,0,0);
        item.traverse(o=>{ if(o.isMesh) { o.receiveShadow=true; o.userData.noReflect=true; } });
        a.anchor.add(item);
        a.detail=item; a.far.visible=false;
        a.hinges=[item.getObjectByName(item.name+'_Hinge_L'),item.getObjectByName(item.name+'_Hinge_R')];
        a.mixer=new T.AnimationMixer(item);
        for (const clip of result.animations) a.clips.set(clip.name.slice(prefix(a.g.index).length),clip);
        if (a.hinges.some(h=>!h) || MOTIONS.some(m=>!a.clips.has(m))) throw Error('U5 incomplete hinges: '+a.g.id);
        applyPose(a,'Open_Inward',0);
      }).catch(error=>{ state.error=String(error); releaseDetail(a); console.error('[U5]',error); })
        .finally(()=>{if(ticket===epoch)a.pending=null;});
    }
    function refresh(x,z,retainingPlayer=false) {
      for (const a of actor) {
        const d=Math.min(Math.hypot(x-a.g.x,z-a.g.z),retainingPlayer ? Math.hypot(xFocus-a.g.x,zFocus-a.g.z) : Infinity);
        if (d < DETAIL_IN) { warm.add(a); if (!a.detail && !a.pending) near(a); }
        else if (d > DETAIL_OUT) { warm.delete(a); releaseDetail(a); }
      }
      state.detailed=actor.filter(a=>a.detail).map(a=>a.g.id);
    }
    function applyPose(a,name,fraction) {
      const clip=a.clips.get(name);
      if (!clip) return false;
      if (a.active?.getClip()!==clip) {
        a.active?.stop();
        a.active=a.mixer.clipAction(clip).reset().setLoop(T.LoopOnce,1);
        a.active.clampWhenFinished=true; a.active.play(); a.active.paused=true;
      }
      a.active.time=clamp(fraction,0,1)*clip.duration;
      a.mixer.update(0);
      for (let i=0;i<2;i++) {
        const h=a.hinges[i], {g,fit}=a;
        // GLB leaves rotate around their own hinge. A short oriented slab follows the authored pose.
        const theta=2*Math.atan2(h.quaternion.y,h.quaternion.w), signed=i===0 ? 1 : -1;
        const leaf=a.fit.opening*.98, hingeYaw=g.yaw+Math.PI, yaw=hingeYaw+theta;
        const [ox,oz]=rotate(hingeYaw,h.position.x*fit.sx,h.position.z*fit.sz);
        const [lx,lz]=rotate(yaw,signed*leaf*.5,0);
        a.doors[i]=box(g.x+ox+lx,g.z+oz+lz,leaf*.5,.28,g.y-.8,g.y+14,yaw,'u5-leaf');
      }
      return true;
    }
    function frameDoors(dt) {
      for (const a of actor) {
        if (!a.detail) continue;
        const [u,v]=localGate(a.g,xFocus,zFocus);
        const inside=Math.abs(u) < a.fit.opening+7;
        if (inside && Math.abs(v)<OPEN_DISTANCE) {
          if (a.fraction===0 && !a.target) a.side=v<=0?'Inward':'Outward';
          a.target=true;
        } else if (Math.abs(v)>CLOSE_DISTANCE || Math.abs(u)>a.fit.opening+14) a.target=false;
        if (a.target ? a.fraction>=1 : a.fraction<=0) continue;
        const motion=(a.target?'Open_':'Close_')+a.side;
        const direction=a.target?1:-1;
        a.fraction=clamp(a.fraction+direction*dt/a.clips.get(motion).duration,0,1);
        applyPose(a,motion,a.target?a.fraction:1-a.fraction);
      }
    }
    // Cull only when a complete far bounding sphere is behind the solid
    // central slab of a curtain. The crenellations, ends and apertures stay clear.
    function hiddenByCurtain(x,z,n,r) {
      for (const wall of curtains) {
        const [eu,ev]=rotate(-wall.yaw,x-wall.cx,z-wall.cz);
        const [nu,nv]=rotate(-wall.yaw,n.x-wall.cx,n.z-wall.cz);
        if (Math.abs(ev)<3 || ev*nv>=0 || Math.abs(nv)<r+3) continue;
        const t=ev/(ev-nv), margin=r*t*1.65+1;
        const top=lerp(wall.y0,wall.y1,.76), height=lerp(eye.y,n.y,t);
        if (Math.abs(lerp(eu,nu,t))+margin < wall.hx && height-margin>wall.y0 && height+margin<top) return true;
      }
      return false;
    }
    function cull(x,z,camera) {
      if (camera) {
        camera.updateMatrixWorld();
        view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(ctx.root.matrixWorld);
        worldFrustum.setFromProjectionMatrix(view);
      }
      for (const a of actor) {
        if (!a.far || a.detail) continue;
        const {g}=a;
        a.far.visible=!camera || !hiddenByCurtain(x,z,{x:g.x,y:g.y+11,z:g.z},22);
      }
      let total=0;
      for (const b of batches) {
        const shown=b.nodes.filter(n=>{
          const d=Math.hypot(x-n.x,z-n.z);
          if (b.hasLow ? b.level===0 ? n.coarse || d>103 : !n.coarse && d<=103 : d>165) return false;
          if (!camera) return true;
          p.set(n.x,n.y+n.h*.5,n.z);
          return worldFrustum.intersectsSphere(sphere.set(p,n.r)) &&
            !(d>110 && hiddenByCurtain(x,z,p,n.r));
        });
        total+=shown.length;
        if (b.visible && shown.length===b.visible.length && shown.every((n,i)=>n===b.visible[i])) continue;
        b.visible=shown; b.mesh.count=shown.length; b.mesh.visible=!!shown.length;
        shown.forEach((n,i)=>b.mesh.setMatrixAt(i,n.model));
        if (shown.length) { b.mesh.instanceMatrix.needsUpdate=true; b.mesh.computeBoundingSphere(); }
      }
      state.shown=total;
    }
    const distance=(x,z)=>Math.min(...actor.map(a=>Math.hypot(x-a.g.x,z-a.g.z)));
    function residency(x,z,retainingPlayer=false) {
      const d=Math.min(distance(x,z),retainingPlayer ? distance(xFocus,zFocus) : Infinity);
      if (d<340) {
        active=true;
        if (!loadJob && state.phase==='idle') loadJob=load().catch(e=>{
          retire(); if (!disposed) { state.phase='failed'; state.error=String(e); console.error('[U5]',e); }
        }).finally(()=>loadJob=null);
      } else if (d>425 && active) {
        active=false;
        if (!loadJob) { retire(); state.phase='idle'; }
      }
      if (state.phase==='ready') refresh(x,z,retainingPlayer);
    }
    return {id:'U5',state,boxes,distance,
      ready:async()=>{await loadJob; await Promise.all(actor.map(a=>a.pending));},
      update(x,z) { xFocus=x; zFocus=z; residency(x,z); },
      hits(x,z,y,radius) {
        for (const a of actor) {
          if (Math.abs(y-a.g.y)>14) continue;
          const [u,v]=localGate(a.g,x,z);
          if (Math.abs(u)>a.fit.opening+5 || Math.abs(v)>a.fit.opening+2) continue;
          if (!a.detail) { if (Math.abs(u)<a.fit.opening+radius&&Math.abs(v)<.65+radius) return true; continue; }
          for (const b of a.doors) {
            const [lx,lz]=rotate(-b.yaw,x-b.cx,z-b.cz);
            if (Math.hypot(Math.max(Math.abs(lx)-b.hx,0),Math.max(Math.abs(lz)-b.hz,0))<radius) return true;
          }
        }
        return false;
      },
      frame(dt,camera) {
        if (state.phase!=='ready') return;
        frameDoors(dt); time+=dt; clock+=dt;
        for (const [m,base] of flame) m.emissiveIntensity=base*(.9+.06*Math.sin(time*6.3));
        if (camera && clock>.14) {
          clock=0; ctx.root.worldToLocal(camera.getWorldPosition(eye)); cull(eye.x,eye.z,camera);
        }
      },
      preview(camera) {
        ctx.root.worldToLocal(camera.getWorldPosition(eye));
        residency(eye.x,eye.z,true);
        if (state.phase==='ready') cull(eye.x,eye.z,camera);
      },
      inspect(index,motion,progress) {
        const a=actor[index-1];
        if (!a.detail) return null;
        if (motion && !applyPose(a,motion,progress)) return null;
        return { position:[a.g.x,a.g.y,a.g.z], yaw:a.g.yaw, floor:a.anchor.position.y+a.fit.sill*a.fit.sy,
          fraction:a.fraction, motions:[...a.clips.keys()], hinges:a.hinges.map(h=>h.quaternion.toArray()) };
      },
      dispose() { disposed=true; active=false; retire(); state.phase='disposed'; }
    };
  }
  root.SinIrkallaU5={create,dimensions,exclusions,roadPlan};
  if (typeof module==='object') module.exports=root.SinIrkallaU5;
})(typeof window!=='undefined'?window:globalThis);
