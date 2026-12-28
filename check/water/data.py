"""Test data beside the site's own: the four coast scans put in as the studio does it. Writes only to water/out/data."""
import json,glob,shutil
W='C:/Users/me/Videos/Camino/_work/'; D=W+'water/site/public/data/'; O=W+'water/out/data/'
j=json.load(open(D+'journey.json',encoding='utf8')); s=json.load(open(D+'splat-info.json',encoding='utf8')); w=json.load(open(W+'water-where.json',encoding='utf8'))
at={x['id']:x['frameOriginLonLat'] for x in w['water'] if 'frameOriginLonLat' in x}
for p in j['places']:
    if p['id'] not in at: continue
    d=sorted(glob.glob(W+f"cache/ground/{p['id']}-*"))[-1]; i=json.load(open(d+'/info.json')); t=json.load(open(d+'/place.json'))
    p.update(position=at[p['id']],transform=t['transform'],display='splat',assets=[{'type':'splat','source':'drone','url':f"splats/{p['id']}.spz"}]); p.pop('transformCertain',None)
    i['patch'].pop('url',None); s[f"splats/{p['id']}.spz"]=i; shutil.copy(d+'/patch.bin',O+f"patches/{p['id']}.bin")
    print(p['id'],i,p.get('view'))
g=next(p for p in j['paths'] if p['type']=='guided'); print([x for x in at if x not in g['stops']])
b=next(p for p in j['places'] if p['id']=='luma-brunnen'); b['stand'].update(focus=[-1.5,1.45,-.1],edge=5.4)
o={p['id']:p.get('date') or '' for p in j['places']}; g['stops']=sorted(g['stops']+[x for x in at if x not in g['stops']],key=lambda i:o[i])
json.dump(j,open(O+'journey.json','w',encoding='utf8'),ensure_ascii=False); json.dump(s,open(O+'splat-info.json','w'))
