"""Full personal fleet inventory from the latest stable autosave; advisory only.
Native led_ships is capped at 40. Never promote saved records to command authority.
"""
import os,pathlib,mmap,re,struct,time,datetime,math
SAVES=pathlib.Path(os.environ['LOCALAPPDATA'])/'GalaxyUnwritten'/'Saved'/'SaveGames'
I=lambda b:struct.unpack('<i',b)[0]
P=lambda n,t:struct.pack('<I',len(n)+1)+n+b'\0'+struct.pack('<I',len(t)+1)+t+b'\0'
INT_TAIL=b'\0'*4+b'\x04\0\0\0\0'
PAT=re.compile(re.escape(P(b'ID',b'IntProperty')+INT_TAIL)+b'(.{4})'+re.escape(P(b'Serial',b'IntProperty')+INT_TAIL)+b'(.{4})'+re.escape(P(b'Class',b'NameProperty')),re.S)
def field(b,n,t,limit=None):
    key=P(n,t); k=b.find(key,0,len(b) if limit is None else limit)
    if k<0:raise ValueError('missing '+n.decode())
    return b[k+len(key)+9:]
def string(b):
    n=I(b[:4]); size=n if n>0 else -2*n
    if not -1000<n<1000 or n==0 or len(b)<4+size:raise ValueError('invalid string')
    return b[4:4+size-(1 if n>0 else 2)].decode('utf8' if n>0 else 'utf-16-le')
def enum(b,name):
    values=re.findall(rb'ESFShip'+name+rb'::([A-Za-z0-9_]+)\x00',b[:2500]);return values[0].decode() if len(values)==1 else None
def parse(b):
    matches=list(PAT.finditer(b)); rows=[]
    for i,m in enumerate(matches):
        block=b[m.start():min(m.start()+10000,matches[i+1].start() if i+1<len(matches) else len(b))]
        try:
            if field(block,b'Owner',b'ByteProperty',1800)[0]!=0:continue
            cls=string(field(block,b'Class',b'NameProperty',200));
            if cls=='CrewPod':continue
            hull=struct.unpack('<f',field(block,b'Hull',b'FloatProperty')[:4])[0]
            if not math.isfinite(hull) or not 0<hull<=1.001:continue
            sid,serial=I(m.group(1)),I(m.group(2));sector=I(field(block,b'Sector',b'IntProperty',1800)[:4]);name=string(field(block,b'Name',b'StrProperty',1800));job=enum(block,b'Job');intent=enum(block,b'Intent');role=enum(block,b'Role')
            if sid<=0 or serial<0 or sector<0 or not name or not cls or not job or not intent or not role:raise ValueError('invalid own ship record')
            rows.append(dict(id=sid,serial=serial,ship_class=cls,name=name,sector=sector,hull=round(100*hull,2),job=job,intent=intent,role=role,saved_idle=job=='Idle' and intent=='None'))
        except (ValueError,struct.error,IndexError,UnicodeError):continue
    if len(rows)!=len({x['id'] for x in rows}):raise ValueError('duplicate saved ship identifiers')
    return rows
def reconcile(state,rows,saved,now):
    if state.get('your_name')!='RED' or state.get('you_lead',{}).get('whole_company') is not True:raise ValueError('RED whole-company authority not confirmed')
    player=state.get('player_ship',{}).get('id'); count=state['you_lead'].get('ships'); native={s['id']:s for s in state.get('led_ships',[]) if s.get('owner')=='' and s.get('stance')=='own'}
    byid={x['id']:x for x in rows}; anchors=[sid for sid,s in native.items() if sid in byid and s.get('class')==byid[sid]['ship_class']]
    rem=[x for x in rows if x['id']!=player];age=now-saved
    verified=isinstance(player,int) and player in byid and isinstance(count,int) and count==len(rem) and len(native)>=4 and len(anchors)==len(native) and -5<=age<=600
    native_only=[dict(id=sid,name=s.get('name'),ship_class=s.get('class'),sector=s.get('sector'),order=s.get('order'),doing=s.get('doing')) for sid,s in native.items() if sid not in byid]
    unseen=[dict(x,source='autosave',can_issue_order=False) for x in rem if x['id'] not in native]
    return dict(ok=verified,source='native snapshot + read-only autosave',native_total=count,native_visible=len(native),saved_total=len(rem),save_age_seconds=round(age),saved_at=datetime.datetime.fromtimestamp(saved,datetime.timezone.utc).isoformat(),anchors=len(anchors),player_id=player,unseen=unseen,native_only=native_only,unseen_saved_idle=[x for x in unseen if x['saved_idle']],note='Saved orders are historical; verify by current native state or UI before issuing orders. No inferred authorization. Count/anchor mismatch means incomplete.')
def inspect(state,now=None):
    now=time.time() if now is None else now
    f=max((x for x in SAVES.glob('Sandbox_Auto*.sav') if re.fullmatch(r'Sandbox_Auto\d*\.sav',x.name)),key=lambda x:x.stat().st_mtime)
    before=f.stat()
    with f.open('rb') as g,mmap.mmap(g.fileno(),0,access=mmap.ACCESS_READ) as b: rows=parse(b)
    after=f.stat()
    if before.st_mtime_ns!=after.st_mtime_ns or before.st_size!=after.st_size:raise RuntimeError('Autosave changed during roster read')
    return reconcile(state,rows,before.st_mtime,now)
def selftest():
    state={'your_name':'RED','you_lead':{'whole_company':True,'ships':5},'player_ship':{'id':42},'led_ships':[{'id':i,'class':'MagpieT','owner':'','stance':'own'} for i in range(1,5)]}
    rows=[dict(id=i,ship_class='MagpieT',saved_idle=True) for i in [1,2,3,4,5,42]]
    r=reconcile(state,rows,100,120); assert r['ok'] and r['native_total']==5 and len(r['unseen_saved_idle'])==1 and r['unseen'][0]['id']==5 and not r['unseen'][0]['can_issue_order']
    assert not reconcile(state,rows,100,701)['ok'];assert not reconcile(state,rows[:-2]+rows[-1:],100,120)['ok'];assert not reconcile(state,[dict(x,ship_class='Other') if x['id']==2 else x for x in rows],100,120)['ok']
    try:reconcile({**state,'your_name':'Other'},rows,100,120);raise AssertionError('incorrect authority')
    except ValueError:pass
    print('5 reconciliation checks passed')
if __name__=='__main__': selftest()

