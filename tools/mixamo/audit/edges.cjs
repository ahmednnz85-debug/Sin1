const fs=require('fs'),vm=require('vm'),path=require('path');const root='/workspace/Sin1-loco';
const ctx={window:{THREE:{}},performance:{now:()=>0},addEventListener(){},console};vm.runInNewContext(fs.readFileSync(root+'/sin-hero.js','utf8'),ctx);
const C=ctx.window.SinHero.CONFIG;
const info=k=>{const A=C.AXE_ATTACKS[k]||C.ATTACKS[k];if(!A)return null;const clip=C.AXE_ATTACK_CLIPS[k]||C.CLIPS[A.clip]||C.CLIPS[k]||A.clip;return{clip,from:A.from||0,exit:A.cancel,end:A.end};};
const keys=new Set([...Object.keys(C.AXE_GRAPH),...Object.values(C.AXE_GRAPH).flatMap(o=>Object.values(o)),...C.COMBO.light,C.COMBO.heavy]);
const edges=[];for(const a of Object.keys(C.AXE_GRAPH))for(const[kind,b]of Object.entries(C.AXE_GRAPH[a]))edges.push([a,kind,b]);
C.COMBO.light.forEach((k,i)=>{if(C.COMBO.light[i+1]&&!(C.AXE_GRAPH[k]&&C.AXE_GRAPH[k].light))edges.push([k,'light',C.COMBO.light[i+1]]);});
const I={};for(const k of keys)I[k]=info(k);
console.log(JSON.stringify({I,edges,cidle:C.CLIPS.cidle||C.CLIPS.combatIdle,COMBO:C.COMBO}));
