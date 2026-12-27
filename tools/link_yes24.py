"""Find the YES24 item number for each seeded book. Only the item number is kept. YES24_API_KEY env required."""
from concurrent.futures import ThreadPoolExecutor
import json,os,re,sys,time,urllib.parse,urllib.request,pathlib
R=pathlib.Path(__file__).parent.parent; K=os.environ['YES24_API_KEY']
def search(q):
    u='https://apis.yes24.com/v1/goods/itemList?'+urllib.parse.urlencode(dict(query=q,category='ALL',pageSize=12,sort='RELATION'))
    time.sleep(.22)
    try: return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'X-Api-Key':K}),timeout=30))['data']['items']
    except urllib.error.HTTPError as e:
        if e.code==404: return []
        raise
n=lambda s:re.sub(r'[^0-9a-z가-힣]','',re.sub(r'\([^)]*\)|\[[^\]]*\]','',s.lower()))
seed=json.loads((R/'netlify/data/seed.json').read_text()); memo={}; rep=[]
def look(b):
    t=n(b['title']); c=[]; q0=re.sub(r'[(].*','',b['title'])
    for q in (f"{q0} {b['publisher']}",f"{q0} {b['author']}"):
        for r in search(q):
            if r['goodsType'] not in('도서','외국도서') or '세트' in r['title']: continue
            x=n(r['title']); s=5 if x==t else 3 if x.startswith(t) or t.startswith(x) else 2 if t in x else 0
            if not s: continue
            s+=4 if b['publisher'] and n(b['publisher'])[:3] in n(r['publisher']) else 0
            s+=2 if n(b['author'])[-3:] in n(r['author']) else 0
            s+=.5 if r['itemStatus']=='판매중' else 0
            c.append((s,r['itemId'],r['title'],r['author'][:30],r['publisher'],r['publishDate'],r['itemStatus']))
        if c and max(c)[0]>=11: break
    return sorted(set(c),key=lambda z:-z[0])[:6]
uniq={(b['title'],b['publisher']):b for w in seed for b in seed[w]}
with ThreadPoolExecutor(5) as ex: memo=dict(zip(uniq,ex.map(look,uniq.values())))
for who in seed:
    for b in seed[who]:
        c=memo[(b['title'],b['publisher'])]
        if c and c[0][0]>=8: b['yes24']=c[0][1]
        rep.append((who[0],b['id'],b['title'],b['publisher'],c))
(R/'netlify/data/seed.json').write_text(json.dumps(seed,ensure_ascii=False,indent=1))
json.dump(rep,open(sys.argv[1],'w'),ensure_ascii=False)
for w,i,t,p,c in rep: print(i,t,'|',p,'=>',' ## '.join(f"{x[0]} {x[1]} {x[2][:28]}/{x[4]}/{x[5][:4]}" for x in c[:3]) if c else 'NONE')
