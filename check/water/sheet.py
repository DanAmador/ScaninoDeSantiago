import sys,cv2,numpy as np
o,cols,*f=sys.argv[1:]; ims=[cv2.imread(x) for x in f]; h=430
ims=[cv2.resize(i,(int(i.shape[1]*h/i.shape[0]),h),interpolation=cv2.INTER_AREA) for i in ims]
for i,n in zip(ims,f): cv2.putText(i,n.split('/')[-1][:-4],(8,20),0,.55,(0,0,0),3); cv2.putText(i,n.split('/')[-1][:-4],(8,20),0,.55,(255,255,255),1)
w=max(i.shape[1] for i in ims); ims=[cv2.copyMakeBorder(i,0,0,0,w-i.shape[1],0) for i in ims]; c=int(cols)
while len(ims)%c: ims.append(np.zeros_like(ims[0]))
cv2.imwrite(o,np.vstack([np.hstack(ims[k:k+c]) for k in range(0,len(ims),c)]),[1,88])
