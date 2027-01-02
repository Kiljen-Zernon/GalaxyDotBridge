'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const TRADE='\u0410\u0432\u0442\u043e\u0442\u043e\u0440\u0433\u043e\u0432\u043b\u044f', SUPPLY='\u0421\u043d\u0430\u0431\u0436\u0435\u043d\u0438\u0435', NEED=' \u043d\u0443\u0436\u043d\u043e: ';
const DEDICATED=-1, RESERVE=5000000;
const SEALED='\u0414\u043e\u0441\u0442\u0430\u0432\u043a\u0430', SEALED_PREFIX='\u0417\u0430\u043f\u0435\u0447\u0430\u0442\u0430\u043d\u043d\u044b\u0439 \u0433\u0440\u0443\u0437 \u0434\u043b\u044f ';

const integer=x=>Number.isSafeInteger(x)&&x>=0;
const clean=v=>String(v||'').replace(/[\s\u00a0\u202f]/g,'');
const norm=v=>String(v||'').trim().toLowerCase();
const allowedDifficulty=o=>['легко','средне','средний','средняя','easy','medium'].includes(norm(o?.difficulty));
function offerInfo(o){if(o?.kind!==SUPPLY||!o.can_take_now||!o.ship_can_fly_it)return null;const a=o.title?.split(NEED);const n=o.briefing?.match(/\u0414\u043e\u0441\u0442\u0430\u0432\u044c\u0442\u0435\s+([\d\s\u00a0\u202f]+)\s*\u0435\u0434\./u);if(a?.length!==2||!n)return null;const amount=Number(clean(n[1]));return integer(amount)&&amount>0?{dest:a[0],wareName:a[1],amount}:null;}
function sealedInfo(o){
 if(o?.kind!==SEALED||!o.can_take_now||!o.ship_can_fly_it||!String(o.title).startsWith(SEALED_PREFIX))return null;
 const m=String(o.briefing).match(/\u0437\u0430\u043d\u0438\u043c\u0430\u0435\u0442\s+([\d\s\u00a0\u202f]+)\s*\u043c(?:\u00b3|3)/iu);
 const volume=m?Number(clean(m[1])):0;const dest=o.title.slice(SEALED_PREFIX.length).trim();
 return integer(volume)&&volume>0&&dest?{dest,volume,sealed:true}:null;
}
function missionInfo(o){const s=sealedInfo(o);return s||offerInfo(o);}
function safeSealedStage(m){
 const text=String(m?.objective||'');
 if(/\u0443\u043d\u0438\u0447\u0442\u043e\u0436|\u0430\u0442\u0430\u043a|\u0431\u043e\u0439|\u043d\u0430\u043b[\u0451\u0435]\u0442\u0447\u0438\u043a|\u0430\u0431\u043e\u0440\u0434\u0430\u0436|\u043e\u0442\u043a\u0440\u043e\u0439|\u0432\u0441\u043a\u0440\u044b\u0442|\u0432\u0440\u0443\u0447\u043d\u0443\u044e|kill|attack|fight|open/i.test(text))return false;
 return m?.where?.kind==='station'&&integer(m.where.station)&&/^(?:\u0434\u043e\u0441\u0442\u0430\u0432|\u043f\u0435\u0440\u0435\u0434\u0430\u0442|\u043f\u0440\u0438\u0441\u0442\u044b\u043a|\u0437\u0430\u0431\u0440\u0430\u0442\u044c|\u0437\u0430\u0431\u0435\u0440\u0438\u0442\u0435|\u043f\u043e\u043b\u0443\u0447\u0438|\u0434\u043e\u043b\u043e\u0436|\u044f\u0432\u0438\u0442\u0435\u0441\u044c|deliver|dock|collect|pick up|report)/iu.test(text);
}
function objective(m){const x=m.objective?.match(/\u0414\u043e\u0441\u0442\u0430\u0432\u0438\u0442\u044c\s+([\d\s\u00a0\u202f]+)\/([\d\s\u00a0\u202f]+)\s+\(([^)]+)\)/u);if(!x)return null;const done=Number(clean(x[1])),total=Number(clean(x[2]));return integer(done)&&integer(total)&&total>done?{remaining:total-done,wareName:x[3]}:null;}
function safeStage(m){const t=String(m?.objective||'').toLowerCase();if(/\u0443\u043d\u0438\u0447\u0442\u043e\u0436|\u0430\u0442\u0430\u043a|\u0431\u043e\u0439|\u0430\u0431\u043e\u0440\u0434\u0430\u0436|\u043d\u0430\u043b[\u0451\u0435]\u0442\u0447\u0438\u043a|kill|destroy|attack|fight|board/i.test(t))return false;return !!objective(m)||/^(?:\u043f\u0440\u043e\u0441\u043a\u0430\u043d\u0438\u0440|\u0441\u043a\u0430\u043d\u0438\u0440|\u043f\u0440\u0438\u0441\u0442\u044b\u043a|\u0434\u043e\u043b\u043e\u0436|\u0437\u0430\u0431\u0440\u0430\u0442\u044c|\u0437\u0430\u0431\u0435\u0440\u0438\u0442\u0435|\u043f\u043e\u043b\u0443\u0447\u0438|\u044f\u0432\u0438\u0442\u0435\u0441\u044c|scan|dock|report|collect)/iu.test(t);}
function own(s,st){return !!s&&s.owner===''&&s.stance==='own'&&s.id!==st.player_ship?.id&&s.may_command!==false;}
function cargoEmpty(s){return !!s.cargo&&Object.values(s.cargo).every(v=>v===0);}
function idleTrade(s,st,allowDedicated=false){return own(s,st)&&(allowDedicated||s.id!==DEDICATED)&&s.order===TRADE&&integer(s.docked_at)&&Number(s.hull)>50&&cargoEmpty(s)&&!s.under_way&&!s.waiting_orders?.length&&Number(s.cargo_free_m3)>0;}
function dedicatedReady(s,st){return own(s,st)&&integer(s.docked_at)&&Number(s.hull)>50&&cargoEmpty(s)&&!s.under_way&&!s.waiting_orders?.length&&Number(s.cargo_free_m3)>0;}
// This class is a verified combat trader in the current catalog. Unknown classes keep the old empty-hold rule.
function priorityCargo(s){return require('./fleet-doctrine').role(s,require('./fleet-doctrine').readConfig(__dirname))==='combatTrader'&&!!s.cargo&&Object.entries(s.cargo).every(([w,n])=>Number.isFinite(n)&&n>=0&&(!n||!/^sealed(?:_|$)/i.test(w)))&&Number.isFinite(s.cargo_free_m3)&&s.cargo_free_m3>0;}
function priorityReady(s,st){return own(s,st)&&priorityCargo(s)&&s.order===TRADE&&s.hull===100&&s.armor>=90&&!s.under_way&&!s.waiting_orders?.length;}
function missionReady(s,st,mode){return mode==='hybrid'?(idleTrade(s,st,true)||priorityReady(s,st)):mode==='mission-only'?dedicatedReady(s,st):false;}
// Personal-company state has no faction.relations. Accept only explicit native neutral/allied/own evidence from an observed owner station.
const friendlyStance=s=>['neutral','ally','allied','friendly','own'].includes(s);
function safe(p,st){
 if(!p||!Array.isArray(p.ships)||p.ships.some(s=>s.stance==='hostile')||!p.sector?.owner)return false;
 if(st.faction){const r=st.faction.relations?.find(f=>f.name===p.sector.owner);return p.sector.owner===st.faction.name||r?.hostile===false;}
 const owners=(p.stations??[]).filter(t=>t.owner===p.sector.owner);
 return st.you_lead?.whole_company===true&&owners.length>0&&owners.every(t=>friendlyStance(t.stance));
}
function giverSafe(p,st,board,offer){
 if(st.faction)return st.faction.relations?.some(v=>v.name===offer.giver&&v.hostile===false)===true;
 return safe(p,st)&&!!p.stations?.some(t=>t.id===board.station&&t.owner===offer.giver&&friendlyStance(t.stance));
}
function canBuy(r,ware,amount,st){const m=r?.market,g=m?.goods?.find(g=>g.ware===ware);const cost=g?.buy_at*amount;return r?.ok&&!m.why_not&&!m.dangerous_sectors_on_the_way?.length&&Number(g?.can_buy)>=amount&&Number(g?.stock)>=amount&&Number.isFinite(cost)&&cost>0&&Number(st.player?.credits)-cost>=RESERVE&&Number(st.player?.you_may_spend)-cost>=RESERVE?{station:m.station,cost,cap:Math.ceil(cost)}:null;}
function verifiedRoute(map,from,to,st){
 const sectors=new Map((map?.map?.sectors??[]).map(s=>[s.id,s]));
 const allowed=s=>!!s&&s.stance!=='hostile'&&!!s.owner&&(st.faction?(s.owner===st.faction.name||st.faction.relations?.some(f=>f.name===s.owner&&f.hostile===false)):st.you_lead?.whole_company===true&&friendlyStance(s.stance));
 if(!sectors.has(from)||!allowed(sectors.get(to))||(!st.faction&&!allowed(sectors.get(from))))return null;
 const q=[[from]],seen=new Set([from]);while(q.length){const p=q.shift(),id=p.at(-1);if(id===to)return p;for(const v of sectors.get(id)?.gates_to??[]){if(seen.has(v)||!allowed(sectors.get(v)))continue;seen.add(v);q.push([...p,v]);}}
 return null;
}
function missionTargets(m,p){
 const w=m?.where;if(!p||!Array.isArray(p.ships)||p.sector?.id!==w?.sector)return [];
 const exact=Number.isSafeInteger(w.ship)?w.ship:Number.isSafeInteger(w.target)?w.target:null;
 if(exact!==null)return p.ships.filter(s=>s.id===exact&&s.stance==='hostile');
 if(w.kind!=='point'||![w.x,w.y,w.z].every(Number.isFinite))return [];
 const cnt=String(m.objective).match(/\((\d+)\/(\d+)\)/),remaining=cnt?Number(cnt[2])-Number(cnt[1]):0;
 if(!Number.isSafeInteger(remaining)||remaining<1||remaining>20)return [];
 const near=p.ships.filter(s=>s.stance==='hostile'&&[s.x,s.y,s.z].every(Number.isFinite)&&Math.hypot(s.x-w.x,s.y-w.y,s.z-w.z)<=3);
 return near.length===remaining?near.sort((a,b)=>a.id-b.id):[];
}
function isCombatMission(m){return m?.kind===SUPPLY&&/^\u0423\u043d\u0438\u0447\u0442\u043e\u0436\u0438\u0442\u044c(?:\s|$)/iu.test(String(m.objective||''))&&Number(m.seconds_left)>0&&integer(m.where?.sector);}
function estimateLocal(data,ship){const a=(data.deliverySamples?.[ship.class]||[]).filter(v=>Number.isFinite(v)&&v>0).sort((a,b)=>a-b);return a.length>=2?Math.max(60,Math.ceil(a[Math.floor((a.length-1)*.75)]+60)):240;}
function rankOffers(offers,ships,st,data){return offers.map(o=>{const s=ships.find(v=>v.id===(o.selected_ship??o.take_with_ship)),estimate=s?estimateLocal(data,s):Infinity,limit=Number(o.time_limit),slack=Number.isFinite(limit)?limit-estimate:Infinity;return{o,s,estimate,slack}}).filter(v=>v.s&&v.slack>=0).sort((a,b)=>Number(b.s.docked_at===b.o.board)-Number(a.s.docked_at===a.o.board)||a.estimate-b.estimate||Number(a.o.offer_ends_in||Infinity)-Number(b.o.offer_ends_in||Infinity)).map(v=>v.o);}
function recordSample(data,key,cls,value){if(!Number.isFinite(value)||value<10||value>3600)return;data[key]??={};const a=data[key][cls]??=[];a.push(Math.round(value));data[key][cls]=a.slice(-20);}
function jumpEstimate(data,cls){const a=(data.jumpSamples?.[cls]||[]).slice().sort((a,b)=>a-b);return a.length>=2?{seconds:a[Math.floor((a.length-1)*.75)],samples:a.length,estimated:true}:{seconds:180,samples:a.length,estimated:true};}
function setup(base,healthBase=base){
 const policy=require('./trade-policy').setup(base);
 let DEDICATED=-1,SUPPORT=-1,supportClass=null;
 function refreshRoles(){try{const r=JSON.parse(fs.readFileSync(path.join(base,'campaign-roles.json'),'utf8'));DEDICATED=integer(r.dedicated)?r.dedicated:-1;SUPPORT=integer(r.support)?r.support:-1;supportClass=typeof r.supportClass==='string'?r.supportClass:null;}catch{DEDICATED=-1;SUPPORT=-1;supportClass=null;}}
 refreshRoles();
 const file=path.join(base,'mission-auto.json'),health=path.join(healthBase,'mission-auto-health.json');let data={enabled:true,managed:{},seen:{},history:[],cursor:{},idle:{},observed:{}};try{const d=JSON.parse(fs.readFileSync(file,'utf8'));if(d&&typeof d.managed==='object')data={...data,...d}}catch{}
 let wares=null, budget=4, candidateCursor=0, lastHealth=0;
 function atomic(f,obj){const tmp=f+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(obj),{flag:'wx'});fs.renameSync(tmp,f);}
 function save(){data.history=data.history.slice(-150);atomic(file,data);}
 function log(ship,mission,event,detail){data.history.push({at:new Date().toISOString(),ship,mission,event,detail});save();}
 function trackReputation(st,active,offers,now){
  const standing=Object.fromEntries((st.faction?.relations||[]).filter(x=>Number.isFinite(x.standing)).map(x=>[x.name,x.standing]));
  if(!Object.keys(standing).length)return;
  data.repActive??={};data.repHistory??=[];data.repOffers??={};
  for(const o of offers||[])if(integer(o.id)&&o.giver)data.repOffers[o.id]={giver:o.giver,before:standing[o.giver]??null,at:now};
  for(const [id,o] of Object.entries(data.repOffers))if(now-o.at>3600000)delete data.repOffers[id];
  for(const x of active){
   if(!integer(x.id))continue;
   const old=data.repActive[x.id];const offer=data.repOffers[x.id],giver=x.giver||x.faction||old?.giver||offer?.giver;
   if(!old)data.repActive[x.id]={id:x.id,ship:x.ship,giver,started:now,before:giver?(offer?.giver===giver?offer.before:standing[giver]??null):null,baseline:offer?'last seen offer':'first observation',firstStanding:standing};
   const r=data.repActive[x.id];r.giver=giver;r.lastObjective=x.objective;r.secondsLeft=x.seconds_left??null;r.missing=0;r.lastSeen=now;
   if(r.before===null&&giver&&Object.hasOwn(r.firstStanding,giver))r.before=r.firstStanding[giver];
  }
  const ended=Object.values(data.repActive).filter(r=>!active.some(x=>x.id===r.id));
  for(const r of ended){
   r.missing=(r.missing||0)+1;if(r.missing<2)continue;
   const after=r.giver?standing[r.giver]??null:null;
   const delta=Number.isFinite(r.before)&&Number.isFinite(after)?after-r.before:null;
   data.repHistory.push({id:r.id,ship:r.ship,giver:r.giver??null,before:r.before,after,delta,lastObjective:r.lastObjective??null,lastSeconds:r.secondsLeft,at:new Date(now).toISOString(),outcome:'No longer active; check result separately',baseline:r.baseline,attribution:ended.length>1?'Several missions ended; attribution uncertain':'Observed change, concurrent causes possible',allBefore:r.firstStanding,allAfter:standing});
   delete data.repActive[r.id];
  }
  data.repHistory=data.repHistory.slice(-100);
 }
 function idleReason(s,st,active){
  if(active.some(x=>x.ship===s.id))return 'mission';
  if(s.waiting_orders?.length||s.under_way)return 'queued_order';
  if(!cargoEmpty(s))return 'cargo_aboard';
  if(Number(s.hull)<=50)return 'damaged_hull';
  if(Number(st.player?.you_may_spend)<RESERVE)return 'limited_spendable';
  if(s.order===TRADE&&String(s.doing).includes('\u0418\u0449\u0435\u0442 \u0440\u0430\u0431\u043e\u0442\u0443'))return 'searching_trade_no_confirmed_cause';
  if(s.docked_at!==undefined)return 'docked';
  if(String(s.doing).startsWith('\u041a\u0443\u0440\u0441:'))return 'in_transit';
  return 'other';
 }
 function status(error){const h={ok:!error,enabled:data.enabled&&require('./bridge-profile').read(healthBase).missions&&!fs.existsSync(path.join(healthBase,'mission-auto-paused.flag')),updated:new Date().toISOString(),managed:Object.values(data.managed),recent:data.history.slice(-12),observed:Object.values(data.observed),construction:data.construction??[],reputation:{active:Object.values(data.repActive??{}),recent:(data.repHistory??[]).slice(-20)},tradeModes:policy.snapshot(),hybridBoardSearch:data.hybridBoardSearch??null,dedicatedSearch:data.dedicatedSearch??null,idleReasons:Object.values(data.observed).map(x=>({id:x.id,reason:x.reason,since:x.changedAt})),support:data.support??null,supportJobs:Object.values(data.supportJobs??{}),timing:{jumpSamples:data.jumpSamples??{},deliverySamples:data.deliverySamples??{}},error:error||null};atomic(health,h);}
 async function native(read,n,a={}){return read(n,{...a,pilot:'RED'});}
 async function wareId(read,label){if(!wares){const r=await native(read,'options',{about:'wares'});if(!r.ok)return null;wares=new Map((r.options?.wares_a_factory_can_make||[]).map(w=>[norm(w.name),w.ware]));}return wares.get(norm(label));}
 async function sealedPlan(read,st,p,ship,info){
  if(!safe(p,st)||!Number.isFinite(ship.cargo_free_m3)||ship.cargo_free_m3<info.volume)return null;
  const here=(p.stations??[]).filter(t=>norm(t.name)===norm(info.dest)&&t.stance!=='hostile');
  if(here.length===1)return {route:[ship.sector],target:here[0].id};
  if(here.length>1)return null;
  const m=await native(read,'map',{from:ship.sector,jumps:5});
  const candidates=(m.map?.sectors??[]).flatMap(s=>(s.stations??[]).filter(t=>norm(t.name)===norm(info.dest)&&t.stance!=='hostile').map(t=>({sector:s.id,station:t.id})));
  if(candidates.length!==1)return null;
  const dest=candidates[0],route=verifiedRoute(m,ship.sector,dest.sector,st);
  if(!route||route.length>6)return null;
  for(const id of route.slice(1)){
   const x=await native(read,'state',{sector:id}),q=x.state?.places?.find(z=>z.sector?.id===id);
   if(!safe(q,st)||id===dest.sector&&!q.stations?.some(t=>t.id===dest.station&&t.stance!=='hostile'))return null;
  }
  return {route,target:dest.station};
 }
 async function source(read,st,p,ship,ware,amount,dest){
  const k=p.sector.id+':'+ware, stations=(p.stations||[]).filter(s=>s.id!==dest&&s.stance!=='hostile'&&(s.kind==='\u0424\u0430\u0431\u0440\u0438\u043a\u0430'||s.kind==='\u0422\u043e\u0440\u0433\u043e\u0432\u0430\u044f \u0441\u0442\u0430\u043d\u0446\u0438\u044f'||s.kind==='\u0421\u043e\u043b\u043d\u0435\u0447\u043d\u0430\u044f \u044d\u043b\u0435\u043a\u0442\u0440\u043e\u0441\u0442\u0430\u043d\u0446\u0438\u044f'||s.kind==='\u0428\u0442\u0430\u0431-\u043a\u0432\u0430\u0440\u0442\u0438\u0440\u0430'));
  if(ware==='colony_supplies')stations.sort((a,b)=>Number(/ \u041f\u0438\u0449\u0435\u0432\u043e\u0439 \u043a\u043e\u043c\u0431\u0438\u043d\u0430\u0442/u.test(b.name))-Number(/ \u041f\u0438\u0449\u0435\u0432\u043e\u0439 \u043a\u043e\u043c\u0431\u0438\u043d\u0430\u0442/u.test(a.name)));
  if(!stations.length)return null;let c=Number(data.cursor[k]||0)%stations.length,best=null;
  for(let i=0;i<stations.length&&budget>0;i++){const station=stations[c];c=(c+1)%stations.length;budget--;const r=await native(read,'market',{station:station.id,ship:ship.id,ware});const q=canBuy(r,ware,amount,st);if(q&&(!best||q.cost<best.cost))best=q;}
  data.cursor[k]=c;return best;
 }
 async function act(rec,event,perform,order,args){rec.intent={event,at:Date.now()};save();let r;try{r=await perform('order',{order,...args});}catch(e){rec.blocked='Uncertain '+event+'; verify actual game state';log(rec.ship,rec.id,'uncertain',e.message);return null;}if(!r?.ok&&r?.pre_dispatch_refusal!==true&&(!r||/timeout|timed out|uncertain|disconnect|no response/i.test(r.error||''))){rec.blocked='Uncertain '+event;save();return null;}rec.intent=null;if(r?.ok){rec.blocked=null;log(rec.ship,rec.id,event,r.note||'accepted');return r;}rec.blocked=String(r?.error||r?.message||'refused');log(rec.ship,rec.id,'refused',event+': '+rec.blocked);return null;}
 function matching(s,rec){return s.order===rec.expected||s.order===TRADE||s.order===rec.deliveryOrder;}
 async function supportTick(read,perform,st,active,ships){
  if(SUPPORT<0)return false;
  const s=ships.find(v=>v.id===SUPPORT&&(!supportClass||v.class===supportClass));if(!own(s,st)){
   for(const j of Object.values(data.supportJobs??{}))if(!j.finished)j.status='Assigned support ship absent; verify loss or authority, no automatic replacement';
   if(data.support?.mission)data.support.status='Assigned support ship absent; no automatic replacement';
   save();return false;
  }
  data.supportJobs??={};
  const previous=data.support;
  if(previous?.mission&&previous.knownTargets?.length&&!data.supportJobs[previous.mission]&&previous.targetKey){
   try{const w=JSON.parse(previous.targetKey);if(integer(w.sector))data.supportJobs[previous.mission]={mission:previous.mission,where:w,knownTargets:previous.knownTargets,created:nowForSupport(previous.mission),status:'pending'};}catch{}
  }
  const jobs=data.supportJobs;
  const candidates=active.filter(m=>isCombatMission(m)&&(m.ship===DEDICATED||data.managed[m.id]?.ship===m.ship)&&own(ships.find(v=>v.id===m.ship),st));
  for(const x of candidates){
   if(jobs[x.id]||x.where.kind!=='point')continue;
   const rr=await native(read,'state',{sector:x.where.sector}),p=rr.state?.places?.find(v=>v.sector?.id===x.where.sector),targets=missionTargets(x,p);
   if(targets.length){jobs[x.id]={mission:x.id,where:x.where,knownTargets:targets.map(v=>v.id),created:Date.now(),status:'pending'};save();break;}
  }
  const ordered=Object.values(jobs).filter(j=>!j.finished).sort((a,b)=>a.created-b.created);
  if(!ordered.length){data.support={status:'No verified unfinished mission targets'};return false;}
  for(const job of ordered){
   const w=job.where;data.support={mission:job.mission,ship:SUPPORT,sector:w.sector,targetKey:JSON.stringify(w),knownTargets:job.knownTargets,status:job.status,sentSector:job.sent?w.sector:null};
   if(Number(s.hull)<=30){
    if(!job.retreated&&Number(s.hull)>0){job.retreated=true;save();const a=await perform('order',{order:'retreat',ship:s.id});log(s.id,job.mission,a?.ok?'support_retreat':'support_retreat_refused',a?.note||a?.error||'');return true;}return false;
   }
   if(job.retreated&&Number(s.hull)<100)return false;
   if(job.intent){job.status='Uncertain prior support order; verify';save();return false;}
   if(job.blockedPlayerSector!==undefined&&st.player_ship?.sector!==w.sector){job.status='Remote combat blocked by game; awaiting player sector change';continue;}
   if(s.sector!==w.sector&&(!job.etaAt||Date.now()-job.etaAt>120000)){
    const map=await native(read,'map',{from:s.sector,jumps:5}),dest=map.map?.sectors?.find(v=>v.id===w.sector),avg=jumpEstimate(data,s.class),act=active.find(v=>v.id===job.mission);
    job.etaAt=Date.now();job.eta=Number.isFinite(dest?.jumps)?{jumps:dest.jumps,estimatedGameSeconds:dest.jumps*avg.seconds+60,samples:avg.samples,deadlineRisk:Number.isFinite(act?.seconds_left)&&act.seconds_left<dest.jumps*avg.seconds+60}:null;
   }
   const rr=await native(read,'state',{sector:w.sector}),p=rr.state?.places?.find(v=>v.sector?.id===w.sector);
   if(!Array.isArray(p?.ships)||![w.x,w.y,w.z].every(Number.isFinite)){job.status='No verified visible target area';continue;}
   const near=p.ships.filter(v=>v.stance==='hostile'&&[v.x,v.y,v.z].every(Number.isFinite)&&Math.hypot(v.x-w.x,v.y-w.y,v.z-w.z)<=15);
   const confirmed=near.filter(v=>job.knownTargets.includes(v.id));
   const clearing=String(s.order).startsWith('\u0417\u0430\u0447\u0438\u0441\u0442\u0438\u0442\u044c \u043e\u0431\u043b\u0430\u0441\u0442\u044c')&&String(s.order).includes(w.sector_name);
   if(!confirmed.length){
    // Absence is not proof of destruction. Only finish the local job after reaching the area and two visible checks.
    const close=s.sector===w.sector&&Math.hypot(s.x-w.x,s.y-w.y,s.z-w.z)<=15;
    if(job.sent&&close&&!near.length){job.empty=(job.empty||0)+1;if(job.empty>=2){job.finished=true;job.status='No known targets visible after clearance; destruction not independently confirmed';log(s.id,job.mission,'support_area_empty',job.status);continue;}}
    job.status='Known targets not visible';if(clearing){save();return false;}continue;
   }
   job.empty=0;
   const holding=String(s.order).startsWith('\u0423\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0442\u044c \u043e\u0431\u043b\u0430\u0441\u0442\u044c')&&String(s.order).includes(w.sector_name);
   const close=s.sector===w.sector&&Math.hypot(s.x-w.x,s.y-w.y,s.z-w.z)<=15;
   if(job.sent&&holding&&close&&confirmed.every(v=>v.hull>=99.9&&v.shield>=99.9)){
    if(st.player_ship?.sector!==w.sector){job.blockedPlayerSector=st.player_ship?.sector;job.status='Clearance became hold with enemies untouched; remote game combat blocked';log(s.id,job.mission,'support_blocked',job.status);continue;}
    if(!job.directAttempt){job.directAttempt=true;save();const r=await perform('order',{order:'attack',ship:s.id,target:confirmed[0].id});if(r?.ok){job.status='Direct attack accepted in player sector';log(s.id,job.mission,'support_direct_attack',r.note||'accepted');return true;}job.blockedPlayerSector=st.player_ship?.sector;job.status=r?.error||'Direct attack refused';log(s.id,job.mission,'support_blocked',job.status);continue;}
   }
   if(near.some(v=>!job.knownTargets.includes(v.id))){job.status='Unrelated hostiles in area; no broad order';continue;}
   if(clearing){job.sent=true;job.status='Clearance in progress';data.support.status=job.status;save();return false;}
   if(job.sent&&Date.now()-(job.lastOrder||0)<120000){job.status='Awaiting result of last clearance order';return false;}
   if(Date.now()-(job.lastOrder||0)<120000)return false;
   if(s.sector!==w.sector){
    if(job.routeAt&&Date.now()-job.routeAt<120000)return false;
    job.routeAt=Date.now();
    const map=await native(read,'map',{from:s.sector,jumps:5}),route=verifiedRoute(map,s.sector,w.sector,st);job.route=route;
    if(!route||route.length<2){job.status='No verified non-hostile route; dispatch blocked';data.support.status=job.status;save();return false;}
    const next=route[1],rs=await native(read,'state',{sector:next}),np=rs.state?.places?.find(v=>v.sector?.id===next);
    if(next!==w.sector&&!safe(np,st)){job.status='Next sector not visibly safe; dispatch blocked';data.support.status=job.status;save();return false;}
    if(next!==w.sector){
     if(job.routeNext===next&&String(s.doing).startsWith('\u041a\u0443\u0440\u0441:'))return false;
     job.intent='safe_route_step';save();try{const a=await perform('order',{order:'fly_to',ship:s.id,sector:next});job.intent=null;job.routeNext=next;job.lastOrder=Date.now();job.status=a?.ok?'Verified one-hop route step dispatched':'Route step refused';log(s.id,job.mission,a?.ok?'support_route_step':'support_route_refused',a?.note||a?.error||'');}catch(e){log(s.id,job.mission,'support_route_uncertain',e.message);}return true;
    }
   }
   job.intent='clear_area';save();let a;
   try{a=await perform('order',{order:'clear_area',ship:s.id,sector:w.sector,x:w.x,y:w.y,z:w.z,confirmed:true,extended:true});}
   catch(e){log(s.id,job.mission,'support_uncertain',e.message);return true;}
   job.intent=null;if(a?.ok){job.sent=true;job.lastOrder=Date.now();job.status='Clearance dispatched';}else{job.status=String(a?.error||'Refused');job.lastOrder=Date.now();}
   data.support.status=job.status;log(s.id,job.mission,a?.ok?'support_clearance':'support_clearance_refused',a?.note||a?.error||'');return true;
  }
  save();return false;
 }
 function nowForSupport(id){return Date.now();}
 function refreshAliases(st,ships){
  const file=path.join(base,'ship-aliases.json');if(!fs.existsSync(file))return;
  const a=JSON.parse(fs.readFileSync(file,'utf8')),known=new Set(a.map(x=>x.id));
  const labels={MagpieT:'\u0414\u0440\u043e\u043d \u043c\u0430\u043b\u044b\u0439 \u0442\u043e\u0440\u0433\u043e\u0432\u0435\u0446',MagpieR:'\u0414\u0440\u043e\u043d \u043c\u0430\u043b\u044b\u0439 \u0440\u0435\u043c\u043e\u043d\u0442\u043d\u0438\u043a',HelionSunskipper:'\u041c\u0430\u043b\u044b\u0439 \u0442\u043e\u0440\u0433\u043e\u0432\u0435\u0446',HelionStarcourier:'\u0421\u0440\u0435\u0434\u043d\u0438\u0439 \u0442\u043e\u0440\u0433\u043e\u0432\u0435\u0446',HelionLightbound:'\u0411\u043e\u043b\u044c\u0448\u043e\u0439 \u0442\u043e\u0440\u0433\u043e\u0432\u0435\u0446',PackratD:'\u0421\u0440\u0435\u0434\u043d\u0438\u0439 \u0434\u043e\u0431\u044b\u0442\u0447\u0438\u043a',PackratDMk1:'\u0421\u0440\u0435\u0434\u043d\u0438\u0439 \u0434\u043e\u0431\u044b\u0442\u0447\u0438\u043a',VardaRedwarden:'\u0410\u0440\u0442\u0438\u043b\u043b\u0435\u0440\u0438\u0439\u0441\u043a\u0438\u0439 \u0444\u0440\u0435\u0433\u0430\u0442',VardaIronjudgment:'\u0410\u0440\u0442\u0438\u043b\u043b\u0435\u0440\u0438\u0439\u0441\u043a\u0438\u0439 \u044d\u0441\u043c\u0438\u043d\u0435\u0446',VardaBloodwrit:'\u042d\u0441\u043a\u043e\u0440\u0442\u043d\u044b\u0439 \u043a\u043e\u0440\u0432\u0435\u0442',MeridianTidewarden:'\u0423\u0434\u0430\u0440\u043d\u044b\u0439 \u044d\u0441\u043c\u0438\u043d\u0435\u0446'};
  let changed=false;
  for(const s of ships.filter(s=>own(s,st)).sort((a,b)=>a.id-b.id)){const p=labels[s.class];if(!p||known.has(s.id))continue;const used=a.filter(v=>v.alias?.startsWith(p+' ')).map(v=>Number(v.alias.slice(p.length+1))||0),preferred=Number(String(s.name).match(/(?:^|\s)(\d{3})$/)?.[1]),n=preferred&&!used.includes(preferred)?preferred:Math.max(0,...used)+1;a.push({id:s.id,original:s.name,class:s.class,alias:p+' '+String(n).padStart(3,'0')});known.add(s.id);changed=true;}
  if(changed)atomic(file,a);
 }
 async function tick(read,perform,approved=null){
  budget=4;if(!require('./bridge-profile').read(healthBase).missions||!data.enabled||fs.existsSync(path.join(healthBase,'mission-auto-paused.flag'))){status();return;}
  const a=await native(read,'state'),b=await native(read,'missions');if(!a.ok||!b.ok||!a.state?.you_lead?.whole_company||!Array.isArray(b.missions?.active))throw Error('Game state/mission authority unavailable');
  const st=a.state,m=b.missions,active=m.active,ships=st.led_ships||[],now=Date.now(),modes=policy.snapshot(),mode=id=>approved&&!approved(id)?"only":policy.mode(id,modes);
  refreshRoles();
  refreshAliases(st,ships);
  trackReputation(st,active,m.offers,now);
  save();
  data.construction=(st.places||[]).flatMap(p=>(p.stations||[]).filter(v=>v.stance==='own'&&String(v.kind).includes('\u0421\u0442\u0440\u043e\u0439\u043f\u043b\u043e\u0449\u0430\u0434\u043a\u0430')).map(v=>({id:v.id,name:v.name,sector:p.sector?.id,missing:v.missing_materials??null,verified:!!v.missing_materials})));
  // Construction purchase must be based on an explicit live deficit; this API omits it for ordinary site records.
  // Only log actual observed cargo/order states: no invented profit attribution.
  for(const s of ships.filter(s=>own(s,st))){const old=data.observed[s.id],game=Number(st.time),travelling=String(s.doing).startsWith('\u041a\u0443\u0440\u0441:');const signature=JSON.stringify([s.sector,s.doing,s.order,s.cargo,s.under_way]),queueKey=JSON.stringify(s.waiting_orders??[]);const changed=!old||old.signature!==signature||(old.queueKey??"[]")!==queueKey;let anchor=old?.travelOrder===s.order&&old?.travelling?old.travelAnchor:game;if(old&&old.sector!==s.sector&&travelling&&old.travelling&&old.travelOrder===s.order){recordSample(data,'jumpSamples',s.class,game-Number(anchor));anchor=game;}data.observed[s.id]={id:s.id,sector:s.sector,order:s.order,doing:s.doing,cargo:s.cargo,signature,queueKey,changedAt:changed?now:old.changedAt,station:s.docked_at,hull:s.hull,armor:s.armor,travelling,travelOrder:s.order,travelAnchor:anchor,game,reason:idleReason(s,st,active)};}
  for(const id of Object.keys(data.observed))if(!ships.some(s=>String(s.id)===id))delete data.observed[id];
  // Preserve the previously designated mission-only ship; don't convert it to auto_trade.
  for(const x of active)if(!approved&&x.ship===DEDICATED&&[SUPPLY,SEALED].includes(x.kind)&&!data.managed[x.id]&&own(ships.find(s=>s.id===x.ship),st))data.managed[x.id]={id:x.id,ship:x.ship,dedicated:mode(x.ship)==='mission-only',sealed:x.kind===SEALED,expected:ships.find(s=>s.id===x.ship).order,started:now};
  if(!approved&&await supportTick(read,perform,st,active,ships)){status();return;}
  for(const rec of Object.values(data.managed)){
   if(approved&&(!approved(rec.ship)||!require('./ship-authority').personal(st,rec.ship)))continue;
   const s=ships.find(s=>s.id===rec.ship),x=active.find(x=>x.id===rec.id&&x.ship===rec.ship);
   if(!own(s,st)){rec.blocked='Ship absent or authority lost';continue;}
   if(rec.ship===DEDICATED)rec.dedicated=mode(rec.ship)==='mission-only';
   if(!x){
    if(active.some(z=>z.ship===rec.ship)){rec.blocked='Other mission assigned';continue;}
    rec.missing=(rec.missing||0)+1;if(rec.missing<2||s.under_way||s.waiting_orders?.length)continue;
    if(rec.sealed&&!cargoEmpty(s)){
     rec.blocked=rec.preMissionCargo&&priorityCargo(s)?'Mission no longer active; ordinary cargo remains, verify completion and arrange profitable sale before resuming trade':'Sealed mission ended with cargo aboard; do not sell or open';continue;
    }
    if(rec.dedicated){log(rec.ship,rec.id,'mission no longer active','Dedicated ship retained; check game log for outcome');delete data.managed[rec.id];save();continue;}
    if(rec.intent||!matching(s,rec)){rec.blocked='Manual override or uncertain action; no automatic return';continue;}
    if(s.order===TRADE){log(rec.ship,rec.id,'already trading','Mission no longer active; result not inferred');delete data.managed[rec.id];save();continue;}
    const r=await act(rec,'resume_trade',perform,'auto_trade',{ship:s.id});if(r){delete data.managed[rec.id];save();}status();return;
   }
   rec.missing=0;
   if(rec.intent){rec.blocked='Uncertain prior order; inspect before retry';continue;}
   if(Number.isFinite(rec.deliveryStartGame)&&!objective(x)&&cargoEmpty(s)){recordSample(data,'deliverySamples',s.class,Number(st.time)-rec.deliveryStartGame);delete rec.deliveryStartGame;save();}
   if(x.kind===SEALED){
    rec.sealed=true;
    if(!safeSealedStage(x)){rec.blocked='Sealed cargo: unsupported or unsafe stage; no merchant dispatch';continue;}
    const w=x.where,briefing=integer(x.waits_for_its_briefing_at)&&w.station===x.waits_for_its_briefing_at;
    if(!integer(w.sector)||(!briefing&&(!Number.isFinite(x.seconds_left)||x.seconds_left<=0))){rec.blocked='Sealed cargo: timer or destination not verified';continue;}
    const stage=JSON.stringify([x.objective,w]);if(rec.stage!==stage){rec.stage=stage;rec.sent=false;rec.routeNext=null;rec.dockAdvanceAttempt=false;rec.actionAt=0;rec.blocked=null;save();}
    if(s.under_way||s.waiting_orders?.length)continue;
    if(s.sector!==w.sector){
     if(rec.routeNext===s.sector)rec.routeNext=null;
     if(rec.routeNext!==null&&rec.routeNext!==undefined&&String(s.doing).startsWith('\u041a\u0443\u0440\u0441:'))continue;
     if(rec.routeAt&&now-rec.routeAt<120000)continue;
     rec.routeAt=now;
     const map=await native(read,'map',{from:s.sector,jumps:5}),route=verifiedRoute(map,s.sector,w.sector,st);
     if(!route||route.length<2){rec.blocked='Sealed cargo: no verified friendly route';continue;}
     const next=route[1],r=await native(read,'state',{sector:next}),p=r.state?.places?.find(v=>v.sector?.id===next);
     if(!safe(p,st)){rec.blocked='Sealed cargo: next sector unverified or hostile';continue;}
     const a=await act(rec,'sealed_route_step',perform,'fly_to',{ship:s.id,sector:next});
     if(a){rec.routeNext=next;rec.expected=a.ship?.order||rec.expected;}save();status();return;
    }
    const r=await native(read,'state',{sector:s.sector}),p=r.state?.places?.find(v=>v.sector?.id===s.sector);
    if(!safe(p,st)||!p.stations?.some(t=>t.id===w.station&&t.stance!=='hostile')){rec.blocked='Sealed cargo: station or local safety unverified';continue;}
    if(rec.sent&&!(s.docked_at===w.station&&!rec.dockAdvanceAttempt&&now-(rec.actionAt??0)>=60000))continue;
    if(s.docked_at===w.station){
     rec.dockAdvanceAttempt=true;save();
     const a=await act(rec,'sealed_stage',perform,'fly_mission',{ship:s.id,id:x.id});
     if(a){rec.sent=true;rec.actionAt=now;rec.expected=a.ship?.order||s.order;}save();status();return;
    }
    const a=await act(rec,'sealed_dock',perform,'dock',{ship:s.id,station:w.station});
    if(a){rec.sent=true;rec.actionAt=now;rec.expected=a.ship?.order||rec.expected;}save();status();return;
   }
   if(!safeStage(x)){rec.blocked='Combat, player-only, or unsupported stage; do not send merchant';continue;}
   const briefing=integer(x.waits_for_its_briefing_at)&&x.where?.station===x.waits_for_its_briefing_at;
   if(x.kind!==SUPPLY||x.where?.sector!==s.sector||(!briefing&&(!Number.isFinite(x.seconds_left)||x.seconds_left<=0))){rec.blocked='Unverified or cross-sector stage; no blind routing';continue;}
   const rr=await native(read,'state',{sector:s.sector}),p=rr.state?.places?.find(p=>p.sector?.id===s.sector);
   if(!safe(p,st)){rec.blocked='Sector not visible or hostile present';continue;}
   const stage=JSON.stringify([x.objective,x.where]);if(rec.stage!==stage){rec.stage=stage;rec.sent=false;rec.buyAttempt=false;rec.queued=false;rec.blocked=null;save();}
   const goal=objective(x);
   if(goal&&integer(x.where?.station)){
    const ware=await wareId(read,goal.wareName);if(!ware){rec.blocked='Unknown commodity';continue;}
    const amount=Math.max(0,goal.remaining-(Number(s.cargo?.[ware])||0));
    if(s.waiting_orders?.length){rec.queued=true;continue;}
    if(s.under_way){if(!rec.queued&&String(s.under_way).includes(goal.wareName)){const r=await act(rec,'queue_delivery',perform,'dock',{ship:s.id,station:x.where.station,after:true});if(r){rec.queued=true;rec.deliveryOrder='\u041f\u0440\u0438\u0441\u0442\u044b\u043a\u043e\u0432\u0430\u0442\u044c\u0441\u044f \u0438 \u0436\u0434\u0430\u0442\u044c \u00b7 '+x.where.name;}save();status();return;}continue;}
    if(amount>0&&!rec.buyAttempt&&!s.under_way){
     if(!cargoEmpty(s)&&!Object.keys(s.cargo||{}).every(w=>w===ware)){rec.blocked='Unexpected other cargo';continue;}
     const q=await source(read,st,p,s,ware,amount,x.where.station);if(!q){rec.blocked='No verified local quote yet';continue;}
     rec.buyAttempt=true;save();const r=await act(rec,'buy_supplies',perform,'buy',{ship:s.id,station:q.station,ware,amount,maxCost:q.cap,extended:true});
     if(r){rec.deliveryStartGame=Number(st.time);rec.expected=r.ship?.order||rec.expected;save();const v=await act(rec,'queue_delivery',perform,'dock',{ship:s.id,station:x.where.station,after:true});if(v){rec.queued=true;rec.deliveryOrder='\u041f\u0440\u0438\u0441\u0442\u044b\u043a\u043e\u0432\u0430\u0442\u044c\u0441\u044f \u0438 \u0436\u0434\u0430\u0442\u044c \u00b7 '+x.where.name; }save();}else if(!rec.intent){rec.buyAttempt=false;save();}status();return;
    }
    if(amount>0)continue;
    if(s.order===rec.deliveryOrder||s.docked_at===x.where.station)continue;
    if(!rec.sent&&!s.waiting_orders?.length){const r=await act(rec,'deliver',perform,'fly_mission',{ship:s.id,id:x.id});if(r){rec.sent=true;rec.expected=r.ship?.order|| (x.where?.kind==='station'?'\u041f\u0440\u0438\u0441\u0442\u044b\u043a\u043e\u0432\u0430\u0442\u044c\u0441\u044f \u0438 \u0436\u0434\u0430\u0442\u044c \u00b7 '+x.where.name:'\u041b\u0435\u0442\u0435\u0442\u044c \u0441\u044e\u0434\u0430 \u00b7 '+x.where.sector_name);}save();status();return;}
   }else if(!rec.sent&&['point','station'].includes(x.where?.kind)&&!s.under_way&&!s.waiting_orders?.length){
    if(briefing&&s.docked_at===x.where.station)continue;
    if(briefing&&String(s.order).includes(p.stations?.find(t=>t.id===x.where.station)?.name||'__no_match__')){rec.sent=true;rec.expected=s.order;save();continue;}
    const r=await act(rec,'advance_stage',perform,'fly_mission',{ship:s.id,id:x.id});if(r){rec.sent=true;rec.expected=r.ship?.order||rec.expected;}save();status();return;
   }
  }
  // The board's take_with_ship is the discoverer. The native take_mission order still validates the actual ship.
  const authorizedReady=s=>!!s&&approved?.(s.id)&&!!require('./ship-authority').personal(st,s.id)&&mode(s.id)==='hybrid'&&s.hull===100&&s.armor>=90&&(s.shield===undefined||s.shield>=90)&&(cargoEmpty(s)||priorityCargo(s))&&!s.under_way&&!s.waiting_orders?.length&&!active.some(v=>v.ship===s.id)&&!Object.values(data.managed).some(v=>v.ship===s.id);
  let search=data.hybridBoardSearch;
  const arrived=s=>!!search&&search.ship===s?.id&&!search.intent&&s.sector===search.sector&&s.docked_at===search.station&&authorizedReady(s)&&(s.order===search.expected||s.order===TRADE||s.order==='Нет приказов');
  const ready=s=>search?.ship===s?.id?arrived(s):missionReady(s,st,mode(s?.id));
  if(search&&(active.some(m=>m.ship===search.ship)||searchSuperseded(search,ships.find(v=>v.id===search.ship),active))){
   log(search.ship,search.id,'release_board_search','Mission assigned or native trade resumed; no new order');
   delete data.hybridBoardSearch;search=null;save();
  }
  const visibleOffers=(m.offers||[]).filter(o=>allowedDifficulty(o)&&missionInfo(o)&&!data.managed[o.id]&&!data.seen[o.id]&&Number(o.offer_ends_in)>120);
  if(m.slots_free>0){
   const expanded=[];
   for(const o of visibleOffers){
    const board=m.boards?.find(v=>v.station===o.board);
    if(!board)continue;
    const native=ships.find(v=>v.id===o.take_with_ship);
    if(ready(native)&&(!approved||authorizedReady(native))&&!active.some(v=>v.ship===native.id))expanded.push(o);
    // Only sealed jobs have a verifiable volume and require no purchases; don't invent a feasibility flag for another ship.
    const info=sealedInfo(o);
    if(approved&&info)for(const ship of ships.filter(v=>v.id!==o.take_with_ship&&authorizedReady(v)&&ready(v)&&v.sector===board.sector&&v.cargo_free_m3>=info.volume))expanded.push({...o,selected_ship:ship.id});
   }
   const offers=rankOffers(expanded,ships,st,data);
   if(offers.length){
    const o=offers[candidateCursor++%offers.length],info=missionInfo(o),s=ships.find(s=>s.id===(o.selected_ship??o.take_with_ship)),board=m.boards?.find(v=>v.station===o.board);
    if(ready(s)&&board?.sector===s.sector&&!active.some(v=>v.ship===s.id)){
     const rr=await native(read,'state',{sector:s.sector}),p=rr.state?.places?.find(p=>p.sector?.id===s.sector);
     if(!rr.ok||!giverSafe(p,st,board,o)){status();return;}
     if(info.sealed){
      const plan=await sealedPlan(read,st,p,s,info),eta=plan?estimateLocal(data,s)+(plan.route.length-1)*jumpEstimate(data,s.class).seconds:null;
      if(plan&&Number(o.time_limit)>=eta){
       const rec={id:o.id,ship:s.id,sealed:true,dedicated:mode(s.id)==='mission-only',expected:s.order,started:now,plannedRoute:plan.route,...(!cargoEmpty(s)&&priorityCargo(s)?{preMissionCargo:{...s.cargo}}:{})};data.managed[o.id]=rec;data.seen[o.id]=now;save();
       const a=await act(rec,'accept_sealed',perform,'take_mission',{ship:s.id,id:o.id});
       if(a){if(search?.ship===s.id){delete data.hybridBoardSearch;search=null;}rec.expected=a.ship?.order||s.order;const x=a.mission,w=x?.where;if(x&&safeSealedStage(x)&&w?.sector===s.sector&&p.stations?.some(t=>t.id===w.station&&t.stance!=='hostile')){
        rec.stage=JSON.stringify([x.objective,w]);const v=await act(rec,'sealed_dock',perform,'dock',{ship:s.id,station:w.station,after:true});if(v){rec.sent=true;rec.actionAt=now;rec.expected=v.ship?.order||rec.expected;}
       }}else if(!rec.intent)delete data.managed[o.id];save();status();return;
      }
     }else{
     const dest=p?.stations?.find(t=>norm(t.name)===norm(info.dest)&&t.stance!=='hostile');
     if(safe(p,st)&&dest){
      const ware=await wareId(read,info.wareName);const q=ware&&await source(read,st,p,s,ware,info.amount,dest.id);
      if(q&&!approved){const rec={id:o.id,ship:s.id,dedicated:mode(s.id)==='mission-only',expected:s.order,started:now};data.managed[o.id]=rec;data.seen[o.id]=now;save();const r=await act(rec,'accept_supply',perform,'take_mission',{ship:s.id,id:o.id});if(r){rec.expected=r.ship?.order||rec.expected;
       const m1=r.mission,w=m1?.where;
       if(m1&&safeStage(m1)&&w?.kind==='station'&&w.sector===s.sector&&integer(w.station)&&w.station===m1.waits_for_its_briefing_at){
        rec.stage=JSON.stringify([m1.objective,w]);save();
        const q1=await act(rec,'queue_briefing',perform,'dock',{ship:s.id,station:w.station,after:true});
        if(q1){rec.sent=true;rec.expected=q1.ship?.order||rec.expected;rec.deliveryOrder='\u041f\u0440\u0438\u0441\u0442\u044b\u043a\u043e\u0432\u0430\u0442\u044c\u0441\u044f \u0438 \u0436\u0434\u0430\u0442\u044c \u00b7 '+(p.stations?.find(t=>t.id===w.station)?.name||w.name);}
       }
      }else if(!rec.intent){delete data.managed[o.id];}save();status();return;}
     }
     }
    }
   }
  }
  // Scout boards come from the whole fleet. Dispatch only an empty, granted hybrid on the shortest verified route (max five jumps).
  const stationary=s=>authorizedReady(s)&&!String(s.doing).startsWith('\u041a\u0443\u0440\u0441:');
  const matchesSearch=(s,r)=>s.order===r.expected||s.order==='\u041d\u0435\u0442 \u043f\u0440\u0438\u043a\u0430\u0437\u043e\u0432';
  async function checkBoardRoute(route,board,o){
   let last;
   for(const id of route){
    const r=await native(read,'state',{sector:id}),p=r.state?.places?.find(v=>v.sector?.id===id);
    if(!r.ok||!safe(p,st)||(id===board.sector&&!giverSafe(p,st,board,o)))return null;
    last=r.state;
   }
   return last;
  }
  async function safeSearchReturn(s){
   const rr=await native(read,'state',{sector:s.sector}),p=rr.state?.places?.find(v=>v.sector?.id===s.sector),fresh=rr.state?.led_ships?.find(v=>v.id===s.id);
   return rr.ok&&safe(p,st)&&!p.stations?.some(t=>t.stance==='hostile'&&!t.destroyed)&&stationary(fresh)&&fresh.sector===s.sector&&fresh.order===s.order&&fresh.docked_at===s.docked_at&&JSON.stringify(fresh.cargo)===JSON.stringify(s.cargo);
  }
  async function scoutStep(rec,s,route){
   const local=s.sector===rec.sector,next=local?s.sector:route[1];
    if(!integer(next))return;
    // Reach the adjacent sector before local docking: remote docking can silently lose its order.
    const prior=rec.leg&&rec.leg.kind==='fly_to'&&rec.leg.to===s.sector&&rec.leg.accepted===s.order&&!s.under_way&&!s.waiting_orders?.length?rec.leg.accepted:null;
    const ack=await act(rec,'scout_board',perform,local?'dock':'fly_to',local?{ship:s.id,station:rec.station}:{ship:s.id,sector:next});
    if(ack){rec.expected=ack.ship?.order||s.order;rec.next=next;rec.route=route;rec.leg={from:s.sector,to:next,kind:local?'dock':'fly_to',accepted:rec.expected,at:Date.now(),prior:(prior&&/\u0432 \u043e\u0447\u0435\u0440\u0435\u0434\u0438 \u043f\u0440\u0438\u043a\u0430\u0437\u043e\u0432|queued|in queue/i.test(ack.note||'')?prior:null)};}
   else if(!rec.intent&&!integer(rec.next))delete data.hybridBoardSearch;
   save();status();
  }
  if(approved&&search){
   const s=ships.find(v=>v.id===search.ship);
   if(search.intent||!s){status();return;}
   if(arrived(s)){
    if(!await safeSearchReturn(s)){status();return;}
    data.seen[search.id]=now;save();const r=await act(search,'return_trade_no_eligible_offer',perform,'auto_trade',{ship:s.id});
    if(r){delete data.hybridBoardSearch;save();}status();return;
   }
   if(!stationary(s)){status();return;}
   const offer=visibleOffers.find(o=>o.id===search.id&&o.board===search.station),board=m.boards?.find(v=>v.station===search.station);
   if(searchLegStalled(search,s,data.observed[s.id],now)){
    const rr=await native(read,'state',{sector:s.sector}),p=rr.state?.places?.find(v=>v.sector?.id===s.sector),fresh=rr.state?.led_ships?.find(v=>v.id===s.id);
    if(rr.ok&&safe(p,st)&&!p.stations?.some(t=>t.stance==='hostile'&&!t.destroyed)&&stationary(fresh)&&searchLegStalled(search,fresh,data.observed[s.id],now)){
     data.seen[search.id]=now;save();const r=await act(search,'return_trade_stalled_search_leg',perform,'auto_trade',{ship:s.id});if(r){delete data.hybridBoardSearch;save();}
    }status();return;
   }
   if(!matchesSearch(s,search)||s.sector!==search.next){status();return;}
   if(s.sector===search.sector&&search.leg?.kind==='fly_to'&&offer&&board&&sealedInfo(offer)&&s.cargo_free_m3>=sealedInfo(offer).volume&&Number(offer.offer_ends_in)>420&&await checkBoardRoute([s.sector],board,offer)){
    await scoutStep(search,s,[s.sector]);return;
   }
   const remaining=search.route?.slice(search.route.indexOf(s.sector))??[];
   const map=await native(read,'map',{from:s.sector,jumps:Math.max(1,remaining.length-1)}),route=board&&verifiedRoute(map,s.sector,board.sector,st);
   const info=sealedInfo(offer),eta=route?(route.length-1)*jumpEstimate(data,s.class).seconds+420:Infinity;
   if(offer&&board&&info&&s.cargo_free_m3>=info.volume&&route&&route.length>1&&route.length<=remaining.length&&Number(offer.offer_ends_in)>eta&&await checkBoardRoute(route,board,offer)){
    await scoutStep(search,s,route);return;
   }
   // No mission has been accepted yet. Resume normal trade rather than chase a vanished/unverified offer.
   if(!await safeSearchReturn(s)){status();return;}
   data.seen[search.id]=now;save();const r=await act(search,'return_trade_no_eligible_offer',perform,'auto_trade',{ship:s.id});
   if(r){delete data.hybridBoardSearch;save();}status();return;
  }
  if(approved&&m.slots_free>0&&!search){
   const candidates=[];
   for(const ship of ships.filter(s=>authorizedReady(s)&&missionReady(s,st,'hybrid'))){
    const map=await native(read,'map',{from:ship.sector,jumps:5});
    if(!map.ok)continue;
    for(const o of visibleOffers){
     const info=sealedInfo(o),board=m.boards?.find(v=>v.station===o.board);
     if(!info||!board||board.sector===ship.sector||ship.cargo_free_m3<info.volume)continue;
     const route=verifiedRoute(map,ship.sector,board.sector,st);
     if(!route||route.length<2||route.length>6||Number(o.offer_ends_in)<(route.length-1)*jumpEstimate(data,ship.class).seconds+420)continue;
     candidates.push({ship,o,board,route});
    }
   }
   candidates.sort((a,b)=>a.route.length-b.route.length||Number(a.o.offer_ends_in)-Number(b.o.offer_ends_in)||a.ship.id-b.ship.id);
   for(const next of candidates){
    const fresh=await checkBoardRoute(next.route,next.board,next.o),ship=next.ship,current=fresh?.led_ships?.find(v=>v.id===ship.id);
    if(!authorizedReady(current)||!missionReady(current,st,'hybrid')||current.sector!==ship.sector)continue;
    const rec={ship:ship.id,id:next.o.id,station:next.board.station,sector:next.board.sector,expected:current.order,started:now,route:next.route};data.hybridBoardSearch=rec;save();
    await scoutStep(rec,current,next.route);return;
   }
  }
  // The designated supply ship explores one verified visible friendly outpost at a time.
  const scout=ships.find(v=>v.id===DEDICATED);
  if(mode(DEDICATED)==='mission-only'&&dedicatedReady(scout,st)&&!active.some(x=>x.ship===DEDICATED)&&!Object.values(data.managed).some(x=>x.ship===DEDICATED)){
   const last=data.dedicatedSearch??{},ob=data.observed[DEDICATED],here=m.boards?.find(x=>x.station===scout.docked_at&&x.sector===scout.sector);
   if(here&&now-ob.changedAt>=180000&&now-(last.at??0)>=600000&&!last.uncertain){
    data.dedicatedSearch={...last,at:now,sector:scout.sector,status:'checking nearby visible boards'};save();
    const current=await native(read,'state',{sector:scout.sector}),p=current.state?.places?.find(x=>x.sector?.id===scout.sector);
    if(safe(p,st)){
     const r=await native(read,'map',{from:scout.sector,jumps:1}),sectors=r.map?.sectors??[],root=sectors.find(x=>x.id===scout.sector);
     const candidates=sectors.filter(x=>root?.gates_to?.includes(x.id)&&x.owner&&st.faction?.relations?.some(f=>f.name===x.owner&&!f.hostile)&&x.id!==last.previous).sort((a,b)=>a.id-b.id);
     for(const dest of candidates.slice(0,2)){
      const v=await native(read,'state',{sector:dest.id}),q=v.state?.places?.find(x=>x.sector?.id===dest.id);
      const station=q?.stations?.find(x=>x.kind==='\u0410\u0432\u0430\u043d\u043f\u043e\u0441\u0442'&&x.stance!=='hostile');
      if(!safe(q,st)||!station)continue;
      data.dedicatedSearch={at:now,sector:scout.sector,previous:scout.sector,destination:dest.id,station:station.id,status:'dispatch pending',uncertain:true};save();
      try{const ack=await perform('order',{order:'dock',ship:DEDICATED,station:station.id});data.dedicatedSearch.status=ack?.ok?'search dispatched':'refused';data.dedicatedSearch.uncertain=!ack?.ok&&/timeout|uncertain|disconnected/i.test(String(ack?.error??''));log(DEDICATED,null,ack?.ok?'search_next_board':'search_refused',ack?.note??ack?.error??'');}catch(e){data.dedicatedSearch.status='uncertain; check live order';log(DEDICATED,null,'search_uncertain',e.message)}save();status();return;
     }
     data.dedicatedSearch.status='no verified safe nearby board';
    }else data.dedicatedSearch.status='current sector not verified safe';
    save();
   }
  }
  // Restart only a confirmed idle auto-trader, at most once per 30 minutes, never active cargo.
  if(!approved)for(const s of ships.filter(s=>own(s,st)&&mode(s.id)!=='mission-only'&&s.order===TRADE&&cargoEmpty(s)&&!s.under_way&&!s.waiting_orders?.length&&!active.some(x=>x.ship===s.id)&&!Object.values(data.managed).some(x=>x.ship===s.id))){
   const ob=data.observed[s.id];if(now-ob.changedAt<1200000||now-(data.idle[s.id]||0)<1800000||!String(s.doing).includes('\u0418\u0449\u0435\u0442 \u0440\u0430\u0431\u043e\u0442\u0443'))continue;
   const rr=await native(read,'state',{sector:s.sector}),p=rr.state?.places?.find(p=>p.sector?.id===s.sector);if(!safe(p,st)){data.observed[s.id].reason='danger_or_visibility_unverified';continue;}
   data.idle[s.id]=now;save();const r=await perform('order',{order:'auto_trade',ship:s.id});log(s.id,null,r?.ok?'idle_recovery':'idle_recovery_refused',r?.note||r?.error||'');status();return;
  }
  // Native state provides no per-ship income ledger; preserve observations, never label balance deltas as profit.
  for(const id of Object.keys(data.seen))if(now-data.seen[id]>86400000)delete data.seen[id];
  save();status();
 }
 return{tick,status,interval:()=>data.hybridBoardSearch||Object.keys(data.managed).length||Object.keys(data.repActive??{}).length||Object.values(data.supportJobs??{}).some(j=>!j.finished&&j.blockedPlayerSector===undefined&&!String(j.status).includes('ship absent'))?30000:75000};
}
function selftest(){
 const st={player_ship:{id:1},player:{credits:10000000,you_may_spend:9000000},faction:{name:'Own',relations:[{name:'MER',hostile:false}]}};
 const routes={map:{sectors:[{id:1,owner:'Own',gates_to:[2,3]},{id:2,owner:'Rift',stance:'hostile',gates_to:[4]},{id:3,owner:'MER',gates_to:[4]},{id:4,owner:'MER',gates_to:[]}]}};
 assert.deepEqual(verifiedRoute(routes,1,4,st),[1,3,4]);assert.equal(verifiedRoute(routes,1,2,st),null);

 const s={id:2,owner:'',stance:'own',order:TRADE,hull:100,cargo:{},docked_at:3,cargo_free_m3:620};
 assert(idleTrade(s,st));assert(!idleTrade({...s,cargo:{ore:1}},st));assert(!idleTrade({...s,under_way:'pickup'},st));assert(!missionReady({...s,id:8800},st,'only'));assert(!idleTrade({...s,id:1},st));assert(!idleTrade({...s,owner:'Other'},st));assert(!idleTrade({...s,waiting_orders:['dock']},st));
 assert(safe({sector:{owner:'MER'},ships:[]},st));assert(!safe({sector:{owner:'MER'},ships:[{stance:'hostile'}]},st));assert(!safe({sector:{owner:'MER'},ships:'out of sight'},st));
 const personal={you_lead:{whole_company:true}};const place={sector:{id:1,owner:'MER'},ships:[],stations:[{id:5,owner:'MER',stance:'neutral'}]};
 assert(safe(place,personal));assert(!safe({...place,stations:[]},personal));assert(!safe({...place,ships:undefined},personal));assert(!safe({...place,ships:[{stance:'hostile'}]},personal));assert(!safe({...place,stations:[{id:5,owner:'MER',stance:'hostile'}]},personal));assert(!safe(place,{}));assert(giverSafe(place,personal,{station:5},{giver:'MER'}));assert(!giverSafe(place,personal,{station:5},{giver:'OTHER'}));
 const personalMap={map:{sectors:[{id:1,owner:'MER',stance:'neutral',gates_to:[2,3]},{id:2,owner:'Enemy',stance:'hostile',gates_to:[4]},{id:3,owner:'MER',stance:'neutral',gates_to:[4]},{id:4,owner:'MER',stance:'ally',gates_to:[]}]}};assert.deepEqual(verifiedRoute(personalMap,1,4,personal),[1,3,4]);assert.equal(verifiedRoute(personalMap,1,2,personal),null);personalMap.map.sectors[2].stance=undefined;assert.equal(verifiedRoute(personalMap,1,4,personal),null);
 const a={ok:true,market:{station:216,goods:[{ware:'colony_supplies',buy_at:11.67,stock:1000,can_buy:900}]}};
 assert.equal(canBuy(a,'colony_supplies',448,st).cap,5229);assert(!canBuy(a,'colony_supplies',1000,st));assert(!canBuy(a,'colony_supplies',448,{...st,player:{credits:5000000,you_may_spend:5000000}}));assert(!canBuy({...a,market:{...a.market,dangerous_sectors_on_the_way:[5]}},'colony_supplies',448,st));
 const o={kind:SUPPLY,can_take_now:true,ship_can_fly_it:true,title:'Sylotov'+NEED+'Supplies',briefing:'\u0414\u043e\u0441\u0442\u0430\u0432\u044c\u0442\u0435 1\u00a0133 \u0435\u0434.'};assert.equal(offerInfo(o).amount,1133);assert(!offerInfo({...o,kind:'Combat'}));assert(!offerInfo({...o,ship_can_fly_it:false}));assert.equal(objective({objective:'\u0414\u043e\u0441\u0442\u0430\u0432\u0438\u0442\u044c 0/448 (Supplies)'}).remaining,448);
 assert(!safeStage({objective:'\u0423\u043d\u0438\u0447\u0442\u043e\u0436\u0438\u0442\u044c \u043d\u0430\u043b\u0451\u0442\u0447\u0438\u043a\u043e\u0432'}));assert(safeStage({objective:'\u041f\u0440\u043e\u0441\u043a\u0430\u043d\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u043a\u043e\u043d\u0442\u0435\u0439\u043d\u0435\u0440'}));assert(safeStage({objective:'\u0414\u043e\u0441\u0442\u0430\u0432\u0438\u0442\u044c 0/448 (Supplies)'}));assert(!safeStage({objective:'Unclear command'}));const mm={kind:SUPPLY,objective:'\u0423\u043d\u0438\u0447\u0442\u043e\u0436\u0438\u0442\u044c 0/2 (0/2)',seconds_left:600,where:{kind:'point',sector:93,x:1,y:2,z:0}};assert(isCombatMission(mm));assert.deepEqual(missionTargets(mm,{sector:{id:93},ships:[{id:3,stance:'hostile',x:1,y:2,z:0},{id:4,stance:'hostile',x:1,y:3,z:0},{id:5,stance:'neutral',x:1,y:2,z:0},{id:6,stance:'hostile',x:100,y:100,z:0}]}).map(x=>x.id),[3,4]);assert.equal(missionTargets(mm,{sector:{id:93},ships:[{id:3,stance:'hostile',x:1,y:2,z:0}]}).length,0);assert(safeStage({objective:'\u041f\u0440\u0438\u0441\u0442\u044b\u043a\u0443\u0439\u0442\u0435\u0441\u044c \u043a \u0441\u0442\u0430\u043d\u0446\u0438\u0438'}));assert.equal(estimateLocal({},s),240);assert.equal(estimateLocal({deliverySamples:{MagpieT:[100,200,300]}},{class:'MagpieT'}),260);assert.equal(rankOffers([{id:1,take_with_ship:2,time_limit:60,board:3}], [s],st,{}).length,0);console.log('40 mission-auto checks passed; no live orders');
}
function searchLegStalled(search,ship,observed,now){
 const leg=search?.leg;
 if(!leg||search.intent||!ship||ship.id!==search.ship||!observed||observed.id!==ship.id||ship.sector!==leg.from||ship.under_way||ship.waiting_orders?.length||integer(ship.docked_at)||!Number.isFinite(leg.at)||!Number.isFinite(observed.changedAt)||now-Math.max(leg.at,observed.changedAt)<300000)return false;
 return (ship.order===leg.accepted||(typeof leg.prior==='string'&&ship.order===leg.prior))&&observed.order===ship.order&&observed.sector===ship.sector&&observed.doing===ship.doing&&/^(?:\u041b\u0435\u0442\u0435\u0442\u044c \u043a|Fly to|\u041f\u0440\u0438\u0441\u0442\u044b\u043a\u043e\u0432\u0430\u0442\u044c\u0441\u044f \u0438 \u0436\u0434\u0430\u0442\u044c|Dock and wait) \u00b7 /u.test(ship.order)&&/^(?:\u0418\u0449\u0435\u0442 \u0440\u0430\u0431\u043e\u0442\u0443|Looking for work)$/u.test(ship.doing);
}
function searchSuperseded(search,ship,active){
 if(!search||search.intent||!ship||ship.id!==search.ship||!Array.isArray(active))return false;
 // A competing ship taking the offer does not release our en-route searcher; return it to trade at a safe stop.
 return ship.order===TRADE&&ship.sector!==search.sector&&!ship.under_way&&!ship.waiting_orders?.length;
}
module.exports={searchSuperseded,searchLegStalled,setup,allowedDifficulty,offerInfo,objective,idleTrade,safe,canBuy,safeStage,missionTargets,isCombatMission,estimateLocal,rankOffers,selftest};
if(require.main===module)selftest();
