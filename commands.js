'use strict';
const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process'),assert=require('assert/strict');
const extended=require('./extended-control');
const usage=['bridge-mode [full|lite]','dashboard','queue-audit','order-journal','performance-status','alias-list','income-report [HOURS]','mission-auto-status','mission-auto-pause','mission-auto-resume','game-chat-status','game-chat-inbox','game-chat-done ID',...extended.usage,
 'monitor-status','monitor-history','goal-expand SECTOR','goal-produce WARE','goal-fleet COUNT','goal-remove ID','build-preview TYPE SECTOR [WARE MODULES]','build-outpost SECTOR MAX_COST','build-factory SECTOR WARE MODULES MAX_COST','build-habitat SECTOR MAX_COST','build-skyhook SECTOR MAX_COST','repair-ship SHIP confirm-unpriced','status','pilots','connect','disconnect','state [sector]','fleet','missions','take-mission SHIP MISSION','do-mission SHIP MISSION','fly-mission SHIP MISSION','goal-defend SECTOR','goal-save CREDITS','map [sector] [jumps]','market STATION [WARE]','prices WARE','handbook TOPIC',
 'trade SHIP (only trade)','trade-missions SHIP (trade + missions)','trade-mode-status','mine SHIP','salvage SHIP','hold SHIP','continue SHIP','retreat SHIP','fly SHIP SECTOR','dock SHIP STATION','follow SHIP TARGET','protect SHIP TARGET','guard SHIP STATION','patrol SHIP [SECTOR]','sell SHIP STATION WARE AMOUNT',
 'attack SHIP TARGET','join-fleet SHIP LEADER [ROLE]','leave-fleet SHIP','--raw for complete response'];
