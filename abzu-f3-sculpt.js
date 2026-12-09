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
    return [...banks, apron(sample,walkableSurface,sampleVisual,water)];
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
  function protect(pos,idx,sample,walk,water=()=>false) {
    const kept=[];
    for(let i=0;i<idx.length;i+=3) {
      const ids=idx.slice(i,i+3);
      let safe=true;
      for(let a=0;a<=5&&safe;a++)for(let b=0;b<=5-a&&safe;b++){
        const mixAt=k=>(a*pos[ids[0]*3+k]+b*pos[ids[1]*3+k]+(5-a-b)*pos[ids[2]*3+k])/5;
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
  const api={shape,build,recess};
  root.SinAbzuF3Sculpt=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
