'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
function read(base,n,fallback=null){try{return JSON.parse(fs.readFileSync(path.join(base,n),'utf8'))}catch{return fallback}}
function save(base,n,data){const f=path.join(base,n),t=f+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(t,JSON.stringify(data),{flag:'wx'});fs.renameSync(t,f)}
function fingerprint(args){return JSON.stringify(Object.fromEntries(Object.entries(args).filter(([k])=>k!=='pilot').sort(([a],[b])=>a.localeCompare(b))))}
function journal(base){
 const file='order-journal.json',initial=read(base,file,[]);const rows=Array.isArray(initial)?initial:[];
 for(const r of rows)if(r.status==='pending')r.status='uncertain';
 function flush(){const unknown=rows.filter(r=>r.status==='uncertain'||r.status==='pending'),known=rows.filter(r=>r.status!=='uncertain'&&r.status!=='pending').slice(-200);const retained=[...unknown,...known].sort((a,b)=>a.at.localeCompare(b.at));rows.splice(0,rows.length,...retained);save(base,file,rows)}
 if(rows.some(r=>r.status==='uncertain'))flush();
 function begin(args){const key=fingerprint(args);if(rows.some(r=>r.key===key&&['pending','uncertain'].includes(r.status)))return null;
  const r={id:crypto.randomUUID(),at:new Date().toISOString(),key,args,status:'pending'};rows.push(r);flush();return r;}
 function finish(r,result,error){const why=String(error?.message??result?.error??'');r.finishedAt=new Date().toISOString();r.status=error||/timeout|timed out|disconnected|no response|uncertain/i.test(why)?'uncertain':result?.ok?'accepted':'refused';
  r.result={ok:!!result?.ok,reason:why.slice(0,240)||null,ship:result?.ship?.id??null,order:result?.ship?.order??null,note:String(result?.note??'').slice(0,240)};flush();}
 return{begin,finish};
}
function queue(base,now=Date.now()){
 let files=[];try{files=fs.readdirSync(path.join(base,'queue'))}catch{}
 return files.filter(x=>/^[0-9a-f-]{36}\.(request|working|result)\.json$/.test(x)).map(file=>{const [id,kind]=file.split('.'),p=path.join(base,'queue',file);let age=null;try{age=Math.floor((now-fs.statSync(p).mtimeMs)/1000)}catch{};return{id,kind,age_seconds:age,unresolved:kind==='working'&&age>45}}).slice(0,100)
}
function dashboard(base,now=Date.now()){
 const bridge=read(base,'status.json'),m=read(base,'monitor-latest.json'),mission=read(base,'mission-auto-health.json'),chat=read(base,'game-chat-health.json'),perf=read(base,'performance-health.json'),orders=read(base,'order-journal.json',[]),margin=read(base,'margin-history.json',{lots:[],matched:[]});
 const current=bridge?.scope&&/^[a-f0-9]{64}$/.test(bridge.scope)&&bridge.joined&&now-bridge.verifiedAt>=0&&now-bridge.verifiedAt<45000;
 const h=read(base,'personal-trade-health.json');
 const personal=current&&h?.session===bridge.scope?h:null;
 const age=x=>x?Math.max(0,Math.round((now-Date.parse(x))/1000)):null,q=queue(base,now),alerts=[];
 const flag=(level,code,detail)=>alerts.push({level,code,detail});
 if(!bridge?.joined||age(bridge?.updated)>45)flag('critical','bridge_not_ready','Check game and bridge; do not replay orders');
 if(!m?.ok||age(m?.at)>420)flag('warning','monitor_stale','Faction snapshot not fresh');
 if(!personal?.ok||age(personal?.updated)>210)flag('warning','personal_trade_stale','Personal trading observer not fresh');
 if(personal?.ok&&age(personal.updated)<=210){for(const sh of personal.ships??[]){if(sh.visible_hostiles>0)flag('warning','personal_trade_hostiles',sh.name+' in '+sh.sector_name);if(sh.hull<=50)flag('warning','personal_trade_critical_hull',sh.name);}}
 if(!mission?.ok||age(mission?.updated)>180)flag('warning','mission_stale','Mission tracker not fresh');
 if(q.some(x=>x.unresolved)||orders.some(x=>x.status==='uncertain'))flag('critical','unresolved_orders','Review actual game state before retrying exact order');
 if(m?.spendable<5000000)flag('warning','trade_reserve','Available faction budget below 5m; no additional discretionary spending');
 if(m?.partial_coverage)flag('info','partial_visibility','Unseen sectors are not declared safe');
 if(m?.damaged?.length)flag('warning','damage',m.damaged.length+' observed damaged ships');
 if(mission?.support?.status?.includes('ship absent'))flag('warning','support_ship_missing','Verify ship loss or authority; no substitute auto-dispatched');
 if(mission?.supportJobs?.some(x=>!x.finished))flag('info','support_jobs_pending','Existing mission support still in progress');
 if(chat?.reviews)flag('info','chat_review',chat.reviews+' player messages require review');
 const reasons={};for(const r of mission?.idleReasons??[])reasons[r.reason]=(reasons[r.reason]??0)+1;
 const fin=personal?.ok&&age(personal.updated)<=210&&!personal.trade_finance?.error?personal.trade_finance:null;
 const matched=Object.values(fin?.per_ship??{}),sales=matched.reduce((a,b)=>a+b.matched_receipts,0),cost=matched.reduce((a,b)=>a+(b.matched_cost??0),0);
 return {ok:!!current&&age(bridge?.updated)<=45,at:new Date(now).toISOString(),bridge,ages:{bridge:age(bridge?.updated),monitor:age(m?.at),missions:age(mission?.updated),chat:age(chat?.updated),performance:age(perf?.updated),personal_trade:age(personal?.updated)},personal_trade:personal,faction:m?{name:m.faction,personal:m.personal_credits,treasury:m.treasury,spendable:m.spendable,minimum_reserve:5000000,free_after_reserve:Math.max(0,(m.spendable??0)-5000000),ships:m.ship_counts,owned:m.owned,goals:m.goals,pending:m.orders_pending,coverage:m.coverage,construction:m.construction_sites}:null,mission:{enabled:mission?.enabled,active:mission?.managed??[],reputation:mission?.reputation??null,reason_counts:reasons,support:mission?.support??null},trade:{sampled_open_lots:fin?.open_verified_lots??null,matched_records:fin?.matched_sales_count??null,matched_sales:fin?sales:null,matched_cost:fin?.matched_sales_count?cost:null,matched_margin:fin?.matched_sales_count?sales-cost:null,partial:true},chat,queue:q,orders:{recent:orders.slice(-8),unresolved:orders.filter(x=>['pending','uncertain'].includes(x.status))},performance:perf,alerts,note:'Local health snapshots only; no native query or game orders. Check ages before action.'}
}
function selftest(){
 const os=require('os'),base=fs.mkdtempSync(path.join(os.tmpdir(),'galaxy-ops-'));const j=journal(base),a=j.begin({order:'hold',ship:1});assert(a);assert.equal(j.begin({ship:1,order:'hold'}),null);j.finish(a,{ok:true});assert(j.begin({order:'hold',ship:1}));const j2=journal(base);assert.equal(j2.begin({ship:1,order:'hold'}),null);const r=dashboard(base);assert(!r.ok);assert(r.alerts.some(a=>a.code==='unresolved_orders'));assert(r.alerts.some(a=>a.code==='bridge_not_ready'));console.log('7 operations checks passed; no game calls');
}
module.exports={journal,dashboard,queue,selftest};if(require.main===module)selftest();
