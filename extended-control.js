'use strict';
const assert=require('assert/strict');
const id=(v,k)=>{if(!/^\d+$/.test(String(v))||!Number.isSafeInteger(+v)||+v<0)throw Error('Expected integer '+k);return +v};
const pos=(v,k)=>{const n=id(v,k);if(!n)throw Error(k+' must be >0');return n};
const ident=(v,k)=>{if(typeof v!=='string'||! /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(v))throw Error('Invalid '+k);return v};
const coord=(v,k)=>{if(v===undefined||v===''||!Number.isFinite(+v)||Math.abs(+v)>1e6)throw Error('Invalid coordinate '+k);return +v};
const confirm=(v,w)=>{if(v!==w)throw Error('Explicit '+w+' required');return true};
const allowed={
 buy:['ship','station','ware','amount','maxCost'], rearm:['ship','unpricedApproval'],
 collect:['ship','id'], lead_ships:['confirmed'],hand_back_ships:['confirmed'],
 attack_sector:['sector','confirmed'],cancel_attack:['sector'],make_peace:['id','unpricedApproval'],
 build_rights:['what','confirmed'],leave_mission:['id'],abort_mission:['id','confirmed'],
 order_ship:['station','what','amount','maxCost'],buy_blueprint:['what','maxCost'],
 cancel_decision:['id','confirmed'],fly_to:['ship','x','y','z','sector'],
 attack_station:['ship','station','confirmed'],clear_area:['ship','x','y','z','sector','confirmed'],
};
const usage=[
 'order-ship STATION HULL COUNT MAX_COST','buy-blueprint BLUEPRINT MAX_COST','cancel-decision ID confirm',
 'buy SHIP STATION WARE AMOUNT MAX_COST','rearm SHIP confirm-unpriced','collect SHIP [CONTAINER_ID]',
 'lead-ships confirm','hand-back-ships confirm','attack-sector SECTOR confirm','cancel-attack SECTOR',
 'make-peace FACTION confirm-unpriced','build-rights closed|allies|friends|open confirm',
 'leave-mission ID','abort-mission ID confirm','fly-point SHIP X Y Z [SECTOR]',
 'attack-station SHIP STATION confirm','clear-area SHIP X Y Z SECTOR confirm',
 'market-ship SHIP STATION [WARE]','options ships [STATION] | wares | blueprints',
 'look','capabilities','handbook-topic TOPIC','wait SEC (1-8)','say TEXT','show JSON confirm','--after for movement/guard queue','extended-selftest'
];
function build(cmd,a){
 const ord=(order,p)=>({name:'order',args:{order,...p,extended:true}});
 switch(cmd){
 case 'order-ship':return ord('order_ship',{station:pos(a[0],'station'),what:ident(a[1],'hull'),amount:pos(a[2],'count'),maxCost:pos(a[3],'maximum total price')});
 case 'buy-blueprint':return ord('buy_blueprint',{what:ident(a[0],'blueprint'),maxCost:pos(a[1],'maximum price')});
 case 'cancel-decision':return ord('cancel_decision',{id:id(a[0],'decision'),confirmed:confirm(a[1],'confirm')});
 case 'buy':return ord('buy',{ship:pos(a[0],'ship'),station:pos(a[1],'station'),ware:ident(a[2],'ware'),amount:pos(a[3],'amount'),maxCost:pos(a[4],'total price')});
 case 'rearm':return ord('rearm',{ship:pos(a[0],'ship'),unpricedApproval:confirm(a[1],'confirm-unpriced')});
 case 'collect':return ord('collect',{ship:pos(a[0],'ship'),...(a[1]===undefined?{}:{id:id(a[1],'container')})});
 case 'lead-ships':case 'hand-back-ships':return ord(cmd.replaceAll('-','_'),{confirmed:confirm(a[0],'confirm')});
 case 'attack-sector':return ord('attack_sector',{sector:id(a[0],'sector'),confirmed:confirm(a[1],'confirm')});
 case 'cancel-attack':return ord('cancel_attack',{sector:id(a[0],'sector')});
 case 'make-peace':return ord('make_peace',{id:id(a[0],'faction'),unpricedApproval:confirm(a[1],'confirm-unpriced')});
 case 'build-rights':return ord('build_rights',{what:a[0],confirmed:confirm(a[1],'confirm')});
 case 'leave-mission':return ord('leave_mission',{id:id(a[0],'mission')});
 case 'abort-mission':return ord('abort_mission',{id:id(a[0],'mission'),confirmed:confirm(a[1],'confirm')});
 case 'fly-point':return ord('fly_to',{ship:pos(a[0],'ship'),x:coord(a[1],'x'),y:coord(a[2],'y'),z:coord(a[3],'z'),...(a[4]===undefined?{}:{sector:id(a[4],'sector')})});
 case 'attack-station':return ord('attack_station',{ship:pos(a[0],'ship'),station:pos(a[1],'station'),confirmed:confirm(a[2],'confirm')});
 case 'clear-area':return ord('clear_area',{ship:pos(a[0],'ship'),x:coord(a[1],'x'),y:coord(a[2],'y'),z:coord(a[3],'z'),sector:id(a[4],'sector'),confirmed:confirm(a[5],'confirm')});
 case 'market-ship':return{name:'market',args:{ship:pos(a[0],'ship'),station:pos(a[1],'station'),...(a[2]?{ware:ident(a[2],'ware')}:{})}};
 case 'options':if(!['ships','wares','blueprints'].includes(a[0]))throw Error('Unsupported options');return{name:'options',args:{about:a[0],...(a[0]==='ships'&&a[1]!==undefined?{station:pos(a[1],'station')}:{})}};
 case 'look':return{name:'look',args:{}};
 case 'handbook-topic':return{name:'handbook',args:{topic:a.join(' ')}};
 case 'wait':return{name:'wait',args:{seconds:pos(a[0],'seconds')}};
 case 'say':return{name:'say',args:{text:a.join(' ')}};
 case 'show':{confirm(a[1],'confirm');const v=JSON.parse(a[0]);checkTool('show',v);return{name:'show',args:v}};
 case 'capabilities':return{name:'capabilities',args:{}};
 default:return null;
 }
}
function checkTool(name,a){
 if(!a||typeof a!=='object'||Array.isArray(a))throw Error('Invalid arguments');
 if(name==='wait'&&(!Number.isFinite(a.seconds)||a.seconds<1||a.seconds>8||Object.keys(a).some(k=>!['seconds','pilot'].includes(k))))throw Error('Wait 1-8 seconds only; no blocking continuous wait');
 if(name==='say'&&(typeof a.text!=='string'||!a.text.trim()||a.text.length>240||Object.keys(a).some(k=>!['text','pilot'].includes(k))))throw Error('Short in-game message only');
 if(name==='show'){
  const pages=['map','missions','empire','blueprints','cargo','skills','factions','log','encyclopedia','station','trade','crew','ship','info','licences','collector','shipyard','dealers','partners','training','ai'];
  const panels=['ship','radar','target','crosshair','mission','radio','menu'];
  if(Object.keys(a).some(k=>!['page','panel','text','station','sector','ship','note','open','seconds','clear','pilot'].includes(k)))throw Error('Invalid UI hint field; course setting is not enabled');
  if(a.page!==undefined&&!pages.includes(a.page)||a.panel!==undefined&&!panels.includes(a.panel))throw Error('Invalid UI page or panel');
  for(const k of ['station','sector','ship'])if(a[k]!==undefined&&(!Number.isSafeInteger(a[k])||a[k]<0))throw Error('Invalid UI target');
  for(const k of ['text','note'])if(a[k]!==undefined&&(typeof a[k]!=='string'||a[k].length>240))throw Error('Invalid UI text');
  for(const k of ['open','clear'])if(a[k]!==undefined&&typeof a[k]!=='boolean')throw Error('Invalid UI toggle');
  if(a.seconds!==undefined&&(!Number.isFinite(a.seconds)||a.seconds<1||a.seconds>30))throw Error('UI hint duration 1-30 seconds');
 }
}
function validate(a){
 if(a.extended!==true)return false;
 const keys=allowed[a.order];if(!keys||Object.keys(a).some(k=>!['extended','order','pilot'].includes(k)&&!keys.includes(k)))throw Error('Unsupported extended order or argument');
 const validInt=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
 for(const k of ['ship','station','id','sector','amount','maxCost'])if(a[k]!==undefined&&!validInt(a[k],['ship','station','amount','maxCost'].includes(k)?1:0))throw Error('Invalid '+k);
 if(['buy','rearm','collect','fly_to','attack_station','clear_area'].includes(a.order)&&!validInt(a.ship,1))throw Error('Explicit ship required');
 if(['buy','order_ship','attack_station'].includes(a.order)&&!validInt(a.station,1))throw Error('Explicit station required');
 if(['buy','order_ship','buy_blueprint'].includes(a.order)&&!validInt(a.maxCost,1))throw Error('Explicit cost cap required');
 if(['buy','order_ship'].includes(a.order)&&!validInt(a.amount,1,a.order==='order_ship'?10:Number.MAX_SAFE_INTEGER))throw Error('Invalid amount');
 if(['order_ship','buy_blueprint'].includes(a.order))ident(a.what,'item');
 if(a.order==='buy')ident(a.ware,'ware');
 if(['cancel_decision','make_peace','leave_mission','abort_mission'].includes(a.order)&&!validInt(a.id))throw Error('Explicit ID required');
 if(['attack_sector','cancel_attack','add_goal','clear_area'].includes(a.order)&&!validInt(a.sector))throw Error('Explicit sector required');
 if(['lead_ships','hand_back_ships','attack_sector','build_rights','abort_mission','cancel_decision','attack_station','clear_area'].includes(a.order)&&a.confirmed!==true)throw Error('Explicit confirmation required');
 if(['make_peace','rearm'].includes(a.order)&&a.unpricedApproval!==true)throw Error('Explicit unpriced approval required');
 if(a.order==='build_rights'&&!['closed','allies','friends','open'].includes(a.what))throw Error('Invalid build rights');
 if(['fly_to','clear_area'].includes(a.order)&&!['x','y','z'].every(k=>Number.isFinite(a[k])&&Math.abs(a[k])<=1e6))throw Error('Exact coordinates required');
 return true;
}
const fail=(error,more={})=>({ok:false,error,...more});
async function execute(a,state,read,send,allowedShip){
 validate(a);const f=state.faction;const ship=state.led_ships?.find(s=>s.id===a.ship);
 const ceo=()=>f&&state.you_lead?.faction_as_ceo===true;
 const personal=()=>ship?.owner===''&&(ship.stance==='own'||state.you_lead?.faction_as_ceo===true);
 const money=()=>personal()?{treasury:state.player?.credits,available:state.player?.you_may_spend,reserve:Math.max(100000,Math.ceil((state.player?.credits??0)/2))}:{treasury:f?.treasury,available:f?.you_may_spend,reserve:5000000};
 const affordable=(cost,cap,a2=money())=>Number.isFinite(cost)&&cost>0&&cost<=cap&&Number.isFinite(a2.treasury)&&Number.isFinite(a2.available)&&a2.treasury-cost>=a2.reserve&&a2.available>=cost&&(!personal()?a2.available-cost>=a2.reserve:true);
 const known=async(sector)=>{const r=await read('map',{from:sector,jumps:1});return r.ok?r.map?.sectors?.find(x=>x.id===sector):null};
 const native=()=>{const {extended,maxCost,confirmed,unpricedApproval,...n}=a;return send(n)};
 if(a.ship!==undefined&&(!ship||!allowedShip(state,a.ship)))return fail('Ship not entrusted or is player-controlled');
 if(['order_ship','buy_blueprint','cancel_decision','lead_ships','hand_back_ships','attack_sector','cancel_attack','make_peace','build_rights','add_goal'].includes(a.order)&&!ceo())return fail('CEO authority not verified');
 switch(a.order){
 case 'order_ship':{
  const q=await read('options',{about:'ships',station:a.station}),o=q.options?.ships?.find(x=>x.what===a.what);
  if(!q.ok||!o||o.why_not||!Number.isFinite(o.cost)||!Number.isSafeInteger(o.crew))return fail('Live stock quote not verified; current server can truncate listings');
  if(!affordable(o.cost*a.amount,a.maxCost))return fail('Current total or trading reserve exceeds cap',{total:o.cost*a.amount,treasury:f.treasury,available:f.you_may_spend});
  if(f.decisions?.some(x=>String(x.what).includes(a.what)&&!['done','cancelled','failed'].includes(x.state)))return fail('Matching order already pending');
  return native();
 }
 case 'buy_blueprint':{
  const q=await read('options',{about:'blueprints'}),o=q.options?.blueprints?.find(x=>x.what===a.what);
  if(!q.ok||!o||o.why_not||o.the_faction_wants_it||o.owned||!affordable(o.price,a.maxCost))return fail('Blueprint unavailable, pending, owned, unpriced or over cap',{offer:o});
  return native();
 }
 case 'cancel_decision':{
  const d=f.decisions?.find(x=>x.id===a.id);
  if(!d||!['queued','under way'].includes(d.state))return fail('Exact pending decision not found');
  return native();
 }
 case 'buy':{
  const q=await read('market',{station:a.station,ship:a.ship,ware:a.ware}),m=q.market??{},g=m.goods?.find(x=>x.ware===a.ware);
  if(!q.ok||m.why_not||(!Array.isArray(m.dangerous_sectors_on_the_way)&&!state.places?.some(p=>p.sector?.id===ship.sector&&Array.isArray(p.ships)&&!p.ships.some(v=>v.stance==="hostile")&&p.stations?.some(t=>t.id===a.station&&t.stance!=="hostile")))||m.dangerous_sectors_on_the_way?.length||!g||!Number.isFinite(g.buy_at)||!Number.isFinite(g.can_buy)||g.can_buy<a.amount||!affordable(g.buy_at*a.amount,a.maxCost))return fail('Safe route, cargo, stock, price or budget not verified',{offer:g,danger:m.dangerous_sectors_on_the_way});
  return native();
 }
 case 'rearm':{
  const q=money();if(!Number.isFinite(q.available)||!Number.isFinite(q.treasury)||q.available<=q.reserve||q.treasury<=q.reserve)return fail('Insufficient trading reserve before unpriced rearm');return native();
 }
 case 'make_peace':{
  if(!f.relations?.some(x=>x.id===a.id&&x.hostile===true)||f.you_may_spend<=5000000||f.treasury<=5000000)return fail('Hostile relation and available reserve not verified');return native();
 }
 case 'attack_sector':{
  const target=await known(a.sector);
  if(!target||!f.relations?.some(x=>x.name===target.owner&&x.hostile===true)||target.stance!=='hostile')return fail('Sector is not verified as already hostile; no war declaration');return native();
 }
 case 'cancel_attack':if(!f.attack_list?.some(x=>x===a.sector||x.sector===a.sector||x.id===a.sector))return fail('No matching attack target');return native();
 case 'attack_station':{
  const r=await read('state',{sector:ship.sector}),p=r.state?.places?.find(x=>x.sector?.id===ship.sector);
  if(!p?.stations?.some(x=>x.id===a.station&&x.stance==='hostile'&&!x.destroyed))return fail('Hostile station not verified in ship sector');return native();
 }
 case 'clear_area':{
  const r=await read('state',{sector:a.sector}),p=r.state?.places?.find(x=>x.sector?.id===a.sector);
  if(!p?.ships?.some(x=>x.stance==='hostile'))return fail('Hostile ships not verified');return native();
 }
 case 'leave_mission':case 'abort_mission':{
  const r=await read('missions',{});const active=r.missions?.active??r.state?.missions??r.active??[];
  if(!Array.isArray(active)||!active.some(x=>x.id===a.id))return fail('Exact active mission not verified');return native();
 }
 case 'fly_to':if(a.sector!==undefined&&!await known(a.sector))return fail('Unknown destination sector');return native();
 case 'collect':case 'lead_ships':case 'hand_back_ships':case 'build_rights':return native();
 default:return fail('Unsupported action');
 }
}
async function selftest(){
 let tests=0;const ok=(cmd,args)=>{const r=build(cmd,args);assert(r);if(r.args.extended)assert(validate(r.args));tests++};
 for(const [c,a] of [['order-ship',['180','MeridianTidewarden','2','30000000']],['buy-blueprint',['StnSolidL','112000']],['cancel-decision',['10','confirm']],['buy',['1','4','ore','5','1000']],['rearm',['45','confirm-unpriced']],['collect',['45','9']],['lead-ships',['confirm']],['hand-back-ships',['confirm']],['attack-sector',['22','confirm']],['cancel-attack',['22']],['make-peace',['2','confirm-unpriced']],['build-rights',['allies','confirm']],['leave-mission',['10']],['abort-mission',['10','confirm']],['fly-point',['45','1.5','-2','0','22']],['attack-station',['45','6','confirm']],['clear-area',['45','4','5','6','22','confirm']],['market-ship',['1','4']],['options',['blueprints']],['look',[]],['capabilities',[]]])ok(c,a);
 for(const x of [{order:'buy',ship:1,extended:true},{order:'order_ship',station:4,what:'x',amount:11,maxCost:100,extended:true},{order:'lead_ships',extended:true},{order:'build_rights',what:'bad',confirmed:true,extended:true},{order:'rearm',ship:1,extended:true},{order:'cancel_decision',id:5,extended:true},{order:'fly_to',ship:1,x:0,y:0,z:Infinity,extended:true},{order:'buy_blueprint',what:'x',maxCost:10,extended:true,pwn:true}]){assert.throws(()=>validate(x));tests++}
 const s={you_lead:{faction_as_ceo:true},faction:{treasury:20000000,you_may_spend:20000000,sectors:[{id:22}],goals:[],relations:[]},player:{credits:10000000,you_may_spend:10000000},led_ships:[{id:5,owner:''}]};
 let n=0;const send=async a=>{n++;return {ok:true,a}}, read=async(name,args)=>name==='map'?{ok:true,map:{sectors:[{id:13,owner:'',stance:'neutral',stations:[],gates_to:[84]},{id:84,owner:'Helion Concord',stance:'neutral',gates_to:[22,13]}]}}:{ok:true,options:{possible:true,cost:3075380}};
 assert(!(await execute(build('attack-sector',['13','confirm']).args,s,read,send,()=>true)).ok);assert.equal(n,0);tests++;
 assert(!(await execute(build('order-ship',['180','Tidewarden','2','500']).args,s,read,send,()=>true)).ok);assert.equal(n,0);tests++;
 assert(!(await execute(build('rearm',['45','confirm-unpriced']).args,s,read,send,()=>false)).ok);tests++;
 for(const [name,args] of [['wait',{seconds:5}],['say',{text:'Hello'}],['show',{page:'map',sector:13,open:false}]]){assert.doesNotThrow(()=>checkTool(name,args));tests++}
 for(const [name,args] of [['wait',{seconds:20}],['say',{text:''}],['show',{course:true}],['show',{page:'notreal'}]]){assert.throws(()=>checkTool(name,args));tests++}
 console.log(tests+' extended command tests passed; no live orders');
}
module.exports={build,validate,execute,usage,selftest,allowed,checkTool};
if(require.main===module)selftest().catch(e=>{console.error(e);process.exitCode=1});
