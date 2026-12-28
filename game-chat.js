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
function historyDelta(r,cursor){
 const history=r?.chat_so_far;
 if(!Array.isArray(history)){
  if(cursor===null)return {cursor,rows:null};
  const events=Array.isArray(r?.events)?r.events.filter(v=>v?.event==='chat'):[];
  const rows=historyDelta({chat_so_far:events},cursor).rows??[];
  return {cursor,rows}; // cursor advances on full history, so late lines are not skipped
 }
 const valid=history.filter(v=>v&&Number.isSafeInteger(v.line)&&v.line>0);
 if(!valid.length)return {cursor:cursor??0,rows:[]};
 const latest=Math.max(...valid.map(v=>v.line));
 // First snapshot is the handshake baseline, never replay historical commands.
 if(cursor===null||latest<cursor)return {cursor:latest,rows:[]};
 const rows=[];
 for(const v of valid.sort((a,b)=>a.line-b.line)){
  if(v.line<=cursor||v.from!=='the player'||v.may_command!==true||v.overheard===true||v.to==='other')continue;
  if(typeof v.text!=='string'||!v.text.trim()||v.text.length>400)continue;
  const raw=v.text.trim(),explicitAddressed=v.to==='you'||pref.test(raw);
  const text=raw.replace(pref,'').trim();if(!text)continue;
  rows.push({text,source:'native_authorized_player_chat',addressed:'history',nativeId:'history:'+v.line,explicitAddressed});
 }
 return {cursor:latest,rows};
}
function tokenize(t){
 const out=[];let word='',quote=null;for(const c of t){if(quote){if(c===quote){quote=null}else word+=c;}else if(c==='"'||c==="'"){quote=c}else if(/\s/u.test(c)){if(word){out.push(word);word=''}}else word+=c;}
 if(quote)throw Error('Незакрытая кавычка');if(word)out.push(word);return out;
}
function parse(text,build){
 let t=text.trim().replace(/\s+/g,' ').replace(/[.!?]+$/,'');
 if(/^(?:привет|при[её]м,? как слышно)$/iu.test(t))return {type:'ping'};
 if(/^(?:доложи(?: мне)? обстановку|какая обстановка|как обстановка|что происходит|что нового|как (?:твои )?дела|как (?:ид[её]т )?торговля|доложи|дай (?:мне )?(?:отч[её]т|доклад)|расскажи об обстановке)$/iu.test(t))return {type:'summary',name:'state',args:{}};
 if(/^(?:сколько (?:у нас |у меня )?(?:денег|кредитов)|сколько (?:на сч[её]те|заработали)|какой баланс|какой (?:у нас )?бюджет|покажи баланс|финансы)$/iu.test(t))return {type:'money',name:'state',args:{}};
 if(/^(?:как флот|доложи по флоту|как корабли|сколько (?:у нас |у тебя )?кораблей|все ли корабли целы|есть ли поврежд[её]нные (?:корабли|дроны)|кто сейчас торгует|что делают корабли)$/iu.test(t))return {type:'fleet',name:'state',args:{}};
 if(/^(?:кто ты|ты кто|как тебя зовут)$/iu.test(t))return {type:'identity'};
 if(/^(?:спасибо(?: тебе)?|благодарю|молодец)$/iu.test(t))return {type:'thanks'};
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
function plural(n,a,b,c){
 const x=Math.abs(n)%100,y=x%10;return x>=11&&x<=14?c:y===1?a:y>=2&&y<=4?b:c;
}
function spokenMoney(v){
 if(!Number.isFinite(v))return 'неизвестная сумма';
 const n=Math.max(0,Math.round(v)),m=Math.floor(n/1000000),k=Math.floor(n%1000000/1000);
 if(n<10000)return n+' '+plural(n,'кредит','кредита','кредитов');
 const words=[];if(m)words.push(m+' '+plural(m,'миллион','миллиона','миллионов'));
 if(k)words.push(k+' '+plural(k,'тысяча','тысячи','тысяч'));
 return 'примерно '+words.join(' ')+' кредитов';
}
function spokenState(s,p){
 const ships=Array.isArray(s.led_ships)?s.led_ships:[],traders=ships.filter(x=>/автоторговля|auto.?trade/i.test(x.order??''));
 const damaged=ships.filter(x=>Number.isFinite(x.hull)&&x.hull<100||Number.isFinite(x.armor)&&x.armor<100);
 const known=ships.filter(x=>Number.isFinite(x.hull)&&Number.isFinite(x.armor));
 const count=ships.length+' '+plural(ships.length,'корабль','корабля','кораблей');
 const money='На счёте компании '+spokenMoney(s.player?.credits)+'.';
 if(p.type==='money')return money+' Торговый баланс меняется с каждой закупкой и продажей.';
 const condition=damaged.length?'Требуют ремонта: '+damaged.length+'.':known.length===ships.length&&ships.length?'Корпусы и броня целы.':'Не все показатели доступны.';
 const intro=p.type==='fleet'?'Докладываю по флоту.':'Обстановка следующая.';
 return intro+' Под моим управлением '+count+'. На автоторговле: '+traders.length+'. '+condition+' '+money;
}
function short(r,p){
 if(!r?.ok)return 'Не выполнено: '+String(r?.error??r?.message??'игра не подтвердила команду').slice(0,170);
 const s=r.state??{};
 if(['summary','fleet','money'].includes(p.type))return spokenState(s,p);
 if(p.type==='missions'){const m=r.missions??{};return 'Активных заданий: '+(m.active?.length??0)+', доступных предложений: '+(m.offers?.filter(x=>x.can_take_now).length??0)+', свободных слотов: '+(m.slots_free??'?')+'.'}
 if(p.type==='ship'){const a=s.led_ships?.find(x=>x.id===p.ship);return a?('#'+a.id+' '+a.name+' · '+a.sector_name+' · корпус '+a.hull+'%, щит '+a.shield+'%. '+(a.doing??a.order??'')).slice(0,220):'Корабль не найден среди переданных мне.'}
 return String(r.note??r.ship?.order??r.reply??r.message??'Приказ принят игрой.').slice(0,220)
}
function setup(base,build){
 let historyCursor=null;
 const inboundShapes={};
 let lastInbound=null;
 function noteShapes(response){
  for(const bucket of ['events','log']){
   for(const e of Array.isArray(response?.[bucket])?response[bucket]:[]){
    if(!e||typeof e!=='object')continue;
    const t=String(e.event??e.type??e.kind??'untyped').slice(0,48);
    const nested=[e.line,e.chat,e.message].find(v=>v&&typeof v==='object'&&!Array.isArray(v));
    const sig=JSON.stringify({bucket,type:t,fields:Object.keys(e).sort(),nestedFields:nested?Object.keys(nested).sort():[],addressed:['you','open','other'].includes(nested?.to??e.to)?(nested?.to??e.to):null,may_command:nested?.may_command??e.may_command??null,overheard:nested?.overheard??e.overheard??null});
    if(Object.keys(inboundShapes).length<40||Object.hasOwn(inboundShapes,sig))inboundShapes[sig]=(inboundShapes[sig]??0)+1;
    lastInbound=new Date().toISOString();
   }
  }
 }

 const file=path.join(base,'game-chat-inbox.json'),health=path.join(base,'game-chat-health.json');let rows=[],last=0,ever=0,ignored=0,seen=new Map(),pending=[],running=false,lastHealth=0;
 try{const old=JSON.parse(fs.readFileSync(file,'utf8'));if(Array.isArray(old))rows=old.slice(-100)}catch{}
 let recovered=false;
 for(const row of rows){if(row.key)seen.set(row.key,row.receivedMs??0);last=Math.max(last,row.receivedMs??0);
  if(['processing','received'].includes(row.status)){row.status='review';row.recovery='Bridge restarted; verify actual game state, do not replay';recovered=true;}
 }
 ever=rows.length;if(recovered)save();
 function save(){const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(rows.slice(-100)),{flag:'wx'});fs.renameSync(tmp,file)}
 function stat(error){if(!error&&Date.now()-lastHealth<15000)return;lastHealth=Date.now();const tmp=health+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify({ok:!error,updated:new Date().toISOString(),accepted:ever,waiting:pending.length,reviews:rows.filter(x=>x.status==='review').length,lastChat:last?new Date(last).toISOString():null,historyCursor,lastInbound,inboundShapes,error:error??null}),{flag:'wx'});fs.renameSync(tmp,health)}
 function capture(r){
  noteShapes(r);
  const h=historyDelta(r,historyCursor);historyCursor=h.cursor;
  for(const e of h.rows??(historyCursor===null?extract(r):[])){
   const now=Date.now(),key=crypto.createHash('sha256').update((e.nativeId??'')+'\0'+e.text).digest('hex');
   if(seen.has(key)&&(e.nativeId!==null||now-seen.get(key)<30000)){ignored++;continue;}
   if(pending.length>=20)continue;
   seen.set(key,now);last=now;ever++;
   const row={id:crypto.randomUUID(),key,text:e.text,source:e.source,addressed:e.addressed,nativeId:e.nativeId,explicitAddressed:e.explicitAddressed??true,receivedMs:now,status:'received'};rows.push(row);rows=rows.slice(-100);pending.push(row);save();
  }
 }
 async function processOne(perform){
  if(running||!pending.length)return;running=true;const row=pending.shift();row.status='processing';save();
  let answer;try{
   const p=parse(row.text,build);
   if(p.type==='order'&&row.addressed==='history'&&!row.explicitAddressed){row.status='review';answer='Для игрового приказа напишите RED и команду, пожалуйста.';}
   else if(p.type==='ping')answer='Слышу тебя, капитан. Я на связи.';
   else if(p.type==='identity')answer='Я Рэд, твой помощник по флоту и экономике. Слежу за торговцами и могу докладывать обстановку.';
   else if(p.type==='thanks')answer='Пожалуйста, капитан. Продолжаю работу.';
   else if(p.type==='help')answer='Команды: статус, флот, миссии, корабль 1234; 1234 торгуй; 1234 лети сектор 42; команда dock 1234 567. Для покупок укажи точную сумму.';
   else if(p.type==='unsupported'){row.status='review';answer='Принял, капитан. Передаю вопрос на подробный разбор. Ответ может прийти позже.';}
   else if(p.type==='review'){row.status='review';answer='Принял, капитан. Проверю обстановку и отвечу подробнее. Пока приказ не отдаю.';}
   else {const req=p.req??{name:p.name,args:p.args};const r=await perform(req.name,req.args);row.status=r?.ok?'done':'refused';answer=short(r,p);row.result={ok:!!r?.ok,error:r?.error??null,order:r?.ship?.order??null}}
   if(row.status==='processing')row.status='done';
  }catch(e){row.status='refused';answer='Не выполнено: '+String(e.message).slice(0,170);}
  row.reply=answer;row.completedMs=Date.now();save();
  try{const reply=await perform('say',{text:answer.slice(0,230)});row.replySent=reply?.ok===true;save();}catch{row.replySent=false;save()}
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
  const prev={chat_so_far:[{line:1,from:'the player',may_command:true,text:'RED 1234 торгуй'},{line:2,from:'you',may_command:false,text:'ok'}]};
 const base=historyDelta(prev,null);assert.equal(base.cursor,2);assert.equal(base.rows.length,0);
 const next={chat_so_far:[...prev.chat_so_far,{line:3,from:'the player',may_command:true,text:'RED пинг'},{line:4,from:'NPC',may_command:true,text:'RED 1234 торгуй'},{line:5,from:'the player',may_command:false,text:'RED 1234 торгуй'},{line:6,from:'the player',may_command:true,text:'1234 торгуй'}]};
 const checked=historyDelta(next,base.cursor);assert.equal(checked.cursor,6);assert.equal(checked.rows.length,2);assert.equal(checked.rows[0].text,'пинг');assert.equal(checked.rows[0].explicitAddressed,true);assert.equal(checked.rows[1].explicitAddressed,false);assert.equal(historyDelta(next,checked.cursor).rows.length,0);assert.equal(historyDelta(prev,checked.cursor).rows.length,0);assert.equal(historyDelta({chat_so_far:[{line:9,from:'the player',may_command:true,to:'other',text:'RED статус'}]},8).rows.length,0);
  assert.equal(parse('Доложи обстановку',build).type,'summary');
 assert.equal(parse('сколько денег',build).type,'money');
 assert.equal(parse('как флот',build).type,'fleet');
 assert.equal(parse('спасибо',build).type,'thanks');
 assert.equal(parse('кто ты',build).type,'identity');
 const msg=spokenState({player:{credits:7854266},led_ships:[{hull:100,armor:100,order:'Автоторговля'}]}, {type:'summary'});
 assert(msg.includes('1 корабль')&&msg.includes('7 миллионов 854 тысячи кредитов')&&msg.includes('Корпусы и броня целы'));
 const immediate=historyDelta({events:[{event:'chat',line:8,from:'the player',may_command:true,text:'RED пинг'}]},7);
 assert.equal(immediate.cursor,7);assert.equal(immediate.rows[0].nativeId,'history:8');
 assert.equal(historyDelta({events:[{event:'chat',line:8,from:'NPC',may_command:true,text:'RED пинг'}]},7).rows.length,0);
 console.log('Chat history, conversational intents and spoken summaries passed; no live orders');
}
module.exports={setup,extract,parse,selftest};
if(require.main===module)selftest(require('./commands').build).catch(e=>{console.error(e);process.exitCode=1});
