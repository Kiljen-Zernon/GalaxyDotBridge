"""Read-only personal trade observer. Uses existing bridge state and verified save ledger.
No orders, no game modifications, no power or restart controls."""
import collections, datetime as dt, importlib.util, json, math, os, pathlib, subprocess, sys, time, tempfile
ROOT=pathlib.Path(__file__).resolve().parent
PERIOD=90
HEALTH=ROOT/'personal-trade-health.json'
HISTORY=ROOT/'personal-trade-history.json'
def read(p,default=None):
    try:return json.loads(p.read_text(encoding='utf-8-sig'))
    except (OSError,ValueError):return default
def atomic(p,d):
    with tempfile.NamedTemporaryFile('w',encoding='utf-8',dir=p.parent,prefix=p.name+'.',suffix='.tmp',delete=False) as f:
        json.dump(d,f,ensure_ascii=True,separators=(',',':')); tmp=pathlib.Path(f.name)
    try:os.replace(tmp,p)
    finally:
        if tmp.exists():tmp.unlink()
def utc():return dt.datetime.now(dt.timezone.utc).isoformat()
def parse(s):return dt.datetime.fromisoformat(s.replace('Z','+00:00')).timestamp()
def ledger_module():
    spec=importlib.util.spec_from_file_location('income_report',ROOT/'income-report.py')
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def getstate():
    node=os.environ.get('GALAXY_NODE','node')
    p=subprocess.run([node,str(ROOT/'commands.js'),'state','--raw'],cwd=ROOT,capture_output=True,encoding='utf-8',errors='replace',timeout=110,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if p.returncode:raise RuntimeError('State query failed: '+p.stdout.strip()[:300])
    x=json.loads(p.stdout)
    if not x.get('ok') or not x.get('state'):raise RuntimeError('No verified game state')
    return x['state']
import runpy
metrics=runpy.run_path(str(ROOT/'trade_sample.py'))
def personal(s):
    return s.get('stance')=='own' and s.get('owner')==''
def is_trader(s):
    order=(s.get('order') or '').casefold()
    return 'trade' in order or '\u0430\u0432\u0442\u043e\u0442\u043e\u0440\u0433\u043e\u0432\u043b' in order
def status_snapshot(state,prev,now):
    gt=float(state['time'])
    ships={str(s['id']):s for s in state.get('led_ships',[]) if personal(s)}
    points={p.get('sector',{}).get('id'):p for p in state.get('places',[]) if isinstance(p.get('ships'),list)}
    old=prev.get('ships',{})
    result={}
    for sid,s in ships.items():
        if not is_trader(s) and sid not in old:continue
        p=points.get(s.get('sector'));visible=p is not None
        enemies=sum(v.get('stance')=='hostile' for v in p['ships']) if visible else None
        sig=[s.get('sector'),s.get('doing'),s.get('cargo'),s.get('order')]
        prior=old.get(sid,{})
        since=prior.get('since_game',gt) if prior.get('signature')==sig else gt
        risk=[]
        if enemies:risk.append('hostiles_visible')
        if not visible:risk.append('sector_not_observed')
        if isinstance(s.get('hull'),(int,float)) and s['hull']<=50:risk.append('critical_hull')
        elif isinstance(s.get('hull'),(int,float)) and s['hull']<100:risk.append('damaged_hull')
        if isinstance(s.get('armor'),(int,float)) and s['armor']<100:risk.append('damaged_armor')
        if gt-since>=300 and is_trader(s):risk.append('unchanged_5_game_minutes_not_proven_idle')
        result[sid]={'id':s['id'],'name':s.get('name'),'class':s.get('class'),'sector':s.get('sector'),'sector_name':s.get('sector_name'),'order':s.get('order'),'doing':s.get('doing'),'cargo':s.get('cargo') or {},'cargo_free_m3':s.get('cargo_free_m3'),'hull':s.get('hull'),'armor':s.get('armor'),'shield':s.get('shield'),'visible_hostiles':enemies,'visibility':'observed_only' if visible else 'unknown','signature':sig,'since_game':since,'unchanged_game_seconds':round(gt-since,1),'risk':risk}
    missing=dict(prev.get('missing',{}))
    for sid,v in old.items():
        if sid not in ships and sid not in missing:missing[sid]={'id':v['id'],'name':v['name'],'last_sector':v['sector_name'],'first_missing_at':now,'status':'missing_not_confirmed_destroyed'}
    for sid in ships:missing.pop(sid,None)
    cash=state.get('player',{}).get('credits')
    reserve=math.ceil(cash/2) if isinstance(cash,(int,float)) and cash>=0 else None
    return result,missing,{'credits':cash,'red_spendable':state.get('player',{}).get('you_may_spend'),'proposed_minimum_reserve':reserve,'note':'Planning only; balance changes are not trade profit; no spending.'}
def monitor():
    status=read(ROOT/'status.json',{})
    if not status.get('joined') or not status.get('adapter') or time.time()-parse(status['updated'])>45:raise RuntimeError('Bridge disconnected or stale')
    state=getstate()
    c,folder=metrics['scope'](ROOT)
    if state.get('you_lead',{}).get('whole_company') is not True or state.get('time')!=c['time']:raise RuntimeError('Authority or snapshot changed')
    key=c['key'];hist=folder/'personal-trade-history.json'
    old=read(hist,{})
    if old.get('game_time',0)>state['time'] or old.get('session')!=key:old={}
    now=utc();ships,missing,funds=status_snapshot(state,old,now)
    fin=old.get('finance',{});error=None;summary={}
    try:
        fin=metrics['sample'](ledger_module(),c,fin,ships)
        summary=dict(fin['summary']);summary['save_age_seconds']=round(time.time()-fin['saved'])
    except Exception as exc:error=str(exc)[:240]
    summary['error']=error
    aliases={str(x['id']):x['alias'] for x in read(folder/'ship-aliases.json',[])}
    for v in state.get('led_ships',[]):
        k=str(v['id'])
        if k not in ships:continue
        ships[k]['alias']=aliases.get(k)
        ships[k].update(metrics['advise']({**v,**ships[k]},metrics['risk'](state,v),summary.get('per_ship',{}).get(k,{})))
    if metrics['scope'](ROOT)[0]['key']!=key:raise RuntimeError('Campaign changed')
    atomic(hist,dict(session=key,game_time=state['time'],ships=ships,missing=missing,finance=fin))
    losses=read(ROOT/'personal-trade-confirmed-losses.json',[])
    confirmed=[x for x in losses if x.get('session')==key or c['known'] and x.get('campaign_id')==c['native']]
    archived=[x for x in losses if x not in confirmed]
    result=dict(ok=True,updated=now,session=key,campaign_id=c.get('native'),game_time=state['time'],read_only=True,orders_sent=0,
        pid=os.getpid(),funds=funds,ships=list(ships.values()),missing=list(missing.values()),trade_finance=summary,
        confirmed_losses=confirmed,unassigned_historical_losses=archived,loss_note='Missing is not destroyed. No inferred replacement costs.')
    atomic(HEALTH,result);return result
def selftest():
    state={'time':500,'player':{'credits':50000,'you_may_spend':0},'led_ships':[{'id':1,'stance':'own','owner':'','order':'Autotrade','hull':100,'armor':100,'sector':7,'cargo':{'ore':10}},{'id':2,'stance':'own','owner':'FACTION','order':'Autotrade'}],'places':[{'sector':{'id':7},'ships':[{'stance':'hostile'}]}]}
    a,b,c=status_snapshot(state,{},'test');assert list(a)==['1'];assert a['1']['visible_hostiles']==1;assert c['proposed_minimum_reserve']==25000
    state['time']=850; a2,b2,c2=status_snapshot(state,{'ships':a},'test');assert 'unchanged_5_game_minutes_not_proven_idle' in a2['1']['risk']
    state['led_ships']=[];a3,b3,c3=status_snapshot(state,{'ships':a2},'test');assert b3['1']['status']=='missing_not_confirmed_destroyed'
    state['led_ships']=[{'id':1,'stance':'own','owner':'','order':'Autotrade','hull':45,'sector':8}];a4,b4,c4=status_snapshot(state,{'ships':a3,'missing':b3},'test');assert not b4;assert a4['1']['visible_hostiles'] is None;assert 'critical_hull' in a4['1']['risk']
    ledger_module().margin_test();print('8 personal monitor checks passed')
def watch():
    import msvcrt
    lock=open(ROOT/'personal-trade-monitor.lock','a+b')
    lock.seek(0)
    if not lock.read(1):lock.write(b'1');lock.flush()
    lock.seek(0)
    try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
    except OSError:return
    failures=0
    try:
        while True:
            try:monitor();failures=0
            except Exception as e:
                failures+=1
                atomic(HEALTH,{'ok':False,'updated':utc(),'read_only':True,'orders_sent':0,'error':str(e),'pid':os.getpid(),'consecutive_failures':failures})
                if failures>=4:time.sleep(30)
            time.sleep(PERIOD)
    finally:lock.seek(0);msvcrt.locking(lock.fileno(),msvcrt.LK_UNLCK,1);lock.close()
if __name__=='__main__':
    if '--selftest' in sys.argv:selftest()
    elif '--watch' in sys.argv:watch()
    else:print(json.dumps(monitor(),ensure_ascii=True))
