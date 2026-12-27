'use strict';
// Never enrich native responses with inferred may_command or serial.
function personal(s,id){
 if(!Number.isSafeInteger(id)||id<=0||s?.your_name!=='RED'||s.you_lead?.whole_company!==true||
   !Number.isFinite(s.time)||!Number.isSafeInteger(s.player_ship?.id)||s.player_ship.id<=0||
   id===s.player_ship.id||!Array.isArray(s.led_ships))return null;
 const rows=s.led_ships.filter(x=>x?.id===id);
 if(rows.length!==1)return null;
 const v=rows[0];
 if(v.owner!==''||v.stance!=='own'||v.may_command===false)return null;
 // Some callers may render an omitted field as {has_may_command:false,may_command:null}.
 const absent=(!Object.hasOwn(v,'may_command')&&v.has_may_command!==true)||
   (v.has_may_command===false&&v.may_command===null);
 if(!absent&&v.may_command!==true)return null;
 if(v.has_may_command===false&&v.may_command===true)return null;
 return v;
}
function identifyShip(v){
 return v&&JSON.stringify([v.id,v.class??null,v.serial??null,v.name??null]);
}
function authorized(s,id,ctx,auto=false){
 if(!ctx.ready||!ctx.sameGame||!ctx.epoch||ctx.epoch!==ctx.requestEpoch||ctx.key!==ctx.requestKey||
    !ctx.key||ctx.age<0||!(ctx.age<=15000))return false;
 const ship=personal(s,id);
 if(!ship && !auto && Array.isArray(s?.led_ships)){
  // Retain explicitly granted company ships. Never use this path for omitted flags.
  const a=s.led_ships.filter(x=>x?.id===id),v=a[0];
  return a.length===1&&Number.isSafeInteger(id)&&id>0&&s.your_name==='RED'&&s.you_lead?.whole_company===true&&
   Number.isFinite(s.time)&&Number.isSafeInteger(s.player_ship?.id)&&s.player_ship.id>0&&id!==s.player_ship.id&&
   v?.may_command===true&&v.has_may_command!==false&&v.stance==='own'&&typeof v.owner==='string'&&v.owner.trim().length>0;
 }
 if(!ship)return false;
 if(!auto)return true;
 const grant=ctx.grant;
 return !!(ctx.continuous&&ship.class&&ctx.mode==='hybrid'&&grant?.epoch===ctx.epoch&&
   grant.key===ctx.key&&grant.ship===id&&grant.tag===identifyShip(ship));
}
module.exports={authorized,personal,identifyShip};
