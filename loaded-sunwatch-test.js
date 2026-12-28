'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict'),mod=require('./mission-auto');
const trade='\u0410\u0432\u0442\u043e\u0442\u043e\u0440\u0433\u043e\u0432\u043b\u044f',kind='\u0414\u043e\u0441\u0442\u0430\u0432\u043a\u0430',prefix='\u0417\u0430\u043f\u0435\u0447\u0430\u0442\u0430\u043d\u043d\u044b\u0439 \u0433\u0440\u0443\u0437 \u0434\u043b\u044f ';
async function run(block){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'GalaxySealed-')),a=mod.setup(dir),calls=[];if(block!=='only')require('./trade-policy').setup(dir).set(2264,'hybrid');
 let s={id:2264,class:'HelionSunwatch',owner:'',stance:'own',hull:100,armor:100,docked_at:1,sector:1,order:trade,cargo:{ore:10},cargo_free_m3:block==='capacity'?3:120},active=[],offers=[];
 const dest={id:12,name:'Receiver',stance:'neutral'},board={id:1,name:'Board',stance:'neutral'},pickup={id:2,name:'Pickup',stance:'neutral'};
 const p=id=>({sector:{id,owner:'MER'},ships:id===2&&block==='hostile'?[{id:9,stance:'hostile'}]:[],stations:id===1?[board,pickup]:[dest]});
 const st=()=>({your_name:'RED',time:5000,player:{credits:10000000,you_may_spend:9000000},player_ship:{id:1467},you_lead:{whole_company:true},faction:{name:'DEL',relations:[{name:'MER',hostile:false,standing:20}]},led_ships:[s],places:[p(s.sector)]});
 const m={id:700,ship:2264,kind,giver:'MER',objective:'\u0417\u0430\u0431\u0440\u0430\u0442\u044c \u0433\u0440\u0443\u0437',where:{kind:'station',station:2,name:'Pickup',sector:1},seconds_left:2400};
 offers=[{...m,title:prefix+'Receiver',briefing:'\u043e\u043d \u0437\u0430\u043d\u0438\u043c\u0430\u0435\u0442 4 \u043c\u00b3',board:1,take_with_ship:2264,can_take_now:true,ship_can_fly_it:true,time_limit:2400,difficulty:'Легко',offer_ends_in:1500}];
 const read=async(n,x)=>n==='state'?{ok:true,state:{...st(),places:[p(x.sector??s.sector)]}}:n==='missions'?{ok:true,missions:{active,offers,slots_free:5-active.length,boards:[{station:1,sector:1}]}}:n==='map'?{ok:true,map:{sectors:[{id:1,owner:'MER',gates_to:[2],stations:[board,pickup]},{id:2,owner:'MER',gates_to:[1],stations:[dest]}]}}:{ok:false};
 const perform=async(n,x)=>{calls.push(x);if(x.order==='take_mission'){active=[m];offers=[];return{ok:true,mission:m,ship:s};}if(x.order==='dock'){s={...s,order:'dock '+x.station};return{ok:true,ship:s};}if(x.order==='fly_to'){s={...s,order:'fly '+x.sector};return{ok:true,ship:s};}if(x.order==='auto_trade'){s={...s,order:trade};return{ok:true,ship:s};}throw Error('Unexpected '+x.order)};
 await a.tick(read,perform,()=>true);
 if(block){assert.deepEqual(calls,[]);return;}
 assert.deepEqual(calls.map(x=>x.order),['take_mission','dock']);s={...s,docked_at:2,cargo:{ore:10,sealed_cargo:1}};
 active=[{...m,objective:'\u0414\u043e\u0441\u0442\u0430\u0432\u0438\u0442\u044c \u0433\u0440\u0443\u0437',where:{kind:'station',station:12,name:'Receiver',sector:2},seconds_left:2100}];
 await a.tick(read,perform,()=>true);assert.equal(calls.at(-1).order,'fly_to');assert.equal(calls.at(-1).sector,2);
 s={...s,sector:2,docked_at:undefined};await a.tick(read,perform,()=>true);assert.equal(calls.at(-1).order,'dock');assert.equal(calls.at(-1).station,12);
 s={...s,docked_at:12,cargo:{ore:10}};active=[];await a.tick(read,perform,()=>true);await a.tick(read,perform,()=>true);assert.equal(calls.at(-1).order,'dock');assert.equal(s.cargo.ore,10);assert.match(JSON.parse(fs.readFileSync(path.join(dir,'mission-auto-health.json'),'utf8')).managed[0].blocked,/ordinary cargo remains/);s={...s,cargo:{}};await a.tick(read,perform,()=>true);await a.tick(read,perform,()=>true);assert.equal(calls.at(-1).order,'auto_trade');assert(!calls.some(x=>['buy','sell'].includes(x.order)));
}
(async()=>{await run(null);await run('capacity');await run('hostile');await run('only');console.log('Loaded Sunwatch mission priority: acceptance, pickup, safe hop, delivery, return, insufficient capacity and hostile route tests passed')})().catch(e=>{console.error(e);process.exitCode=1});
