'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process'),crypto=require('crypto');
function gamePid(){
 const p=cp.spawnSync('tasklist.exe',['/FI','IMAGENAME eq SpaceFreelancer-Win64-Shipping.exe','/FO','CSV','/NH'],{encoding:'utf8',windowsHide:true,timeout:2500});
 if(p.status!==0)return null;
 const ids=[...p.stdout.matchAll(/^"SpaceFreelancer-Win64-Shipping.exe","(\d+)"/gim)];
 return ids.length===1?Number(ids[0][1]):null;
}
function setup({base,call,invalidate,onVerified=()=>{},game=gamePid,clock=Date.now,write,notify}){
 const intent=path.join(base,'red-intent.json');
 const enabled=()=>{try{return JSON.parse(fs.readFileSync(intent,'utf8')).enabled===true}catch{return false}};
 let lastDetach=null;
 let at=0,pid=null,seated=false,caps=null,next=0,failures=0,reason='Waiting for connect',epoch=crypto.randomUUID(),last=null;
 const ready=()=>enabled()&&seated&&at>0&&clock()>=at&&clock()-at<45000;
 function clear(msg,detach=false){
  at=0;reason=msg;invalidate();
  if(detach){lastDetach={at:new Date(clock()).toISOString(),reason:msg,gamePid:pid};caps=null;seated=false;last=null;epoch=crypto.randomUUID()}
  notify();
 }
 function delay(msg,detach=false){
  next=clock()+Math.min(120000,5000*2**Math.min(5,failures++));clear(msg,detach);
  return {ok:false,error:msg};
 }
 function flags(value,why){write(intent,{enabled:value,why,at:clock()})}
 function revoked(r){return /not RED|released|revoked|kicked|отозван|освобожд[её]н/i.test(String(r?.error??r?.message??''))}
 function revoke(r){
  if(pid&&game()===pid){flags(false,'RED withdrawn in current game');clear('RED withdrawn; explicit connect required',true)}
  else delay('Game changed',true);
 }
 function accept(r){
  const s=r?.state;
  if(!enabled()||!seated||r?.ok!==true||s?.your_name!=='RED'||s?.you_lead?.whole_company!==true||
     !Number.isSafeInteger(s?.player_ship?.id)||!Array.isArray(s.led_ships)||!Number.isFinite(s.time)){
   if(revoked(r))revoke(r);else delay(r?.error||'RED or company authority unverified');
   return false;
  }
  if(last&&(s.time<last.time||s.campaign_id!==last.campaign_id)){epoch=crypto.randomUUID();invalidate()}
  if(onVerified(s,pid)){epoch=crypto.randomUUID();invalidate()}
  last={time:s.time,campaign_id:s.campaign_id};
  at=clock();next=at+25000;failures=0;reason=null;notify();return true;
 }
 async function probe(explicit=false){
  if(explicit&&!enabled()){flags(true,'explicit connect');next=0}
  if(!enabled())return {ok:false,error:'Awaiting explicit connect'};
  if(!explicit&&clock()<next)return {ok:ready(),error:reason};
  try{
   const current=game();
   if(!current)return delay('Game process check unavailable; retrying without abandoning seat');
   if(current!==pid){clear('Game changed',true);pid=current}
   let joinedResult=null;
   if(!seated){
    const p=await call('pilots',{}),red=Array.isArray(p?.pilots)?p.pilots.filter(x=>x.name==='RED'):[];
    const seat=red[0];
    if(p?.ok!==true||red.length!==1||seat.free_to_take!==true||seat.invited===false||seat.allowed===false||seat.occupied===true||!Number.isSafeInteger(seat.seat)||seat.seat<0)return delay('Waiting for available invited RED');
    if(!enabled()||game()!==pid)return delay('Session changed',true);
    joinedResult=await call('take_pilot',{pilot:'RED',seat:seat.seat});
    if(joinedResult?.ok!==true)return delay(joinedResult?.error||'RED refused');
    seated=true;caps=Object.fromEntries(Object.entries(joinedResult).filter(([k])=>/order|allow|capabilit/i.test(k)));
   }
   const r=await call('state',{pilot:'RED'});
   const after=game();
   if(!after)return delay('Game process check unavailable after state; retrying without abandoning seat');
   if(after!==pid)return delay('Game changed during check',true);
   if(!accept(r))return {ok:false,error:reason};
   return {...(joinedResult||{ok:true,already_joined:true}),capabilities:caps};
  }catch(e){return delay(e.message)}
 }
 async function release(online){
  flags(false,'explicit disconnect');const mine=seated&&online&&pid&&game()===pid;
  clear('Explicitly disconnected',true);
  if(!mine)return {ok:true,stopped:true,released:false};
  const r=await call('release_pilot',{pilot:'RED'});return {...r,stopped:true,released:r?.ok===true};
 }
 return {probe,ready,accept,release,enabled,revoked,revoke,delay,
  due:()=>enabled()&&clock()>=next,
  snapshot:()=>({verifiedAt:at||null,gamePid:pid,epoch,nextProbe:next,failures,reason,lastDetach,desired:enabled()}),
  sameGame:()=>ready()&&pid===game(),caps:()=>caps,epoch:()=>epoch};
}
function watcher(base,launch=cp.spawn,clock=Date.now){
 let proc=null,next=0,error=null;
 function ensure(){
  if(proc||clock()<next)return;
  next=clock()+120000;
  try{
   const h=JSON.parse(fs.readFileSync(path.join(base,'personal-trade-health.json'),'utf8'));
   if(Number.isSafeInteger(h.pid)&&h.pid>0&&clock()-Date.parse(h.updated)<150000){process.kill(h.pid,0);return}
  }catch{}
  const py=(process.env.GALAXY_PYTHON||'python');
  try{
   const p=proc=launch(py,['-B',path.join(base,'personal-trade-monitor.py'),'--watch'],{cwd:base,stdio:'ignore',windowsHide:true});
   error=null;p.on('error',e=>{error=e.message});
   p.once('close',code=>{if(proc===p){proc=null;error=error||'monitor exit '+code;next=clock()+(code===0?120000:30000)}});
  }catch(e){error=e.message;proc=null}
 }
 return {ensure,info:()=>({pid:proc?.pid||null,error})};
}
module.exports={setup,watcher};
