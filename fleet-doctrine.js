'use strict';
// Local, explicitly enabled standing fleet policy. No game authority is invented.
const fs=require('fs'),path=require('path'),auth=require('./ship-authority'),assert=require('assert/strict');
const TRADE='Автоторговля', MINE='Автодобыча';
const DEFAULTS={MagpieT:{kind:'tradeDrone'},Magpie:{kind:'miningDrone'},HelionSunskipper:{kind:'trader',turrets:0},HelionSunwatch:{kind:'trader',turrets:6},HelionSunbreaker:{kind:'corvette'}};
const types=new Set(['tradeDrone','miningDrone','miner','gasMiner','trader','corvette']);
const friendly=s=>['own','neutral','ally','allied','friendly'].includes(s);
const norm=s=>String(s??'').trim().toLowerCase();
const easy=o=>['легко','средне','средний','средняя','easy','medium'].includes(norm(o?.difficulty));
const cargoEmpty=s=>!!s?.cargo&&Object.values(s.cargo).every(x=>x===0);
const free=s=>Number.isFinite(s?.cargo_free_m3)?s.cargo_free_m3:0;
const sealed=s=>Object.entries(s?.cargo||{}).some(([k,n])=>n>0&&/^sealed(?:_|$)/i.test(k));
const dockInProgress=s=>!!s&&s.docked_at==null&&(/\u043a\u0443\u0440\u0441:/iu.test(String(s.doing||''))||/^(?:\u043f\u0440\u0438\u0441\u0442\u044b\u043a\u043e\u0432\u0430\u0442\u044c\u0441\u044f \u0438 \u0436\u0434\u0430\u0442\u044c|dock and wait)(?:\s|[·:]|$)/iu.test(String(s.order||'')));
function ackOrder(args,result){if(result?.ok!==true)return null;if(result.ship===args.ship&&Number.isSafeInteger(args.ship)&&typeof result.order==='string')return result.order;return typeof result.ship?.order==='string'&&(!Number.isSafeInteger(result.ship.id)||result.ship.id===args.ship)?result.ship.order:null;}
const idle=s=>['','нет приказов','no orders'].includes(norm(s?.order));
const sound=s=>s?.hull===100&&s.armor>=90&&s.shield>=90&&!s.under_way&&!s.waiting_orders?.length;
const readConfig=base=>{try{const c=JSON.parse(fs.readFileSync(path.join(base,'fleet-doctrine.json'),'utf8'));return {enabled:c.enabled===true,classes:{...DEFAULTS,...c.classes},miningScoutHomes:c.miningScoutHomes||{}}}catch{return {enabled:false,classes:DEFAULTS}}};
function role(ship,c){const row=c.classes?.[ship?.class];if(!row||!types.has(row.kind))return null;if(row.kind==='trader')return Number.isSafeInteger(row.turrets)&&row.turrets>=0?(row.turrets>=5?'combatTrader':'trader'):null;return row.kind;}
const isCombat=r=>r==='combatTrader'||r==='corvette';
function fleet(st,c){return (st?.led_ships||[]).filter(s=>auth.personal(st,s.id)).map(s=>({s,r:role(s,c)})).filter(x=>x.r);}
function threshold(rows){return rows.filter(x=>x.r==='trader'||x.r==='combatTrader').length>10;}
function suitable(o,s,r){
 if(!o||!easy(o)||!o.ship_can_fly_it||!o.can_take_now||!(o.offer_ends_in>120)||sealed(s))return false;
 if(r==='corvette')return ['исследование','бой','research','combat'].includes(norm(o.kind));
 if(r!=='combatTrader')return false;
 if(norm(o.kind)==='доставка'||norm(o.kind)==='delivery'){
  const m=String(o.briefing).match(/занимает\s+([\d\s\u00a0\u202f]+)\s*м(?:³|3)/iu);return !!m&&free(s)>=Number(m[1].replace(/\s/g,''))&&Number(m[1].replace(/\s/g,''))>0;
 }
 // Supply remains a visible lead only; verified stock, volume, and purchase authority are separate.
 return false;
}
function route(map,start,end,max=3){
 const m=new Map((map?.map?.sectors||[]).map(x=>[x.id,x]));
 if(!m.has(start)||!m.has(end))return null;
 const q=[[start]],seen=new Set([start]);while(q.length){const p=q.shift(),u=p.at(-1);if(u===end)return p;if(p.length>max)continue;for(const v of m.get(u)?.gates_to||[]){const z=m.get(v);if(z&&friendly(z.stance)&&z.owner&&!seen.has(v)){seen.add(v);q.push([...p,v]);}}}
 return null;
}
function localSafe(place){return !!place?.sector?.owner&&Array.isArray(place.ships)&&!place.ships.some(s=>s.stance==='hostile')&&(place.stations||[]).some(t=>friendly(t.stance)&&t.owner===place.sector.owner);}
function nearestTwo(rows,board,map,active){return rows.filter(x=>isCombat(x.r)&&x.s.hull===100&&x.s.armor>=50).map(x=>({...x,route:route(map,x.s.sector,board.sector,2)})).filter(x=>x.route).sort((a,b)=>a.route.length-b.route.length||a.s.id-b.s.id).slice(0,2);}
function setup(base,sessionDir=base){
 const file=path.join(sessionDir,'fleet-doctrine-state.json');let data={ships:{},stations:{},corvetteStages:{}};try{data={...data,...JSON.parse(fs.readFileSync(file,'utf8'))}}catch{}
 let pending=null;
 function save(){const t=file+'.tmp';fs.writeFileSync(t,JSON.stringify(data));fs.renameSync(t,file);}
 function config(){return readConfig(base);}
 function authorization(st,args){const c=config(),v=auth.personal(st,args?.ship);return c.enabled&&!!v&&!!pending&&!(args.order==='dock'&&dockInProgress(v))&&pending.tag===auth.identifyShip(v)&&pending.sector===v.sector&&pending.order===v.order&&JSON.stringify(pending.cargo)===JSON.stringify(v.cargo)&&JSON.stringify(pending.args)===JSON.stringify(Object.fromEntries(Object.entries(args).filter(([k])=>k!=='pilot')))&&role(v,c)===pending.role;}
 async function tick(read,perform,st,m,enroll,now=Date.now()){
  const c=config();if(!c.enabled||!Array.isArray(m?.active))return false;
  const rows=fleet(st,c),scouting=threshold(rows),occupied=new Set();
  for(const {s,r} of rows){const tag=auth.identifyShip(s),prev=data.ships[s.id];if(!prev||prev.tag!==tag)data.ships[s.id]={tag,order:s.order,lastExternal:now};else if(s.order!==prev.order){prev.order=s.order;if(s.order!==prev.expected){prev.lastExternal=now;if(r==='tradeDrone'&&s.docked_at!==data.stations[s.id])delete data.stations[s.id];}prev.expected=null;}
   if(r==='combatTrader'&&enroll)enroll(s);if(r==='tradeDrone'&&Number.isSafeInteger(s.docked_at))occupied.add(s.docked_at);if(r==='tradeDrone'&&Number.isSafeInteger(data.stations[s.id]))occupied.add(data.stations[s.id]);
  }
  for(const k of Object.keys(data.ships))if(!rows.some(x=>String(x.s.id)===k)){delete data.ships[k];delete data.stations[k];}
  save();
  const active=m.active,offers=m.offers||[],boards=m.boards||[];
  const place=async sector=>{const z=await read('state',{sector});return z.ok?z.state.places?.find(x=>x.sector?.id===sector):null;};
  const map=async sector=>read('map',{from:sector,jumps:3});
  async function send(s,r,args){
   if(args.order==='dock'&&dockInProgress(s))return false;
   if(data.ships[s.id]?.lastAttempt&&now-data.ships[s.id].lastAttempt<60000)return false;
   const current=await read('state',{}),currentM=await read('missions',{}),v=auth.personal(current.state,s.id);
   if(!current.ok||!currentM.ok||!v||auth.identifyShip(v)!==auth.identifyShip(s)||v.sector!==s.sector||v.order!==s.order||!sound(v)||args.order==='dock'&&dockInProgress(v))return false;
   if(args.order!=='fly_mission'&&currentM.missions.active?.some(x=>x.ship===s.id))return false;
   if(args.order==='take_mission'&&!currentM.missions.offers?.some(x=>x.id===args.id&&suitable(x,v,r)))return false;
   if(['auto_trade','auto_mine'].includes(args.order)&&!cargoEmpty(v))return false;
   if(r==='tradeDrone'&&args.order==='dock'&&!cargoEmpty(v)&&!data.stations[s.id])return false;
   data.ships[s.id].lastAttempt=now;save();pending={tag:auth.identifyShip(v),sector:v.sector,order:v.order,role:r,args,cargo:v.cargo};
   try{const z=await perform('order',args);if(z?.ok){data.ships[s.id].expected=ackOrder(args,z);if(args.order==='take_mission')data.ships[s.id].managedMission=args.id;if(r==='tradeDrone'&&args.order==='dock')data.stations[s.id]=args.station;if(r==='tradeDrone'&&args.order==='auto_trade')delete data.stations[s.id];save();return true;}return false;}finally{pending=null;}
  }
  // Preserve in-progress missions: advance only known, current native corvette stages.
  for(const {s,r} of rows.filter(x=>x.r==='corvette')){
   const mission=active.find(x=>x.ship===s.id);if(!mission||!sound(s)||data.ships[s.id]?.managedMission!==mission.id)continue;
   const w=mission.where,key=JSON.stringify([mission.id,mission.objective,w]);if(!w||!['point','station'].includes(w.kind)||!Number.isSafeInteger(w.sector)||data.corvetteStages[s.id]===key||!(mission.seconds_left>0||mission.waits_for_its_briefing_at===w.station))continue;
   if(w.sector!==s.sector){const mp=await map(s.sector),rt=route(mp,s.sector,w.sector);if(!rt||rt.length<2||!localSafe(await place(rt[1])))continue;
    if(await send(s,r,{order:'fly_to',ship:s.id,sector:rt[1]}))return true;
   }else if(await send(s,r,{order:'fly_mission',ship:s.id,id:mission.id})){data.corvetteStages[s.id]=key;save();return true;}
  }
  // Newly built unassigned ships receive a safe, class-appropriate job.
  for(const {s,r} of rows){
   if(!sound(s)||active.some(x=>x.ship===s.id)||!idle(s)||!cargoEmpty(s)||!localSafe(await place(s.sector)))continue;
   const order=r==='trader'||r==='combatTrader'||r==='tradeDrone'&&!scouting?'auto_trade':(r==='miningDrone'||r==='miner')&&!c.miningScoutHomes[s.id]?'auto_mine':null;
   if(order&&await send(s,r,{order,ship:s.id}))return true;
  }
  // Idle corvettes respect the last observed external order for ten real minutes.
  for(const {s,r} of rows.filter(x=>x.r==='corvette')){
   if(!sound(s)||active.some(x=>x.ship===s.id)||now-data.ships[s.id].lastExternal<600000)continue;
   const mp=await map(s.sector);
   const candidates=offers.filter(o=>suitable(o,s,r)).map(o=>({o,board:boards.find(b=>b.station===o.board)})).filter(x=>x.board).map(x=>({...x,route:route(mp,s.sector,x.board.sector)})).filter(x=>x.route&&x.o.offer_ends_in>(x.route.length-1)*180+420).sort((a,b)=>a.route.length-b.route.length||a.o.offer_ends_in-b.o.offer_ends_in);
   for(const x of candidates){
    let safe=true;for(const sec of x.route)if(!localSafe(await place(sec))){safe=false;break;}if(!safe)continue;
    if(s.docked_at===x.board.station){if(await send(s,r,{order:'take_mission',ship:s.id,id:x.o.id}))return true;}
    else {if(String(s.order||'').includes(x.board.name||'__not_board__'))break;if(await send(s,r,{order:'dock',ship:s.id,station:x.board.station}))return true;}break;
   }
   // No compatible visible offer: patrol verified nearby outposts, least recently visited first.
   if(!Number.isSafeInteger(s.docked_at)&&!idle(s))continue;
   const rec=data.ships[s.id],visits=rec.boardVisits??={};
   if(Number.isSafeInteger(s.docked_at))visits[s.docked_at]=now;
   const sectors=(mp.map?.sectors||[]).map(v=>({v,rt:route(mp,s.sector,v.id)})).filter(x=>x.rt&&x.rt.length>1).sort((a,b)=>a.rt.length-b.rt.length||a.v.id-b.v.id);
   const places=new Map(),checked=async id=>{if(!places.has(id))places.set(id,await place(id));return places.get(id);};
   const patrol=[];
   for(const {v,rt} of sectors){
    let safe=true;for(const sec of rt){const p=await checked(sec);if(!localSafe(p)||p.stations?.some(t=>t.stance==='hostile')){safe=false;break;}}if(!safe)continue;
    for(const t of (await checked(v.id)).stations||[]){
     if(t.id===s.docked_at||!Number.isSafeInteger(t.id)||!friendly(t.stance)||!['\u0410\u0432\u0430\u043d\u043f\u043e\u0441\u0442','outpost'].includes(t.kind))continue;
     patrol.push({t,rt,visited:visits[t.id]||0});
    }
   }
   patrol.sort((a,b)=>a.visited-b.visited||a.rt.length-b.rt.length||a.t.id-b.t.id);
   for(const x of patrol){if(await send(s,r,{order:'dock',ship:s.id,station:x.t.id})){visits[x.t.id]=now;save();return true;}}
  }
  if(!scouting)return;
  // One scout per board, 0-1 jump preferred, two maximum. Spread coverage over the fleet.
  for(const {s,r} of rows.filter(x=>x.r==='tradeDrone')){
   if(!sound(s)||active.some(x=>x.ship===s.id))continue;
   const mp=await map(s.sector),current=boards.find(b=>b.station===s.docked_at);
   const places=new Map(),checked=async id=>{if(!places.has(id))places.set(id,await place(id));return places.get(id);};
   const safeRoute=async rt=>{for(const sec of rt)if(!localSafe(await checked(sec)))return false;return true;};
   const candidates=[];
   for(const board of boards){
    if(board.station!==s.docked_at&&occupied.has(board.station))continue;
    const rt=route(mp,s.sector,board.sector);if(!rt||!await safeRoute(rt))continue;
    const bm=await map(board.sector),near=[];
    for(const x of nearestTwo(rows,board,bm,active))if(await safeRoute(x.route))near.push(x);
    if(!near.length)continue;
    const dest=await checked(board.sector);if(!dest?.stations?.some(v=>v.id===board.station&&friendly(v.stance)))continue;
    const lead=offers.some(o=>o.board===board.station&&near.some(x=>!active.some(m=>m.ship===x.s.id)&&suitable(o,x.s,x.r)));
    const duplicate=near.reduce((sum,x)=>sum+rows.filter(y=>y.r==='tradeDrone'&&y.s.id!==s.id).filter(y=>{
     const target=boards.find(b=>b.station===data.stations[y.s.id]||b.station===y.s.docked_at);return target&&route(bm,target.sector,x.s.sector,2);
    }).length,0);
    candidates.push({board,rt,lead,duplicate,close:near[0].route.length});
   }
   const here=candidates.find(x=>x.board.station===s.docked_at);if(here?.lead)continue;
   candidates.sort((a,b)=>Number(b.lead)-Number(a.lead)||a.close-b.close||a.duplicate-b.duplicate||a.rt.length-b.rt.length||a.board.station-b.board.station);
   for(const x of candidates){
    if(x.board.station===s.docked_at)break;
    if(!cargoEmpty(s))continue; // Preserve paid cargo; loaded/isolated scouts need a verified manual relocation.
    if(await send(s,r,{order:'dock',ship:s.id,station:x.board.station}))return true;
   }
   if(!here&&idle(s)&&cargoEmpty(s)&&localSafe(await checked(s.sector))&&await send(s,r,{order:'auto_trade',ship:s.id}))return true;
  }
 }
 return{tick,authorization,config};
}
function selftest(){
 const c={classes:DEFAULTS},ship={class:'HelionSunwatch',cargo:{ore:10},cargo_free_m3:4};
 assert.equal(role(ship,c),'combatTrader');assert.equal(role({class:'HelionSunskipper'},c),'trader');assert.equal(role({class:'Unknown'},c),null);assert.equal(role({class:'MagpieT'},c),'tradeDrone');assert(!threshold(Array.from({length:10},()=>({r:'trader'}))));assert(threshold(Array.from({length:11},()=>({r:'trader'}))));
 assert(suitable({kind:'Доставка',difficulty:'Легко',ship_can_fly_it:true,can_take_now:true,offer_ends_in:1000,briefing:'занимает 4 м³'},ship,'combatTrader'));
 assert(!suitable({kind:'Доставка',difficulty:'Тяжело',ship_can_fly_it:true,can_take_now:true,offer_ends_in:1000,briefing:'занимает 4 м³'},ship,'combatTrader'));assert(!suitable({kind:'Доставка',difficulty:'Легко',ship_can_fly_it:true,can_take_now:true,offer_ends_in:1000,briefing:'занимает 5 м³'},ship,'combatTrader'));
 const mp={map:{sectors:[{id:1,stance:'neutral',owner:'a',gates_to:[2]},{id:2,stance:'neutral',owner:'a',gates_to:[3]},{id:3,stance:'hostile',owner:'b',gates_to:[]}]}};assert.deepEqual(route(mp,1,2),[1,2]);assert.equal(route(mp,1,3),null);assert(!localSafe({sector:{owner:'x'},ships:[]}));console.log('Fleet doctrine classification, threshold, capacity and safe route checks passed');
}
module.exports={dockInProgress,ackOrder,setup,role,readConfig,threshold,suitable,route,nearestTwo,localSafe,selftest};if(require.main===module)selftest();
