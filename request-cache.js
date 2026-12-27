'use strict';
const assert=require('assert/strict'),fs=require('fs'),path=require('path');
function setup(base,clock=()=>Date.now()){
 const cache=new Map(),counts={},t0=clock();let hits=0,misses=0,invalidations=0;
 const ttl=(n,a)=>n==='state'?2500:n==='missions'?2000:n==='map'?15000:n==='options'&&a.about==='wares'?60000:n==='market'?1000:0;
 const key=(n,a)=>n+' '+JSON.stringify(Object.fromEntries(Object.entries(a||{}).filter(([k])=>k!=='pilot').sort(([a],[b])=>a.localeCompare(b))));
 function note(n,ms,ok){const k=counts[n]??={calls:0,failures:0,totalMs:0};k.calls++;k.failures+=ok?0:1;k.totalMs+=ms;}
 function invalidate(){cache.clear();invalidations++;}
 function remember(n,a,r){const t=ttl(n,a);if(!t||!r?.ok)return;
  const now=clock();cache.set(key(n,a),{at:now,result:r});
  if(n==='state')for(const p of r.state?.places??[]){if(Number.isSafeInteger(p?.sector?.id)&&r.state.places.length===1)cache.set(key('state',{sector:p.sector.id}),{at:now,result:r});}
  while(cache.size>64)cache.delete(cache.keys().next().value);
 }
 async function read(n,a,fetch){const k=key(n,a),v=cache.get(k),t=ttl(n,a);
  if(t&&v&&clock()-v.at<=t){hits++;return v.result;}
  misses++;return fetch(n,a);
 }
 function snapshot(){return {ok:true,updated:new Date(clock()).toISOString(),started:new Date(t0).toISOString(),cache_hits:hits,cache_misses:misses,mutations_invalidated:invalidations,cache_entries:cache.size,native_calls:Object.fromEntries(Object.entries(counts).map(([n,v])=>[n,{calls:v.calls,failures:v.failures,mean_ms:v.calls?Math.round(v.totalMs/v.calls):0}])),note:'Only background reads cached; explicit commands and mutation validation use fresh native state.'};}
 function status(){const f=path.join(base,'performance-health.json'),tmp=f+'.tmp';fs.writeFileSync(tmp,JSON.stringify(snapshot()));fs.renameSync(tmp,f);}
 return{note,invalidate,remember,read,snapshot,status};
}
async function selftest(){let t=1000,n=0;const c=setup('.',()=>t);const fetch=async(k,a)=>{n++;const r={ok:true,state:{places:[{sector:{id:1}}]}};c.remember(k,a,r);return r};await c.read('state',{},fetch);await c.read('state',{sector:1},fetch);assert.equal(n,1);t+=2600;await c.read('state',{sector:1},fetch);assert.equal(n,2);c.invalidate();await c.read('state',{sector:1},fetch);assert.equal(n,3);assert.equal(c.snapshot().cache_hits,1);assert.equal(c.snapshot().mutations_invalidated,1);const fail=async()=>({ok:false});await c.read('missions',{},fail);await c.read('missions',{},fail);assert.equal(c.snapshot().cache_misses,5);console.log('6 cache checks passed; no game calls')}
module.exports={setup,selftest};if(require.main===module)selftest().catch(e=>{console.error(e);process.exitCode=1});
