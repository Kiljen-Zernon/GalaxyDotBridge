import os,pathlib,re,struct,mmap,json,datetime
import argparse
parser=argparse.ArgumentParser(description='Experimental read-only Galaxy Unwritten autosave map')
parser.add_argument('--save-dir',type=pathlib.Path,default=pathlib.Path(os.environ.get('LOCALAPPDATA','.'))/'GalaxyUnwritten'/'Saved'/'SaveGames')
parser.add_argument('--output',type=pathlib.Path,default=pathlib.Path.cwd()/'reports')
parser.add_argument('--factions',type=pathlib.Path,help='Optional user-provided JSON with rows containing short/name and normalized [r,g,b] color')
args=parser.parse_args()
p=args.save_dir
f=max((x for x in p.glob('Sandbox_Auto*.sav') if re.fullmatch(r'Sandbox_Auto\d*\.sav',x.name)),key=lambda x:x.stat().st_mtime)
def i(b,p):return struct.unpack_from('<i',b,p)[0]
def s(b,p):
 n=i(b,p);p+=4
 if n==0:return '',p
 if abs(n)>20000:raise ValueError(('string',p,n))
 end=p+(n if n>0 else -2*n)
 t=bytes(b[p:end-(1 if n>0 else 2)]).decode('utf8' if n>0 else 'utf-16-le','replace')
 return t,end
def typ(b,p,depth=0):
 name,p=s(b,p);n=i(b,p);p+=4
 if not 0<=n<=8 or depth>8:raise ValueError(('type',p,name,n))
 children=[]
 for _ in range(n):
  x,p=typ(b,p,depth+1);children.append(x)
 return (name,children),p
def tag(b,p):
 name,p=s(b,p)
 if name=='None':return None,p,None,None
 t,p=typ(b,p);n=i(b,p);p+=4
 flag=b[p];p+=1
 if n<0 or p+n>len(b):raise ValueError(('size',name,n,p))
 return name,p+n,t,(p,n,flag)
def obj(b,p):
 out={}
 while True:
  n,q,t,v=tag(b,p)
  if n is None:return out,q
  out[n]=(t,v)
  p=q
def arr(b,name,struct_name,limit=100000):
 marker=struct.pack('<i',len(name)+1)+name.encode()+b'\0'
 pos=b.find(marker)
 while pos>=0:
  try:
   n,q,t,v=tag(b,pos)
   if n==name and t[0]=='ArrayProperty' and struct_name in str(t):
    start,size,flag=v;count=i(b,start);pp=start+4
    if not 0<=count<limit:raise ValueError(('count',count))
    rows=[]
    for _ in range(count):
     d,pp=obj(b,pp);rows.append(d)
    if pp!=start+size:raise ValueError(('end',name,pp,start+size))
    return rows
  except (ValueError,struct.error,UnicodeError):pass
  pos=b.find(marker,pos+1)
 raise ValueError(('array not found',name,struct_name))
def val(b,o,n,kind='i',default=None):
 if n not in o:return default
 t,(p,l,flag)=o[n]
 if kind=='i':return i(b,p) if l>=4 else default
 if kind=='b':return b[p] if l>0 else flag
 if kind=='s':
  if l<4:return default
  return s(b,p)[0]
 if kind=='hex':return struct.unpack_from('<ii',b,p) if l==8 else ('size',l)
 if kind=='raw':return b[p:p+l].hex(' ')

from collections import defaultdict,deque
from PIL import Image,ImageDraw,ImageFont
import math,datetime,os
# Locate the one universe-level array tag via its declared element structure.
def fast_arr(b,name,element,limit):
 mark=struct.pack('<i',len(name)+1)+name.encode()+b'\0';k=b.find(element.encode()+b'\0');pos=b.rfind(mark,0,k)
 n,end,t,v=tag(b,pos);assert n==name and t[0]=='ArrayProperty' and element in str(t)
 start,size,flag=v;count=i(b,start);assert 0<count<limit
 pp=start+4;result=[]
 for z in range(count):
  d,pp=obj(b,pp);result.append(d)
 assert pp==start+size,(name,pp,start+size)
 return result
