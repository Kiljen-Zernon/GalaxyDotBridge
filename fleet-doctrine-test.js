'use strict';
const assert=require('assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),mod=require('./fleet-doctrine');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'FleetDoctrineTest-')), cfg=path.join(dir,'fleet-doctrine.json');
 const a=mod.setup(dir), orders=[];
 let ship={id:2,class:'HelionSunskipper',owner:'',stance:'own',hull:100,armor:100,shield:100,sector:1,order:'Нет приказов',cargo:{}};
 let st=()=>({your_name:'RED',time:100,player_ship:{id:1},you_lead:{whole_company:true},led_ships:[ship],places:[{sector:{id:1,owner:'HEL'},ships:[],stations:[{id:9,owner:'HEL',stance:'neutral'}]}]});
 const m={active:[],offers:[],boards:[]};
 const read=async n=>n==='state'?{ok:true,state:st()}:n==='missions'?{ok:true,missions:m}:{ok:false};
 const perform=async(n,o)=>{assert(a.authorization(st(),o));assert(!a.authorization(st(),{...o,ship:99}));orders.push(o);ship={...ship,order:'Автоторговля'};return{ok:true,ship};};
 await a.tick(read,perform,st(),m,null,1000000);assert.equal(orders.length,0);
 fs.writeFileSync(cfg,JSON.stringify({enabled:true}));await a.tick(read,perform,st(),m,null,1000001);assert.equal(orders[0].order,'auto_trade');
 assert(!a.authorization(st(),orders[0]));await a.tick(read,perform,st(),m,null,1061000);assert.equal(orders.length,1);
 ship={...ship,class:'Unknown',order:'Нет приказов'};await a.tick(read,perform,st(),m,null,1122000);assert.equal(orders.length,1);
 // A corvette without compatible offers leaves a checked empty board, but never enters a hostile sector.
 const patrolDir=fs.mkdtempSync(path.join(os.tmpdir(),'FleetPatrolTest-')), patrol=mod.setup(patrolDir);
 fs.writeFileSync(path.join(patrolDir,'fleet-doctrine.json'),JSON.stringify({enabled:true}));
 ship={...ship,id:7,class:'HelionSunbreaker',sector:1,docked_at:9,order:'Docked',cargo:{},cargo_free_m3:100};
 const places=[1,2,3].map(id=>({sector:{id,owner:'HEL'},ships:id===3?[{stance:'hostile'}]:[],stations:[{id:8+id,owner:'HEL',stance:'neutral',kind:'outpost'}]}));
 const pstate=()=>({...st(),places});
 const readPatrol=async n=>n==='state'?{ok:true,state:pstate()}:n==='missions'?{ok:true,missions:m}:n==='map'?{ok:true,map:{sectors:[{id:1,owner:'HEL',stance:'neutral',gates_to:[2,3]},{id:2,owner:'HEL',stance:'neutral',gates_to:[1]},{id:3,owner:'HEL',stance:'neutral',gates_to:[1]}]}}:{ok:false};
 const patrolOrders=[], performPatrol=async(n,o)=>{assert(patrol.authorization(pstate(),o));patrolOrders.push(o);return{ok:true,ship:{...ship,order:'Docking'}};};
 await patrol.tick(readPatrol,performPatrol,pstate(),m,null,2000000);assert.equal(patrolOrders.length,0);
 await patrol.tick(readPatrol,performPatrol,pstate(),m,null,2600001);assert.deepEqual(patrolOrders,[{order:'dock',ship:7,station:10}]);
 // The fleet's moving mission-capable ships also count for positioning, but only within two jumps.
 const reach={map:{sectors:[1,2,3,4].map(id=>({id,owner:'HEL',stance:'neutral',gates_to:[id-1,id+1].filter(x=>x>=1&&x<=4)}))}};
 const rs=[2,3,4].map(id=>({r:'combatTrader',s:{id,sector:id,hull:100,armor:100,under_way:true}}));
 assert.deepEqual(mod.nearestTwo(rs,{sector:1},reach,[]).map(x=>x.s.id),[2,3]);
 console.log('Doctrine integration mock: disabled default, future trader enrollment, scope guard, no repeat, unknown class stop passed');
})().catch(e=>{console.error(e);process.exitCode=1});
