import os, pathlib, mmap, re, struct, json, datetime, math, collections, sys
ROOT=pathlib.Path(__file__).resolve().parent
SAVES=pathlib.Path(os.environ['LOCALAPPDATA'])/'GalaxyUnwritten'/'Saved'/'SaveGames'
I=lambda b:struct.unpack('<i',b)[0]
U=lambda b:struct.unpack('<I',b)[0]
D=lambda b:struct.unpack('<d',b)[0]
def prefix(n,t):return struct.pack('<I',len(n)+1)+n+b'\0'+struct.pack('<I',len(t)+1)+t+b'\0'
def field(buf,n,t):
 p=prefix(n,t);k=buf.find(p)
 if k<0:raise ValueError('Missing field '+n.decode())
 return buf[k+len(p)+9:]
def string(b):
 n=I(b[:4])
 if abs(n)>20000:raise ValueError('Invalid string length')
 return b[4:4+n-1].decode('utf8','replace') if n>0 else b[4:4+max(0,-n-1)*2].decode('utf-16-le','replace')
def read():
 f=max((x for x in SAVES.glob('Sandbox_Auto*.sav') if re.fullmatch(r'Sandbox_Auto\d*\.sav',x.name)),key=lambda x:x.stat().st_mtime)
 before=f.stat()
 with f.open('rb') as g,mmap.mmap(g.fileno(),0,access=mmap.ACCESS_READ) as b:
  q=b.find(b'SFIncomeEntry')
  if q<0:raise ValueError('No native income ledger')
  mark=prefix(b'Time',b'DoubleProperty');j=b.find(mark,q,q+200)
  if j<0:raise ValueError('No native income records')
  count=U(b[j-4:j]);size=U(b[j-9:j-5]);end=j+size-4
  if not 0<count<100000 or not 4<size<50000000 or end>len(b):raise ValueError('Invalid ledger bounds')
  buf=b[j:end];starts=[m.start() for m in re.finditer(re.escape(mark),buf)]
  if len(starts)!=count:raise ValueError('Native count mismatch')
  rows=[]
  for k,start in enumerate(starts):
   e=buf[start:starts[k+1] if k+1<len(starts) else len(buf)]
   get=lambda n,t:field(e,n,t)
   time=D(get(b'Time',b'DoubleProperty')[:8]);amount=D(get(b'Amount',b'DoubleProperty')[:8]);ship=I(get(b'Ship',b'IntProperty')[:4]);kind=get(b'Kind',b'ByteProperty')[0]
   if not math.isfinite(time) or not math.isfinite(amount) or time<0:raise ValueError('Invalid ledger entry')
   rows.append(dict(time=time,amount=amount,ship=ship,name=string(get(b'ShipName',b'StrProperty')),what=string(get(b'What',b'StrProperty')),kind=kind))
  p=b.find(prefix(b'TradeProfit',b'DoubleProperty'));trade_profit=D(b[p+len(prefix(b'TradeProfit',b'DoubleProperty'))+9:p+len(prefix(b'TradeProfit',b'DoubleProperty'))+17]) if p>=0 else None
  if trade_profit is not None and not math.isfinite(trade_profit):trade_profit=None
 after=f.stat()
 if before.st_mtime_ns!=after.st_mtime_ns or before.st_size!=after.st_size:raise RuntimeError('Save changed during read')
 return f,before,rows,trade_profit
def atomic(file,data):
 tmp=file.with_suffix('.tmp');tmp.write_text(json.dumps(data,ensure_ascii=False),encoding='utf-8');os.replace(tmp,file)

def int_field(buf,name):return I(field(buf,name,b'IntProperty')[:4])
def double_field(buf,name):return D(field(buf,name,b'DoubleProperty')[:8])
def close_money(a,b):return math.isfinite(a) and math.isfinite(b) and abs(a-b)<=max(.05,abs(b)*1e-6)
def receipt_units(what):
 m=re.search(r':\s*([\d\s\u00a0\u202f]+)\s',what)
 if not m:return None
 try:return int(re.sub(r'\s','',m.group(1)))
 except ValueError:return None
