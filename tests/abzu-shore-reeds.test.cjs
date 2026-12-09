'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Abzu=require('../abzu-world');
const Arrival=require('../abzu-arrival');
const Shore=require('../abzu-shore-reeds');

test('real Abzu wetline supports grounded varied beds while protecting routes, architecture and walks',async()=>{
  const grid=await Abzu.buildGrid();
  const surface=(x,z)=>Abzu.sampleGrid(grid,x,z),walk=(x,z)=>Abzu.walkable(grid,x,z);
  const ctx={world:Abzu.WORLD,water:Abzu.WATER,surface,walk,
    reserved:(x,z)=>grid.reserved[Abzu.nodeOf(x,z)],zone:(x,z)=>grid.zone[Abzu.nodeOf(x,z)],
    waterZone:Abzu.ZONE.water,mooring:Abzu.PLAN.moorings,routes:Abzu.LAYOUT.boat_routes,
    routeOrigin:[350,475],extra:[Arrival.BASIN],colliders:Abzu.PLAN.colliders};
  const plants=Shore.plan(ctx),skip=Shore.keepout(ctx.mooring,ctx.routes,ctx.routeOrigin,ctx.colliders);
  assert.deepEqual(Shore.plan(ctx),plants);
  assert(plants.length>=1000);
  assert.deepEqual([...new Set(plants.map(p=>p.kind))].sort(),['Cattail','ReedA','ReedB','ReedC']);
  const docks=ctx.mooring[0].b;
  assert(plants.filter(p=>Math.hypot(p.x-docks.cx,p.z-docks.cz)<65).length>=12);
  const vista=plants.filter(p=>Math.hypot(p.x+137,p.z-333)<100);
  assert(vista.filter(p=>p.kind==="Cattail"&&p.scale>=3).length>=8,"cattails make a distinct silhouette near the quay");
  assert(vista.filter(p=>p.kind!=="Cattail"&&p.scale>=3).length>=20,"readable reeds are grouped in the first lake vista");
  for(const p of plants){
    assert(!skip(p.x,p.z));
    assert(!walk(p.x,p.z));
    assert(p.x>ctx.world.minX&&p.x<ctx.world.maxX&&p.z>ctx.world.minZ&&p.z<ctx.world.maxZ);
    assert(Math.abs(surface(p.x,p.z)-p.y-.054)<1e-8);
    assert(p.y>=-1.434-1e-7&&p.y<=.626+1e-7);
  }
});

test('cattail restores diffuse maps without altering geometry or the binary chunk',()=>{
  const ext='KHR_materials_pbrSpecularGlossiness';
  const doc={asset:{version:'2.0'},extensionsUsed:[ext],extensionsRequired:[ext],
    materials:[{extensions:{[ext]:{diffuseTexture:{index:1},diffuseFactor:[.8,.7,.6,1]}},
      normalTexture:{index:2},doubleSided:true}],
    meshes:[{primitives:[{attributes:{POSITION:4}}]}]};
  const js=Buffer.from(JSON.stringify(doc)),size=(js.length+3)&~3;
  const buf=Buffer.alloc(20+size+12,0x20);
  buf.writeUInt32LE(0x46546c67,0);buf.writeUInt32LE(2,4);buf.writeUInt32LE(buf.length,8);
  buf.writeUInt32LE(size,12);buf.writeUInt32LE(0x4e4f534a,16);js.copy(buf,20);
  buf.writeUInt32LE(4,20+size);buf.writeUInt32LE(0x004e4942,24+size);buf.writeUInt32LE(0x12345678,28+size);
  const out=Buffer.from(Shore.pbrCattail(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength))),
    newSize=out.readUInt32LE(12),parsed=JSON.parse(out.subarray(20,20+newSize).toString());
  assert.deepEqual(parsed.meshes,doc.meshes);
  assert.deepEqual(parsed.materials[0].pbrMetallicRoughness.baseColorTexture,{index:1});
  assert.deepEqual(parsed.materials[0].pbrMetallicRoughness.baseColorFactor,[.8,.7,.6,1]);
  assert.deepEqual(parsed.materials[0].normalTexture,{index:2});
  assert.equal(parsed.materials[0].doubleSided,true);
  assert(!parsed.extensionsRequired?.includes(ext));
  assert.deepEqual(out.subarray(20+newSize),buf.subarray(20+size));
});