before=f.stat()
with f.open('rb') as g,mmap.mmap(g.fileno(),0,access=mmap.ACCESS_READ) as b:
 k=b.find(b'SFGalaxySettings\0');pos=b.rfind(struct.pack('<i',9)+b'Settings\0',0,k)
 _,_,_,setting=tag(b,pos);settings,_=obj(b,setting[0]);seed=val(b,settings,'Seed');assert seed is not None
 sectors={val(b,d,'ID'):dict(id=val(b,d,'ID'),name=val(b,d,'Name','s'),qr=val(b,d,'Hex','hex'),owner=val(b,d,'Owner','b'),capital=bool(val(b,d,'bCapital','b'))) for d in fast_arr(b,'Sectors','SFSectorState',1000)}
 gates={val(b,d,'ID'):(val(b,d,'Sector'),val(b,d,'Other')) for d in fast_arr(b,'Gates','SFGateState',2000)}
 stations={val(b,d,'ID'):dict(name=val(b,d,'Name','s'),sector=val(b,d,'Sector')) for d in fast_arr(b,'Stations','SFStationState',15000)}
 shiprows=fast_arr(b,'Ships','SFShipState',30000)
 ships=[]
 destroyed=[]
 for d in shiprows:
  if val(b,d,'Owner','b')!=0:continue
  sid=val(b,d,'ID');job=val(b,d,'Job','s','');name=val(b,d,'Name','s','');cls=val(b,d,'Class','s','')
  if job.endswith('::Dead'):
   destroyed.append(dict(id=sid,name=name,sector=val(b,d,'Sector')));continue
  intent=val(b,d,'Intent','s','').split('::')[-1];state=val(b,d,'TradeState','b');source=val(b,d,'TradeSeller');buyer=val(b,d,'TradeBuyer')
  sid_sector=val(b,d,'Sector');gate=val(b,d,'JobGate');ware=val(b,d,'JobWare','s');units=val(b,d,'JobAmount')
  target=source if intent=='Buy' and state==2 else buyer if intent=='Sell' and state==3 else None
  st=stations.get(target) if target is not None else None
  ship=dict(id=sid,name=name,cls=cls,sector=sid_sector,job=job.split('::')[-1],intent=intent,trade_state=state,target=target,station=st,job_gate=gate,warehouse=ware,units=units,source=source,buyer=buyer)
  ships.append(ship)
after=f.stat()
assert before.st_mtime_ns==after.st_mtime_ns and before.st_size==after.st_size,'Autosave changed during read'
assert len(sectors)>0 and all(isinstance(v['qr'],tuple) and len(v['qr'])==2 for v in sectors.values())
edges=set();adj=defaultdict(list)
for gid,(src,other) in gates.items():
 if other in gates and gates[other][1]==gid and src in sectors and gates[other][0] in sectors:
  dest=gates[other][0];e=tuple(sorted((src,dest)))
  if src!=dest and e not in edges:edges.add(e);adj[src].append(dest);adj[dest].append(src)
def bfs(a,b):
 if a==b:return [a]
 q=deque([a]);prev={a:None}
 while q:
  src=q.popleft()
  for n in sorted(adj[src]):
   if n in prev:continue
   prev[n]=src
   if n==b:
    path=[n]
    while prev[path[-1]] is not None:path.append(prev[path[-1]])
    return path[::-1]
   q.append(n)
 return []
for h in ships:
 name=h['name'];m=re.search(r'(\d{3})$',name)
 h['label']=str(h['id'])
 start=h['sector'];station=h['station'];target=station['sector'] if station else None
 first=None;gid=h['job_gate']
 if gid in gates and gates[gid][0]==start and gates[gid][1] in gates:first=gates[gates[gid][1]][0]
 h['next_gate_sector']=first
 h['path']=[]
 if target is not None and start in sectors:
  if first is not None and first!=start:
   rest=bfs(first,target)
   if rest:h['path']=[start]+rest
  else:h['path']=bfs(start,target)
 if not h['path'] and first is not None:h['path']=[start,first]