import runpy
metrics=runpy.run_path(str(ROOT/'trade_sample.py'))
def match_lot(lot,rows):
 hits=[r for r in rows if metrics['match'](lot,r)]
 if len(hits)>1:return False
 if not hits:return False if any(r['ship']==lot['ship'] and r['kind']==4 and r['time']>lot['ledger_end'] for r in rows) else None
 r=hits[0]
 return dict(ship=lot['ship'],ware=lot['ware'],units=lot['units'],time=r['time'],sales=r['amount'],cost=lot['purchase_cost'],margin=r['amount']-lot['purchase_cost'],cost_source=lot['source'])
def lots_snapshot(f,before,ids,ledger_end):
 result=[];off=0
 with f.open('rb') as g,mmap.mmap(g.fileno(),0,access=mmap.ACCESS_READ) as b:
  for sid in sorted(ids):
   marker=prefix(b'ID',b'IntProperty')+b'\0'*4+b'\x04\0\0\0\0'+struct.pack('<i',sid)
   k=b.find(marker,off)
   if k<0:k=b.find(marker)
   while k>=0 and b'Serial\0' not in b[k+32:k+100]:k=b.find(marker,k+1)
   if k<0:continue
   off=k+1;block=b[k:k+6000]
   owner=prefix(b'Owner',b'ByteProperty')+b'\0'*4+b'\x01\0\0\0\0'
   j=block.find(owner)
   if j<0 or block[j+len(owner)]!=0:continue
   try:
    # A single serialized auto-trade lot; multi-lot or mismatched stock remains unknown.
    j=block.find(prefix(b'TradeLots',b'ArrayProperty'))
    if j<0:continue
    h=block.find(b'/Script/SpaceFreelancer\0',j,j+180)
    if h<0:continue
    q=h+len(b'/Script/SpaceFreelancer\0')+4
    size=U(block[q:q+4]);count=U(block[q+5:q+9])
    if count!=1 or size<100 or size>2500:continue
    lot=block[q+9:q+5+size]
    ware=string(field(lot,b'Ware',b'NameProperty'));units=int_field(lot,b'Units')
    buy=double_field(lot,b'BuyPrice');sell=double_field(lot,b'SellPrice')
    reserved=double_field(lot,b'DeliveryEscrow');pending=double_field(lot,b'PurchaseEscrow')
    if not (1<=units<=10**8 and buy>0 and sell>0 and abs(pending)<.01 and close_money(reserved,sell*units)):continue
    # Verify actual cargo on board, not merely a planned purchase.
    j=block.find(prefix(b'Cargo',b'MapProperty'));c=block.find(b'IntProperty\0',j,j+120)
    if j<0 or c<0:continue
    q=c+len(b'IntProperty\0')+4;size=U(block[q:q+4]);payload=block[q+5:q+5+size]
    if len(payload)<8 or U(payload[:4])!=0 or U(payload[4:8])!=1:continue
    n=I(payload[8:12])
    if not 1<n<200 or string(payload[8:])!=ware or I(payload[12+n:16+n])!=units:continue
    result.append(dict(ship=sid,ware=ware,units=units,purchase_cost=buy*units,sale_value=reserved,ledger_end=ledger_end,source='saved purchased trade lot (quoted buy price)'))
   except (ValueError,struct.error,IndexError,OverflowError):continue
 after=f.stat()
 if before.st_mtime_ns!=after.st_mtime_ns or before.st_size!=after.st_size:raise RuntimeError('Save changed during trade snapshot')
 return result
def margin_report(f,before,rows,end,begin,ids):
 c,folder=metrics['scope'](ROOT)
 metrics['guard'](c,before,rows)
 hist=json.loads((folder/'personal-trade-history.json').read_text(encoding='utf8'))
 data=hist['finance']
 if data.get('stamp')!=[f.name,before.st_size,before.st_mtime_ns]:raise ValueError('Monitor has not reconciled this autosave')
 active={tuple(x) for x in data['active']}
 lots=[x for x in data['lots'] if (x['ship'],x['ware'],x['units'],x['purchase_cost'],x['sale_value']) not in active]
 start=max(begin,data['baseline'])
 result=metrics['reconcile'](rows,lots,start,end,0,data['ids'])
 result['full_window']=result['full_window'] and begin>=data['baseline']
 if not result['full_window']:
  for row in result['per_ship'].values():row['partial_margin_per_game_hour']=None
 result['observed_sample']=data['summary']
 return result
