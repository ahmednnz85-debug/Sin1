/* F3, the eastern waterfall: two art-directed rock banks and a lake shoulder.
   Stations are fractions of the existing cascade axis, not repeated props.
   The outer crown and both terminal seams are buried in the existing relief.
   No edits to the walk grid, water channels, or other Abzu sites. */
(function (root) {
  'use strict';
  // station, inner toe offset, crown offset, strength, fault, strike
  const BANKS = [
    [[-.10,5.6,10.3,0,0,.02],[.03,5.1,11.6,.5,.15,.12],[.16,4.8,12.7,1.2,.22,.03],
     [.29,5.4,13.7,1.6,-.16,-.13],[.40,5.7,14.6,.8,.20,-.15],[.48,5.0,14.1,1.8,-.23,.14],
     [.60,5.2,14.0,1.3,-.15,.09],[.72,4.8,13.4,2.2,.03,.16],[.81,5.5,12.3,1.7,.18,-.04],
     [.91,6.0,10.0,.8,.12,-.13],[1.02,7.4,9.6,.25,-.15,-.08],[1.10,9,10.4,0,0,0]],
    [[-.12,5.8,11.4,0,0,.06],[.02,5.4,13.2,.58,-.05,.06],[.12,5.0,13.9,1.3,.18,-.12],
     [.24,5.4,15.9,1.47,.19,-.16],[.36,5.8,16.3,.65,-.24,.15],[.47,5.0,14,1.6,-.22,.20],
     [.59,5.2,14.8,2.0,.21,-.07],[.69,5.7,14.5,2.1,.23,-.15],[.78,5.0,13.7,1.3,-.26,-.08],
     [.85,5.4,12.5,1.7,.31,.12],[.95,7.6,11.6,.52,.2,.06],[1.10,9.5,13,0,0,0]]
  ];
  // Cross section: mass first, then two unequal recessed bedding joints and
  // their cantilevered lips, then a rounded sloping shoulder and buried seam.
  // [elevation through face, cross-bank inset, bevel/joint scale]
  const PROFILE = [
    [0,.00,0],[.09,.06,.22],[.18,.10,.32],[.28,.18,.2],[.30,.31,-.65],
    [.36,.24,-.27],[.38,.16,.47],[.46,.17,.42],[.57,.23,.13],[.61,.36,-.68],
    [.66,.32,-.35],[.68,.24,.55],[.77,.32,.75],[.87,.42,.22],
    [.93,.55,-.08],[.97,.72,.08],[1,1,0]
  ];
  const mix = (a,b,t) => a+(b-a)*t;
  const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
  function shape(fall, sample, walkableSurface, sampleVisual = sample, water = () => false) {
    if (!fall || fall.id !== 'F3') return [];
    const [x0,z0,y0]=fall.top,[ex,ez,y1]=fall.bottom, len=Math.hypot(ex-x0,ez-z0);
    const dx=(ex-x0)/len,dz=(ez-z0)/len;
    const xy=(along,across)=>[x0+along*dx+across*dz,z0+along*dz-across*dx];
    const banks = BANKS.map((key,bi)=>{
      const side=bi ? 1 : -1, pos=[],clad=[],idx=[];
      const add = (t,toe,crown,strength,fault,strike,wobble) => {
        const along=t*len, terminal=clamp(Math.min((t+.105)/.19,(1.10-t)/.18),0,1);
        const centerY=mix(y0,y1,clamp(t,0,1));
        const crownY=sampleVisual(...xy(along,side*crown));
        for(const [e,inset,bevel] of PROFILE) {
          const delta=e*(1-e)*4;
          // Tilt the bedding as a continuous face; small chipped offsets never
          // move the toe into the cascade's cross section.
          const a=along+strength*(strike*1.6*delta + bevel*.19);
          const trough=fall.width*.5-.88;
          const width=Math.max(trough, mix(toe-1.4,crown,inset)+strength*(bevel*.68 + wobble*.10)*delta);
          const [x,z]=xy(a,side*width), base=sample(x,z), visual=sampleVisual(x,z);
          const channelToe=Math.min(base-.95, centerY-3.8);
          const swell=strength*(1.08+fault+bevel*.58+wobble*.12)*delta;
          const rise=(crownY-channelToe)*clamp(e + fault*.25*delta,0,1);
          let y=mix(visual-.68,channelToe+rise+swell,terminal);
          if(e>.05 && e<.9 && width<fall.width*.5+.65 && !walkableSurface(x,z)) {
            // Prevent the old coarse-channel ridge from obscuring the new bank.
            y=Math.max(y,visual+terminal*(.40+.58*delta));
          }
          // Crest feathers down into the high bank; never put a lip above a
          // walkable point, even if the footprints are edited in the future.
          if(e>.91) y=mix(y,visual-.56,clamp((e-.91)/.09,0,1));
          if(walkableSurface(x,z)) y=Math.min(y,Math.min(base,visual)-.20);
          if(e===0) y=Math.min(y,visual-.73);
          pos.push(x,y,z);
          // No relief decal; dampness and moss potential are hand-masked.
          const wet=terminal*(1-clamp((width-fall.width*.5)/4.4,0,1))*(1-.42*e);
          const growth=terminal*(.08+.18*Math.max(0,-bevel))*(.38+.62*(1-wet));
          clad.push(0,-1,wet,growth);
        }
      };
      for(let i=0;i+1<key.length;i++) for(let j=0;j<5;j++){
        const a=key[i], b=key[i+1], q=j/5;
        add(...a.map((n,k)=>mix(n,b[k],q)),[0,.8,-.45,.52,-.72][(j+2*i+bi)%5]);
      }
      add(...key[key.length-1],0);
      const cols=PROFILE.length, rows=pos.length/(3*cols);
      for(let r=0;r+1<rows;r++)for(let c=0;c+1<cols;c++){
        const a=r*cols+c,b=a+cols;
        if(side===1)idx.push(a,b,a+1,b,b+1,a+1);
        else idx.push(a,a+1,b,b,a+1,b+1);
      }
      return {side,pos,clad,idx:protect(pos,idx,sample,walkableSurface)};
    });
    const shore = apron(sample,walkableSurface,sampleVisual,water);
    const rim = crown(sample,walkableSurface,sampleVisual,water);
    const offset = shore.pos.length / 3;
    shore.pos.push(...rim.pos);
    shore.clad.push(...rim.clad);
    shore.idx.push(...rim.idx.map(i=>i+offset));
    return [...banks, shore];
  }

  // The shoulder visible from the boat. Wide main buttress, one saddle,
  // fractured rib, then a lower talus apron. Longitudes mark its surface seams.
  const APRON = [
    [-172,-104,-111,0,.2],[-167,-104.5,-113,.54,.05],[-163,-105.8,-113,1.36,.26],
    [-159.5,-107,-112.8,1.25,-.06],[-156,-108.7,-114.4,2.25,-.20],
    [-151,-107.7,-114.5,2.7,-.22],[-148,-110.05,-114.9,1.45,.16],
    [-145,-110.3,-115.4,1.7,.19],[-141,-111.6,-116.5,1.15,-.21],
    [-137,-113,-117.5,.6,.13],[-133,-114,-117.8,0,0]
  ];
  function apron(sample,walk,surface,water) {
    const pos=[],clad=[],idx=[], cols=PROFILE.length;
    const row = (z,toe,crest,relief,fault) => {
      const cap=surface(crest,z), foot=surface(toe,z), terminal=clamp(Math.min((z+172)/9,(-133-z)/8),0,1);
      for(const [e,inset,b] of PROFILE){
        const m=e*(1-e)*4;
        const x=mix(toe,crest,inset)+(b*.98+.20*fault)*relief*m;
        const zz=z + m*(fault*4+e*1.2);
        const base=surface(x,zz);
        let y=mix(base-.6,mix(Math.max(.1,foot-2.5),cap,e)+relief*(.54+b*.36)*m,terminal);
        if(e>.87)y=mix(y,base-.6,(e-.87)/.13);
        if(e===0||walk(x,zz)) y=Math.min(y,base-.28);
        pos.push(x,y,zz);
        clad.push(0,-1,terminal*(1-e)*.28,terminal*(.08+.11*Math.max(0,-b)));
      }
    };
    for(let i=0;i+1<APRON.length;i++)for(let j=0;j<6;j++){
      row(...APRON[i].map((v,k)=>mix(v,APRON[i+1][k],j/6)));
    }
    row(...APRON[APRON.length-1]);
    for(let r=0;r<pos.length/(3*cols)-1;r++)for(let c=0;c+1<cols;c++){
      const a=r*cols+c,b=a+cols;
      idx.push(a,a+1,b,b,a+1,b+1);
    }
    return {side:0,pos,clad,idx:protect(pos,idx,sample,walk,water)};
  }

  // Surveyed outlines of the eastern crown and the isolated upstream spur.
  // Each point is [x,z,crownY]. Unequal ring heights carry the bedding strike
  // through the face. No repeated silhouettes; the slots between masses stay
  // open, rather than painting a dark stripe between touching profiles.
  const CAPROCK = [
    { // upper massif: broad rear shoulder sinks into the existing ridge
      foot:[[-102.7,-200],[-97,-204],[-85,-202],[-79,-194],[-83,-184],[-94,-182.8],[-102.9,-185.5]],
      top:[[-101.4,-197.6,43.9],[-96.8,-200.7,48.4],[-86.1,-199,46.8],[-82.7,-193.6,46.0],[-85.6,-187,43.4],[-94.6,-185,40.1],[-101.7,-188.1,43.2]],
      bedding:[.03,.07,-.035,.045,.04,-.048,.012],
      notches:[[.42,-2.4,.09],[.63,-.85,.02],[.38,-1.8,.05],[.58,.45,.02],[.68,-2.6,.11],[.46,-.6,.05],[.57,-1.75,.08]], drift:[.55,-.54]
    },
    { // lower escarpment, offset from the upper cap by a diagonal slot
      foot:[[-102.9,-184],[-97,-185],[-88,-182],[-82,-177],[-86,-168],[-94,-163.4],[-101.7,-165.1],[-104,-171]],
      top:[[-101.3,-179.8,40.4],[-97.7,-181.1,42.9],[-89.4,-179.2,42.2],[-85.0,-175.6,39.0],[-88.1,-170.6,38.2],[-94.5,-167,30.7],[-100.8,-169,32.6],[-103,-173.7,39.8]],
      bedding:[-.036,-.064,.048,.031,.045,-.064,-.04,.066],
      notches:[[.46,-1.9,.07],[.58,-.32,.04],[.45,-2.25,.08],[.59,.39,.04],[.44,-1.15,.06],[.58,-.67,.02],[.43,-1.68,.08],[.62,-.95,.05]], drift:[-.55,.82]
    },
    { // triangular spur on the outside of the lower face, seated in local scree
      foot:[[-95,-181],[-86,-184],[-79,-177],[-80,-170],[-85,-166],[-91,-165],[-96,-172]],
      top:[[-93.3,-178.5,38.4],[-87.3,-181,44.1],[-81.3,-176.5,39.1],[-82.2,-170.6,36.8],[-86.4,-168.3,31.1],[-90.2,-168,28.3],[-94.5,-173.1,35.9]],
      bedding:[.06,-.067,-.05,.063,.02,-.018,.091],
      notches:[[.46,-.8,.05],[.55,-1.7,.09],[.4,.42,.03],[.61,-1.33,.07],[.47,-.48,.03],[.57,-1.2,.08],[.40,-1.55,.06]], drift:[.42,-.60]
    }
  ];
  // [height, interpolation toward summit, offset at the bed lip]. Broad
  // bevels make the breaks read as stone strata rather than saw teeth.
  const CAP_LEVELS=[
    [0,0,0],[.17,.10,.035],[.31,.24,-.032],[.38,.29,-.029],[.43,.28,.035],
    [.56,.40,.027],[.63,.54,-.04],[.69,.52,-.021],[.76,.50,.053],
    [.88,.72,.031],[.95,.84,-.018],[1,1,0]
  ];
  function crown(sample,walk,surface,water) {
    const pos=[],clad=[],faces=[];
    // Keep a margin around the walk-mask cells. The rocks should never
    // peek through traversable terrain at a triangle's diagonal corner.
    const safeMargin=(mask,x,z)=>mask(x,z)||mask(x-.28,z)||mask(x+.28,z)||
      mask(x,z-.28)||mask(x,z+.28)||mask(x-.20,z-.20)||mask(x+.20,z-.20)||
      mask(x-.20,z+.20)||mask(x+.20,z+.20);
    const nearWalk=(x,z)=>safeMargin(walk,x,z);
    const nearWater=(x,z)=>safeMargin(water,x,z);
    for(const spec of CAPROCK) {
      const {drift}=spec, foot=[],top=[],bedding=[];
      const center=spec.foot.reduce(([x,z],q)=>[x+q[0]/spec.foot.length,z+q[1]/spec.foot.length],[0,0]);
      for(let k=0;k<spec.foot.length;k++){
        const j=(k+1)%spec.foot.length, [q,drop,inset]=spec.notches[k];
        foot.push(spec.foot[k],spec.foot[k].map((v,i)=>mix(v,spec.foot[j][i],q)));
        top.push(spec.top[k],spec.top[k].map((v,i)=>{
          const p=mix(v,spec.top[j][i],q);return i===2?p+drop:mix(p,center[i],inset);
        }));
        bedding.push(spec.bedding[k],mix(spec.bedding[k],spec.bedding[j],q)-.013);
      }
      const base=pos.length/3,n=foot.length;
      for(const [h,t,b] of CAP_LEVELS) {
        for(let k=0;k<n;k++) {
          const [fx,fz]=foot[k],[tx,tz,ty]=top[k];
          // Offset along the actual strike, then set the toe into the local
          // photographic wall. A lower bench carries scree on sheltered lips.
          const x=mix(fx,tx,t)+(fx-center[0])*b+drift[0]*bedding[k]*4*h*(1-h);
          const z=mix(fz,tz,t)+(fz-center[1])*b+drift[1]*bedding[k]*4*h*(1-h);
          const baseY=Math.min(sample(fx,fz),surface(fx,fz))-2.1;
          let y=mix(baseY,ty,clamp(h+bedding[k]*4*h*(1-h),0,1));
          if(nearWalk(x,z)||nearWater(x,z))y=Math.min(y,sample(x,z)-.4);
          pos.push(x,y,z);
          clad.push(0,-1,.025+.075*(1-h),.045+.09*Math.max(0,-b)*5);
        }
      }
      for(let row=1;row<CAP_LEVELS.length;row++)for(let k=0;k<n;k++){
        const a=base+(row-1)*n+k,b=base+(row-1)*n+(k+1)%n;
        faces.push(a,a+n,b,b,a+n,b+n);
      }
      const hi=base+(CAP_LEVELS.length-1)*n, apex=pos.length/3;
      const cap=top.reduce(([x,z,y],[a,b,c])=>[x+a/n,z+b/n,y+c/n],[0,0,0]);
      if(nearWalk(cap[0],cap[1])||nearWater(cap[0],cap[1]))cap[2]=Math.min(cap[2],sample(cap[0],cap[1])-.4);
      pos.push(cap[0],cap[2]+.14,cap[1]);
      clad.push(0,-1,.025,.07);
      for(let k=0;k<n;k++)faces.push(hi+k,apex,hi+(k+1)%n);
      // Close the foot below grade so no angle sees through the mass.
      const underside=pos.length/3;
      pos.push(center[0],Math.min(...foot.map(([x,z])=>sample(x,z)))-3.4,center[1]);clad.push(0,-1,.02,.02);
      for(let k=0;k<n;k++)faces.push(base+k,base+(k+1)%n,underside);
    }
    return {pos,clad,idx:protect(pos,faces,sample,nearWalk,nearWater,18)};
  }

  // Along the last diagonal, a triangle can cross a walk cell even when its
  // corners don't. Drop only those small encroaching facets; the stock relief
  // remains behind as a continuous surface.
  // Clear the original rasterized bank behind the new face. Purely visual:
  // the caller never applies this to walk cells, the lake or the pool bed.
  function recess(fall,x,z) {
    const [ax,az]=fall.top,[bx,bz]=fall.bottom,dx=bx-ax,dz=bz-az;
    const l=Math.hypot(dx,dz), t=((x-ax)*dx+(z-az)*dz)/(l*l);
    const across=Math.abs(((x-ax)*dz-(z-az)*dx)/l);
    const fade=(a,b,v)=>{const q=clamp((v-a)/(b-a),0,1);return q*q*(3-2*q);};
    return 3.1*fade(.06,.24,t)*(1-fade(.79,.95,t))*fade(3.35,4.9,across)*(1-fade(5.8,8.8,across));
  }
  function crownRecess(x,z,y) {
    // Irregular strike of the slot between the two main caps. Cut only
    // shallow strata out of the already closed, visually rendered bank.
    const q=clamp((x+104)/17,0,1);
    const center=mix(-183.6,-185.3,q);
    const s=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
    const edge=s(-104,-101,x)*(1-s(-92,-86,x));
    return 4.6*edge*(1-s(.65,2.6,Math.abs(z-center)))*s(24,36,y);
  }
  function protect(pos,idx,sample,walk,water=()=>false,steps=5) {
    const kept=[];
    for(let i=0;i<idx.length;i+=3) {
      const ids=idx.slice(i,i+3);
      let safe=true;
      for(let a=0;a<=steps&&safe;a++)for(let b=0;b<=steps-a&&safe;b++){
        const mixAt=k=>(a*pos[ids[0]*3+k]+b*pos[ids[1]*3+k]+(steps-a-b)*pos[ids[2]*3+k])/steps;
        const x=mixAt(0),y=mixAt(1),z=mixAt(2);
        if((walk(x,z)&&y>sample(x,z)+.05)||(water(x,z)&&y>sample(x,z)+.12))safe=false;
      }
      if(safe)kept.push(...ids);
    }
    return kept;
  }
  function build(T, data, mat) {
    return data.map(({side,pos,clad,idx})=>{
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
      geo.setAttribute('clad',new T.Float32BufferAttribute(clad,4));
      geo.setIndex(idx);geo.computeVertexNormals();geo.computeBoundingSphere();
      const mesh=new T.Mesh(geo,mat);mesh.name='ABZU_F3_Sculpt_'+(side<0?'West':side>0?'East':'LakeShoulder');
      mesh.receiveShadow=true;mesh.castShadow=false;mesh.matrixAutoUpdate=false;
      return mesh;
    });
  }
  const api={shape,build,recess,crown,crownRecess};
  root.SinAbzuF3Sculpt=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
