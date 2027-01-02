'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('node:assert/strict'),mod=require('./mission-auto');
const order='Fly to \u00b7 Two',trade='\u0410\u0432\u0442\u043e\u0442\u043e\u0440\u0433\u043e\u0432\u043b\u044f',t=Date.now(),leg={from:1,to:2,kind:'fly_to',accepted:order,at:t-400000},rec={id:700,ship:88,station:2,sector:2,next:2,expected:order,route:[1,2],leg,started:t-400000};
const ship={id:88,class:'HelionSunwatch',owner:'',stance:'own',sector:1,order,doing:'Looking for work',cargo:{ore:10},cargo_free_m3:100,hull:100,armor:100,shield:100};
const observed={id:88,sector:1,order,doing:ship.doing,changedAt:t-400000,signature:JSON.stringify([ship.sector,ship.doing,ship.order,ship.cargo,ship.under_way])};
assert(mod.searchLegStalled(rec,ship,observed,t));
const prior='Fly to · One',pShip={...ship,order:prior},pSeen={...observed,order:prior},queuedRec={...rec,leg:{...leg,prior}};
assert(mod.searchLegStalled(queuedRec,pShip,pSeen,t),'lost queued successor returns only from verified prior order');
assert(!mod.searchLegStalled(rec,pShip,pSeen,t),'unproven prior not accepted');
assert(!mod.searchLegStalled(queuedRec,{...pShip,waiting_orders:[1]},pSeen,t));
assert(!mod.searchLegStalled(queuedRec,{...pShip,order:'Fly to · Unknown'},{...pSeen,order:'Fly to · Unknown'},t));
assert(!mod.searchLegStalled(queuedRec,pShip,{...pSeen,changedAt:t-1000},t));
for(const s of [{...ship,order:'Hold'},{...ship,under_way:true},{...ship,waiting_orders:[1]},{...ship,docked_at:22},{...ship,sector:2},{...ship,doing:'Course: Two'},{...ship,id:99}])assert(!mod.searchLegStalled(rec,s,observed,t));
assert(!mod.searchLegStalled({...rec,intent:{event:'uncertain'}},ship,observed,t));
assert(!mod.searchLegStalled(rec,ship,{...observed,changedAt:t-5000},t));
assert(!mod.searchLegStalled({...rec,leg:null},ship,observed,t));
async function run(which){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'GalaxySearchLeg-'));
 const local=which==='local'||which==='localqueued',lost=which==='priorlost',s={...ship,...(local?{sector:2}:which==='queue'?{waiting_orders:[1]}:which==='manual'?{order:'Hold'}:lost?{order:prior}:{})};
 const seen={...observed,sector:s.sector,order:s.order,signature:JSON.stringify([s.sector,s.doing,s.order,s.cargo,s.under_way])};
 fs.writeFileSync(path.join(dir,'mission-auto.json'),JSON.stringify({managed:{},seen:{},history:[],cursor:{},idle:{},observed:{88:seen},hybridBoardSearch:lost?queuedRec:rec}));
 require('./trade-policy').setup(dir).set(88,'hybrid');const a=mod.setup(dir),orders=[];
 const board={id:2,name:'Board',owner:'MER',stance:'neutral'};
 const offer={id:700,kind:'\u0414\u043e\u0441\u0442\u0430\u0432\u043a\u0430',board:2,take_with_ship:88,giver:'MER',title:'\u0417\u0430\u043f\u0435\u0447\u0430\u0442\u0430\u043d\u043d\u044b\u0439 \u0433\u0440\u0443\u0437 \u0434\u043b\u044f Receiver',briefing:'\u0437\u0430\u043d\u0438\u043c\u0430\u0435\u0442 4 \u043c\u00b3',can_take_now:true,ship_can_fly_it:true,time_limit:2400,offer_ends_in:1800,difficulty:'easy'};
 const p=id=>({sector:{id,owner:'MER'},ships:which==='hostile'?[{stance:'hostile'}]:[],stations:id===2?[board]:[{id:3,owner:'MER',stance:'neutral'}]});
 const state=id=>({your_name:'RED',time:5000,player:{credits:10000000,you_may_spend:9000000},player_ship:{id:1},you_lead:{whole_company:true},faction:{name:'Own',relations:[{name:'MER',hostile:false,standing:20}]},led_ships:[s],places:[p(id??s.sector)]});
 const read=async(n,x)=>n==='state'?{ok:true,state:state(x?.sector)}:n==='missions'?{ok:true,missions:{active:[],offers:local?[offer]:[],slots_free:5,boards:[{station:2,sector:2}]}}:{ok:false};
 const perform=async(n,x)=>{orders.push(x);return {ok:true,note:which==='localqueued'?'queued: 1':'',ship:{...s,order:x.order==='dock'?'Dock and wait \u00b7 Board':trade}}};
 await a.tick(read,perform,()=>true);
 assert.deepEqual(orders.map(q=>q.order),local?['dock']:(which==='stalled'||lost)?['auto_trade']:[],which);
 if(local)assert.equal(orders[0].station,2);
 const h=JSON.parse(fs.readFileSync(path.join(dir,'mission-auto-health.json'),'utf8'));
 assert.equal(!!h.hybridBoardSearch,which!=='stalled'&&!lost,which);if(which==='localqueued')assert.equal(h.hybridBoardSearch.leg.prior,order);if(which==='local')assert.equal(h.hybridBoardSearch.leg.prior,null);
}
(async()=>{for(const x of ['local','localqueued','stalled','queue','manual','hostile','priorlost'])await run(x);console.log('16 queued-leg guards + 7 full scheduler cases passed')})().catch(e=>{console.error(e);process.exitCode=1});