def margin_test():
 lot=dict(ship=1,ware='ore',units=20,purchase_cost=120.,sale_value=200.,ledger_end=5,source='test')
 row=dict(ship=1,kind=4,time=6,amount=200.,what='Sale: 20 ore')
 assert match_lot(lot,[row])['margin']==80
 assert match_lot(lot,[dict(row,amount=201.)]) is False
 assert match_lot(lot,[dict(row,what='Sale: 19 ore')]) is False
 assert match_lot(lot,[dict(row,time=4)]) is None
 print('4 conservative trade-margin matching checks passed')

def main():
 if len(sys.argv)>1 and sys.argv[1]=='--selftest':margin_test();return
 hours=float(sys.argv[1]) if len(sys.argv)>1 else 1
 if not math.isfinite(hours) or hours<=0 or hours>24:raise ValueError('Hours must be 0-24')
 c,folder=metrics["scope"](ROOT);f,before,rows,profit=read();metrics["guard"](c,before,rows);end=max(r['time'] for r in rows);begin=end-hours*3600;first=min(r['time'] for r in rows);agg={}
 try:aliases={r['id']:r['alias'] for r in json.loads((folder/'ship-aliases.json').read_text(encoding='utf-8'))}
 except:aliases={}
 for r in rows:
  if r['time']<begin:continue
  a=agg.setdefault(r['ship'],dict(id=r['ship'],name=r['name'],alias=aliases.get(r['ship']),sales=0.,mission=0.,supply=0.,other=0.,negative=0.,sales_count=0))
  if r['amount']<0:a['negative']+=r['amount']
  elif r['kind']==4:a['sales']+=r['amount'];a['sales_count']+=1
  elif r['kind']==2:a['mission']+=r['amount']
  elif r['kind']==3:a['supply']+=r['amount']
  else:a['other']+=r['amount']
 historyfile=folder/'income-history.json'
 try:history=json.loads(historyfile.read_text(encoding='utf-8'))
 except:history=[]
 saved=datetime.datetime.fromtimestamp(before.st_mtime,datetime.timezone.utc).isoformat()
 if history and history[-1]['game_end']>end:history=[]
 if not history or history[-1]['saved_at']!=saved:
  history.append(dict(saved_at=saved,game_end=end,trade_profit_lifetime=profit))
  history=history[-288:];atomic(historyfile,history)
 older=next((x for x in reversed(history[:-1]) if x['game_end']<=end-60 and x['trade_profit_lifetime'] is not None),None)
 net_delta=None
 if older and profit is not None and end>older['game_end']:net_delta=dict(game_seconds=round(end-older['game_end'],1),trade_profit_delta=round(profit-older['trade_profit_lifetime'],2),rate_per_game_hour=round((profit-older['trade_profit_lifetime'])*3600/(end-older['game_end']),2))
 out=dict(ok=True,campaign_id=c['native'],continuity='native + observed' if c['known'] else 'session evidence only',source='native income ledger from stable autosave',save=f.name,saved_at=saved,hours=hours,game_seconds_start=begin,game_seconds_end=end,full_window=first<=begin,entries=len(rows),trade_profit_lifetime=profit,global_profit_delta=net_delta,per_ship=sorted(agg.values(),key=lambda x:x['sales']+x['mission']+x['supply'],reverse=True),note='Sales are actual gross receipts; ledger has no observed purchase costs, so individual net profit is not inferred. Global TradeProfit is separate in-game statistic.')
 try:
  out['trade_margin']=margin_report(f,before,rows,end,begin,aliases.keys())
 except (KeyError,OSError,ValueError,RuntimeError) as e:out['trade_margin']={'error':str(e)}
 print(json.dumps(out,ensure_ascii=True))
if __name__=='__main__':main()
