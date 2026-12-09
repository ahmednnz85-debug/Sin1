#!/usr/bin/env node
/* QA only. Walk M1 with keyboard input and the real camera/CharacterMotor.
   NODE_PATH=… THREE_DIR=… node tools/abzu-m1-walk.cjs <game-url> <report-directory>
   Use an isolated Developer Hub profile. Steering re-aims with the Dev Hub,
   but character location, collision, animation and floor are never overridden. */
'use strict';
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path');
const base=new URL(process.argv[2]||'http://127.0.0.1:8080/index.html');
base.searchParams.set('dev','1'); base.searchParams.set('level','A1_ArrivalGate');
const out=process.argv[3]||'m1-walk-report';fs.mkdirSync(out,{recursive:true});
const from=Math.max(0,+(process.env.M1_FROM||1)-1), until=+(process.env.M1_TO||Infinity);
const scale=Math.min(5,Math.max(1,+(process.env.M1_TIMESCALE||2.4)));
const photoIds=process.env.M1_PHOTOS?.split(',').map(Number);
const tier=process.env.M1_TIER||'high';
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 try{
 const ctx=await browser.newContext({viewport:{width:1080,height:506},deviceScaleFactor:1,isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'});
 const page=await ctx.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(/shader error|THREE.WebGLProgram|Abzu M1/i.test(m.text())||m.type()==='error') errors.push(m.text().slice(0,2400));});
 if(process.env.THREE_DIR)await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/,r=>r.fulfill({path:path.join(process.env.THREE_DIR,r.request().url().replace(/^.*three@0\.187\.0\//,'').split('?')[0]),contentType:'text/javascript'}));
 await page.addInitScript(tier=>{
   for(const k of ['sin.gfx.tier','sin-dev:sin.gfx.tier'])localStorage.setItem(k,tier);
   let rr;
   Object.defineProperty(window,'__R',{configurable:true,get:()=>rr,set(r){
     if(rr===r)return;rr=r;const render=r.render.bind(r);let first=0;
     r.render=(scene,camera)=>{
       if(!scene.isScene||!scene.getObjectByName('SinHeroRoot')||window.__m1Capture||first++%900===0)return render(scene,camera);
     };
   }});
 },tier);
 await page.goto(base.href,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__sinDev?.ready||window.__sinDev?.error,null,{timeout:100000});
 const setup=await page.evaluate(({from,scale,startOverride})=>{
   if(!window.__sinDev.ready)throw Error(window.__sinDev.error);
   const game=SinDevHub.game(), S=PalaceInterior.abzu(), A=SinAbzuArrival, F=PalaceInterior.r3Frame();
   const H=game.hero(), U=A.UV, W=A.W;
   function where(){
      const p=H.position,x=p.x-F.portalX,z=p.z-F.front;
      return [x,p.y-F.floorY,z];
   }
   const asTarget=(name,[u,v,y],extra={})=>{const [x,z]=W(u,v);return {name,x,z,y,...extra};};
   const L=A.LV,C=A.VC,R=A.CIR;
   const fly=(id,t,name)=>{const f=A.PLAN.flights.find(f=>f.id===id);
     const [x,z,y]=f.low.map((n,i)=>n+(f.high[i]-n)*t); return {name:name||id,x,z,y,flight:id};};
   const ring=(side,r,deg,y)=>{const t=deg*Math.PI/180;return [side*r*Math.cos(t),C+r*Math.sin(t),y];};
   const stops=[
      asTarget('01-gate-west',[-11,6,L.gate]),asTarget('02-gate-east',[11,6,L.gate]),asTarget('03-causeway',[0,23,L.gate]),
      fly('A1 F1',.85,'04-front-flight'),asTarget('05-ring-west',[-25,C+1,L.ring]),
      asTarget('06-front-landing',[0,36,L.ring]),fly('A1 F2',.85,'07-circle-flight'),
      asTarget('08-mosaic',[0,C,L.circle]),
      asTarget('09-west-bridge',[-35,C,L.circle]),asTarget('10-west-front-promenade',ring(-1,44,-37,L.circle)),
      asTarget('11-west-tier',ring(-1,50,-31,L.circle+1.5)),asTarget('12-west-cliff-walk',ring(-1,54.5,-21,L.tier)),
      asTarget('13-west-relief-walk',ring(-1,54.5,-9,L.tier)),asTarget('14-west-rear-crescent',ring(-1,54.5,25,L.tier)),
      fly('A1 side flight L',.84,'15-west-harbour-flight'),asTarget('16-harbour-west',[-33,113,L.harbour]),
      fly('A1 water stair L upper',.55,'17-quay-west-upper'),fly('A1 water stair L lower',.55,'18-quay-west-lower'),
      asTarget('19-quay',[0,129,L.quay]),fly('A1 pier steps',.22,'20-pier-steps'),
      asTarget('21-pier-tip',[0,A.PIER.root+15,L.deck]),
      fly('A1 water stair R lower',.64,'22-quay-east-lower'),fly('A1 water stair R upper',.64,'23-quay-east-upper'),
      asTarget('24-harbour-east',[33,113,L.harbour]),fly('A1 side flight R',.29,'25-east-harbour-flight'),
      asTarget('26-east-rear-crescent',ring(1,54.5,25,L.tier)),asTarget('27-east-relief-walk',ring(1,54.5,2,L.tier)),
      asTarget('28-east-tier',ring(1,50,-24,L.circle+1.5)),asTarget('29-east-front-promenade',ring(1,44,-37,L.circle)),
      asTarget('30-east-bridge',[35,C,L.circle]),asTarget('31-ring-east',[25,C+1,L.ring]),
      asTarget('32-rear-platform',[0,83,L.circle]),fly('A1 R1',.82,'33-rear-flight-one'),asTarget('34-rear-landing',[0,95,L.tier]),
      fly('A1 R2',.83,'35-rear-flight-two'),asTarget('36-harbour-axis',[0,114,L.harbour])
   ];
   const D=.56, edges=[[-1,0],[1,0],[0,1],[0,-1],[-1,1],[1,1],[-1,-1],[1,-1]];
   const floor=(x,z,y)=>S.nearFloor(x,z,y).y;
   const passage=(a,x,z)=>{
     let [px,y,pz]=a; const ox=px,oz=pz,N=Math.max(1,Math.ceil(Math.hypot(x-px,z-pz)/.15));
     for(let i=1;i<=N;i++){
       const q=ox+(x-ox)*i/N,t=oz+(z-oz)*i/N;
       if(S.blockedAt(q,t,y,px,pz))return null;
       y=floor(q,t,y);px=q;pz=t;
     }return [x,y,z];
   };
   function route(t,avoid) {
     const start=where();start[1]=floor(start[0],start[2],start[1]);
     const estimate=(x,y,z)=>Math.hypot(t.x-x,t.z-z)+Math.abs(t.y-y)*.95;
     const heap=[], put=n=>{let i=heap.push(n)-1;while(i){const p=(i-1)>>1;if(heap[p].f<=n.f)break;heap[i]=heap[p];i=p;}heap[i]=n;};
     const pop=()=>{const a=heap[0],e=heap.pop();if(heap.length){let i=0;while(i*2+1<heap.length){let k=i*2+1;if(k+1<heap.length&&heap[k+1].f<heap[k].f)k++;if(heap[k].f>=e.f)break;heap[i]=heap[k];i=k;}heap[i]=e;}return a;};
     const mk=(i,j,q,g,parent)=>({i,j,q,g,f:g+estimate(...q)*1.08,parent});
     const key=(i,j,y)=>i+':'+j+':'+Math.round(y*5);
     const first=mk(0,0,start,0,null),cost=new Map([[key(0,0,start[1]),0]]);put(first);
     let goal=null,best=first,nextCost=0;
     for(let v=0;heap.length&&v<64000;v++){
       const a=pop(),[x,y,z]=a.q;
       if(estimate(...a.q)<estimate(...best.q))best=a;
       const dd=Math.hypot(x-t.x,z-t.z);
       if(dd<(t.flight ? .75 : 2.0)&&Math.abs(y-t.y)<(t.flight? .53:.35)){
         goal=a;if(dd<1.15||!avoid)break;
       }
       for(const [i,j] of edges){
         const ii=a.i+i,jj=a.j+j, nx=start[0]+ii*D,nz=start[2]+jj*D;
         const [u,vv]=U(nx,nz);if(Math.abs(u)>64||vv<-18||vv>155)continue;
         const q=passage(a.q,nx,nz);if(!q)continue;
         nextCost=a.g+Math.hypot(i,j)*D+.07*Math.abs(q[1]-y);
         if(avoid&&Math.hypot(q[0]-avoid[0],q[2]-avoid[2])<.9)nextCost+=2;
         const k=key(ii,jj,q[1]);if(cost.has(k)&&cost.get(k)<=nextCost)continue;
         cost.set(k,nextCost);put(mk(ii,jj,q,nextCost,a));
       }
     }
     if(!goal)throw Error(t.name+' no connector; nearest '+JSON.stringify(best.q));
     const chain=[];for(let a=goal;a;a=a.parent)chain.unshift(a.q);
     const way=[];for(let i=0;i<chain.length-1;){
       let k=i+1;for(let j=i+2;j<chain.length&&j<i+13;j++){
         const to=chain[j], leg=passage(chain[i],to[0],to[2]);if(leg&&Math.abs(leg[1]-to[1])<.32)k=j;
       }way.push(chain[k]);i=k;
     }
     return way;
   }
   const sleepFrames=(until)=>new Promise((res,rej)=>{const f=()=>{try{if(until())res();else requestAnimationFrame(f);}catch(e){rej(e);}};requestAnimationFrame(f);});
   window.__m1Visit=async(i)=>{
     const t=stops[i], from=where();let way=route(t),k=0,frames=0, travelled=0,peek=from,noMove=0,retries=0,last=null,maxBelow=0;
     await sleepFrames(()=>{
       const p=where(), d=Math.hypot(p[0]-peek[0],p[2]-peek[2]); peek=p;frames++;travelled+=d;
       const floorY=floor(...[p[0],p[2],p[1]+.23]);maxBelow=Math.max(maxBelow,floorY-p[1]);
       if(!p.every(Number.isFinite)||p[1]<.14)throw Error(t.name+' invalid hero position '+p);
       if(d<.002)noMove++;else noMove=0;
       while(k<way.length&&Math.hypot(p[0]-way[k][0],p[2]-way[k][2])<.14)k++;
       if(k>=way.length)return true;
       if(noMove>=26){
         if(++retries>3)throw Error(t.name+' motor blocked '+JSON.stringify({p,next:way[k],why:S.lastBlock,k}));
         way=route(t,way[k]); k=0; noMove=0;last=null;
         if(!way.length)return true;
       }
       if(frames>7200)throw Error(t.name+' traversal timed out');
       const f=Math.atan2(way[k][0]-p[0],way[k][2]-p[2]);
       if(last===null||Math.abs(Math.atan2(Math.sin(f-last),Math.cos(f-last)))>.035){game.setFacing(f);last=f;}
       return false;
     });
     const dest=where(), error=Math.hypot(dest[0]-t.x,dest[2]-t.z), deltaY=Math.abs(dest[1]-t.y);
     if(error>(t.flight?1:2.2)||deltaY>(t.flight? .73:.48))throw Error(t.name+' wrong arrival '+JSON.stringify({error,deltaY,dest,t}));
     return {name:t.name,flight:t.flight||null,travelled:+travelled.toFixed(2),frames,retries,location:dest.map(v=>+v.toFixed(3)),maxFloorLag:+maxBelow.toFixed(3)};
   };
   window.__m1View=async()=>{
     window.__m1Capture=true;
     await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
     window.__m1Capture=false;
     return game.renderer.domElement.toDataURL('image/jpeg',.91).split(',')[1];
   };
   if(from>0){
     const previous=stops[from-1], ov=startOverride?.split(',').map(Number);
     S.place(H,game.setFacing,ov||[previous.x,previous.y,previous.z],A.THETA);
   }
   window.__m1WalkReady=true;window.__sinTimeScale=scale;
   return {tier:SinGfx.status().tier,build:window.__SIN_BUILD__,stops:stops.map(s=>s.name),initial:where(),segmentStart:from+1,clockMultiplier:scale};
 },{from,scale,startOverride:process.env.M1_START});
 if(setup.tier!==tier)throw Error('Requested '+tier+' but got '+setup.tier);
 console.log('WALK',JSON.stringify(setup));
 const results=[], baseReport={setup,results,errors};
 const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(baseReport,null,2));
 save();
 for(let i=from;i<Math.min(until,setup.stops.length);i++){
    await page.keyboard.down('KeyW');
    let r;
    try{r=await page.evaluate(i=>window.__m1Visit(i),i);}
    catch(e){baseReport.failed=String(e);save();throw e;}
    finally{await page.keyboard.up('KeyW');}
    results.push(r);console.log(JSON.stringify(r));
    save();
    if(!photoIds||photoIds.includes(i+1)){
      const jpg=await page.evaluate(()=>window.__m1View());
      fs.writeFileSync(path.join(out,r.name+'.jpg'),Buffer.from(jpg,'base64'));
    }
 }
 if(errors.length)throw Error(errors.join('\n'));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
