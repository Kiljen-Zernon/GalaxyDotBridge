'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict'),mod=require('./mission-auto');
async function check(hostile){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'GalaxyDedicated-'));
 const ship={id:8800,class:'HelionSunskipper',owner:'',stance:'own',sector:93,docked_at:178,cargo:{},cargo_free_m3:620,hull:100,armor:100,order:'dock',doing:'docked'};
 const sig=JSON.stringify([ship.sector,ship.doing,ship.order,ship.cargo,ship.under_way]);
 fs.writeFileSync(path.join(dir,'mission-auto.json'),JSON.stringify({enabled:true,managed:{},seen:{},history:[],cursor:{},idle:{},observed:{8800:{signature:sig,changedAt:Date.now()-240000}}}));
 require('./trade-policy').setup(dir).set(8800,'mission-only');fs.writeFileSync(path.join(dir,'campaign-roles.json'),JSON.stringify({dedicated:8800}));
 const a=mod.setup(dir),orders=[],st={time:5000,player_ship:{id:1467},player:{credits:10000000,you_may_spend:9000000},you_lead:{whole_company:true},faction:{name:'DEL',relations:[{name:'MER',hostile:false,standing:20}]},led_ships:[ship]};
 const place=id=>({sector:{id,owner:'MER'},ships:id===91&&hostile?[{id:9,stance:'hostile'}]:[],stations:[{id:id===93?178:177,kind:'\u0410\u0432\u0430\u043d\u043f\u043e\u0441\u0442',stance:'neutral'}]});
 const read=async(n,args)=>n==='state'?{ok:true,state:{...st,places:[place(args.sector??93)]}}:n==='missions'?{ok:true,missions:{active:[],offers:[],slots_free:5,boards:[{station:178,sector:93}]}}:n==='map'?{ok:true,map:{sectors:[{id:93,owner:'MER',gates_to:[91]},{id:91,owner:'MER',gates_to:[93]}]}}:{ok:false};
 const perform=async(n,args)=>{orders.push(args);return {ok:true,note:'mock'}};
 await a.tick(read,perform);await a.tick(read,perform);
 assert.deepEqual(orders,hostile?[]:[{order:'dock',ship:8800,station:177}]);
 const h=JSON.parse(fs.readFileSync(path.join(dir,'mission-auto-health.json'),'utf8'));assert.equal(h.dedicatedSearch.status,hostile?'no verified safe nearby board':'search dispatched');
}
(async()=>{await check(false);await check(true);console.log('Dedicated supply search: safe route, threat rejection, cooldown passed');})().catch(e=>{console.error(e);process.exitCode=1});
