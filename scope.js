'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const hash=o=>crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
function read(p){try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch{return null}}
function current(base){
 const s=read(path.join(base,'status.json')),c=read(path.join(base,'red-scope.json'));
 if(!s?.joined||!c||s.scope!==c.key||s.gamePid!==c.pid||Date.now()-s.verifiedAt>=45000||Date.now()<s.verifiedAt||!/^[a-f0-9]{64}$/.test(c.key))throw Error('Fresh RED scope required');
 return path.join(base,'sessions',c.key);
}
// Read process creation time once per bridge instance and game PID.
// No role, order, process-control or game-launch calls.
let birthPid,birthValue,checkedAt=0;
function processStart(pid){
 if(!Number.isSafeInteger(pid)||pid<=0)return null;
 if(birthPid===pid&&Date.now()-checkedAt<(birthValue===null?10000:30000))return birthValue;
 checkedAt=Date.now();birthPid=pid;birthValue=null;
 const cp=require('child_process'),ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const r=cp.spawnSync(ps,['-NoProfile','-NonInteractive','-Command',
  '$p=Get-Process -Id '+pid+' -ErrorAction Stop; if($p.ProcessName -eq "SpaceFreelancer-Win64-Shipping"){[DateTimeOffset]::new($p.StartTime).ToUnixTimeMilliseconds()}'],
  {encoding:'utf8',timeout:3500,windowsHide:true});
 if(r.status===0&&/^\d{13}$/.test(r.stdout.trim()))birthValue=Number(r.stdout.trim());
 return birthValue;
}
const instance=crypto.randomUUID();
function identify(old,s,pid,now,birth=null){
 const native=s.campaign_id;
 const known=(typeof native==='string'&&native.trim().length>0)||Number.isSafeInteger(native);
 const ids=s.led_ships.map(v=>v?.id);const unique=new Set(ids).size===ids.length;
 const anchors=Object.fromEntries(s.led_ships.filter(v=>unique&&v?.stance==='own'&&v.owner===''&&Number.isSafeInteger(v.id)&&v.class).map(v=>[v.id,[v.class,v.serial??null]]));
 const overlap=Object.keys(anchors).filter(k=>old?.anchors?.[k]!==undefined);
 const sameInstance=old?.pid===pid&&old.instance===instance;
 const missingBirth=!!(sameInstance&&birth===null&&old.birth!=null);
 const recoveredBirth=!!(sameInstance&&birth!==null&&old.birth==null);
 const consistent=unique&&overlap.length>=2&&overlap.every(k=>JSON.stringify(anchors[k])===JSON.stringify(old.anchors[k]));
 const sameProcess=old?.pid===pid&&(birth!==null?old.birth===birth||recoveredBirth:sameInstance);
 const sameRun=sameProcess&&now>=old.at&&now-old.at<=180000&&s.time>=old.time&&s.time-old.time<=3600;
 const individual=JSON.stringify(s.led_ships.filter(x=>x?.owner===''&&x.stance==='own').map(x=>[x.id,x.class??null,x.name??null]).sort((a,b)=>a[0]-b[0]));
 const uncertain=sameRun&&!old.known&&Object.keys(anchors).length<2&&old.individual===individual&&old.instance===instance;
 const key=known?hash(['native',native]):(sameRun&&consistent&&!old.known)||uncertain?old.key:hash(['local',crypto.randomUUID()]);
 // A missing process observation retains scope but must not authorize writes.
 const exact=!!(old&&old.key===key&&sameRun&&consistent&&!missingBirth);
 return {key,known,native:known?native:null,pid,birth:missingBirth&&key===old.key?old.birth:birth,birthConfirmed:birth!==null,instance,individual,anchors,time:s.time,at:now,continuous:exact,since:key===old?.key?old.since:now};
}
function select(base,s,pid,write){
 const fp=path.join(base,'red-scope.json'),old=read(fp);
 const c=identify(old,s,pid,Date.now(),processStart(pid));
 const dir=path.join(base,'sessions',c.key);fs.mkdirSync(dir,{recursive:true});
 const alias=path.join(dir,'ship-aliases.json');
 if(!fs.existsSync(alias))write(alias,[]);
 write(fp,c);return {...c,dir};
}
function once(base,id,v,action){
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))throw Error('Expected operation UUID');
 const dir=path.join(base,'operation-receipts');fs.mkdirSync(dir,{recursive:true});
 const f=path.join(dir,id+'.json'),key=hash([v.name,Object.entries(v.args||{}).sort(([a],[b])=>a.localeCompare(b))]);
 try{fs.writeFileSync(f,JSON.stringify({key,pending:true,at:Date.now()}),{flag:'wx'})}
 catch(e){if(e.code!=='EEXIST')throw e;const old=read(f);return old?.key===key?(old.result??{ok:false,error:'Uncertain result; no replay'}):{ok:false,error:'Operation ID conflict'}}
 return Promise.resolve().then(action).then(result=>{
  const t=f+'.tmp',pending=/timeout|timed out|uncertain|disconnected|no response/i.test(String(result?.error||''));
  fs.writeFileSync(t,JSON.stringify({key,pending,result,at:Date.now()}),{flag:'wx'});fs.renameSync(t,f);return result;
 });
}
module.exports={select,identify,current,once};
