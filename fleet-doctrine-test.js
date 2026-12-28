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
 console.log('Doctrine integration mock: disabled default, future trader enrollment, scope guard, no repeat, unknown class stop passed');
})().catch(e=>{console.error(e);process.exitCode=1});