ships.sort(key=lambda s:s['label'])
save_time=datetime.datetime.fromtimestamp(before.st_mtime,datetime.timezone.utc).astimezone().strftime('%d.%m.%Y %H:%M:%S %Z')
print(json.dumps({'save':f.name,'time':save_time,'seed':seed,'sectors':len(sectors),'edges':len(edges),'ships':[{k:v for k,v in h.items() if k not in ('name','cls')} for h in ships],'dead':destroyed},ensure_ascii=True),flush=True)
# Map geometry (axial coordinates recorded by the game).
# Projection calibrated against the current in-game screenshot: Helion, Orion and Varda capitals.
def projection(x,y):return (x-0.064*y,-(0.0124*x+0.746*y))
coords={i:projection(x,y) for i,ss in sectors.items() for q,r in [ss['qr']] for x,y in [(q+r/2,r*math.sqrt(3)/2)]}
from collections import Counter
import colorsys
territories=Counter(ss['owner'] for ss in sectors.values())
# Approximate colors for familiar factions; an optional user-supplied catalog overrides them.
names={1:'Helion',2:'Varda',3:'Orion',4:'Caldera',5:'Meridian',12:'Axiom',14:'Rift Brood',15:'Rhakhar',255:'Free'}
palette={1:'#ffb229',2:'#d9121f',3:'#2975ff',4:'#ff6b12',5:'#33d96b',12:'#f21485',14:'#bdf224',15:'#d1571f',255:'#374f63'}
def rgbhex(values):return '#'+''.join(f'{round(max(0,min(1,v))*255):02x}' for v in values)
if args.factions:
 cats=json.loads(args.factions.read_text(encoding='utf-8-sig'))['rows']
 for k,v in enumerate(cats):
  if isinstance(v.get('color'),list) and len(v['color'])==3:palette[k]=rgbhex(v['color'])
  names[k]=str(v.get('short') or v.get('name') or f'Faction {k}')
sector_colors={k:palette.get(k,rgbhex(colorsys.hsv_to_rgb((k*.61803398875)%1,.65,.85))) for k in territories}
def sector_ink(col):
 r,g,b=(int(col[i:i+2],16) for i in (1,3,5))
 return '#091523' if (.2126*r+.7152*g+.0722*b)>140 else '#e7f1ff'
capstyles={k:(sector_colors[k],names.get(k,f'Faction {k}')+f' ({territories[k]})') for k in sorted(territories,key=lambda k:(k==255,k))}
all_colors=['#69dfff','#ff9e64','#a6e36f','#e7b3ff','#ffc857','#ff777b','#67efb4','#80a8ff','#ff9ccb','#e0f0ff','#f3b84d','#51b9c7']
colors={h['label']:all_colors[z%len(all_colors)] for z,h in enumerate(ships)}
fontdir=pathlib.Path(os.environ.get('WINDIR',r'C:\Windows'))/'Fonts';fontpath=str(fontdir/'segoeui.ttf');boldpath=str(fontdir/'seguisb.ttf')
def F(n,bold=False):return ImageFont.truetype(boldpath if bold else fontpath,n)
BG='#091523';PANEL='#102438';WHITE='#e7f1ff';MUTED='#8ba6bf';ACCENT='#70dcfb';GRID='#2b4154'
def txt(d,xy,v,size=24,fill=WHITE,bold=False,anchor=None):d.text(xy,str(v),font=F(size,bold),fill=fill,anchor=anchor)
def hexagon(c,r):
 return [(c[0]+px,c[1]-py) for j in range(6) for px,py in [projection(r*math.cos(math.radians(30+60*j)),r*math.sin(math.radians(30+60*j)))]]
def dashed(d,a,b,fill,width=4,dash=12,gap=7):
 dx=b[0]-a[0];dy=b[1]-a[1];ln=math.hypot(dx,dy)
 if ln<1:return
 for x in range(0,int(ln),dash+gap):
  y=min(x+dash,ln);d.line((a[0]+dx*x/ln,a[1]+dy*x/ln,a[0]+dx*y/ln,a[1]+dy*y/ln),fill=fill,width=width)
def arrow(d,a,b,fill,size=13):
 dx=b[0]-a[0];dy=b[1]-a[1];ln=math.hypot(dx,dy)
 if ln<5:return
 ux=dx/ln;uy=dy/ln;px=b[0]-ux*18;py=b[1]-uy*18
 d.polygon([(px+ux*size,py+uy*size),(px-ux*size-uy*size*.6,py-uy*size+ux*size*.6),(px-ux*size+uy*size*.6,py-uy*size-ux*size*.6)],fill=fill)
def clip_label(label,rad):
 maxchars=max(6,int(rad*.23));return label if len(label)<=maxchars else label[:maxchars-1]+'…'
