'use strict';
const fs=require('fs'), path=require('path'), crypto=require('crypto'), readline=require('readline'), assert=require('assert/strict'), {spawn}=require('child_process');
const base=__dirname, q=path.join(base,'queue'), adapter=path.join(base,'dot-red-pilot.js');
const factionControl=require('./faction-control'), extended=require('./extended-control');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const reads=new Set(['pilots','state','missions','market','map','options','handbook','look','wait','say','show']);
const orders=new Set(['hold','fly_to','dock','retreat','follow','protect','protect_station','continue','patrol','auto_trade','auto_mine','auto_salvage','sell','attack','attack_station','clear_area','join_fleet','leave_fleet','take_mission','do_mission','fly_mission','add_goal','order_ship','buy_blueprint','cancel_decision']);
function check(name,args={}){
 if(!args||Array.isArray(args)||typeof args!=='object')throw Error('Invalid arguments');
 if(name==='take_pilot'||name==='release_pilot') {
  if(args.pilot&&args.pilot!=='RED')throw Error('Only RED is authorized');
  if(name==='take_pilot'&&Object.keys(args).some(k=>k!=='pilot'))throw Error('Seat is chosen by the game');
  return;
 }
 if(!reads.has(name)&&name!=='order'&&name!=='capabilities'&&name!=='chat-reviews'&&name!=='chat-review-done')throw Error('Unsupported tool');
 if(args.pilot&&args.pilot!=='RED')throw Error('Only RED is authorized');
 if(['wait','say','show'].includes(name))extended.checkTool(name,args);
 if(name==='chat-review-done'&&(!/^[0-9a-f-]{36}$/.test(args.id??'')||Object.keys(args).some(k=>k!=='id')))throw Error('Exact review ID required');
 if(name==='chat-reviews'&&Object.keys(args).length)throw Error('No arguments expected');
 if(name==='order'){
  if(args.tradeMode!==undefined){if(args.order!=='auto_trade'||!['only','hybrid'].includes(args.tradeMode)||!Number.isSafeInteger(args.ship)||args.ship<=0||Object.keys(args).some(k=>!['order','ship','tradeMode','pilot','after'].includes(k)))throw Error('Invalid trade mode order');return;}
  if(args.rosterVerified!==undefined||args.allowPatrolFallback!==undefined||args.allowNeutralSite!==undefined||args.viaPyrymir!==undefined)throw Error('Campaign-specific override unavailable');
  if(extended.validate(args))return;
  if(factionControl.validate(args))return;
  if(!orders.has(args.order))throw Error('Order not authorized or could spend funds');
  if(['order_ship','buy_blueprint','cancel_decision'].includes(args.order))throw Error('Use the generic explicitly capped command; private presets are not available');
  if(args.order==='add_goal'){
   if(args.what==='defend'){if(!Number.isSafeInteger(args.sector)||args.sector<0||Object.keys(args).some(k=>!['order','what','sector','pilot'].includes(k)))throw Error('Explicit owned sector required');}
   else if(args.what==='save'){if(!Number.isSafeInteger(args.amount)||args.amount<100000||args.amount>1000000000||Object.keys(args).some(k=>!['order','what','amount','pilot'].includes(k)))throw Error('Explicit savings target 100k–1bn required');}
   else throw Error('Only defense and savings goals are supported');
   return;
  }
  if(!Number.isSafeInteger(args.ship)||args.ship<0)throw Error('An entrusted ship ID is required');
  if(['take_mission','do_mission','fly_mission'].includes(args.order)&&(!Number.isSafeInteger(args.id)||args.id<0))throw Error('An explicit mission ID is required');
 }
}
function parse(j){if(j.error)throw Error(j.error.message||'MCP error');const r=j.result;try{return JSON.parse(r.content[0].text)}catch{return r}}
function allowedShip(state,id){return id!==state.player_ship?.id&&Array.isArray(state.led_ships)&&state.led_ships.some(v=>v.id===id&&v.may_command!==false);}
function writeAtomic(file,obj){let tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(obj),{flag:'wx'});fs.renameSync(tmp,file)}
function resultFile(id){return path.join(q,id+'.result.json')}
async function main(){
 fs.mkdirSync(q,{recursive:true});
 const mode=process.argv[2];
 if(mode==='selftest'){
  assert.throws(()=>check('order',{order:'buy',ship:1}));assert.throws(()=>check('order',{order:'hold'}));assert.throws(()=>check('state',{pilot:'other'}));assert.throws(()=>check('take_pilot',{seat:11}));assert.doesNotThrow(()=>check('order',{order:'auto_trade',ship:45}));
  assert.equal(allowedShip({player_ship:{id:1},led_ships:[{id:1},{id:2,may_command:false}]},1),false);assert.equal(allowedShip({led_ships:[{id:2,may_command:false}]},2),false);
  assert.throws(()=>check('order',{order:'order_ship',station:4,what:'Example',amount:1,maxCost:500}));
  assert.throws(()=>check('order',{order:'build',what:'outpost',sector:13,maxCost:1000,allowPatrolFallback:true}));
  assert.throws(()=>check('order',{order:'protect_station',ship:2,station:1,rosterVerified:true}));
  assert.doesNotThrow(()=>check('order',{order:'order_ship',station:4,what:'Example',amount:1,maxCost:500,extended:true}));
  console.log('11 bridge public-profile checks passed');return;
 }
 if(mode==='call'){
  let request=JSON.parse(Buffer.from(process.argv[3],'base64').toString('utf8'));check(request.name,request.args);
  if(request.name==='order'){const stamp=JSON.parse(fs.readFileSync(path.join(base,'status.json'),'utf8'));if(!stamp.joined||!stamp.epoch||!stamp.scope)throw Error('Unverified RED');request.epoch=stamp.epoch;request.scope=stamp.scope;}
  let id=crypto.randomUUID(),req=path.join(q,id+'.request.json'),res=resultFile(id);
  writeAtomic(req,{...request,id,ts:Date.now()});
  let end=Date.now()+90000;while(Date.now()<end){if(fs.existsSync(res)){let data=fs.readFileSync(res,'utf8');fs.unlinkSync(res);console.log(data);return;}await sleep(200)}
  console.log(JSON.stringify({ok:false,error:'No response in 90s; do not retry an order before checking actual game state',request_id:id,operationId:request.operationId||id}));process.exitCode=2;return;
 }
 if(mode!=='serve')throw Error('Expected serve, call or selftest');
 const profileControl=require('./bridge-profile');let profile=profileControl.read(base);
 const bridgeToken=crypto.randomBytes(32).toString('hex');
 let child=null,reopen=0,transportFailures=0,red,orderEpoch=null;
 let seq=1, pending=new Map(), joined=false, connected=false, busy=false, joinCapabilities=null;
 let chat=require('./game-chat').setup(base,require('./commands').build);chat.stat();let chatEpoch;
 const perf=require('./request-cache').setup(base);perf.status();
 const scopes=require('./scope'),auth=require('./ship-authority');
 let context=null,missionAuto=null,tradePolicy=null,fleetDoctrine=null,latest=null,latestAt=0,requestKey=null,requestShip=null;
 function permit(s,id,auto=false){
  if(!s||s!==latest||!context)return false;
  return auth.authorized(s,id,{ready:connected&&red.ready(),sameGame:red.sameGame(),
   epoch:red.epoch(),requestEpoch:orderEpoch,key:context.key,requestKey,age:Date.now()-latestAt,
   continuous:context.continuous,grant:grants.get(id),mode:tradePolicy.mode(id)},auto)
 }
 function scoped(s,pid){
  const c=scopes.select(base,s,pid,writeAtomic),changed=c.key!==context?.key;
  if(changed){
   missionAuto=require('./mission-auto').setup(c.dir,base);
   fleetDoctrine=require('./fleet-doctrine').setup(base,c.dir);
   tradePolicy=require('./trade-policy').setup(c.dir);
   missionAuto.status();
  }
  if(changed)grants.clear();
  context=c;latest=s;latestAt=Date.now();
  for(const [id,g] of grants){
   const v=auth.personal(s,id);
   if(!v||auth.identifyShip(v)!==g.tag||!c.continuous)grants.delete(id);
  }
  return changed;
 }
 const orderJournal=require('./bridge-ops').journal(base);

 const recovery=require('./red-session'),watch=recovery.watcher(base);
 const rpc=(method,params,timeout=10000)=>new Promise((resolve,reject)=>{const id=seq++;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Game response timed out; do not replay an order automatically'))},timeout);pending.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n',e=>{if(e){clearTimeout(timer);pending.delete(id);reject(e)}});});
 const tool=async(name,args={},probe=false)=>{
  const start=Date.now();
  if(name==='order'&&!profileControl.read(base).missions&&(origin==='mission'||origin==='doctrine'&&['take_mission','do_mission','fly_mission','leave_mission','abort_mission'].includes(args.order)))return {ok:false,error:'Automatic missions disabled by lite profile'};
  if(name==='order'&&dispatchDeadline&&start+10500>dispatchDeadline)throw Error('Order deadline exhausted before send; reconcile');
  if(name==='order'&&requestShip!==undefined){
   if(args.ship!==requestShip)throw Error('Order target changed');
   if(Date.now()-latestAt>5000){
    const fresh=await tool('state',{pilot:'RED'});
    if(!fresh.ok)throw Error('No fresh RED state');
   }
   if(!permit(latest,requestShip,origin==='mission')||origin==='doctrine'&&(!context?.continuous||!fleetDoctrine?.authorization(latest,args)))throw Error('Ship authority changed before dispatch');
  }
  if(name==='order'&&(!red.sameGame()||orderEpoch!==red.epoch()||requestKey!==context?.key))throw Error('RED or session changed; reconcile before ordering');
  if(['order','take_pilot','release_pilot'].includes(name))perf.invalidate();
  try{
   const r=parse(await rpc('tools/call',{name,arguments:args}));
   perf.note(name,Date.now()-start,!!r?.ok);
   if(red.revoked(r)&&!['pilots','take_pilot','release_pilot'].includes(name))red.revoke(r);
   else if(name==='state'&&args.sector===undefined&&!probe&&joined&&!red.accept(r))return {ok:false,error:'RED authority uncertain'};
   if(joined&&red.ready()){perf.remember(name,args,r);try{chat.capture(r)}catch(e){try{chat.stat(e.message)}catch{}}}
   return r;
  }catch(e){perf.note(name,Date.now()-start,false);if(connected&&['wait','state'].includes(name)){if(/timed out/i.test(e.message))offline(child,e.message);else red.delay(e.message);}throw e}
 };
 const cachedRead=(name,args={})=>perf.read(name,args,tool);
 function offline(c,msg){
  if(c!==child)return;
  connected=false;child=null;
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Adapter disconnected; result uncertain'))}pending.clear();
  reopen=Date.now()+Math.min(120000,5000*2**Math.min(5,transportFailures++));
  red.delay(msg,true);
  try{c.stdin.end()}catch{}
  status(msg);
 }
 async function openAdapter(){
  const c=child=spawn(process.execPath,[adapter],{stdio:['pipe','pipe','pipe'],windowsHide:true,env:{...process.env,GALAXY_DOT_BRIDGE_TOKEN:bridgeToken}});
  c.stderr.resume();c.on('error',e=>offline(c,e.message));c.stdin.on('error',e=>offline(c,e.message));
  c.on('exit',()=>offline(c,'Adapter exited'));
  readline.createInterface({input:c.stdout}).on('line',l=>{if(child!==c)return;try{const j=JSON.parse(l),p=pending.get(j.id);if(p){pending.delete(j.id);clearTimeout(p.timer);p.resolve(j)}}catch{}});
  try{await rpc('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'Galaxy local Dot bridge',version:'1.0'}});child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized',params:{}})+'\n');connected=true;transportFailures=0;status(null)}catch(e){offline(c,e.message)}
 }
 function syncRed(){
  if(!red.ready())grants.clear();
  if(red.epoch()!==chatEpoch){if(chatEpoch)chat=require('./game-chat').setup(base,require('./commands').build);chatEpoch=red.epoch()}
  joined=connected&&red.ready();joinCapabilities=red.caps();status(joined?null:red.snapshot().reason);
 }
 red=recovery.setup({base,onVerified:scoped,call:(n,a)=>tool(n,a,true),invalidate:perf.invalidate,write:writeAtomic,notify:syncRed});
 let lastStatusError=null;function status(error){if(error!==undefined)lastStatusError=error||null;try{writeAtomic(path.join(base,'status.json'),{pid:process.pid,adapter:connected,joined:connected&&red.ready(),...red.snapshot(),scope:context?.key,knownCampaign:context?.known,profile:profile.name,profileSettings:profile,watch:watch.info(),busy,updated:new Date().toISOString(),error:lastStatusError})}catch{}}
 const draining=()=>fs.existsSync(path.join(base,'restart.request'));
 const grants=new Map();
 function authorizeMode(a){
  const ship=auth.personal(latest,a.ship);
  if(a.tradeMode==='hybrid'&&ship&&context.continuous&&ship.class&&orderEpoch===red.epoch()&&requestKey===context.key)
   grants.set(a.ship,{epoch:orderEpoch,key:context.key,ship:a.ship,tag:auth.identifyShip(ship)});
  else grants.delete(a.ship);
 }
 function approved(id){
  if(!context||!red.ready()||!connected)return false;
  return auth.authorized(latest,id,{ready:true,sameGame:context.pid===red.snapshot().gamePid,
   epoch:red.epoch(),requestEpoch:red.epoch(),key:context.key,requestKey:context.key,age:Date.now()-latestAt,
   continuous:context.continuous,mode:tradePolicy.mode(id),grant:grants.get(id)},true);
 }
 let origin='direct';let dispatchDeadline=0;
 async function maintain(){
  if(busy||draining()||fs.readdirSync(q).some(n=>n.endsWith('.request.json')))return;
  busy=true;
  try{
   if(!connected&&Date.now()>=reopen)await openAdapter();
   if(connected&&red.due())await red.probe();
   joined=connected&&red.ready();
   if(joined)watch.ensure();
  }catch(e){red.delay(e.message)}finally{busy=false}
 }
 setInterval(maintain,2500);
 await maintain();
 async function perform(name,args={}){
  if(name!=='order')return performCore(name,args);
  if(!connected||!red.ready())return {ok:false,error:'RED not verified'};
  orderEpoch=red.epoch();requestKey=context?.key;requestShip=args.ship;
  if(origin==='mission'&&(!context?.continuous||!approved(args.ship)||!['take_mission','fly_mission','do_mission','dock','fly_to','auto_trade'].includes(args.order)))
   return {ok:false,error:'Current hybrid authorization required; no automatic spending or combat'};
  if(origin==='doctrine'&&(!context?.continuous||!fleetDoctrine?.authorization(latest,args)))return {ok:false,error:'Standing fleet policy or current ship authority not verified'};
  check(name,args);const receipt=orderJournal.begin(args);
  if(!receipt)return {ok:false,error:'Uncertain identical order; verify actual game state before retry'};
  try{const r=args.tradeMode===undefined?await performCore(name,args):await setTradeMode(args);if(r?.ok&&args.tradeMode){authorizeMode(args);r.hybrid_authorized=approved(args.ship);if(args.tradeMode==='hybrid'&&!r.hybrid_authorized)r.note='Hybrid preference saved; automation awaits fresh confirmation with continuous identity'}orderJournal.finish(receipt,r);return r}
  catch(e){orderJournal.finish(receipt,null,e);throw e}
 }
 async function setTradeMode(args){
  if(!joined)return{ok:false,error:'RED is not joined'};
  const a=await tool('state',{pilot:'RED'}),st=a.state,s=st?.led_ships?.find(v=>v.id===args.ship);
  if(!a.ok||!s||!permit(st,args.ship)||!allowedShip(st,args.ship)||s.stance!=='own'||(args.tradeMode==='hybrid'&&s.owner!==''))return {ok:false,error:'Personal ship or entrusted trade authority not verified'};
  const m=await tool('missions',{pilot:'RED'});if(!m.ok||!Array.isArray(m.missions?.active))return{ok:false,error:'Unable to verify active missions'};
  const checkState=await tool('state',{pilot:'RED'});
  if(!checkState.ok||!permit(checkState.state,args.ship)||auth.identifyShip(s)!==auth.identifyShip(latest.led_ships.find(x=>x.id===args.ship)))
   return {ok:false,error:'Trade authority changed'};
  const active=m.missions.active.some(v=>v.ship===args.ship);
  if(active||latest.led_ships.find(x=>x.id===args.ship)?.order==='\u0410\u0432\u0442\u043e\u0442\u043e\u0440\u0433\u043e\u0432\u043b\u044f'){
   tradePolicy.set(args.ship,args.tradeMode);return{ok:true,ship:s,tradeMode:args.tradeMode,note:active?'Trade mode saved; existing mission will finish, no new mission unless hybrid':'Trade mode saved; existing trade order preserved'};
  }
  const {tradeMode,...nativeArgs}=args,r=await performCore('order',nativeArgs);
  if(r?.ok){tradePolicy.set(args.ship,tradeMode);return {...r,tradeMode};}
  return r;
 }
 async function performCore(name,args={}){
  check(name,args);
  if(name==='pilots')return tool('pilots');
 if(name==='take_pilot'){const r=await red.probe(true);syncRed();return r}
 if(name==='release_pilot'){grants.clear();latest=null;return red.release(connected)}
 if(!joined||!red.ready())return {ok:false,error:'RED not verified'};
  if(name==='capabilities')return {ok:true,capabilities:joinCapabilities,schema:(await rpc('tools/list',{})).result?.tools,extended:extended.usage};
  if(name==='chat-reviews')return {ok:true,reviews:chat.list()};
  if(name==='chat-review-done')return chat.done(args.id);
  if(name==='order'){const r=await tool('state',{pilot:'RED'});
   if(!r?.ok||!red.ready()||orderEpoch!==red.epoch()||requestKey!==context?.key)return {ok:false,error:'Session no longer verified'};
   if(args.ship!==undefined&&(!r?.ok||!permit(r.state,args.ship,origin==='mission')||origin==='doctrine'&&(!context?.continuous||!fleetDoctrine?.authorization(r.state,args))))return {ok:false,error:'Positive authority required'};
   if(extended.validate(args)){if(!r?.ok)return {ok:false,error:'Cannot verify current game state'};return extended.execute(args,r.state,(n,p)=>tool(n,{...p,pilot:'RED'}),p=>tool('order',{...p,pilot:'RED',_bridgeVerified:bridgeToken}),allowedShip);}if(factionControl.validate(args)){if(!r?.ok)return {ok:false,error:'Cannot verify current game state'};return factionControl.execute(args,r.state,tool,allowedShip);}if(args.order==='add_goal'){const s=r?.state;if(!r?.ok||s?.you_lead?.faction_as_ceo!==true||!s.faction)return {ok:false,error:'CEO authority must be verified in-game'};if(args.what==='defend'&&!s.faction.sectors?.some(x=>x.id===args.sector))return {ok:false,error:'Defense target must belong to the faction'};}else if(!r?.ok||!allowedShip(r.state||{},args.ship))return {ok:false,error:'Ship not entrusted, is player-controlled, or authorization cannot be verified'};}
  return tool(name,{...args,pilot:'RED'});
 }
 async function scan(){
  if(busy||draining())return;busy=true;
  try{for(const file of fs.readdirSync(q).filter(x=>/^[0-9a-f-]{36}\.request\.json$/.test(x))){
   const id=file.slice(0,36),req=path.join(q,file),work=path.join(q,id+'.working.json'),res=resultFile(id);
   if(fs.existsSync(work)||fs.existsSync(res))continue;
   try{fs.renameSync(req,work)}catch{continue}
   let r;
   try{const v=JSON.parse(fs.readFileSync(work,'utf8'));if(v.id!==id||!Number.isFinite(v.ts)||Date.now()-v.ts>35000&&v.name!=='release_pilot'||v.ts>Date.now()+5000)throw Error('Expired or invalid request');dispatchDeadline=v.ts+90000; if(v.name==='order'&&(v.epoch!==red.epoch()||v.scope!==context?.key))r={ok:false,error:'Queued order belongs to another epoch'};
    else if(!connected&&v.name!=='release_pilot')r={ok:false,error:'Game adapter disconnected'};
    else if(['order','take_pilot','release_pilot','say','show','chat-review-done'].includes(v.name))r=await scopes.once(base,v.operationId||id,v,()=>perform(v.name,v.args));
    else r=await perform(v.name,v.args);}catch(e){r={ok:false,error:e.message};}
   dispatchDeadline=0;writeAtomic(res,r);fs.unlinkSync(work);
  }}catch(e){status(e.message)}finally{busy=false;}
 }
 let monitorRunning=false;
 async function monitorRead(n,a){
  const deadline=Date.now()+20000;
  while(busy&&Date.now()<deadline)await sleep(250);
  if(busy||draining()||!red.ready()||!joined||!connected)throw Error('Monitor skipped: bridge busy or disconnected');
  busy=true;
  try{return await cachedRead(n,a)}finally{busy=false}
 }
 async function monitor(){
  if(!profile.factionMonitor||monitorRunning||draining()||!red.ready()||!joined||!connected)return;
  monitorRunning=true;
  try{await factionControl.observe(monitorRead,base);writeAtomic(path.join(base,'monitor-health.json'),{ok:true,updated:new Date().toISOString()});}
  catch(e){try{writeAtomic(path.join(base,'monitor-health.json'),{ok:false,updated:new Date().toISOString(),error:e.message});}catch{}}
  finally{monitorRunning=false}
 }
 setInterval(scan,750);setInterval(()=>{if(!busy&&!monitorRunning)profile=profileControl.read(base);joined=connected&&red.ready();status();
  try{if(draining()&&!busy&&!monitorRunning&&!pending.size)writeAtomic(path.join(base,'restart.ready'),{pid:process.pid,nonce:fs.readFileSync(path.join(base,'restart.request'),'utf8')});}catch(e){status(e.message)}
 },2000);
 setInterval(()=>{try{perf.status()}catch{}},30000);
 let lastWaitAt=0,lastHistoryPoll=0;
 async function gameChatTick(){
  if(!profile.chat||busy||draining()||!red.ready()||!joined||!connected||red.due()||monitorRunning||Date.now()-lastWaitAt<250)return;
  if(fs.readdirSync(q).some(x=>x.endsWith('.request.json')))return;
  busy=true;
  try{lastWaitAt=Date.now();const event=await tool('wait',{pilot:'RED',seconds:6});if(!event?.ok||!red.ready())throw Error(event?.error||'RED heartbeat failed');if(Date.now()-lastHistoryPoll>=10000&&!red.due()&&!fs.readdirSync(q).some(x=>x.endsWith('.request.json'))){lastHistoryPoll=Date.now();await tool('state',{pilot:'RED'});}await chat.processOne(perform);chat.stat();}
  catch(e){try{chat.stat(e.message)}catch{}}
  finally{busy=false;}
 }
 setInterval(gameChatTick,1000);
 let lastMissionTick=0;
 async function missionAutoTick(){
  if(busy||draining()||!red.ready()||!joined||!connected||!missionAuto||Date.now()-lastMissionTick<(profile.name==='lite'?Math.min(missionAuto.interval(),15000):missionAuto.interval())||fs.readdirSync(q).some(x=>x.endsWith('.request.json')))return;
  lastMissionTick=Date.now();
  busy=true;
  try{
   if(fleetDoctrine?.config().enabled&&context?.continuous&&!fs.existsSync(path.join(base,'mission-auto-paused.flag'))){
    origin='doctrine';const a=await tool('state',{pilot:'RED'}),m=await tool('missions',{pilot:'RED'});
    if(a.ok&&m.ok&&Array.isArray(m.missions?.active)&&context?.continuous){
     const enroll=ship=>{const v=auth.personal(latest,ship.id),modes=tradePolicy.snapshot();if(!v||auth.identifyShip(v)!==auth.identifyShip(ship)||modes[ship.id]&&modes[ship.id]!=='hybrid')return;if(!modes[ship.id])tradePolicy.set(ship.id,'hybrid');orderEpoch=red.epoch();requestKey=context.key;authorizeMode({ship:ship.id,tradeMode:'hybrid'});};
     if(await fleetDoctrine.tick((name,args={})=>tool(name,{...args,pilot:'RED'}),perform,a.state,m.missions,profile.missions?enroll:null))return;
    }
   }
   if(!profile.missions){missionAuto.status();return}origin='mission';await missionAuto.tick(cachedRead,perform,approved)
  }catch(e){try{missionAuto.status(e.message)}catch{}}
  finally{origin='direct';busy=false}
 }
 setTimeout(missionAutoTick,25000);setInterval(missionAutoTick,15000);
 setTimeout(monitor,15000);setInterval(monitor,factionControl.INTERVAL);
}
main().catch(e=>{console.error(e.message);process.exitCode=1});