const n=(v,label)=>{if(v===undefined||!(/^[0-9]+$/.test(v))||!Number.isSafeInteger(Number(v)))throw Error('Expected integer '+label);return Number(v)};
const nonempty=(v,l)=>{if(!v||typeof v!=='string')throw Error('Expected '+l);return v};
const basic={trade:'auto_trade',mine:'auto_mine',salvage:'auto_salvage',hold:'hold',continue:'continue',retreat:'retreat','leave-fleet':'leave_fleet'};
function build(cmd,a){
 const extra=extended.build(cmd,a);if(extra)return extra;
 let name,args={};const ord=(order,extra={})=>({name:'order',args:{order,ship:n(a[0],'ship'),...extra}});
 switch(cmd){
 case 'trade':case 'trade-missions':return ord('auto_trade',{tradeMode:cmd==='trade'?'only':'hybrid'});
 case 'game-chat-inbox':return{name:'chat-reviews',args:{}};
 case 'game-chat-done':return{name:'chat-review-done',args:{id:nonempty(a[0],'review ID')}};
 case 'pilots':return{name:'pilots',args:{}};
 case 'connect':return{name:'take_pilot',args:{}};
 case 'disconnect':return{name:'release_pilot',args:{}};
 case 'missions':return{name:'missions',args:{}};
 case 'goal-expand':return{name:'order',args:{order:'add_goal',what:'expand',sector:n(a[0],'sector')}};
 case 'goal-produce':return{name:'order',args:{order:'add_goal',what:'produce',ware:nonempty(a[0],'ware')}};
 case 'goal-fleet':return{name:'order',args:{order:'add_goal',what:'fleet',amount:n(a[0],'warships')}};
 case 'goal-remove':return{name:'order',args:{order:'remove_goal',id:n(a[0],'goal ID')}};
 case 'build-preview':{let what=nonempty(a[0],'build type');if(!['outpost','factory','habitat','skyhook'].includes(what))throw Error('Invalid build type');return{name:'options',args:{about:'build',what,sector:n(a[1],'sector'),...(what==='factory'?{ware:nonempty(a[2],'ware'),amount:n(a[3],'modules')}:{})}}}
 case 'build-outpost':case 'build-habitat':case 'build-skyhook':if(a.length!==2)throw Error('Exact sector and maximum price required');return{name:'order',args:{order:'build',what:cmd.slice(6),sector:n(a[0],'sector'),maxCost:n(a[1],'maximum cost')}};
 case 'build-factory':return{name:'order',args:{order:'build',what:'factory',sector:n(a[0],'sector'),ware:nonempty(a[1],'ware'),amount:n(a[2],'modules'),maxCost:n(a[3],'maximum cost')}};
 case 'repair-ship':if(a[1]!=='confirm-unpriced')throw Error('Explicit approval of unpriced repair required');return{name:'order',args:{order:'repair',ship:n(a[0],'ship'),unpricedApproval:true}};
 case 'goal-defend':return{name:'order',args:{order:'add_goal',what:'defend',sector:n(a[0],'sector')}};
 case 'goal-save':return{name:'order',args:{order:'add_goal',what:'save',amount:n(a[0],'credits')}};
 case 'take-mission':case 'do-mission':case 'fly-mission':return ord(cmd.replace('-','_'),{id:n(a[1],'mission')});
 case 'state':case 'fleet':return{name:'state',args:cmd==='state'&&a[0]!==undefined?{sector:n(a[0],'sector')}:{}};
 case 'map':args={};if(a[0]!==undefined)args.from=n(a[0],'sector');if(a[1]!==undefined)args.jumps=n(a[1],'jumps');return{name:'map',args};
 case 'market':args={station:n(a[0],'station')};if(a[1])args.ware=a[1];return{name:'market',args};
 case 'prices':return{name:'market',args:{ware:nonempty(a[0],'ware')}};
 case 'handbook':return{name:'handbook',args:{search:nonempty(a.join(' '),'topic')}};
 case 'fly':return ord('fly_to',{sector:n(a[1],'sector')});
 case 'dock':return ord('dock',{station:n(a[1],'station')});
 case 'follow':case 'protect':case 'attack':return ord(cmd,{target:n(a[1],'target')});
 case 'guard':return ord('protect_station',{station:n(a[1],'station')});
 case 'patrol':return ord('patrol',a[1]===undefined?{}:{sector:n(a[1],'sector')});
 case 'sell':if(n(a[3],'amount')===0)throw Error('Amount must be positive');return ord('sell',{station:n(a[1],'station'),ware:nonempty(a[2],'ware'),amount:n(a[3],'amount')});
 case 'join-fleet':if(a[2]&&!['defend','attack','intercept','follow','hunt_capitals'].includes(a[2]))throw Error('Invalid role');return ord('join_fleet',{target:n(a[1],'leader'),...(a[2]?{what:a[2]}:{})});
 default:if(Object.hasOwn(basic,cmd))return ord(basic[cmd]);throw Error('Unsupported command');
 }
}
function summarize(cmd,r){
 if(!r||r.ok===false)return r;
 const s=r.state;
 if(cmd==='connect')return {ok:r.ok,pilot:r.pilot??s?.your_name,mode:r.mode,lead:s?.you_lead,credits:s?.player?.credits,spend:s?.player?.you_may_spend,ship:s?.player_ship?.name,sector:s?.player_ship?.sector_name,already_joined:r.already_joined};
 if(s&&['state','fleet','missions'].includes(cmd)){
  if(cmd==='missions')return{ok:r.ok,time:r.time,missions:s.missions??[]};
  if(cmd==='fleet')return{ok:r.ok,time:r.time,lead:s.you_lead,ships:(s.led_ships??[]).map(({id,name,class:cls,sector,sector_name,order,doing,hull,armor,shield,cargo,may_command})=>({id,name,class:cls,sector,sector_name,order,doing,hull,armor,shield,cargo,may_command})),fleets:s.fleets??[]};
  return{ok:r.ok,time:r.time,mode:r.mode,player:s.player,player_ship:s.player_ship,lead:s.you_lead,role:s.your_role,mission_count:s.missions?.length,nearby:s.places?.map(x=>({sector:x.sector,ships:x.ships_total,stations:x.stations?.length})),events:r.events?.slice(-8),log:r.log?.slice(-8)};
 }
 if(buildableOrder(cmd))return{ok:r.ok,error:r.error,tradeMode:r.tradeMode,hybrid_authorized:r.hybrid_authorized,note:r.note,order:r.order,accepted:r.accepted,message:r.message,receipt:r.receipt,details:r.result??r.reply??r.status};
 return r;
}
function buildableOrder(cmd){return Object.hasOwn(basic,cmd)||['fly','dock','follow','protect','guard','patrol','sell','attack','join-fleet','take-mission','do-mission','fly-mission','goal-defend','goal-save','goal-expand','goal-produce','goal-fleet','goal-remove','build-outpost','build-factory','build-habitat','build-skyhook','repair-ship'].includes(cmd)}
if(require.main===module){
const a=process.argv.slice(2),cmd=a.shift(),raw=a.includes('--raw');if(raw)a.splice(a.indexOf('--raw'),1);
try{
 if(!cmd||cmd==='help'){console.log(usage.join('\n'));process.exit(0)}
 if(cmd==='bridge-mode'){if(a.length>1)throw Error('Expected bridge-mode [full|lite]');const p=require('./bridge-profile'),configured=a.length?p.set(__dirname,a[0]):p.read(__dirname);let status=null;try{status=JSON.parse(fs.readFileSync(path.join(__dirname,'status.json'),'utf8'))}catch{};const active=status?.joined&&Date.now()-Date.parse(status.updated)<45000?status.profile??null:null;console.log(JSON.stringify({ok:true,configured:configured.name,active,settings:configured}));process.exit(0)}
 if(cmd==='extended-selftest'){extended.selftest().catch(e=>{console.error(e.message);process.exitCode=1});return;}
 if(cmd==='selftest'){assert.deepEqual(build('fly',['12','86']),{name:'order',args:{order:'fly_to',ship:12,sector:86}});assert.deepEqual(build('trade',['12']),{name:'order',args:{order:'auto_trade',ship:12,tradeMode:'only'}});assert.deepEqual(build('trade-missions',['12']),{name:'order',args:{order:'auto_trade',ship:12,tradeMode:'hybrid'}});assert.throws(()=>build('buy',['12']));assert.throws(()=>build('sell',['12','45','ore','0']));assert.throws(()=>build('dock',['x','45']));assert.throws(()=>build('order-trader',['1','5','100']));assert.throws(()=>build('build-outpost',['13','100','patrol-confirmed']));assert.deepEqual(build('order-ship',['4','Example','1','1000']).args,{order:'order_ship',station:4,what:'Example',amount:1,maxCost:1000,extended:true});console.log('9 public CLI checks passed');process.exit(0)}
 if(cmd==='monitor-status'||cmd==='monitor-history'){
 const read=(n)=>{try{return JSON.parse(fs.readFileSync(path.join(__dirname,n),'utf8'))}catch{return null}};
 const latest=read('monitor-latest.json'),health=read('monitor-health.json');
 if(cmd==='monitor-status')console.log(JSON.stringify({ok:!!latest,health,age_seconds:latest?Math.round((Date.now()-Date.parse(latest.at))/1000):null,latest}));
 else console.log(JSON.stringify({ok:true,history:read('monitor-history.json')??[]}));
 process.exit(0)
 }
 if(['dashboard','queue-audit','order-journal'].includes(cmd)){const ops=require('./bridge-ops');const r=ops.dashboard(__dirname);console.log(JSON.stringify(cmd==='dashboard'?r:cmd==='queue-audit'?{ok:true,queue:r.queue,unresolved:r.orders.unresolved}:{ok:true,...r.orders}));process.exit(0)}
 if(cmd==='trade-mode-status'){console.log(JSON.stringify({ok:true,default:'only',modes:require('./trade-policy').setup(require('./scope').current(__dirname)).snapshot()}));process.exit(0)}
 if(cmd==='performance-status'){console.log(fs.readFileSync(path.join(__dirname,'performance-health.json'),'utf8'));process.exit(0)}
 if(cmd==='alias-list'){console.log(JSON.stringify({ok:true,aliases:JSON.parse(fs.readFileSync(path.join(require('./scope').current(__dirname),'ship-aliases.json'),'utf8')),names_in_game_changed:false}));process.exit(0)}
 if(cmd==='income-report'){const python=(process.env.GALAXY_PYTHON||'python');const p=spawnSync(python,[path.join(__dirname,'income-report.py'),a[0]||'1'],{encoding:'utf8',timeout:45000,maxBuffer:1024*1024,windowsHide:true});if(p.status!==0)throw Error(p.stderr||'Income report failed');console.log(p.stdout.trim());process.exit(0)}
 if(cmd==='mission-auto-pause'||cmd==='mission-auto-resume'){const f=path.join(__dirname,'mission-auto-paused.flag');if(cmd==='mission-auto-pause')fs.writeFileSync(f,'paused');else if(fs.existsSync(f))fs.unlinkSync(f);console.log(JSON.stringify({ok:true,paused:cmd==='mission-auto-pause'}));process.exit(0)}
 if(cmd==='mission-auto-status'){console.log(fs.readFileSync(path.join(__dirname,'mission-auto-health.json'),'utf8'));process.exit(0)}
 if(cmd==='game-chat-status'){console.log(fs.readFileSync(path.join(__dirname,'game-chat-health.json'),'utf8'));process.exit(0)}
 if(cmd==='status'){console.log(fs.readFileSync(path.join(__dirname,'status.json'),'utf8'));process.exit(0)}
 const ix=a.indexOf('--operation-id');let op;
 if(ix>=0){op=a[ix+1];if(!/^[0-9a-f-]{36}$/.test(op||''))throw Error('UUID required');a.splice(ix,2)}
 const after=a.includes('--after');if(after)a.splice(a.indexOf('--after'),1);
 const req=build(cmd,a);if(op)req.operationId=op;if(after){if(!['fly','dock','follow','protect','guard','patrol','hold','retreat','trade','trade-missions','mine','salvage'].includes(cmd)||req.name!=='order')throw Error('Queued action not supported for this command');req.args.after=true}
 const p=spawnSync(process.execPath,[path.join(__dirname,'bridge.js'),'call',Buffer.from(JSON.stringify(req)).toString('base64')],{encoding:'utf8',timeout:100000,maxBuffer:24*1024*1024,windowsHide:true});
 if(p.error)throw p.error;
 if(!p.stdout.trim())throw Error(p.stderr.trim()||'No bridge response');
 const r=JSON.parse(p.stdout.trim());console.log(JSON.stringify(raw?r:summarize(cmd,r)));if(r.ok===false)process.exitCode=2;
}catch(e){console.log(JSON.stringify({ok:false,error:e.message}));process.exitCode=1}
}
module.exports={build,usage};
