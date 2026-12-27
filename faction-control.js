'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const INTERVAL=300000, LIMIT=288;
const isInt=(x,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const only=(a,keys)=>Object.keys(a).every(k=>keys.includes(k)||k==='pilot');
const fail=error=>({ok:false,error});
const goods=/^[A-Za-z_][A-Za-z_0-9]{0,63}$/;
function validate(a){
 if(a.order==='remove_goal'){if(!isInt(a.id)||!only(a,['order','id']))throw Error('Exact existing goal ID required');return true}
 if(a.order==='add_goal'&&['expand','produce','fleet'].includes(a.what)){
  if(a.what==='expand'&&(!isInt(a.sector)||!only(a,['order','what','sector'])))throw Error('Explicit adjacent free sector required');
  if(a.what==='fleet'&&(!isInt(a.amount,1,200)||!only(a,['order','what','amount'])))throw Error('Fleet goal must be 1-200 warships');
  if(a.what==='produce'&&(!goods.test(a.ware||'')||!only(a,['order','what','ware'])))throw Error('Explicit production commodity required');
  return true
 }
 if(a.order==='build'){
  if(!['outpost','factory','habitat','skyhook'].includes(a.what)||!isInt(a.sector)||!isInt(a.maxCost,1)||!only(a,['order','what','sector','ware','amount','maxCost']))throw Error('Explicit build type, sector and maximum price required');
  if(a.what==='factory'&&(!goods.test(a.ware||'')||!isInt(a.amount,1,10)))throw Error('Factory requires explicit commodity and module count 1-10');
  if(a.what!=='factory'&&(a.ware!==undefined||a.amount!==undefined))throw Error('Ware/count only for factories');
  return true
 }
 if(a.order==='repair'){
  if(!isInt(a.ship)||a.unpricedApproval!==true||!only(a,['order','ship','unpricedApproval']))throw Error('Exact ship and explicit approval of unpriced repair required');
  return true
 }
 return false
}
function adjacent(maps,owned){
 const ids=new Set(owned.map(x=>x.id));const by=new Map();
 for(const m of maps){if(!m?.ok||!Array.isArray(m.map?.sectors)||!ids.has(m.map.from))continue;
  const src=m.map.sectors.find(x=>x.id===m.map.from);
  if(!src||!Array.isArray(src.gates_to))continue;
  for(const target of m.map.sectors){if(ids.has(target.id)||!src.gates_to.includes(target.id))continue;
   let v=by.get(target.id);
   if(!v){v={id:target.id,name:target.name,owner:target.owner,stance:target.stance,adjacent_to:[],stations:(target.stations??[]).map(x=>({id:x.id,name:x.name,kind:x.kind,owner:x.owner,stance:x.stance}))};by.set(target.id,v)}
   v.adjacent_to.push(src.id)
  }
 }
 return [...by.values()].sort((a,b)=>a.id-b.id).map(x=>({...x,free_candidate:x.owner===''&&x.stance==='neutral'&&!x.stations.some(t=>t.owner&&t.owner!==''||t.stance==='own'||t.stance==='hostile')}))
}
async function execute(a,state,tool,allowedShip){
 const f=state?.faction;
 const personalRepair=a.order==='repair'&&state?.you_lead?.faction_as_ceo===false&&state?.you_lead?.whole_company===true;
 if(!personalRepair&&(!f||!state?.you_lead?.faction_as_ceo))return fail('Current in-game CEO authority not verified');
 const read=(n,args={})=>tool(n,{...args,pilot:'RED'});
 if(a.order==='remove_goal'){
  const g=f.goals?.find(x=>x.id===a.id);if(!g)return fail('Goal not found; no changes made');
  return read('order',a)
 }
 if(a.order==='add_goal'){
  if(!Array.isArray(f.goals)||f.goals.length>=5)return fail('All five goal slots already occupied; remove a specific goal separately');
  if(f.goals.some(g=>g.goal===a.what&&(a.what==='expand'?g.sector===a.sector:a.what==='produce'?g.ware===a.ware:true)))return fail('Matching goal already exists; do not duplicate');
  if(a.what==='expand'){
   const maps=[];for(const s of f.sectors??[])maps.push(await read('map',{from:s.id,jumps:1}));
   const target=adjacent(maps,f.sectors??[]).find(x=>x.id===a.sector);
   if(!target?.free_candidate)return fail('Target is not verified as free, unoccupied, and directly adjacent to faction territory');
  }
  if(a.what==='produce'){
   const v=await read('options',{about:'wares'});if(!v?.ok||!v.options?.wares_a_factory_can_make?.some(x=>x.ware===a.ware))return fail('Commodity not in live production list');
  }
  return read('order',a)
 }
 if(a.order==='build'){
  if(a.what==='outpost'){
   const maps=[];for(const s of f.sectors??[])maps.push(await read('map',{from:s.id,jumps:1}));
   const candidate=adjacent(maps,f.sectors??[]).find(x=>x.id===a.sector);
   if(!candidate?.free_candidate)return fail('Outpost requires a verified vacant adjacent sector');
   const v=await read('state',{sector:a.sector});const p=v?.state?.places?.find(x=>x.sector?.id===a.sector);
   if(!v?.ok||!Array.isArray(p?.ships)||p.ships.some(s=>s.stance==='hostile'))return fail('No verified safe local view; no construction ordered');
  }else if(!f.sectors?.some(s=>s.id===a.sector))return fail('Construction allowed only in faction territory');
  const params={what:a.what,sector:a.sector,...(a.what==='factory'?{ware:a.ware,amount:a.amount}:{})};
  const q=await read('options',{about:'build',...params});
  const cost=q?.options?.cost;
  if(!q?.ok||q.options?.possible!==true||!isInt(cost,1)||cost>a.maxCost||!isInt(f.you_may_spend)||!isInt(f.treasury)||f.you_may_spend-cost<5000000||f.treasury-cost<5000000)return {ok:false,error:'No verified affordable quote or trade reserve would be breached; not ordered',quote:q?.options};
  return read('order',{order:'build',...params})
 }
 if(a.order==='repair'){
  const ship=state.led_ships?.find(s=>s.id===a.ship);
  if(!ship||!allowedShip(state,a.ship)||!isInt(ship.sector)||!((Number.isFinite(ship.hull)&&ship.hull<100)||(Number.isFinite(ship.armor)&&ship.armor<100)))return fail('Damaged entrusted ship not verified');
  if(/repair|ремонт/i.test(ship.order??''))return fail('Already repairing');
  const r=await read('state',{sector:ship.sector});const p=r.state?.places?.find(x=>x.sector?.id===ship.sector);
  if(!r.ok||!Array.isArray(p?.ships)||p.ships.some(x=>x.stance==='hostile')||!p.ships.some(x=>x.id===a.ship))return fail('Safe visible sector not verified; no repair ordered');
  if(personalRepair){
   if(ship.owner!==''||ship.stance!=='own'||ship.may_command===false||ship.id===state.player_ship?.id)return fail('Personal ship authority not verified');
   if(!Array.isArray(state.missions)||state.missions.length)return fail('Personal mission state not clear; no repair ordered');
   if(!ship.cargo||typeof ship.cargo!=='object'||Array.isArray(ship.cargo)||Object.values(ship.cargo).some(q=>!Number.isFinite(q)||q>0))return fail('Finish current cargo delivery before repair');
   if(!isInt(state.player?.you_may_spend)||state.player.you_may_spend<100000)return fail('Insufficient personal free credits for unpriced repair');
  }else if(!isInt(f.you_may_spend)||f.you_may_spend<5000000)return fail('Insufficient free treasury reserve');
  return read('order',{order:'repair',ship:a.ship})
 }
 return fail('Unsupported faction action');
}
function snap(state,sectorStates,maps,old=null,now=Date.now()){
 const f=state.faction??{},owned=f.sectors??[],by=new Map();
 for(const ship of state.led_ships??[])by.set(ship.id,ship);
 const coverage=sectorStates.map(r=>{
  const p=r?.state?.places?.[0],visible=Boolean(r?.ok&&Array.isArray(p?.ships));
  if(visible)for(const s of p.ships)if(s.stance==='own'&&s.owner===f.name)by.set(s.id,{...by.get(s.id),...s});
  return {id:p?.sector?.id,name:p?.sector?.name,visible,hostiles:visible?p.ships.filter(s=>s.stance==='hostile').map(s=>({id:s.id,class:s.class,hull:s.hull})):null,outposts:(p?.stations??[]).filter(s=>s.owner===f.name&&!s.destroyed).map(s=>({id:s.id,name:s.name}))}
 });
 const visibleShips=[...by.values()],factionShips=visibleShips.filter(s=>s.owner===f.name);
 let prevShips=new Map((old?.observed_ships??[]).map(s=>[s.id,s])),observed=factionShips.map(s=>{
  let p=prevShips.get(s.id),signature=[s.sector,s.order,s.doing,s.x,s.y,s.z,JSON.stringify(s.cargo??{})].join('|');
  let stationary=p?.signature===signature?(p.since??now):now;
  return {id:s.id,class:s.class,name:s.name,sector:s.sector,armor:s.armor,hull:s.hull,order:s.order,doing:s.doing,signature,since:stationary}
 });
 const remaining=(f.decisions??[]).filter(d=>!['done','cancelled','failed'].includes(d.state));
 const balance=f.treasury,spendable=f.you_may_spend,delta=old&&Number.isFinite(old.treasury)&&Number.isFinite(balance)?balance-old.treasury:null;
 const isSame=old&&old.faction===f.name&&old.game_time<=state.time;
 const report={ok:true,at:new Date(now).toISOString(),interval_seconds:INTERVAL/1000,read_only:true,faction:f.name,game_time:state.time,treasury:balance,spendable,personal_credits:state.player?.credits,balance_delta:isSame?delta:null,balance_delta_is_profit:false,minimum_trade_reserve:5000000,uncommitted_after_reserve:Math.max(0,(spendable??0)-5000000),orders_pending:remaining,ship_counts:f.ships,observed_count:observed.length,coverage,owned,goals:f.goals??[],attack_list:f.attack_list??[],neighbors:adjacent(maps,owned),damaged:observed.filter(s=>s.hull<100||s.armor<100).map(({signature,since,...s})=>s),unchanged_20m:observed.filter(s=>now-s.since>=1200000&&/торгов|добыч|trade|mine/i.test(s.order??'')).map(({signature,since,...s})=>s),observed_ships:observed,actions_taken:[],priority:['economy','connected expansion','defense and repairs']};
 return report;
}
function atomic(file,obj){const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(obj),{flag:'wx'});fs.renameSync(tmp,file)}
function read(file){try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return null}}
async function observe(tool,base){
 const c=await tool('state',{pilot:'RED'});if(!c?.ok||!c.state?.faction)throw Error('No active faction state');
 const owned=c.state.faction.sectors??[],old=read(path.join(base,'monitor-latest.json'));
 // Max four sectors per five-minute pass, rotate larger empires. Unknown coverage is never declared safe.
 const offset=owned.length>4?((old?.next_offset??0)%owned.length):0;
 const selected=Array.from({length:Math.min(4,owned.length)},(_,i)=>owned[(offset+i)%owned.length]),sectorStates=[],maps=[];
 for(const s of selected){let r=await tool('state',{pilot:'RED',sector:s.id});sectorStates.push(r);maps.push(await tool('map',{pilot:'RED',from:s.id,jumps:1}));}
 const r=snap(c.state,sectorStates,maps,old);
 const sites=new Map();
 for(const a of [...sectorStates.map(v=>v.state?.places?.[0]).filter(Boolean),...maps.flatMap(v=>v.map?.sectors??[])]){
  const sid=a.sector?.id??a.id;
  for(const v of a.stations??[])if(v.kind==='\u0421\u0442\u0440\u043e\u0439\u043f\u043b\u043e\u0449\u0430\u0434\u043a\u0430'&&(v.owner===c.state.faction.name||v.stance==='own')){
   const prev=sites.get(v.id);sites.set(v.id,{id:v.id,name:v.name,owner:v.owner,sector:sid,missing_materials:v.missing_materials??prev?.missing_materials??null,verified:!!(v.missing_materials??prev?.missing_materials)});
  }
 }r.construction_sites=[...sites.values()];r.next_offset=(offset+selected.length)%Math.max(1,owned.length);r.partial_coverage=selected.length<owned.length||r.coverage.some(x=>!x.visible);
 atomic(path.join(base,'monitor-latest.json'),r);
 const h=read(path.join(base,'monitor-history.json'))??[];
 const summary={at:r.at,treasury:r.treasury,personal_credits:r.personal_credits,ship_counts:r.ship_counts,owned:r.owned.map(x=>x.id),goals:r.goals,hostiles:r.coverage.map(x=>({id:x.id,visible:x.visible,count:x.hostiles?.length??null})),damage:r.damaged.map(x=>({id:x.id,hull:x.hull,armor:x.armor})),pending:r.orders_pending.map(x=>({id:x.id,state:x.state}))};
 atomic(path.join(base,'monitor-history.json'),[...h.slice(-LIMIT+1),summary]);return r
}
async function selftest(){
 assert(validate({order:'remove_goal',id:6}));assert.throws(()=>validate({order:'remove_goal',id:6,sector:1}));
 assert(validate({order:'add_goal',what:'fleet',amount:20}));assert.throws(()=>validate({order:'add_goal',what:'fleet',amount:0}));
 assert(validate({order:'add_goal',what:'produce',ware:'energy_cells'}));assert.throws(()=>validate({order:'add_goal',what:'produce',ware:'../'}));
 assert(validate({order:'build',what:'outpost',sector:9,maxCost:1e6}));assert.throws(()=>validate({order:'build',what:'factory',sector:22,maxCost:1e6}));
 assert(validate({order:'repair',ship:1,unpricedApproval:true}));assert.throws(()=>validate({order:'repair',ship:1}));
 const owned=[{id:22}],map={ok:true,map:{from:22,sectors:[{id:22,gates_to:[9,84,3]},{id:9,owner:'',stance:'neutral',stations:[]},{id:84,owner:'',stance:'neutral',stations:[{owner:'Helion'}]},{id:3,owner:'Helion',stance:'neutral',stations:[]},{id:99,owner:'',stance:'neutral'}]}};
 const cand=adjacent([map],owned);assert.equal(cand.length,3);assert.deepEqual(cand.filter(x=>x.free_candidate).map(x=>x.id),[9]);
 const state={time:100,you_lead:{faction_as_ceo:true},faction:{name:'DEL',treasury:10000000,you_may_spend:7000000,sectors:owned,goals:[{id:6,goal:'defend',sector:22}]},led_ships:[{id:1,owner:'DEL',sector:22,hull:100,armor:66}]};
 let sent=[],fake=async(n,a)=>{sent.push({n,a});if(n==='map')return map;if(n==='options')return {ok:true,options:{possible:true,cost:2000000,wares_a_factory_can_make:[{ware:'energy_cells'}]}};if(n==='state')return {ok:true,state:{places:[{sector:{id:a.sector},ships:[{id:1,stance:'own'}]}]}};return {ok:true}};
 assert((await execute({order:'remove_goal',id:99},state,fake,()=>true)).ok===false);assert.equal(sent.length,0);
 assert((await execute({order:'add_goal',what:'expand',sector:84},state,fake,()=>true)).ok===false);
 assert((await execute({order:'add_goal',what:'expand',sector:9},state,fake,()=>true)).ok);assert.equal(sent.at(-1).a.sector,9);
 assert((await execute({order:'add_goal',what:'produce',ware:'energy_cells'},state,fake,()=>true)).ok);
 assert((await execute({order:'build',what:'outpost',sector:9,maxCost:2000000},state,fake,()=>true)).ok);
 assert((await execute({order:'build',what:'outpost',sector:9,maxCost:1000000},state,fake,()=>true)).ok===false);
 assert((await execute({order:'repair',ship:1,unpricedApproval:true},state,fake,()=>true)).ok);
 const bad=async()=>({ok:true,state:{places:[{sector:{id:22},ships:[{id:1,stance:'own'},{id:2,stance:'hostile'}]}]}});
 assert((await execute({order:'repair',ship:1,unpricedApproval:true},state,bad,()=>true)).ok===false);
 const s=snap(state,[{ok:true,state:{places:[{sector:{id:22},ships:'out of sight'}]}}],[map]);assert.equal(s.coverage[0].hostiles,null);assert(s.read_only&&s.actions_taken.length===0);assert.equal(s.damaged[0].armor,66);
 console.log('Faction control and monitor: 25 checks passed (mock transport; no game changes)');
}
module.exports={validate,execute,observe,adjacent,snap,INTERVAL};
if(require.main===module)selftest().catch(e=>{console.error(e);process.exitCode=1});