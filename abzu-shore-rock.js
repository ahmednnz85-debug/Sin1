/* Artist-surveyed lake shores. Coordinates live in Abzu's local metre frame.
   The loft is presentation only: gameplay water and walking heights are never edited. */
(function(root) {
  'use strict';
  const blend=(a,b,t)=>a+(b-a)*t,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  // Sectors are selected from real shoreline edges; keep the hand-built M1
  // bowl, architecture, and all registered docks out of the rocky bank pass.
  const ZONES=[
    {id:'arrival-south',z:[275,370],x:[-123,77],kind:0,wing:[[.02,-.6],[.16,.76],[.36,-.2],[.61,.94],[.77,-.57],[.91,.52],[1,-.4]]},
    {id:'arrival-west',z:[249,301],x:[-156,-69],kind:1,wing:[[0,.2],[.25,-.55],[.42,.78],[.65,-.45],[.77,.6],[1,-.26]]},
    {id:'east-steps',z:[174,284],x:[66,132],kind:2,wing:[[0,.4],[.21,.83],[.47,-.74],[.68,.5],[.8,-.41],[1,.2]]},
    {id:'east-fault',z:[-108,28],x:[103,184],kind:1,wing:[[0,-.44],[.17,.85],[.32,.32],[.53,-.64],[.76,.34],[1,.45]]},
    {id:'north-scree',z:[-246,-150],x:[-9,228],kind:2,wing:[[0,.43],[.24,-.16],[.38,.72],[.51,-.63],[.77,.58],[1,-.38]]},
    {id:'west-fold',z:[-102,143],x:[-133,-62],kind:0,wing:[[0,-.34],[.19,.41],[.36,.92],[.52,-.25],[.70,.46],[.89,-.53],[1,.33]]}
  ];
  // height along face, depth toward dry land, amount of local bevel;
  // profiles are different widths and have different angular bedding seams.
  const SECTION=[
    [[0,.15,0],[.12,1.55,.25],[.23,2.02,-.17],[.28,3.32,-.75],[.40,2.53,.13],[.45,2.36,.59],[.57,3.74,.12],[.63,4.27,-.48],[.69,4.1,-.47],[.73,3.55,.72],[.84,4.94,.38],[.92,6.34,-.14],[1,11.1,0]],
    [[0,.19,0],[.10,1.18,.12],[.24,2.29,.34],[.35,2.94,-.28],[.44,2.21,.22],[.51,2.05,.71],[.58,3.33,.01],[.69,4.7,-.67],[.76,4.2,.17],[.81,3.8,.68],[.87,5.42,.32],[.94,7.65,-.2],[1,12.0,0]],
    [[0,.22,0],[.09,1.42,.31],[.19,2.53,.42],[.28,3.82,-.44],[.34,3.42,.12],[.44,4.82,-.5],[.49,4.15,.55],[.60,4.7,.2],[.72,5.9,-.54],[.78,5.23,.57],[.86,6.13,.23],[.94,8.31,-.24],[1,12.4,0]]
  ];
  // Designed pockets, not an even green ribbon. Levels refer to the
  // surveyed bedrock profile: different ledges on opposite banks.
  const GARDENS={
    'arrival-south':{centres:[.25,.62],level:6,span:7.4},
    'arrival-west':{centres:[.32,.71],level:7,span:6.8},
    'east-steps':{centres:[.25,.64],level:7,span:7.2},
    'east-fault':{centres:[.54],level:8,span:5.7},
    'north-scree':{centres:[.34,.69],level:8,span:4.7},
    'west-fold':{centres:[.28,.59],level:7,span:5.6}
  };
  function wing(curve,t){
    const i=curve.findIndex(r=>r[0]>=t);
    if(i<=0)return curve[Math.max(0,i)][1];
    const a=curve[i-1],b=curve[i];return blend(a[1],b[1],smooth(a[0],b[0],t));
  }
  // Build the safe part of a shoreline survey. Do not extend visible rock
  // across the navigable water footprint, however much the profile overhangs.
  function plan({outer,sample,isWater,isDry,shoreAllowed}){
    const strips=[], patches=[];
    const cross=outer.reduce((a,p,i)=>{const q=outer[(i+1)%outer.length];return a+p[0]*q[1]-q[0]*p[1];},0);
    for(let k=0;k<outer.length;k++){
      const start=outer[k],end=outer[(k+1)%outer.length];
      const [ax,az]=start,[bx,bz]=end,len=Math.hypot(bx-ax,bz-az);
      if(len<12)continue;
      const ux=(bx-ax)/len,uz=(bz-az)/len,si=cross<0?1:-1,nx=-uz*si,nz=ux*si;
      const [mx,mz]=[blend(ax,bx,.5),blend(az,bz,.5)];
      const style=ZONES.find(s=>mx>s.x[0]&&mx<s.x[1]&&mz>s.z[0]&&mz<s.z[1]);
      if(!style||!isWater(mx-nx*2,mz-nz*2))continue;
      const profile=SECTION[style.kind],rows=[],n=Math.ceil(len/1.55);
      for(let i=0;i<=n;i++){
        const t=i/n,a=t*len,x=ax+ux*a,z=az+uz*a;
        let edge=.16;while(edge<3.1&&!isDry(x+nx*edge,z+nz*edge))edge+=.31;
        let cap=sample(x+nx*profile.at(-1)[1],z+nz*profile.at(-1)[1])||0;
        // Tie this face to the first solid high shoulder if the farther
        // station lands in a ravine instead of on top of the escarpment.
        for(const d of [4.2,6.8,9.4]){const p=sample(x+nx*d,z+nz*d);cap=Math.max(cap,p*.84);}
        const yaw=Math.atan2(-nx,-nz);
        const good=edge<3.1&&cap>8&&shoreAllowed(x+nx*2,z+nz*2);
        const f=wing(style.wing,t);
        const taper=smooth(0,Math.min(.25,8/len),t)*(1-smooth(1-Math.min(.20,6/len),1,t));
        rows.push({x,z,a,t,edge,cap,taper:good?taper:0,f,nx,nz,ux,uz,yaw,kind:style.kind});
      }
      // Smooth a mask only across valid neighbours, not across a dock or
      // another protected section. Shelves stay on the closed rock side.
      const base=rows.map(r=>r.taper);
      rows.forEach((r,i)=>{if(base[i]>0)r.taper*=.20+.80*Math.min(base[Math.max(0,i-1)]*3,base[Math.min(n,i+1)]*3,1);});
      if(rows.filter(r=>r.taper>.3).length<5)continue;
      const pos=[],idx=[],clad=[],limits=[];
      for(const r of rows){
        const line=[];
        for(const [h,d,b] of profile){
          const t2=4*h*(1-h);
          const shift=t2*(1.3*r.f+.32*Math.sin(r.a*.43+style.kind));
          let distance=Math.max(r.edge+.12,d+r.taper*(r.f*.85+b*.66)*t2);
          const x=r.x+nx*distance+ux*shift, z=r.z+nz*distance+uz*shift;
          const base=sample(x,z);
          const crest=Math.max(2.5,r.cap+.85*r.f);
          let target=blend(-2.25,crest,h)+t2*r.taper*(r.f*1.6+b*.86);
          if(h>.88)target=blend(target,base-.45,smooth(.88,1,h));
          let y=!isDry(x,z)||!shoreAllowed(x,z)?base-.4:blend(base-.55,target,r.taper);
          if(h===0){
            const cut=bankCut(r.taper,r.cap,r.edge,distance);
            y=Math.min(y,Math.max(-2.35,base-cut)-.63);
          }
          pos.push(x,y,z);line.push([x,y,z]);
          clad.push(0,-1,(1-smooth(0,5,Math.max(0,y)))*.58,.025+.06*Math.max(0,-b));
        }
        limits.push(line);
      }
      const cols=profile.length;
      for(let i=0;i<n;i++)for(let j=0;j<cols-1;j++){
        const a=i*cols+j,b=a+cols,c=a+1,d=b+1;
        // Orient the visible face toward the lake, not into the bank.
        if(si===1)idx.push(a,c,b,c,d,b); else idx.push(a,b,c,c,b,d);
      }
      const strip={id:style.id,key:k,rows,limits,pos,idx,clad,length:len,ax,az,nx,nz,ux,uz,profile};
      strips.push(strip);
      const garden=GARDENS[style.id];
      const priority=style.id.startsWith('arrival')?2:1;
      for(const [p,t] of garden.centres.entries()){
        const mid=Math.round(n*t);
        if(rows[mid].taper<.64)continue;
        for(const [j,offset] of [-2,0,2].entries()){
          const i=mid+offset;
          const r=rows[i];
          if(!r||r.taper<.63)continue;
          const level=garden.level+(j===1?0:j===0?-1:1);
          const shelf=limits[i][level];
          if(shelf[1]<3.0||!shoreAllowed(shelf[0],shelf[2]))continue;
          const width=garden.span*(j===1?1:.70);
          patches.push({x:shelf[0],z:shelf[2],y:shelf[1],yaw:r.yaw,width,height:width*(j===1?1.02:.86),
            kind:'ivy',strand:j!==1,priority:priority+(j===1?.5:0),project:(x,y,z)=>facePoint(strip,x,y,z)});
          if(j!==1){
            const foot=limits[i][Math.max(2,level-2)];
            const surface=(x,z)=>Math.max(sample(x,z)-recess(strip,x,z),rockTop(strip,x,z));
            let seat=null;
            // Seat the rootball, not the reach of a wide leafy canopy.
            for(const d of [.24,.52,.79,1.10,1.42,1.85,2.35,3.0,3.75,4.55,5.35,6.1]){
              for(const k of [0,.65,-.65,1.3,-1.3]){
                const x=foot[0]+r.nx*d+r.ux*k,z=foot[2]+r.nz*d+r.uz*k,y=surface(x,z);
                if(y<1.6||Math.abs(y-foot[1])>5.8||!shoreAllowed(x,z))continue;
                if([[0,-.29],[0,.29],[-.29,0],[.29,0]].some(([a,b])=>Math.abs(surface(x+a,z+b)-y)>.48))continue;
                seat={x,y,z};break;
              }
              if(seat)break;
            }
            if(seat)patches.push({...seat,yaw:r.yaw,width:3.40+.75*Math.abs(r.f),height:2.7,
              variant:(p+j+style.kind)%3,kind:'shrub',priority:priority+.10,surface});
          }
        }
      }
    }
    return {strips,patches};
  }
  // Explicit support of a plant on the loft's upper-facing triangles.
  function rockTop(s,x,z){
    const a=(x-s.ax)*s.ux+(z-s.az)*s.uz;
    if(a<0||a>s.length)return -Infinity;
    const row=(s.rows.length-1)*a/s.length, c=s.profile.length;
    let best=-Infinity;
    for(let i=Math.max(0,Math.floor(row)-3);i<Math.min(s.rows.length-1,Math.ceil(row)+3);i++)for(let j=0;j<c-1;j++){
      const A=i*c+j,B=A+c,C=A+1,D=B+1;
      for(const [a,b,c] of [[A,B,C],[B,D,C]]){
        const p=a*3,q=b*3,r=c*3,v=s.pos,ux=v[q]-v[p],uz=v[q+2]-v[p+2],vx=v[r]-v[p],vz=v[r+2]-v[p+2];
        const d=ux*vz-uz*vx;if(Math.abs(d)<1e-6)continue;
        const xx=x-v[p],zz=z-v[p+2],u=(xx*vz-zz*vx)/d,w=(ux*zz-uz*xx)/d;
        if(u>=-1e-6&&w>=-1e-6&&u+w<=1+1e-6)best=Math.max(best,v[p+1]+u*(v[q+1]-v[p+1])+w*(v[r+1]-v[p+1]));
      }
    }
    return best;
  }
  // Horizontal ray to the front surface (same rows as the rendered mesh);
  // preserve authored leaf depth while conforming ivy to individual shelves.
  function facePoint(s,x,y,z){
    const a=(x-s.ax)*s.ux+(z-s.az)*s.uz;
    if(a<.1||a>s.length-.1)return null;
    const v=s.pos, cols=s.profile.length, rx=-s.nz,rz=s.nx;
    const along=(x-s.ax)*rx+(z-s.az)*rz;
    let best=Infinity;
    const row=a/s.length*(s.rows.length-1);
    for(let i=Math.max(0,Math.floor(row)-3);i<Math.min(s.rows.length-1,Math.ceil(row)+3);i++)for(let j=0;j<cols-1;j++){
      const A=i*cols+j,B=A+cols,C=A+1,D=B+1;
      for(const [aa,bb,cc] of [[A,B,C],[B,D,C]]){
        const p=aa*3,q=bb*3,r=cc*3;
        const pos=(n)=>(v[n]-s.ax)*rx+(v[n+2]-s.az)*rz;
        const dep=(n)=>(v[n]-x)*s.nx+(v[n+2]-z)*s.nz;
        const ps=pos(p),us=pos(q)-ps,vs=pos(r)-ps,uy=v[q+1]-v[p+1],vy=v[r+1]-v[p+1];
        const d=us*vy-uy*vs;if(Math.abs(d)<1e-6)continue;
        const dx=along-ps,dy=y-v[p+1],u=(dx*vy-dy*vs)/d,w=(us*dy-uy*dx)/d;
        if(u<-1e-6||w<-1e-6||u+w>1+1e-6)continue;
        const depth=dep(p)+u*(dep(q)-dep(p))+w*(dep(r)-dep(p));
        if(Math.abs(depth)<8.0)best=Math.min(best,depth);
      }
    }
    return best<Infinity?[x+s.nx*(best-.022),y,z+s.nz*(best-.022)]:null;
  }
  const bankCut=(t,cap,edge,d)=>t*clamp(cap*.96,8,35)*
    smooth(0,.52,d-edge+1.42)*(1-smooth(3.12,8.36,d));
  function recess(s,x,z){
    const u=(x-s.ax)*s.ux+(z-s.az)*s.uz;
    if(u<=0||u>=s.length)return 0;
    const j=u/s.length*(s.rows.length-1),i=Math.floor(j),r=s.rows[i],next=s.rows[i+1],q=j-i;
    const d=(x-s.ax)*s.nx+(z-s.az)*s.nz;
    if(d<-.88||d>10)return 0;
    const t=blend(r.taper,next.taper,q);
    if(!t)return 0;
    const cap=blend(r.cap,next.cap,q);
    const edge=blend(r.edge,next.edge,q);
    return bankCut(t,cap,edge,d);
  }
  // Horizontal ray against one authored caprock body. Used only while
  // baking approved ivy onto regional mountains, never as a game collider.
  function regionalFace(body,x,y,z,dx,dz) {
    const ox=x+dx*7.5,oz=z+dz*7.5,vx=-dx,vz=-dz;
    let near=Infinity;
    for(let k=0;k<body.idx.length;k+=3){
      const a=body.idx[k]*3,b=body.idx[k+1]*3,c=body.idx[k+2]*3,p=body.pos;
      const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2];
      const wx=p[c]-p[a],wy=p[c+1]-p[a+1],wz=p[c+2]-p[a+2];
      const hx=-vz*wy,hy=vz*wx-vx*wz,hz=vx*wy,d=ux*hx+uy*hy+uz*hz;
      if(Math.abs(d)<1e-7)continue;
      const rx=ox-p[a],ry=y-p[a+1],rz=oz-p[a+2],u=(rx*hx+ry*hy+rz*hz)/d;
      if(u<-.0001||u>1.0001)continue;
      const tx=ry*uz-rz*uy,ty=rz*ux-rx*uz,tz=rx*uy-ry*ux;
      const v=(vx*tx+vz*tz)/d;
      if(v<-.0001||u+v>1.0001)continue;
      const r=(wx*tx+wy*ty+wz*tz)/d;
      if(r>=0&&r<15&&r<near)near=r;
    }
    return near<Infinity?[ox-dx*near,y,oz-dz*near]:null;
  }
  function build(T,geometry,mat){
    const chunks=new Map();
    for(const s of geometry.strips){
      let c=chunks.get(s.id); if(!c)chunks.set(s.id,c={pos:[],clad:[],idx:[]});
      const off=c.pos.length/3;c.pos.push(...s.pos);c.clad.push(...s.clad);c.idx.push(...s.idx.map(i=>i+off));
    }
    return [...chunks].map(([name,c])=>{
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(c.pos,3));g.setAttribute('clad',new T.Float32BufferAttribute(c.clad,4));
      g.setIndex(c.idx);g.computeVertexNormals();g.computeBoundingSphere();
      const m=new T.Mesh(g,mat);m.name='ABZU_Shore_Bedrock_'+name;m.receiveShadow=true;m.matrixAutoUpdate=false;
      return m;
    });
  }
  const api={plan,facePoint,rockTop,recess,regionalFace,build};
  root.SinAbzuShoreRock=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
