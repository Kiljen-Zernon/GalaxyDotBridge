'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {setup}=require('./red-session');const {identify,once}=require('./scope');const {authorized,identifyShip}=require('./ship-authority');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'galaxy-public-tests-'));
 try{
 let now=100000,occupied=true,game=7,takes=0,releases=0;
 const ships=[{id:2,name:'Example',owner:'',stance:'own',class:'Trader'},{id:3,owner:'',stance:'own',class:'Trader'}];
 const state={your_name:'RED',you_lead:{whole_company:true},player_ship:{id:1},led_ships:ships,time:50};
 const red=setup({base:dir,game:()=>game,clock:()=>now,write:(file,obj)=>fs.writeFileSync(file,JSON.stringify(obj)),notify:()=>{},invalidate:()=>{},call:async(name)=>{if(name==='pilots')return{ok:true,pilots:[{name:'RED',seat:11,free_to_take:!occupied}]};if(name==='take_pilot'){takes++;return{ok:true}}if(name==='state')return{ok:true,state};if(name==='release_pilot'){releases++;return{ok:true}}throw Error('Unexpected mock call')}});
 assert.equal((await red.probe(true)).ok,false);assert.equal(takes,0);occupied=false;now+=25000;assert.equal((await red.probe()).ok,true);assert.equal(takes,1);assert(red.ready());now+=46000;assert(!red.ready());assert.equal((await red.probe()).ok,true);assert.equal(takes,1);
 const first=identify(null,state,7,now,5000),next=identify(first,{...state,time:55},7,now+5000,5000);assert.equal(first.key,next.key);assert(next.continuous);assert.notEqual(identify(next,{...state,time:10},7,now+6000,5000).key,next.key);
 const ctx={ready:true,sameGame:true,epoch:'epoch',requestEpoch:'epoch',key:next.key,requestKey:next.key,age:100,continuous:true,mode:'hybrid',grant:{ship:2,epoch:'epoch',key:next.key,tag:identifyShip(ships[0])}};
 assert(authorized(state,2,ctx));assert(authorized(state,2,ctx,true));assert(!authorized(state,1,ctx));assert(!authorized({...state,led_ships:[{...ships[0],may_command:false},ships[1]]},2,ctx));assert(!authorized(state,2,{...ctx,requestEpoch:'different'}));
 let calls=0;const id=crypto.randomUUID(),action=()=>{calls++;return {ok:true}};assert((await once(dir,id,{name:'order',args:{ship:2}},action)).ok);assert((await once(dir,id,{name:'order',args:{ship:2}},action)).ok);assert.equal(calls,1);assert.equal((await once(dir,id,{name:'order',args:{ship:3}},action)).ok,false);
 assert.equal((await red.release(true)).released,true);assert.equal(releases,1);assert(!red.enabled());
 console.log('RED recovery, scope, authority and idempotency mock tests passed.');
 } finally { /* Test data live only in the unique temporary directory. */ }
}
main().catch(e=>{console.error(e);process.exitCode=1})
