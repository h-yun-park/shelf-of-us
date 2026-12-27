"""Check which YES24 item has a real spine image (placeholder is 280x400) and record only its aspect ratio."""
import json,sys,io,urllib.request,pathlib
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
def size(i):
    for _ in range(3):
        try: return Image.open(io.BytesIO(urllib.request.urlopen(f'https://image.yes24.com/goods/{i}/SIDE/L',timeout=15).read())).size
        except Exception as e: err=e
    return (0,0)
if __name__=='__main__':
    rep=json.load(open(sys.argv[1])); ids={c[1] for r in rep for c in r[4] if c[0]>=7}
    with ThreadPoolExecutor(12) as ex: S=dict(zip(ids,ex.map(size,ids)))
    json.dump({str(k):v for k,v in S.items()},open(sys.argv[2],'w')); print(len(ids),sum(v[0]/max(1,v[1])<.6 and v[0]>0 for v in S.values()))
