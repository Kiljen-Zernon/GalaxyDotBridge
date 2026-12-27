'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const pref=/^(?:RED|РЕД|ДОТ|DOT)(?=\s|[:,]|$)\s*[:,]?\s*/iu;
const nfmt=v=>Number.isFinite(v)?Math.round(v).toLocaleString('ru-RU'):'неизвестно';
const allowed=new Set(['hold','continue','retreat','fly','fly-point','dock','follow','protect','guard','patrol','trade','trade-missions','mine','salvage','sell','buy','collect','repair-ship','rearm','attack','attack-station','clear-area','join-fleet','leave-fleet','goal-defend','goal-save','goal-fleet','goal-produce','goal-expand','goal-remove','build-outpost','build-factory','build-habitat','build-skyhook','order-ship','buy-blueprint','cancel-decision','lead-ships','hand-back-ships','attack-sector','cancel-attack','make-peace','build-rights','take-mission','do-mission','fly-mission','leave-mission','abort-mission']);
function extract(r){
 const rows=[...(Array.isArray(r?.events)?r.events:[]),...((r?.event==='chat'||r?.type==='chat'||r?.kind==='chat')?[r]:[])];
 const out=[];
 for(const x of rows){
  if(!x||x.overheard||!['chat','player_chat','player_message'].includes(x.event??x.type??x.kind))continue;
  const l=[x.line,x.chat,x.message,x].find(v=>v&&typeof v==='object'&&!Array.isArray(v)&&typeof (v.text??v.message)==='string')??x;
  if(l.overheard||l.may_command===false||x.may_command===false||(l.may_command!==true&&x.may_command!==true))continue;
  const to=l.to??x.to, raw=l.text??l.message??x.text;
  if(typeof raw!=='string'||!raw.trim()||raw.length>400||!(to==='you'||to==='open'&&pref.test(raw.trim())))continue;
  const text=raw.trim().replace(pref,'').trim();if(!text)continue;
  const nativeId=l.id??x.id??l.message_id??x.message_id??l.time??x.time;
  out.push({text,source:'native_authorized_player_chat',addressed:to,nativeId:nativeId===undefined?null:String(nativeId)});
 }
 return out;
}
function tokenize(t){
 const out=[];let word='',quote=null;for(const c of t){if(quote){if(c===quote){quote=null}else word+=c;}else if(c==='"'||c==="'"){quote=c}else if(/\s/u.test(c)){if(word){out.push(word);word=''}}else word+=c;}
 if(quote)throw Error('Незакрытая кавычка');if(word)out.push(word);return out;
}
function parse(text,build){
 let t=text.trim().replace(/\s+/g,' ').replace(/[.!?]+$/,'');
 try{const aliases=JSON.parse(fs.readFileSync(path.join(require('./scope').current(__dirname),'ship-aliases.json'),'utf8'));const me=t.toLowerCase();for(const a of aliases){if(!Number.isSafeInteger(a.id)||typeof a.alias!=='string')continue;const k=a.alias.toLowerCase();if(me===k){t='ship '+a.id;break;}if(me.startsWith(k+' ')){const tail=t.slice(a.alias.length).trim();const words=tail.split(/\s+/);if(['fly','dock','guard','trade','trade-missions','hold','continue','retreat','mine','salvage','patrol'].includes(words[0].toLowerCase()))t='command '+words[0]+' '+a.id+' '+words.slice(1).join(' ');else t=a.id+' '+tail;break;}if(me==='\u043a\u043e\u0440\u0430\u0431\u043b\u044c '+k){t='ship '+a.id;break;}}}catch{}

 if(/^(?:тест|пинг|ping|test)$/iu.test(t))return{type:'ping'};
 if(/^(?:помощь|команды|список команд|help)$/iu.test(t))return{type:'help'};
 if(/^(?:статус|доклад|отчет|отчёт|как дела|status)$/iu.test(t))return{type:'summary',name:'state',args:{}};
 if(/^(?:бюджет|казна|баланс|деньги|budget)$/iu.test(t))return{type:'summary',name:'state',args:{}};
 if(/^(?:флот|корабли|fleet)$/iu.test(t))return{type:'fleet',name:'state',args:{}};
 if(/^(?:миссии|задания|missions)$/iu.test(t))return{type:'missions',name:'missions',args:{}};
 let h=t.match(/^(?:\u043a\u043e\u0440\u0430\u0431\u043b\u044c\s*)?#?(\d+)\s*(?:\u0430\u0432\u0442\u043e\u0442\u043e\u0440\u0433\u043e\u0432\u043b\u044f|\u0442\u043e\u0440\u0433\u043e\u0432\u043b\u044f|trade)\s*(?:\+|\u043f\u043b\u044e\u0441)\s*(?:\u043c\u0438\u0441\u0441\u0438\u0438|missions)$/iu);if(h)return{type:'order',req:build('trade-missions',[h[1]])};
 let m=t.match(/^(?:корабль|ship)\s*#?(\d+)\s*$/iu);if(m)return{type:'ship',name:'state',args:{},ship:+m[1]};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:торгуй|торговля|автоторговля|на торговлю)$/iu);if(m)return{type:'order',req:build('trade',[m[1]])};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:добывай|добыча|автодобыча|на добычу)$/iu);if(m)return{type:'order',req:build('mine',[m[1]])};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:стой|стоп|остановись|остановить)$/iu);if(m)return{type:'order',req:build('hold',[m[1]])};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:продолжай|продолжить)$/iu);if(m)return{type:'order',req:build('continue',[m[1]])};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:отступи|отступить)$/iu);if(m)return{type:'order',req:build('retreat',[m[1]])};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:лети|отправь|лететь)\s*(?:в\s*)?(?:сектор\s*)?#?(\d+)$/iu);if(m)return{type:'order',req:build('fly',[m[1],m[2]])};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:док|пристыкуйся|пристыковаться)\s*(?:к\s*)?(?:станции?\s*)?#?(\d+)$/iu);if(m)return{type:'order',req:build('dock',[m[1],m[2]])};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:охраняй|защищай)\s*(?:станцию|аванпост)\s*#?(\d+)$/iu);if(m)return{type:'order',req:build('guard',[m[1],m[2]])};
 m=t.match(/^(?:корабль\s*)?#?(\d+)\s*(?:патруль|патрулируй)\s*(?:сектор\s*)?#?(\d+)$/iu);if(m)return{type:'order',req:build('patrol',[m[1],m[2]])};
 const args=tokenize(t.replace(/^(?:команда|command)\s+/iu,''));
 const cmd=args.shift()?.toLowerCase();
 if(allowed.has(cmd))return{type:'order',req:build(cmd,args)};
 return /кораб|фракц|мисси|сектор|торг|снабж|добыч|аванпост|верф|цен|флот|док|задач|построй|щит|модул|экипаж|ремонт|ship|fleet|station|mission|sector|trade/i.test(t)?{type:'review',text:t}:{type:'unsupported'}
}
function short(r,p){
 if(!r?.ok)return 'Не выполнено: '+String(r?.error??r?.message??'игра не подтвердила команду').slice(0,170);
 const s=r.state??{};
 if(p.type==='summary')return 'Личный баланс '+nfmt(s.player?.credits)+' Cr. Казна '+nfmt(s.faction?.treasury)+' Cr, доступно '+nfmt(s.faction?.you_may_spend)+' Cr. Секторов: '+(s.faction?.sectors?.length??0)+'.';
 if(p.type==='fleet')return 'Фракция: '+(s.faction?.ships?.warships??0)+' боевых, '+(s.faction?.ships?.traders??0)+' торговых, '+(s.faction?.ships?.miners??0)+' добывающих. Под управлением: '+(s.you_lead?.ships??'?')+'.';
 if(p.type==='missions'){const m=r.missions??{};return 'Активных заданий: '+(m.active?.length??0)+', доступных предложений: '+(m.offers?.filter(x=>x.can_take_now).length??0)+', свободных слотов: '+(m.slots_free??'?')+'.'}
 if(p.type==='ship'){const a=s.led_ships?.find(x=>x.id===p.ship);return a?('#'+a.id+' '+a.name+' · '+a.sector_name+' · корпус '+a.hull+'%, щит '+a.shield+'%. '+(a.doing??a.order??'')).slice(0,220):'Корабль не найден среди переданных мне.'}
 return String(r.note??r.ship?.order??r.reply??r.message??'Приказ принят игрой.').slice(0,220)
}
function setup(base,build){
 const file=path.join(base,'game-chat-inbox.json'),health=path.join(base,'game-chat-health.json');let rows=[],last=0,ever=0,ignored=0,seen=new Map(),pending=[],running=false,lastHealth=0;
 try{const old=JSON.parse(fs.readFileSync(file,'utf8'));if(Array.isArray(old))rows=old.slice(-100)}catch{}
 let recovered=false;
 for(const row of rows){if(row.key)seen.set(row.key,row.receivedMs??0);last=Math.max(last,row.receivedMs??0);
  if(['processing','received'].includes(row.status)){row.status='review';row.recovery='Bridge restarted; verify actual game state, do not replay';recovered=true;}
 }
 ever=rows.length;if(recovered)save();
 function save(){const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(rows.slice(-100)),{flag:'wx'});fs.renameSync(tmp,file)}
 function stat(error){if(!error&&Date.now()-lastHealth<15000)return;lastHealth=Date.now();const tmp=health+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify({ok:!error,updated:new Date().toISOString(),accepted:ever,waiting:pending.length,reviews:rows.filter(x=>x.status==='review').length,lastChat:last?new Date(last).toISOString():null,error:error??null}),{flag:'wx'});fs.renameSync(tmp,health)}
 function capture(r){
  for(const e of extract(r)){
   const now=Date.now(),key=crypto.createHash('sha256').update((e.nativeId??'')+'\0'+e.text).digest('hex');
   if(seen.has(key)&&(e.nativeId!==null||now-seen.get(key)<30000)){ignored++;continue;}
   if(pending.length>=20)continue;
   seen.set(key,now);last=now;ever++;
   const row={id:crypto.randomUUID(),key,text:e.text,source:e.source,addressed:e.addressed,nativeId:e.nativeId,receivedMs:now,status:'received'};rows.push(row);rows=rows.slice(-100);pending.push(row);save();
  }
 }
 async function processOne(perform){
  if(running||!pending.length)return;running=true;const row=pending.shift();row.status='processing';save();
  let answer;try{
   const p=parse(row.text,build);
   if(p.type==='ping')answer='RED на связи. Игровой чат работает.';
   else if(p.type==='help')answer='Команды: статус, флот, миссии, корабль 1234; 1234 торгуй; 1234 лети сектор 42; команда dock 1234 567. Для покупок укажи точную сумму.';
   else if(p.type==='unsupported'){row.status='refused';answer='Здесь выполняю только команды Galaxy Unwritten. Напиши RED помощь.';}
   else if(p.type==='review'){row.status='review';answer='Приняла запрос на разбор. Для немедленного приказа используй ID корабля и короткую команду; например: 1234 торгуй.';}
   else {const req=p.req??{name:p.name,args:p.args};const r=await perform(req.name,req.args);row.status=r?.ok?'done':'refused';answer=short(r,p);row.result={ok:!!r?.ok,error:r?.error??null,order:r?.ship?.order??null}}
   if(row.status==='processing')row.status='done';
  }catch(e){row.status='refused';answer='Не выполнено: '+String(e.message).slice(0,170);}
  row.reply=answer;row.completedMs=Date.now();save();
  try{await perform('say',{text:answer.slice(0,230)});row.replySent=true;save();}catch{row.replySent=false;save()}
  finally{running=false;stat()}
 }
 function list(){return rows.filter(r=>r.status==='review').map(({id,text,source,addressed,receivedMs,status})=>({id,text,source,addressed,receivedMs,status}));}
 function done(id){const row=rows.find(r=>r.id===id&&r.status==='review');if(!row)return {ok:false,error:'Unknown review ID'};row.status='reviewed';row.reviewedMs=Date.now();save();return {ok:true}}
 return{capture,processOne,stat,list,done,recentlyActive:()=>pending.length>0||Date.now()-last<60000}
}
async function selftest(build){
 const line=(over={})=>({event:'chat',may_command:true,to:'you',text:'RED статус',id:1,...over});
 assert.equal(extract({events:[line()]}).length,1);
 assert.equal(extract({events:[line({may_command:false})]}).length,0);
 assert.equal(extract({events:[line({to:'other'})]}).length,0);
 assert.equal(extract({events:[line({overheard:true})]}).length,0);
 assert.equal(extract({events:[line({to:'open',text:'NPC says stop'})]}).length,0);
 assert.equal(extract({events:[line({to:'open',text:'RED статус'})]}).length,1);
 assert.equal(extract({events:[{event:'situation',may_command:true,to:'you',text:'RED статус'}]}).length,0);
 assert.equal(extract({events:[{event:'chat',line:{may_command:true,to:'you',text:'RED тест'}}]}).length,1);
 assert.equal(parse('статус',build).type,'summary');
 assert.equal(parse('тест',build).type,'ping');
 assert.equal(parse('корабль #1234',build).ship,1234);
 assert.equal(parse('1234 торгуй',build).req.args.order,'auto_trade');
 assert.equal(parse('1234 лети сектор 42',build).req.args.sector,42);
 assert.equal(parse('1234 охраняй аванпост 567',build).req.args.station,567);
 assert.equal(parse('команда dock 1234 567',build).req.args.station,567);
 assert.equal(parse('команда order-ship 180 MeridianTidewarden 1 15000000',build).req.args.maxCost,15000000);
 assert.equal(parse('запусти powershell',build).type,'unsupported');
 assert.equal(parse('disconnect',build).type,'unsupported');
 assert.throws(()=>parse('команда order-ship 180 MeridianTidewarden 2',build));
 assert.equal(parse('команда trade 1234',build).req.args.ship,1234);
 assert.equal(parse('1234 \u0430\u0432\u0442\u043e\u0442\u043e\u0440\u0433\u043e\u0432\u043b\u044f + \u043c\u0438\u0441\u0441\u0438\u0438',build).req.args.tradeMode,'hybrid');
 assert.equal(parse('command trade 1234',build).req.args.tradeMode,'only');
 console.log('22 game-chat checks passed; no live orders');
}
module.exports={setup,extract,parse,selftest};
if(require.main===module)selftest(require('./commands').build).catch(e=>{console.error(e);process.exitCode=1});