def selected_map(d,box,focus=False):
 selected=set()
 for h in ships:
  selected.add(h['sector'])
  selected.update(h['path'])
  if h['station']:selected.add(h['station']['sector'])
 if not selected:selected=set(sectors)
 feature=set(selected)
 if focus:
  feature.update(n for sid in selected for n in adj[sid])
 else:feature=set(sectors)
 mnx=min(coords[z][0] for z in feature);mxx=max(coords[z][0] for z in feature);mny=min(coords[z][1] for z in feature);mxy=max(coords[z][1] for z in feature)
 x0,y0,x1,y1=box;scale=min((x1-x0-120)/(mxx-mnx+1.5),(y1-y0-110)/(mxy-mny+1.5))
 scale=max(scale,1);cx=(x0+x1)/2;cy=(y0+y1)/2;midX=(mnx+mxx)/2;midY=(mny+mxy)/2
 pts={z:(cx+(coords[z][0]-midX)*scale,cy-(coords[z][1]-midY)*scale) for z in feature}
 rad=scale*0.54
 d.rounded_rectangle(box,radius=22,fill=PANEL,outline=GRID,width=2)
 for a,b in edges:
  if a in pts and b in pts:d.line([pts[a],pts[b]],fill='#51718c' if a in selected and b in selected else '#2c4358',width=2 if focus else 1)
 for id in sorted(feature):
  ss=sectors[id];col=sector_colors[ss['owner']]
  c=pts[id];edge='#a7bdd0' if id in selected else '#456276'
  d.polygon(hexagon(c,rad),fill=col,outline=edge,width=2 if id in selected else 1)
  if focus and id in selected:txt(d,(c[0],c[1]-14),f"#{id}",max(16,int(rad*.32)),sector_ink(col),True,'mm')
  elif not focus:txt(d,c,str(id),max(10,int(rad*.45)),sector_ink(col),False,'mm')
 # Offset overlapping route lines deterministically; color matches row and ship marker.
 traversals=defaultdict(list)
 for h in ships:
  for ix,(a,b) in enumerate(zip(h['path'],h['path'][1:])):traversals[tuple(sorted((a,b)))].append((h,ix,a,b))
 for e,ls in traversals.items():
  for j,(h,i,a,b) in enumerate(ls):
   if a not in pts or b not in pts:continue
   p,q=pts[a],pts[b]
   vx=q[0]-p[0];vy=q[1]-p[1];ln=max(1,math.hypot(vx,vy));off=(j-(len(ls)-1)/2)*(6 if focus else 3)
   da=(-vy/ln*off,vx/ln*off);start=(p[0]+da[0],p[1]+da[1]);end=(q[0]+da[0],q[1]+da[1])
   color=colors[h['label']];is_actual=i==0 and h['next_gate_sector']==b
   width=6 if focus else 3
   if is_actual:d.line([start,end],fill=color,width=width)
   else:dashed(d,start,end,color,width,12 if focus else 7,7 if focus else 4)
   if focus:arrow(d,start,end,color,11)
 groups=defaultdict(list)
 for h in ships:groups[h['sector']].append(h)
 for sid,hs in groups.items():
  if sid not in pts:continue
  cx,cy=pts[sid]
  for j,h in enumerate(hs):
   step=72 if focus else 53;w=68 if focus else 49;hh=28 if focus else 20;x=cx+(j-(len(hs)-1)/2)*step;y=cy+rad*.33
   d.rounded_rectangle((x-w/2,y-hh/2,x+w/2,y+hh/2),radius=5,fill=colors[h['label']],outline=BG,width=2)
   txt(d,(x,y),h['label'],17 if focus else 11,BG,True,'mm')
 if focus:
  for id in sorted(selected):
   if id not in pts:continue
   c=pts[id];label=sectors[id]['name'];txt(d,(c[0],c[1]-rad*.62),clip_label(label,rad),max(12,min(20,int(rad*.25))),WHITE,True,'mm')
 return selected
