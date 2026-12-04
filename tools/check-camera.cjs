#!/usr/bin/env node
/* Sample the real game's camera across the live Developer Hub registry. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require(process.env.SIN_PLAYWRIGHT||'playwright');

const flags = new Map();
for(let i=2;i<process.argv.length;i+=2) flags.set(process.argv[i],process.argv[i+1]);
const url=flags.get('--url')||'http://127.0.0.1:8080/index.html';
const dir=flags.get('--out')||'/tmp/sin-camera';
const only=flags.get('--stage');
const browserName=flags.get('--browser')||'chromium';
const viewport={width:852,height:393};
const qs=area=>url+`?dev=1&debugCamera=1&level=${encodeURIComponent(area)}`;
const omega=(arr)=>Math.max(...arr)-Math.min(...arr);

async function installSampledRender(page){
  await page.addInitScript(()=>{
    let renderer;
    Object.defineProperty(window,'__R',{configurable:true,get:()=>renderer,set(value){
      if(!value||value===renderer)return;
      renderer=value;
      const native=value.render.bind(value);
      window.cameraDraw=native;
      value.render=(scene,cam)=>{
        if(!scene.getObjectByName('SinHeroRoot'))native(scene,cam);
      };
    }});
  });
}

async function boot(page,area){
  await page.goto(qs(area),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__sinDev?.ready||window.__sinDev?.error,null,{timeout:210000,polling:250});
  const failed=await page.evaluate(()=>window.__sinDev.error||null);
  assert.equal(failed,null,area);
}

async function orbit(page,area){
  return page.evaluate(async id=>{
    if(window.__sinDev.area.id!==id)SinDevHub.go(id);
    const bridge=SinDevHub.game(), player=bridge.hero();
    const count=18, radii=[], fallback=[], obstacle=new Set();
    for(let i=0;i<count;i++){
      await new Promise(requestAnimationFrame);
      const h=player.position,world=PalaceInterior.ownsGround()?PalaceInterior.cameraWorld():null;
      bridge.placeCamera(h,bridge.yaws()[0]+i*Math.PI*2/count,3.45);
      const sample=window.__sinCamera(), [x,y,z]=sample.actual;
      if(![x,y,z,...sample.desired,...sample.pivot].every(Number.isFinite))throw Error('Nonfinite camera output');
      if(world){
        const boxes=[];
        world.collect(h.x,h.y,h.z,7,boxes);
        const hits=boxes.filter(b=>SinCamera.clearance(x,y,z,b,sample.radius)<-.01);
        if(hits.length)obstacle.add(hits[0].tag||'architecture');
      }
      radii.push(SinCamera.bodyDistance(bridge.camera.position,h));
      fallback.push(sample.fallback);
    }
    const heroLocation=player.position.toArray();
    bridge.placeCamera(player.position,bridge.yaws()[0],3.45);
    if(window.cameraDraw){
      cameraDraw(bridge.scene,bridge.camera);
    }
    return {area:id, minBody:Math.min(...radii),fallback:fallback.filter(Boolean).length,
      profiles:count,penetrated:[...obstacle],hero:heroLocation,
      triangles:bridge.renderer.info.render.triangles,drawCalls:bridge.renderer.info.render.calls,
      memory:window.SinProcessMemory?.last?.()};
  },area);
}

async function touchBackward(page,ctx){
  const cdp=await ctx.newCDPSession(page);
  const pos=await page.locator('#stick').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2,dy:r.height*.30};
  });
  const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
  const point={x:pos.x,y:pos.y,id:1};
  await touch('touchStart',[point]);
  await touch('touchMove',[{...point,y:point.y+pos.dy}]);
  const frames=await page.evaluate(async ()=>{
    const g=SinDevHub.game(), rows=[];
    for(let i=0;i<65;i++){
      await new Promise(requestAnimationFrame);
      rows.push({yaw:g.yaws(),p:g.hero().position.toArray(),mode:window.__sinCamera().mode});
    }
    return rows;
  });
  await touch('touchEnd',[]);
  const start=frames[12],end=frames.at(-1);
  const dx=end.p[0]-start.p[0],dz=end.p[2]-start.p[2],yaw=start.yaw[2];
  return {samples:frames.length, yawRangeRad:omega(frames.slice(12).map(f=>f.yaw[1])),
    inputBasisRangeRad:omega(frames.slice(12).map(f=>f.yaw[2])),
    distance:Math.hypot(dx,dz),backwardsDisplacement:-(Math.sin(yaw)*dx+Math.cos(yaw)*dz)};
}

(async()=>{
  fs.mkdirSync(dir,{recursive:true});
  const browser=browserName==='webkit'?
    await webkit.launch({executablePath:process.env.SIN_WEBKIT}):
    await chromium.launch({executablePath:process.env.SIN_CHROMIUM,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{
    const ctx=await browser.newContext({viewport,isMobile:true,hasTouch:true});
    const page=await ctx.newPage(), errors=[], results=[];
    page.on('pageerror',e=>{errors.push(String(e)); console.error(e);});
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,350));});
    await installSampledRender(page);
    await page.goto(url+'?dev=1',{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#sin-dev-list .area',{timeout:180000});
    const all=await page.evaluate(()=>SinAreas.list());
    const stages=[...new Set(all.filter(a=>!only||a.stage===only).map(a=>a.stage))];
    assert.ok(stages.length);
    let backward;
    const noClip=[];
    for(const stage of stages){
      const areas=all.filter(a=>a.stage===stage);
      await boot(page,areas[0].id);
      for(const area of areas){
        if((stage==='outdoor'&&area!==areas[0]) || (stage==='irkalla'&&area.id.endsWith('ThroneHall')))await boot(page,area.id);
        const sample=await orbit(page,area.id);
        results.push(sample);
        console.log(JSON.stringify(sample));
        if(!backward&&browserName==='chromium'&&stage==='outdoor'){
          backward=await touchBackward(page,ctx);
          console.log(JSON.stringify({backward}));
        }
      }
      await page.screenshot({path:path.join(dir,`${stage}.jpg`),type:'jpeg',timeout:60000});
      noClip.push(await page.evaluate(stage=>{
        const view=SinDevHub.game().camera;
        const context=view.position.toArray();
        SinDevHub.tools.setFly(true);
        const entered=!!document.getElementById('sin-dev-fly');
        const lensHeld=view.position.toArray().every((v,i)=>v===context[i]);
        SinDevHub.tools.setFly(false);
        return {stage,entered,lensHeld,exited:!document.getElementById('sin-dev-fly')};
      },stage));
    }
    fs.writeFileSync(path.join(dir,'camera.json'),JSON.stringify({results,backward,noClip,errors},null,2));
    assert.ok(results.every(r=>!r.penetrated.length),'Lens intersected an environment collider');
    assert.ok(!backward||backward.yawRangeRad<.03 && backward.backwardsDisplacement>.2,'Backward hold was redirected');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
