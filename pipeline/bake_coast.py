"""Signed distance to the real water's edge (OSM coastline and water areas), 8 m cells: 128 = shore, above = water, 4 m per... step of 1 m, +-127 m -> scaled 2 m."""
import osmium, numpy as np, json, sys
from PIL import Image, ImageDraw
from scipy import ndimage
OX,OZ,MX,MZ=-8.905,42.1264,82562.35394388229,111132
def xz(lon,lat): return ((lon-OX)*MX, -(lat-OZ)*MZ)
name,pbf,cx,cz=sys.argv[1],sys.argv[2],float(sys.argv[3]),float(sys.argv[4])
N,CELL=1024,8; half=N*CELL/2; SS=2
x0,z0=cx-half,cz-half
lon0,lat1=x0/MX+OX, OZ-z0/MZ; lon1,lat0=(x0+2*half)/MX+OX, OZ-(z0+2*half)/MZ
pad=.03
lines=[];polys=[]
class H(osmium.SimpleHandler):
  def way(s,w):
    if w.tags.get('natural')!='coastline': return
    try: p=[(n.lon,n.lat) for n in w.nodes]
    except osmium.InvalidLocationError: return
    if any(lon0-pad<a<lon1+pad and lat0-pad<b<lat1+pad for a,b in p): lines.append([xz(*q) for q in p])
  def area(s,a):
    if a.tags.get('natural')!='water' and a.tags.get('waterway')!='riverbank': return
    for o in a.outer_rings():
      p=[(n.lon,n.lat) for n in o]
      if any(lon0<a_<lon1 and lat0<b<lat1 for a_,b in p): polys.append([xz(*q) for q in p])
h=H(); h.apply_file(pbf,locations=True,filters=[osmium.filter.KeyFilter('natural','waterway')])
print(len(lines),'coast ways',len(polys),'waters')
# barrier picture, then flood each side: OSM coast has land on the left of its direction
S=N*SS; px=CELL/SS
im=Image.new('L',(S,S),0); d=ImageDraw.Draw(im)
for l in lines: d.line([((x-x0)/px,(z-z0)/px) for x,z in l],fill=255,width=1)
wall=np.array(im)>0
lab,n=ndimage.label(~wall)
vote=np.zeros((n+1,2))
for l in lines:
  for (ax,az),(bx,bz) in zip(l,l[1:]):
    dx,dz=bx-ax,bz-az; L=(dx*dx+dz*dz)**.5
    if L<1: continue
    mx,mz=(ax+bx)/2,(az+bz)/2
    # left of direction in x east, z south
    for side,k in ((1,0),(-1,1)):
      q=(mx+side*dz/L*10,mz-side*dx/L*10); i,j=int((q[0]-x0)/px),int((q[1]-z0)/px)
      if 0<=i<S and 0<=j<S: vote[lab[j,i],k]+=1
sea=np.zeros(n+1,bool); sea[vote[:,1]>vote[:,0]]=True; sea[0]=False
w=sea[lab]
im=Image.fromarray((w*255).astype('uint8')); d=ImageDraw.Draw(im)
for p in polys: d.polygon([((x-x0)/px,(z-z0)/px) for x,z in p],fill=255)
w=np.array(im)>0
print('water share',w.mean())
sd=(ndimage.distance_transform_edt(w)-ndimage.distance_transform_edt(~w))*px
sd=sd.reshape(N,SS,N,SS).mean((1,3))
b=np.clip(np.sign(sd)*np.sqrt(np.abs(sd)/400)*127+128,0,255).astype('uint8')
b.tofile(f'../snap/site/public/data/coast-{name}.bin')
json.dump(dict(x=x0,z=z0,size=2*half,n=N),open(f'../snap/site/public/data/coast-{name}.json','w'))
Image.fromarray(b).resize((512,512)).save(f'../shots/coast-{name}.jpg')