out=args.output/('FleetMap-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))
out.mkdir(parents=True,exist_ok=False)
# Full galaxy overview
im=Image.new('RGB',(1900,1540+max(0,(len(capstyles)+4)//5-2)*42),BG);d=ImageDraw.Draw(im)
txt(d,(60,40),'GALAXY UNWRITTEN  •  КАРТА КАМПАНИИ',42,WHITE,True)
txt(d,(60,104),f'Автосохранение {save_time}  |  seed {seed}  |  {len(sectors)} секторов / {len(edges)} связей / {len(ships)} действующих кораблей',24,MUTED)
selected_map(d,(45,160,1855,1240),False)
txt(d,(55,1270),'Цвет сектора:',24,WHITE,True)
for j,(col,label) in enumerate(capstyles.values()):
 x=260+(j%5)*315;y=1270+(j//5)*42
 d.rounded_rectangle((x,y+1,x+28,y+29),7,fill=col);txt(d,(x+37,y),label,22)
txt(d,(55,1405+max(0,(len(capstyles)+4)//5-2)*42),'Цветные метки — личные корабли; метки содержат уникальные ID кораблей. Цветной пунктир — расчётный маршрут.',24,MUTED)
txt(d,(55,1445+max(0,(len(capstyles)+4)//5-2)*42),'Сплошной цветной отрезок — следующий переход, подтверждённый JobGate в автосохранении.',24,MUTED)
im.save(out/'Galaxy_Fleet_Overview.png',optimize=True)
# Detailed fleet routes + readable table.
detail_end=max(1750,238+128*len(ships)+30)
im=Image.new('RGB',(2500,detail_end+150),BG);d=ImageDraw.Draw(im)
txt(d,(50,34),'ЛИЧНЫЙ ФЛОТ  •  ТЕКУЩИЕ МАРШРУТЫ',43,WHITE,True)
txt(d,(50,100),f'Снимок сохранения: {save_time}  |  {len(ships)} кораблей  |  seed {seed}',26,MUTED)
sel=selected_map(d,(45,155,1565,1750),True)
d.rounded_rectangle((1590,155,2460,detail_end),22,fill=PANEL,outline=GRID,width=2)
txt(d,(1625,181),'КОРАБЛЬ / СЕКТОР → НАЗНАЧЕНИЕ',29,WHITE,True)
ware_ru={'scanning_arrays':'сканирующие решётки','thruster_kits':'комплекты маневровых двигателей','armor_plating_kits':'комплекты брони','reactor_cores':'реакторные ядра','utility_tools':'инструменты','weapon_components':'компоненты оружия','spacecraft_parts':'детали кораблей','energy_cells':'энергоэлементы','heavy_combat_robots':'тяжёлые боевые роботы'}
def clip(v,maxchars):return v if len(v)<=maxchars else v[:maxchars-1]+'…'
y=238;rowh=128
for h in ships:
 label=h['label'];color=colors[label];cur=sectors.get(h['sector'],{}).get('name','Неизвестен');station=h['station']
 d.rounded_rectangle((1615,y+5,1680,y+37),6,fill=color)
 txt(d,(1647,y+21),label,21,BG,True,'mm')
 dest=sectors[station['sector']]['name'] if station and station['sector'] in sectors else None
 title=f"#{h['sector']} {cur}"+(f"  →  #{station['sector']} {dest}" if dest else ('  |  в доке' if h['job']=='Docked' else '  |  назначение не определено'))
 txt(d,(1695,y+2),clip(title,55),22,WHITE,True)
 kind={'Buy':'Закупка','Sell':'Доставка'}.get(h['intent'],'В доке' if h['job']=='Docked' else h['job'])
 if station:
  txt(d,(1695,y+35),clip(f"{kind}: {station['name']}",61),20,MUTED)
  if h['path'] and len(h['path'])>1:
   pp=' → '.join(str(z) for z in h['path']);txt(d,(1695,y+63),clip(f'Врата: {pp}',65),19,color)
  else:txt(d,(1695,y+63),'Станция внутри сектора' if dest==cur else 'Маршрут не подтверждён',19,MUTED)
 else:txt(d,(1695,y+35),'Новый торговый рейс ещё не назначен' if h['job']=='Docked' else 'Нет активной торговой точки в сохранении',20,MUTED)
 if station and h['warehouse'] and h['warehouse']!='None' and h['units'] and h['units']>0:txt(d,(1695,y+90),clip(f"{h['units']} ед. • {ware_ru.get(h['warehouse'],h['warehouse'])}",68),18,MUTED)
 d.line((1625,y+rowh-8,2420,y+rowh-8),fill=GRID,width=1);y+=rowh
txt(d,(50,detail_end+30),'Сплошная линия — подтверждённый следующий переход; пунктир — кратчайший расчётный путь по сохранённым вратам.',24,MUTED)
txt(d,(50,detail_end+70),'Точки доставки и закупки взяты из текущего задания корабля. Маршруты могут измениться при следующем решении автоторговли.',24,MUTED)
im.save(out/'Galaxy_Fleet_Routes.png',optimize=True)
(out/'fleet_map_summary.json').write_text(json.dumps({'save':f.name,'time':save_time,'seed':seed,'sectors':len(sectors),'connections':len(edges),'ships':ships},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'overview':str(out/'Galaxy_Fleet_Overview.png'),'routes':str(out/'Galaxy_Fleet_Routes.png'),'summary':str(out/'fleet_map_summary.json'),'time':save_time,'ships':len(ships),'seed':seed},ensure_ascii=True),flush=True)

