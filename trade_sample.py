"""Offline matching. Never infer net profit from cash or a reserved sale."""
import collections, math, re, unicodedata, mmap, pathlib, time
def norm(v):
    return ' '.join(unicodedata.normalize('NFKC',str(v)).casefold().replace('_',' ').split())
def item(row):
    m=re.fullmatch(r'[^:]*:\s*([0-9][0-9\s]*)\s+(.+)',str(row.get('what','')).strip())
    if not m:return None,None
    units=int(''.join(m[1].split()))
    return units,norm(m[2])
def match(lot,row):
    units,ware=item(row)
    return (row.get('kind')==4 and row['ship']==lot['ship'] and row['time']>lot['ledger_end']
            and units==lot['units'] and ware==norm(lot['ware']) and bool(ware)
            and math.isfinite(lot['purchase_cost']) and lot['purchase_cost']>0
            and math.isfinite(row['amount']) and row['amount']>0
            and abs(row['amount']-lot['sale_value'])<=0.01)
def reconcile(rows,pending,baseline,end,wall,ids):
    receipts=[r for r in rows if r['kind']==4 and r['amount']>0 and r['ship'] in ids and baseline<r['time']<=end]
    by_ship=collections.defaultdict(list)
    for i,lot in enumerate(pending):by_ship[lot['ship']].append((i,lot))
    links=collections.defaultdict(list); used=collections.Counter()
    for i,r in enumerate(receipts):
        for j,lot in by_ship[r['ship']]:
            if match(lot,r):links[i].append(j);used[j]+=1
    pairs={i:js[0] for i,js in links.items() if len(js)==1 and used[js[0]]==1}
    full=bool(rows) and min(r['time'] for r in rows)<=baseline
    per={}
    for sid in ids:
        ii=[i for i,r in enumerate(receipts) if r['ship']==sid]
        ok=[i for i in ii if i in pairs];gross=sum(receipts[i]['amount'] for i in ii)
        sales=sum(receipts[i]['amount'] for i in ok);cost=sum(pending[pairs[i]]['purchase_cost'] for i in ok)
        margin=sales-cost if ok else None
        def rate(t):return round(margin*3600/t,2) if full and ok and t>=60 else None
        per[str(sid)]=dict(sales_count=len(ii),gross_receipts=gross,matched_count=len(ok),
            unmatched_sales_count=len(ii)-len(ok),matched_receipts=sales,matched_cost=cost if ok else None,
            coverage=round(len(ok)/len(ii),4) if ii else None,revenue_coverage=round(sales/gross,4) if gross else None,
            matched_margin=margin,partial_margin_per_game_hour=rate(end-baseline),
            partial_margin_per_real_hour=rate(wall))
    return dict(per_ship=per,full_window=full,partial=True,game_seconds=end-baseline,real_seconds=wall,
        note='Gross receipts, observed cargo cost from quoted BuyPrice only. Excludes unmatched trades, expenses and losses. Not net profit.')
def advise(ship,risk,finance):
    free=ship.get('cargo_free_m3');capacity=ship.get('cargo_capacity_m3')
    fill=round(100*(1-free/capacity),1) if isinstance(free,(float,int)) and isinstance(capacity,(float,int)) and capacity>0 and 0<=free<=capacity else None
    risk_flags=set(ship.get('risk',[]))
    notes=[]
    if 'hostiles_visible' in risk_flags or 'danger' in risk.values():notes.append('Видна угроза. Проверить маршрут.')
    if risk_flags & {'critical_hull','damaged_armor','damaged_hull'}:notes.append('Проверить повреждения.')
    if risk.get('route') not in ('observed_clear','danger'):notes.append('Безопасность пути не подтверждена.')
    if fill is not None and fill<30:notes.append('Загрузка ниже 30%. Сравнить объёмы следующих рейсов.')
    rate=finance.get('partial_margin_per_game_hour')
    if rate is None or finance.get('matched_count',0)<3 or (finance.get('coverage') or 0)<.8:notes.append('Недостаточно данных для сравнения доходности.')
    elif rate<=0:notes.append('Неположительная наблюдаемая маржа. Проверить закупки и время рейса.')
    else:notes.append('Сопоставить маржу за час с другими кораблями того же класса.')
    return dict(fill_percent=fill,risk=risk,recommendations=notes)



import json
def scope(root):
    def load(n):return json.loads((root/n).read_text(encoding='utf-8-sig'))
    s,c=load('status.json'),load('red-scope.json')
    if not (re.fullmatch('[a-f0-9]{64}',c['key']) and s.get('scope')==c['key'] and s.get('joined') is True and
            s.get('adapter') is True and s['gamePid']==c['pid'] and 0<=time.time()*1000-s['verifiedAt']<=45000):
        raise RuntimeError('RED sample stale or changed')
    return c,root/'sessions'/c['key']
