'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {setup}=require('./red-session');
function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'galaxy-red-recovery-'));
 let pid=7,now=100000,occupied=false,calls=[],afterFail=false,reply=null;
 const state={ok:true,state:{your_name:'RED',you_lead:{whole_company:true},player_ship:{id:1},led_ships:[],time:100}};
 const red=setup({base:dir,game:()=>pid,clock:()=>now,call:async n=>{calls.push(n);if(n==='pilots')return {ok:true,pilots:[{name:'RED',seat:11,free_to_take:!occupied}]};if(n==='take_pilot'){occupied=true;return {ok:true}};if(n!=='state')throw Error('Unexpected mock call');if(afterFail){pid=null;afterFail=false}return reply||state},invalidate:()=>{},write:(file,obj)=>fs.writeFileSync(file,JSON.stringify(obj)),notify:()=>{}});
 return {red,calls,setPid:p=>pid=p,advance:n=>now+=n,failAfter:()=>afterFail=true,reply:r=>reply=r};
}
async function main(){
 let f=fixture();assert((await f.red.probe(true)).ok);assert(f.red.ready());let epoch=f.red.epoch();
 f.advance(26000);f.setPid(null);assert(!(await f.red.probe()).ok);assert(!f.red.ready());assert(!f.red.sameGame());assert.equal(f.red.epoch(),epoch);
 f.advance(10000);f.setPid(7);assert((await f.red.probe()).ok);assert(f.red.ready());assert.equal(f.calls.filter(x=>x==='take_pilot').length,1);assert.equal(f.calls.filter(x=>x==='pilots').length,1);
 f.advance(26000);f.failAfter();assert(!(await f.red.probe()).ok);assert(!f.red.ready());f.advance(10000);f.setPid(7);assert((await f.red.probe()).ok);assert(f.red.ready());assert.equal(f.calls.filter(x=>x==='take_pilot').length,1);
 f.advance(26000);f.setPid(8);assert(!(await f.red.probe()).ok);assert(!f.red.ready());assert.notEqual(f.red.epoch(),epoch);assert.equal(f.calls.filter(x=>x==='take_pilot').length,1);assert.equal(f.red.snapshot().lastDetach.reason,'Game changed');
 f=fixture();assert((await f.red.probe(true)).ok);f.advance(26000);f.reply({ok:true,state:{your_name:'RED',you_lead:{whole_company:false},player_ship:{id:1},led_ships:[],time:100}});assert(!(await f.red.probe()).ok);assert(!f.red.ready());
 console.log('4 transient process-check recovery and authority regressions passed.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
