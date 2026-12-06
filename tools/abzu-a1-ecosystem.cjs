// A1 forest placement foundation. Offline/pure; deliberately not wired into gameplay.
// Requires the processed Abzu terrain sampler and measured asset footprints before integration.
module.exports = (function ecosystem(){
  'use strict';
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
  const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
  const hash=(x,z,seed)=>{let h=(Math.imul(x,374761393)^Math.imul(z,668265263)^seed)>>>0;h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;};
  function noise(x,z,seed){const i=Math.floor(x),j=Math.floor(z),u=smooth(0,1,x-i),v=smooth(0,1,z-j);const a=hash(i,j,seed)*(1-u)+hash(i+1,j,seed)*u,b=hash(i,j+1,seed)*(1-u)+hash(i+1,j+1,seed)*u;return a*(1-v)+b*v;}
  function segment(x,z,a,b){const dx=b[0]-a[0],dz=b[1]-a[1],t=clamp(((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1));return Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz);}
  function line(x,z,points){let d=Infinity;for(let i=1;i<points.length;i++)d=Math.min(d,segment(x,z,points[i-1],points[i]));return d;}
  function edge(x,z,poly){return Math.min(line(x,z,poly),segment(x,z,poly[poly.length-1],poly[0]));}
  function inside(x,z,poly){let v=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [a,b]=poly[i],[c,d]=poly[j];if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)v=!v;}return v;}
  function rect(x,z,r){return Math.hypot(Math.max(0,Math.abs(x-r.x)-r.w/2),Math.max(0,Math.abs(z-r.z)-r.d/2));}
  // Candidates, not render instances: radii are conservative provisional ground footprints.
  // The caller must replace them with measured asset footprints before production use.
  const RULES=Object.freeze([
    {kind:'mediumTree',guild:'solid',spacing:6.5,radius:1.2,max:145,step:4,grade:.34},
    {kind:'mossRock',guild:'solid',spacing:4,radius:.9,max:85,step:3,grade:.52},
    {kind:'fallenWood',guild:'solid',spacing:7,radius:1.8,max:22,step:4,grade:.28},
    {kind:'fern',guild:'understory',spacing:1.8,radius:.35,max:340,step:1.5,grade:.40},
    {kind:'broadleaf',guild:'understory',spacing:2,radius:.4,max:250,step:1.5,grade:.38},
    {kind:'shrub',guild:'understory',spacing:2.4,radius:.55,max:220,step:1.8,grade:.43},
    {kind:'grass',guild:'ground',spacing:.75,radius:.12,max:1400,step:.85,grade:.48},
    {kind:'moss',guild:'ground',spacing:1.1,radius:.15,max:450,step:1.1,grade:.65},
    {kind:'reed',guild:'shore',spacing:1.25,radius:.25,max:160,step:1,grade:.25}
  ].map(Object.freeze));
  function weights({pathDistance,slope,moisture,canopy,variation}){
    const path=1-smooth(2.5,5.5,pathDistance),rock=smooth(.25,.66,slope),wet=clamp(moisture),shade=clamp(canopy),v=clamp(variation);
    const rest=(1-path)*(1-rock);
    const w=[rest*(.24+.7*shade)*(1-.65*wet),path+.09*rest,rock*(1-path)+.06*rest,rest*(.15+.35*v),rest*wet*(.3+.5*shade),rest*wet*(.2+.5*(1-v))];
    const sum=w.reduce((a,b)=>a+b,0);return w.map(x=>x/sum);
  }
  function buildPlacementPlan({region,dock,sample,heroAnchors=[],seed=20261207}){
    if(region?.key!=='A1'||!Array.isArray(region.envelope)||region.envelope.length<3||!Array.isArray(region.path)||region.path.length<2||!dock||dock.area!=='A1'||typeof sample!=='function')throw new TypeError('A1 geometry, M1 and processed terrain sampler are required');
    const poly=region.envelope,path=region.path,boxes=[...(region.clearings||[]),...(region.footprints||[])],dockLine=[dock.anchor,dock.shore,dock.tip,dock.approach],xs=poly.map(p=>p[0]),zs=poly.map(p=>p[1]),bounds=[Math.min(...xs),Math.max(...xs),Math.min(...zs),Math.max(...zs)];
    const placements=[],rejectedHeroes=[],buckets=new Map(),CELL=8;
    const key=(i,j)=>i+':'+j;
    function nearby(x,z,r,fn){for(let i=Math.floor((x-r)/CELL);i<=Math.floor((x+r)/CELL);i++)for(let j=Math.floor((z-r)/CELL);j<=Math.floor((z+r)/CELL);j++)for(const p of buckets.get(key(i,j))||[])if(fn(p,Math.hypot(x-p.x,z-p.z)))return true;return false;}
    function put(p){placements.push(p);const k=key(Math.floor(p.x/CELL),Math.floor(p.z/CELL));if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(p);}
    function inspect(x,z,r,grade,kind){
      if(!inside(x,z,poly)||edge(x,z,poly)<r+.5||line(x,z,path)<4.5+r||line(x,z,dockLine)<dock.width*.5+2+r||boxes.some(b=>rect(x,z,b)<r+2))return null;
      const probes=[[0,0],[r,0],[-r,0],[0,r],[0,-r]].map(([dx,dz])=>sample(x+dx,z+dz));
      if(probes.some(s=>!s||s.reserved||!s.walkable||![s.height,s.slope,s.waterDistance].every(Number.isFinite)||s.slope<0||s.slope>grade||s.height<(kind==='reed'?.15:1.1)||s.waterDistance<0))return null;
      const s=probes[0],waterDistance=s.waterDistance;if(kind==='reed'&&(waterDistance>9||s.height>2.5))return null;
      if((kind==='mediumTree'||kind==='heroTree')&&waterDistance<5+r)return null;
      const moisture=(1-smooth(3,32,waterDistance))*.75+.25*noise(x/17,z/17,seed+11);
      const canopy=clamp(noise(x/19,z/19,seed+23)*1.4-.16);
      return {height:s.height,moisture,canopy,slope:s.slope,pathDistance:line(x,z,path),variation:noise(x/7,z/7,seed+41)};
    }
    // Never move a hero tree automatically into a different composition: report invalid anchors.
    for(const a of heroAnchors){
      if(!a||typeof a.id!=='string'||![a.x,a.z,a.radius].every(Number.isFinite)||a.radius<=0||a.radius>8)throw new TypeError('Invalid authored hero anchor');
      if(placements.some(p=>p.id===a.id))throw new Error('Duplicate hero id');
      const m=inspect(a.x,a.z,a.radius,.30,'heroTree');
      if(!m||nearby(a.x,a.z,20,(p,d)=>d<a.radius+p.radius+4)){rejectedHeroes.push(a.id);continue;}
      put({id:a.id,kind:'heroTree',guild:'solid',x:a.x,y:m.height,z:a.z,radius:a.radius,spacing:8,yaw:hash(Math.round(a.x*10),Math.round(a.z*10),seed)*Math.PI*2,scale:1,chunk:[Math.floor(a.x/24),Math.floor(a.z/24)]});
    }
    for(let n=0;n<RULES.length;n++){
      const rule=RULES[n],s=seed+Math.imul(n+1,131071),candidates=[];
      // One jittered candidate per local grid cell, then deterministic ranked Poisson rejection.
      for(let i=Math.floor(bounds[0]/rule.step);i<=Math.ceil(bounds[1]/rule.step);i++)for(let j=Math.floor(bounds[2]/rule.step);j<=Math.ceil(bounds[3]/rule.step);j++){
        const x=(i+hash(i,j,s))*rule.step,z=(j+hash(i,j,s+1))*rule.step,m=inspect(x,z,rule.radius,rule.grade,rule.kind);if(!m)continue;
        const cluster=smooth(.22,.72,noise(x/12,z/12,s+2)),shade=m.canopy,wet=m.moisture;
        const density=clamp(({mediumTree:.20+.65*shade,mossRock:.12+.65*m.slope,fallenWood:.10+.42*shade,fern:.18+.53*wet+.20*shade,broadleaf:.12+.53*wet,shrub:.15+.5*shade,grass:.23+.38*(1-shade)+.15*wet,moss:.12+.66*wet,reed:.65})[rule.kind]*(.25+.75*cluster));
        const ticket=hash(i,j,s+3);if(ticket>=density)continue;
        candidates.push({x,z,i,j,m,rank:hash(i,j,s+4)});
      }
      candidates.sort((a,b)=>a.rank-b.rank||a.i-b.i||a.j-b.j);
      let count=0;
      for(const c of candidates){
        if(count>=rule.max)break;
        if(nearby(c.x,c.z,20,(p,d)=>{
          if(p.guild==='solid'&&d<p.radius+rule.radius+.35)return true;
          if(rule.guild==='solid'&&p.guild==='solid')return d<Math.max(rule.spacing,p.spacing,p.radius+rule.radius+1);
          return p.guild===rule.guild&&d<Math.max(rule.spacing,p.spacing);
        }))continue;
        const size=hash(c.i,c.j,s+5),scale=.8+.4*size;
        // Radius is the maximum expected footprint across scale variation, not a collider.
        put({id:rule.kind+':'+c.i+':'+c.j,kind:rule.kind,guild:rule.guild,x:c.x,y:c.m.height,z:c.z,radius:rule.radius,spacing:rule.spacing,yaw:hash(c.i,c.j,s+6)*Math.PI*2,scale,chunk:[Math.floor(c.x/24),Math.floor(c.z/24)],surfaceWeights:weights(c.m)});
        count++;
      }
    }
    return {seed,placements,rejectedHeroes};
  }
  return {buildPlacementPlan,weights,RULES};
})();