def guard(c,before,rows):
    if not c.get('continuous'):raise ValueError('Awaiting stable fleet observations')
    if not (c['since']<=before.st_mtime*1000<=time.time()*1000 and time.time()-before.st_mtime<=900):
        raise ValueError('Waiting for recent autosave inside current observation window')
    if not rows or max(r['time'] for r in rows)>c['time']+5:raise ValueError('Ledger outside live time')
    # Conservative cross-check: require at least two IDs from the stable live fleet.
    if len({str(r['ship']) for r in rows}&set(c['anchors']))<2:raise ValueError('Insufficient ledger / fleet overlap')
def risk(state,v):
    route=v.get('route_sectors')
    if not isinstance(route,list) or not route or not all(type(k) is int for k in route):return {'route':'unknown'}
    if route[0]!=v.get('sector'):route=[v.get('sector')]+route
    places={x.get('sector',{}).get('id'):x for x in state.get('places',[])}
    unknown=False
    for i,k in enumerate(route):
        p=places.get(k,{});s=p.get('sector',{});ships=p.get('ships')
        if s.get('stance')=='hostile' or isinstance(ships,list) and any(x.get('stance')=='hostile' for x in ships):return {'route':'danger'}
        if not isinstance(ships,list) or s.get('stance') not in ('own','friendly','neutral'):unknown=True
        if i+1<len(route) and route[i+1] not in (s.get('gates_to') or []):unknown=True
    return {'route':'unknown' if unknown else 'observed_clear'}
def all_order_income(rows, ids, end):
    """Actual income ledger receipts by ship, independent of order issuer."""
    begin=end-3600
    complete=bool(rows) and min(r['time'] for r in rows)<=begin
    ids={int(i) for i in ids}
    buckets={str(i):{'receipt_count':0,'gross_receipts':0,'by_kind':{}} for i in ids}
    unassigned=0
    for r in rows:
        if not begin<r['time']<=end or r['amount']<=0:continue
        if r['ship'] not in ids:
            if r['ship']<=0:unassigned+=r['amount']
            continue
        b=buckets[str(r['ship'])]; b['receipt_count']+=1; b['gross_receipts']+=r['amount']
        k=str(r['kind']); b['by_kind'][k]=b['by_kind'].get(k,0)+r['amount']
    for b in buckets.values():
        b['gross_receipts']=round(b['gross_receipts'],2)
        b['gross_credits_per_game_hour']=b['gross_receipts'] if complete else None
    return dict(full_window=complete,game_seconds=3600,window_start=begin,window_end=end,per_ship=buckets,unassigned_receipts=round(unassigned,2),note='Actual income receipts, NOT net profit. Current order is a separate observation; older receipts cannot establish income of a newly changed order.')
def sample(m,c,old,ships,now=time.time,fleet_ids=None):
    if not c.get('continuous'):raise ValueError('Continuity pending')
    files=[p for p in m.SAVES.glob('Sandbox_Auto*.sav') if re.fullmatch(r'Sandbox_Auto\d*\.sav',p.name)]
    if not files:raise ValueError('Waiting for autosave')
    f=max(files,key=lambda p:p.stat().st_mtime);st=f.stat()
    stamp=[f.name,st.st_size,st.st_mtime_ns]
    if now()-st.st_mtime>900:raise ValueError('Stale autosave')
    all_ids={int(i) for i in (fleet_ids if fleet_ids is not None else ships)}
    if old.get('stamp')==stamp and old.get('last_gt',0)<=c['time'] and set(old.get('fleet_ids',[]))==all_ids:return old
    path,before,rows,profit=m.read()
    if path!=f or [path.name,before.st_size,before.st_mtime_ns]!=stamp:raise ValueError('Save changed')
    guard(c,before,rows)
    end=max(r['time'] for r in rows);gt=c['time']
    if old.get('last_gt',0)>gt or old.get('end',0)>end or gt-old.get('baseline',gt)>86400 or old.get('saved',0)>before.st_mtime:old={}
    ids={int(i) for i in ships}|set(old.get('ids',[]))
    baseline=old.get('baseline',gt);start=old.get('start',before.st_mtime)
    current=m.lots_snapshot(path,before,ids,gt)
    def tag(x):return (x['ship'],x['ware'],x['units'],x['purchase_cost'],x['sale_value'])
    lots=list(old.get('lots',[]));previous={tuple(x) for x in old.get('active',[])}
    for lot in current:
        if tag(lot) not in previous:lots.append(lot)
    if len(lots)>4096:raise ValueError('Observation window too large')
    active={tag(lot) for lot in current}
    closed=[x for x in lots if tag(x) not in active]
    # Lower bound for rates is the stable save window; trade events are not a clock.
    summary=reconcile(rows,closed,baseline,gt,before.st_mtime-start,ids)
    summary['all_order_income']=all_order_income(rows,all_ids,end)
    summary.update(open_verified_lots=len(current),native_global_trade_profit=profit,saved_at=before.st_mtime,
        campaign_id=c.get('native'),continuity='native + observed' if c['known'] else 'session evidence only',ledger_end=end,
        matched_sales_count=sum(x['matched_count'] for x in summary['per_ship'].values()))
    return dict(stamp=stamp,baseline=baseline,start=start,last_gt=gt,end=end,saved=before.st_mtime,ids=list(ids),
        active=list(active),lots=lots,summary=summary,fleet_ids=sorted(all_ids))
