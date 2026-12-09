/* Abzu geographic art pass. Surveyed footprints in Abzu metres, one shape
   language per landform rather than a scattered cliff kit. No gameplay writes. */
(function (root) {
  'use strict';
  // [id, x, z, angle, half length, half depth, relief height, geology]
  const SITES = [
    ['arrival-west',-325,326,77,26,16,24,'rampart'],['arrival-fork',-319,284,27,26,18,18,'spur'],
    ['arrival-back',-330,414,84,19,12,18,'rampart'],
    ['lake-shoulder',129,249,83,31,18,21,'terrace'],['lake-saddle',143,207,75,28,17,18,'dome'],
    ['beach-shelves',-324,163,87,40,17,23,'terrace'],['beach-head',-307,89,55,29,19,19,'dome'],
    ['beach-south',-319,230,65,27,15,15,'spur'],['beach-north',-224,48,-7,32,18,21,'terrace'],
    ['island-vista',180,-115,-27,32,13,28,'spur'],['island-flute',229,-107,22,27,15,22,'flute'],
    ['city-needle',326,63,70,21,12,30,'fin'],['city-broken-fin',330,118,84,23,13,25,'fin'],
    ['city-north',250,-25,-13,29,17,23,'flute'],['city-outlier',300,172,37,25,15,18,'spur'],
    ['valley-wall',-323,-170,95,31,15,29,'flute'],['valley-west-fold',-324,-224,68,25,17,24,'rampart'],
    ['valley-north',-263,-280,-20,31,17,20,'spur'],['valley-shoulder',-327,-105,63,23,16,19,'dome'],
    ['trail-saddle',-141,-361,-28,27,14,29,'razor'],['trail-west-fin',-85,-395,-12,27,13,25,'fin'],
    ['trail-east-fin',-23,-398,17,25,13,23,'razor'],['trail-slide',58,-303,-18,23,14,18,'spur'],
    ['temple-massif',156,-445,8,37,16,22,'rampart'],['temple-shelves',225,-443,11,34,18,22,'terrace'],
    ['temple-dip',300,-363,69,28,15,21,'dome'],['temple-buttress',304,-316,62,25,14,24,'rampart']
  ];
  // Individual fault station and strike offsets, in the same order as
  // SITES. Even two fins never share the same crown or shear direction.
  const STRIKE = [
    [-.52,.19,-.16],[.32,.13,.23],[.54,.16,-.12],[-.28,.20,.12],[.16,.11,-.18],
    [-.58,.21,.14],[.36,.14,-.22],[-.10,.16,.19],[.48,.12,-.09],[-.42,.23,.18],
    [.54,.18,-.15],[-.37,.25,-.21],[.57,.18,.25],[-.09,.21,-.13],[.33,.16,.22],
    [-.45,.25,.14],[.33,.19,-.22],[.53,.16,.16],[-.24,.14,-.13],[-.41,.27,.28],
    [.46,.23,-.19],[-.09,.20,.19],[.57,.13,-.14],[-.57,.16,.17],[.30,.22,-.20],
    [.61,.14,.12],[-.25,.19,-.22]
  ];
  // Plan silhouettes carry the fracture pattern through the foot as well as
  // the ridge. Lifts are fractions of each feature's custom height.
  const FORM = {
    rampart:{outline:[[-1,-.51,-.23],[-.45,-.91,.12],[.18,-.98,.26],[.76,-.63,.17],[1,-.10,-.07],[.66,.69,.05],[.01,.9,.17],[-.74,.52,-.10]], bands:[[0,1],[.25,.91],[.49,.87],[.55,.77],[.62,.83],[.81,.68],[1,.58]],cap:[.13,.13,.20], cut:.92, moss:.12},
    terrace:{outline:[[-1,-.2,-.26],[-.72,-.81,-.07],[-.11,-.95,.07],[.64,-.72,.16],[.96,-.27,-.03],[.86,.39,.21],[.25,.75,.23],[-.61,.86,-.06]], bands:[[0,1],[.16,.98],[.24,.72],[.44,.70],[.53,.48],[.75,.45],[.85,.37],[1,.28]],cap:[-.07,.14,.12],cut:.66,moss:.21},
    dome:{outline:[[-1,-.18,-.19],[-.61,-.79,-.03],[.08,-.89,.19],[.73,-.51,.06],[.95,.15,-.10],[.49,.84,.11],[-.21,.95,.13],[-.76,.64,-.13]], bands:[[0,1],[.19,.97],[.37,.85],[.55,.69],[.70,.51],[.87,.35],[1,.18]],cap:[.04,-.08,.20],cut:.45,moss:.25},
    spur:{outline:[[-1,-.49,-.20],[-.28,-.83,.04],[.18,-.59,.18],[.84,-.48,.27],[1,-.1,-.07],[.69,.44,.05],[.04,.85,.13],[-.58,.65,-.14]], bands:[[0,1],[.19,.93],[.42,.74],[.56,.76],[.76,.54],[.9,.43],[1,.26]],cap:[.29,-.03,.24],cut:.71,moss:.16},
    fin:{outline:[[-1,-.48,-.35],[-.49,-.8,.04],[.02,-.69,.25],[.54,-.52,.17],[.95,-.14,-.19],[.52,.42,.08],[.03,.58,.30],[-.66,.41,-.18]], bands:[[0,1],[.19,.86],[.40,.76],[.51,.64],[.69,.54],[.84,.46],[1,.31]],cap:[.17,.08,.28],cut:1.06,moss:.07},
    flute:{outline:[[-.95,-.54,-.21],[-.64,-.79,.27],[-.26,-.59,-.01],[.04,-.95,.19],[.44,-.60,-.06],[.8,-.72,.14],[1,-.29,-.18],[.72,.59,.09],[.07,.91,.17],[-.69,.61,-.06]], bands:[[0,1],[.23,.91],[.34,.82],[.48,.85],[.63,.62],[.80,.54],[1,.41]],cap:[-.09,.13,.20],cut:1.1,moss:.16},
    razor:{outline:[[-1,-.56,-.3],[-.46,-.81,.05],[-.18,-.59,.34],[.33,-.36,.12],[.99,-.16,-.08],[.73,.42,.11],[.21,.68,.02],[-.44,.59,-.20]], bands:[[0,1],[.30,.84],[.42,.71],[.59,.59],[.71,.43],[.87,.35],[1,.15]],cap:[-.25,-.04,.32],cut:1.18,moss:.10}
  };
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const mix=(a,b,t)=>a+(b-a)*t;
  const smooth=(a,b,v)=>{const p=clamp((v-a)/(b-a),0,1);return p*p*(3-2*p);};
  const basis=(s)=>{
    const a=s[3]*Math.PI/180,c=Math.cos(a),d=Math.sin(a);
    return {world:(u,v)=>[s[1]+c*u*s[4]-d*v*s[5],s[2]+d*u*s[4]+c*v*s[5]],
      local:(x,z)=>[(c*(x-s[1])+d*(z-s[2]))/s[4],(-d*(x-s[1])+c*(z-s[2]))/s[5]]};
  };
  // Long seams link the foot of neighboring rock masses to the original
  // mountainside; all are angled downhill, not a repeated scatter pattern.
  const RUNOFF = [
    [139,261,98,235,11,5.8],[169,213,108,202,12,6.2],
    [-335,107,-305,69,9,4.9],[-335,196,-310,212,12,5.1],[-339,147,-310,176,12,6.0],
    [186,-139,142,-116,9,5.0],[249,-113,206,-98,10,5.2],
    [340,42,320,16,10,6.4],[344,153,319,158,10,5.1],
    [-338,-193,-317,-151,11,6.5],[-299,-276,-263,-302,10,5.8],
    [-135,-373,-97,-390,12,6.0],[-30,-408,14,-391,10,6.1],
    [193,-459,151,-432,15,6.4],[273,-449,248,-409,13,5.2],[324,-369,293,-339,11,6.6]
  ];
  function earthwork(g, world, relief, safe) {
    const strata=new Float32Array(g.h.length), {nx,nz,cell}=g;
    let nodes=0,up=0,down=0;
    for(const site of SITES) {
      const [id,sx,sz,,w,d,high,kind]=site,F=FORM[kind],view=basis(site),r=Math.hypot(w,d)*1.26;
      for(let j=Math.max(1,Math.floor((sz-r-world.minZ)/cell));j<Math.min(nz-1,Math.ceil((sz+r-world.minZ)/cell));j++){
        const z=world.minZ+j*cell;
        for(let i=Math.max(1,Math.floor((sx-r-world.minX)/cell));i<Math.min(nx-1,Math.ceil((sx+r-world.minX)/cell));i++){
          const x=world.minX+i*cell,k=j*nx+i,y=g.h[k],clear=safe(x,z);
          if(!clear||y<4)continue;
          const [u,v]=view.local(x,z), q=Math.hypot(u*.85,v);
          if(q>=1.22)continue;
          const strength=(1-smooth(.64,1.22,q))*smooth(3,13,clear)*smooth(4,15,y);
          const bank=(.82+.18*u)*(1-smooth(.22,.93,Math.abs(v+.22)));
          const gulley=(1-smooth(.052,.23,Math.abs(v-.24-.26*u)))*(1-smooth(.43,1,Math.abs(u)));
          const delta=high*strength*(.53*bank*(1-.45*gulley)-F.cut*.48*gulley);
          if(Math.abs(delta)<.035)continue;
          relief.height[k]+=delta;
          if(!strata[k])nodes++;
          const exposed=clamp(.30+.58*gulley+.20*(1-smooth(.12,.67,Math.abs(v+.11))),0,1);
          strata[k]=Math.max(strata[k],strength*exposed);
          up=Math.max(up,delta);down=Math.min(down,delta);
        }
      }
    }
    for(const [ax,az,bx,bz,w,depth] of RUNOFF){
      const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz),nx1=dx/len,nz1=dz/len,pad=w*1.48;
      const i0=Math.max(1,Math.floor((Math.min(ax,bx)-pad-world.minX)/cell));
      const i1=Math.min(nx-1,Math.ceil((Math.max(ax,bx)+pad-world.minX)/cell));
      const j0=Math.max(1,Math.floor((Math.min(az,bz)-pad-world.minZ)/cell));
      const j1=Math.min(nz-1,Math.ceil((Math.max(az,bz)+pad-world.minZ)/cell));
      for(let j=j0;j<j1;j++)for(let i=i0;i<i1;i++){
        const x=world.minX+i*cell,z=world.minZ+j*cell,k=j*nx+i;
        const along=((x-ax)*nx1+(z-az)*nz1)/len;
        if(along<=0||along>=1)continue;
        const across=((z-az)*nx1-(x-ax)*nz1)/(w*(.68+.55*along));
        if(Math.abs(across)>1.45)continue;
        const clear=safe(x,z);
        if(!clear||g.h[k]<5)continue;
        const edge=smooth(0,.23,along)*(1-smooth(.79,1,along))*smooth(4,14,clear)*smooth(5,17,g.h[k]);
        const cut=(1-smooth(.16,.88,Math.abs(across))), shoulder=smooth(.45,.75,across)*(1-smooth(.92,1.45,across));
        if(edge<.014||Math.max(cut,shoulder)<.025)continue;
        const change=depth*edge*(.37*shoulder-cut);
        relief.height[k]+=change;
        if(!strata[k])nodes++;
        strata[k]=Math.max(strata[k],edge*(.60*cut+.27*shoulder));
        up=Math.max(up,change);down=Math.min(down,change);
      }
    }
    return {strata,stats:{nodes,up:+up.toFixed(2),down:+down.toFixed(2)}};
  }
  function cast(data,x,z) {
    let top=-Infinity;
    const {pos,idx}=data;
    for(let i=0;i<idx.length;i+=3){
      const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
      const ux=pos[b]-pos[a],uz=pos[b+2]-pos[a+2],vx=pos[c]-pos[a],vz=pos[c+2]-pos[a+2];
      const det=ux*vz-uz*vx;if(Math.abs(det)<1e-5)continue;
      const px=x-pos[a],pz=z-pos[a+2],s=(px*vz-pz*vx)/det,t=(ux*pz-uz*px)/det;
      if(s>=-1e-6&&t>=-1e-6&&s+t<=1.000001)top=Math.max(top,pos[a+1]+s*(pos[b+1]-pos[a+1])+t*(pos[c+1]-pos[a+1]));
    }
    return top;
  }
  // Plant pockets are leeward benches and toe scree, with a bounded list of
  // seats per mass; only level, rooted pockets pass the geometric check.
  const POCKETS=[[-.64,.31,.42],[-.39,.14,.29],[.19,.33,.53],[.50,.12,.32],[-.81,-.24,.40],[.72,-.26,.47],[.38,-.72,.28],[-.33,.75,.38],[.16,.59,.31],[-.22,-.66,.37]];
  const SEATS={
    rampart:[0,1,7,4,2,8,5,6,3,9], terrace:[1,2,3,8,0,7,5,4,9,6],
    dome:[0,7,5,2,8,6,4,9,1,3], spur:[5,6,0,4,9,1,2,7,8,3],
    fin:[9,4,6,3,2,1,7,5,8,0], flute:[6,3,8,5,9,0,2,7,4,1],
    razor:[4,9,0,7,5,8,6,3,2,1]
  };
  function layout(sample,safe) {
    const data=[], shrubs=[], trees=[], omitted=[];
    for(const [si,site] of SITES.entries()) {
      const [id,,,,w,d,h,kind]=site,F=FORM[kind],view=basis(site);
      let founded=null, scale=1;
      for(const k of [1,.84,.69]){
        const foot=F.outline.map(([u,v])=>view.world(u*k,v*k));
        if(foot.some(p=>safe(...p)<6)||safe(...view.world(0,0))<6)continue;
        let clear=true;
        // Sample the full projected footprint, not just the perimeter corners.
        for(let n=0;n<foot.length&&clear;n++){
          const [u0,v0]=F.outline[n],[u1,v1]=F.outline[(n+1)%foot.length];
          for(let j=0;j<=10&&clear;j++)for(let m=1;m<=8&&clear;m++){
            if(safe(...view.world(mix(u0,u1,j/10)*k*m/8,mix(v0,v1,j/10)*k*m/8))<5.7)clear=false;
          }
        }
        if(clear){founded=foot;scale=k;break;}
      }
      if(!founded){omitted.push(id);continue;}
      const pos=[],idx=[],clad=[], n=F.outline.length;
      const ground=founded.map(p=>sample(...p)), center=sample(...view.world(0,0));
      const [fault,bite,shear]=STRIKE[si];
      const peak=Math.max(center,...ground.map(y=>mix(center,y,.40)))+h*.78;
      for(const [q,band] of F.bands){
        for(let n0=0;n0<n;n0++){
          const [u,v,strike]=F.outline[n0];
          const seam=1-smooth(.07,.48,Math.abs(u-fault+.22*v));
          const xz=view.world(scale*band*(u*(1-.10*q)+shear*q*q*.48),scale*band*v*(1-.17*q*seam));
          const target=peak+h*(strike-bite*seam);
          const y=mix(ground[n0]-Math.min(9,3+Math.min(w,d)*.22),target,q);
          pos.push(xz[0],y,xz[1]);
          clad.push(0,-1,.035+.12*(1-q),F.moss*(.40+.6*(1-q))*((v<0)?.75:1));
        }
      }
      for(let r=0;r<F.bands.length-1;r++)for(let k=0;k<n;k++){
        const a=r*n+k,b=r*n+(k+1)%n;idx.push(a,a+n,b,b,a+n,b+n);
      }
      const top=pos.length/3,cap=view.world((F.cap[0]+shear*.55)*scale,(F.cap[1]-.14*fault)*scale),end=(F.bands.length-1)*n;
      pos.push(cap[0],peak+F.cap[2]*h,cap[1]);clad.push(0,-1,.02,F.moss);
      const base=pos.length/3,centerXZ=view.world(0,0);pos.push(centerXZ[0],Math.min(...ground)-10,centerXZ[1]);clad.push(0,-1,0,0);
      for(let k=0;k<n;k++){idx.push(end+k,top,end+(k+1)%n,k,(k+1)%n,base);}
      const body={id,pos,idx,clad, origin:site.slice(1,3), bound:Math.hypot(w,d)*scale};
      data.push(body);
      for(const n0 of SEATS[kind]){
        const [a,b,ss]=POCKETS[n0], u=a+shear*.16,v=b+fault*.074;
        const p=view.world(u*scale,v*scale);
        if(safe(...p)<8)continue;
        const floor=(x,z)=>Math.max(sample(x,z),cast(body,x,z));
        const y=floor(...p),[x,z]=p;
        const rim=[[x-.72,z],[x+.72,z],[x,z-.72],[x,z+.72]].map(q=>floor(...q));
        const local=Math.max(...rim,y)-Math.min(...rim,y);
        if(local>1.42||shrubs.some(s=>Math.hypot(x-s[0],z-s[2])<4.4))continue;
        if(shrubs.filter(s=>s[6]===id).length>=4)continue;
        // If on an exposed convex summit, leave it clear for the silhouette.
        if(y>peak+h*.05||(kind==='fin'&&y>peak-h*.33))continue;
        const size=2.1+ss*4.0;
        shrubs.push([x,Math.min(y,...rim)-.28,z,size,site[3]*Math.PI/180+u*2.4,ss>.41?1:2,id]);
        if(trees.every(p=>p.landform!==id)&&ss>.39&&local<.70&&size>3.0&&y<peak-4){
          const q=view.world((u+.11)*scale,(v+.10)*scale),ty=floor(...q);
          if(safe(...q)<8||Math.abs(ty-y)>.95||Math.hypot(q[0]-x,q[1]-z)<3.9)continue;
          const canopyLift=Math.max(...[[q[0]-.8,q[1]],[q[0]+.8,q[1]],[q[0],q[1]-.8],[q[0],q[1]+.8]].map(p=>Math.abs(floor(...p)-ty)));
          if(canopyLift<.74)trees.push({id:'sculpt-'+id,piece:kind==='dome'?'M1_Tree1':kind==='terrace'?'M1_Tree2':'M1_Tree3',x:q[0],y:ty-.43,z:q[1],yaw:u*6.1,s:.64+ss*.42,landform:id});
        }
      }
      // Put medium crowns on sheltered foot shelves, not on the skyline.
      if(!trees.some(t=>t.landform===id)){
        for(const [u,v] of [[-.79,.70],[.66,.73],[-.91,-.55],[.84,-.51],[.12,.88]]){
          const [x,z]=view.world((u+.05*shear)*scale,v*scale);
          if(safe(x,z)<9||shrubs.some(p=>Math.hypot(x-p[0],z-p[2])<4.2))continue;
          const y=sample(x,z);
          if(cast(body,x,z)>y+.38||y>peak-8)continue;
          const rim=[[.9,0],[-.9,0],[0,.9],[0,-.9]].map(([dx,dz])=>sample(x+dx,z+dz));
          if(Math.max(y,...rim)-Math.min(y,...rim)>.96)continue;
          trees.push({id:'sculpt-'+id,piece:kind==='dome'?'M1_Tree1':kind==='terrace'?'M1_Tree2':'M1_Tree3',
            x,y:Math.min(y,...rim)-.39,z,yaw:site[3]*Math.PI/180+u,s:.65+.07*Math.abs(v),landform:id});
          break;
        }
      }
    }
    // Neighbouring geological masses may overlap. Re-seat or discard a
    // selected plant where a neighbour's exposed face fills its pocket.
    const visible=(x,y,z)=>!data.some(b=>Math.hypot(b.origin[0]-x,b.origin[1]-z)<b.bound &&
      cast(b,x,z)>y+.94);
    const planted=shrubs.filter(p=>visible(p[0],p[1],p[2]));
    const canopy=trees.filter(t=>visible(t.x,t.y,t.z));
    for(const b of data) {
      if(planted.some(p=>p[6]===b.id)||canopy.some(t=>t.landform===b.id))continue;
      const s=SITES.find(p=>p[0]===b.id), frame=basis(s);
      for(const [u,v] of [[.56,.95],[-.46,.97],[.82,.62],[-.87,.61],[-.91,-.28],[.77,-.67],[.54,-.85],[-.58,-.81],[.1,1.05],[-.25,-1.06]]) {
        const [x,z]=frame.world(u,v), y=sample(x,z);
        if(safe(x,z)<8||!visible(x,y-.34,z)||planted.some(p=>Math.hypot(x-p[0],z-p[2])<3.8))continue;
        const rim=[[.65,0],[-.65,0],[0,.65],[0,-.65]].map(([dx,dz])=>sample(x+dx,z+dz));
        if(Math.max(y,...rim)-Math.min(y,...rim)>1.35)continue;
        planted.push([x,Math.min(y,...rim)-.25,z,3.1,s[3]*Math.PI/180+u,2,b.id]);break;
      }
    }
    return {data,shrubs:planted,trees:canopy,omitted};
  }
  function build(T,data,mat) {
    const groups=new Map();
    for(const b of data){
      const area=b.id.split('-')[0];let batch=groups.get(area);
      if(!batch)groups.set(area,batch={pos:[],clad:[],idx:[]});
      const offset=batch.pos.length/3;batch.pos.push(...b.pos);batch.clad.push(...b.clad);batch.idx.push(...b.idx.map(i=>i+offset));
    }
    return [...groups].map(([name,b])=>{
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(b.pos,3));
      g.setAttribute('clad',new T.Float32BufferAttribute(b.clad,4));
      g.setIndex(b.idx);g.computeVertexNormals();g.computeBoundingSphere();
      const mesh=new T.Mesh(g,mat);mesh.name='ABZU_Range_'+name;mesh.receiveShadow=true;mesh.matrixAutoUpdate=false;
      return mesh;
    });
  }
  const api={SITES,FORM,earthwork,layout,cast,build};
  root.SinAbzuRangeSculpt=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
