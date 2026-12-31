"""AV2 faces: a modelled face for a hero body, built from its front-view portrait.

A new skin patch (texture from assets/references/faces) replaces the painted face: open eye sockets with 3D
eyes, eyelids, lips, and the shape keys blink, blinkMid and smile (app/src/world3d/faceLife.ts plays them).
The body, its rig and its clips are untouched.

  python blender/scripts/av2_face.py <hero id> <body.glb> <out.glb>      (needs bpy, triangle, scipy, opencv)
  node scripts/av2/packFace.mjs <out.glb> app/public/kits/av2/<hero id>.glb

<body.glb> is the hero as it was before it had a modelled face (git show 34159a1:app/public/kits/av2/<id>.glb).
"""
import bpy,numpy as np,cv2,triangle,sys,math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.interpolate import RBFInterpolator
from scipy.ndimage import gaussian_filter,map_coordinates
import os,tempfile
HERO,SRC,OUT=sys.argv[-3:]
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from av2_face_spec import FACES
K=FACES[HERO];TMP=tempfile.mkdtemp()
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..')
S=.34/900
def px(x,y): return np.array([(x-450)*S,1.63-(y-450)*S])      # front-view pixel -> world x,y
CX=K['cx'];CXR=K['ref_cx']                     # face middle: body front view, portrait
REF=cv2.cvtColor(cv2.imread(os.path.join(ROOT,'assets/references/faces',K['ref'])),cv2.COLOR_BGR2RGB).astype(np.float32)/255
RK=REF.shape[0]/900                               # portrait coordinates are on a 900 px square
from scipy.interpolate import PchipInterpolator
YR=np.array(K['ref_y'],float);YB=np.array(K['body_y'],float)   # eye line, nose base, mouth line, chin
SY=(YB[-1]-YB[0])/(YR[-1]-YR[0]);SX=SY*K.get('wide',1.05)
yr=np.r_[YR[0]-400,YR[0]-60,YR,YR[-1]+200];yb=np.r_[YB[0]-400*SY,YB[0]-60*SY,YB,YB[-1]+200*SY]
Yf=PchipInterpolator(yr,yb);Yi=PchipInterpolator(yb,yr)
def fwd(p): p=np.asarray(p,float);return np.stack([CX+(p[...,0]-CXR)*SX,Yf(p[...,1])],-1)
def back(p): p=np.asarray(p,float);return np.stack([CXR+(p[...,0]-CX)/SX,Yi(np.clip(p[...,1],yb[0],yb[-1]))],-1)
EYE={-1:fwd(K['eye_l']),1:fwd(K['eye_r'])};IRIS={-1:K['iris_l'],1:K['iris_r']}
MH=K['mouth_hw']*SX;MC=float(Yf(K['mouth_corner_y']));ML=float(YB[2]);LU,LD=K['lips']
mline=lambda a:ML-(ML-MC)*np.minimum(np.abs(a)/MH,1.25)**1.8
EY=float(YB[0])
# ---- original body
bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.gltf(filepath=SRC)
body=next(o for o in bpy.data.objects if o.type=='MESH' and o.vertex_groups);arm=body.parent
for o in list(bpy.data.objects):
    if o.type=='MESH' and o is not body: bpy.data.objects.remove(o)
me=body.data;MW=np.array(body.matrix_world)
V=np.array([v.co for v in me.vertices]);V=V@MW[:3,:3].T+MW[:3,3];V=np.c_[V[:,0],V[:,2],-V[:,1]]  # -> gltf axes
me_n=np.array([v.normal for v in me.vertices])@MW[:3,:3].T;me_n=np.c_[me_n[:,0],me_n[:,2],-me_n[:,1]];me_n/=np.linalg.norm(me_n,axis=1)[:,None]
F=[tuple(p.vertices) for p in me.polygons];hg=body.vertex_groups['Head'].index
ng=body.vertex_groups['Neck'].index
bvh=BVHTree.FromPolygons([Vector(v) for v in V],F)
C=np.array([*px(CX,EY+55),.02]);AX=K.get('patch_w',1.0)
def dirs(th,ph): return np.stack([np.sin(th)*np.cos(ph),np.sin(ph),np.cos(th)*np.cos(ph)],-1)
def sup(q,ax,cy,ay): return ((np.abs(q[...,0])/ax)**2.6+np.abs((q[...,1]-cy)/ay)**2.6)**(1/2.6)
PCY,PAY=K.get('patch',(.06,.72))
def edge(q): return sup(q,AX,PCY,PAY)           # the new patch: brows to below the mouth, inside plain skin
def wide(q): return sup(q,1.36,-.03,1.05)       # the whole face: body skin here wears the new texture too
def toparam(P): d=P-C;r=np.linalg.norm(d,axis=-1);return np.stack([np.arctan2(d[...,0],d[...,2]),np.arcsin(d[...,1]/r)],-1),r
# radius field on a grid
T0,T1,P0,P1=-1.45,1.45,-1.25,1.25;N=241
th=np.linspace(T0,T1,N);ph=np.linspace(P0,P1,N);TH,PH=np.meshgrid(th,ph);D=dirs(TH,PH);R=np.full((N,N),np.nan)
for i in range(N):
    for j in range(N):
        h=bvh.ray_cast(Vector(C),Vector(D[i,j]))
        if h[0] is not None: R[i,j]=h[3]
print('radius',np.nanmin(R),np.nanmedian(R),np.nanmax(R),'miss',np.isnan(R).sum())
R=np.where(np.isnan(R),np.nanmedian(R),R)
raw=R.copy()
im=max(bpy.data.images,key=lambda i:('diffuse' in i.name));ow,oh=im.size;OI=np.array(im.pixels[:],np.float32).reshape(oh,ow,-1)[::-1,:,:3]
uvl=np.zeros(len(me.loops)*2);me.uv_layers[0].data.foreach_get('uv',uvl);uvl=uvl.reshape(-1,2)
def samp(uv): x=np.clip((uv[...,0]%1)*ow,0,ow-1).astype(int);y=np.clip((1-uv[...,1]%1)*oh,0,oh-1).astype(int);return OI[y,x]
fc=np.array([samp(uvl[list(p.loop_indices)]).mean(0) for p in me.polygons])
fhair=(fc.mean(1)<.40)
OC=np.zeros((N,N,3))
for i in range(N):
    for j in range(N):
        h=bvh.ray_cast(Vector(C),Vector(D[i,j]))
        if h[0] is None: OC[i,j]=(.3,.18,.14);continue
        p=me.polygons[h[2]];vs=V[list(p.vertices)];uvs=uvl[list(p.loop_indices)][:3]
        a,b,c=vs[:3];q=np.array(h[0]);M_=np.linalg.lstsq(np.c_[a-c,b-c],q-c,rcond=None)[0];w_=np.array([M_[0],M_[1],1-M_.sum()]);OC[i,j]=samp(w_@uvs)
N2=480;t2=np.linspace(T0,T1,N2);p2=np.linspace(P0,P1,N2);D2=dirs(*np.meshgrid(t2,p2));OH=np.zeros((N2,N2,3))
iv={k:np.linalg.pinv(np.c_[V[f_[0]]-V[f_[2]],V[f_[1]]-V[f_[2]]]) for k,f_ in enumerate(F)}
for i in range(N2):
    for j in range(N2):
        h=bvh.ray_cast(Vector(C),Vector(D2[i,j]))
        if h[0] is None: OH[i,j]=(.3,.18,.14);continue
        k=h[2];a_,b_=iv[k]@(np.array(h[0])-V[F[k][2]]);li_=list(me.polygons[k].loop_indices);OH[i,j]=samp(np.array([a_,b_,1-a_-b_])@uvl[li_])
xf=X0=C+D*raw[...,None]
fx=(xf[...,0]/S+450-CX);fy=450-(xf[...,1]-1.63)/S
core=(np.abs(fx)<185)&(fy>EY-115)&(fy<YB[-1]-25)
HL=np.array(K['hair'],np.float32)   # hair and sideburns of this body, front view px
HAIR=np.array([[cv2.pointPolygonTest(HL,(float(a+CX),float(b)),False)>0 for a,b in zip(x_,y_)] for x_,y_ in zip(fx,fy)]).astype(float)
HAIR*=(np.abs(TH)<1.25);HAIR=gaussian_filter(HAIR,.8)
def field(F,t,p,o=1): return map_coordinates(F,[(np.asarray(p)-P0)/(P1-P0)*(N-1),(np.asarray(t)-T0)/(T1-T0)*(N-1)],order=o,mode='nearest')
def onsurf(xy,F): # front-view world xy -> point on field surface by iterating depth
    xy=np.atleast_2d(xy);z=np.full(len(xy),.11)
    for _ in range(40):
        q,r=toparam(np.c_[xy,z]);r2=field(F,q[:,0],q[:,1]);k=r2**2-(xy[:,0]-C[0])**2-(xy[:,1]-C[1])**2
        z=.5*z+.5*(C[2]+np.sqrt(np.maximum(k,1e-6)))
    return np.c_[xy,z]
# smooth but keep nose
X=C+D*R[...,None];nose=np.exp(-(((X[...,0]-C[0])/K.get('nose_w',.02))**2)-(((X[...,1]-px(0,YB[1]-37)[1])/.022)**2))
Rs=gaussian_filter(R,5);R=Rs*(1-nose)+gaussian_filter(R,1.6)*nose
R=.5*(R+R[:,::-1])      # symmetric face
e_=edge(np.stack([TH,PH],-1));b_=np.clip((e_-.70)/.2,0,1);b_=b_*b_*(3-2*b_);raw1=np.minimum(raw,.17);R=R*(1-b_)+gaussian_filter(raw1,1.2)*b_   # meets the body exactly at the edge
# ---- eyeballs
eyes=[]
for sx in(-1,1):
    o=np.array([px(*p) for p in EYE[sx]]);
    # dense closed outline by periodic spline
    from scipy.interpolate import splprep,splev
    tck,_=splprep(np.r_[o,o[:1]].T,s=0,per=True);u=np.arange(36)/36;out=np.array(splev(u,tck)).T
    c=(out.min(0)+out.max(0))/2;s=onsurf(c[None],R)[0];rad=.0315*np.ptp(out[:,0])/.0446
    n=np.array([sx*.16,-.02,1]);n/=np.linalg.norm(n)
    cen=s-n*(rad+.0005);eyes.append(dict(sx=sx,out=out,cen=cen,rad=rad,c=c))
def ballz(e,xy,g): # front depth of sphere of radius rad+g at xy
    d=xy-e['cen'][:2];return e['cen'][2]+np.sqrt(np.maximum((e['rad']+g)**2-(d**2).sum(-1),1e-7))
def sd(poly,xy): return -np.array([cv2.pointPolygonTest((poly*1e4).astype(np.float32),(float(a*1e4),float(b*1e4)),True) for a,b in xy])/1e4
def surface(xy):
    """target face surface: smoothed original + lids over the eyeballs + lips"""
    P=onsurf(xy,R);z=P[:,2].copy()
    for e in eyes:
        d=np.maximum(sd(e['out'],xy),0);w=np.exp(-(d/.0075)**2);lid=ballz(e,xy,.0011)+.0010*np.clip(d/.0025,0,1)
        # upper lid fold
        z=z*(1-w)+np.where(np.linalg.norm(xy-e['cen'][:2],axis=1)<e['rad'],lid,z)*w
    pxx=xy[:,0]/S+450-CX;pyy=450-(xy[:,1]-1.63)/S
    line=mline(pxx);t=np.clip(1-(np.abs(pxx)/MH)**2,0,1);dy=pyy-line
    z+=t*(.0024*np.exp(-((dy+LU*.55)/(LU*.5))**2)+.0032*np.exp(-((dy-LD*.55)/(LD*.4))**2)-.0022*np.exp(-(dy/3.6)**2))
    z-=.0012*np.exp(-((np.abs(pxx)-MH-3)/10)**2-((pyy-MC)/10)**2)
    return np.c_[xy,z]
# ---- triangulated patch in param space
def reg(t): d=np.stack([AX*np.sin(t),PAY*np.cos(t)],-1);return d/edge(d+[0,PCY])[:,None]+[0,PCY]
bd=reg(np.linspace(0,2*np.pi,96,endpoint=False))
pts=[bd];segs=[(i,(i+1)%96) for i in range(96)];holes=[];n0=96
for e in eyes:
    q,_=toparam(surface(e['out']));e['i0']=n0;pts.append(q);segs+=[(n0+i,n0+(i+1)%36) for i in range(36)];n0+=36
    holes.append(toparam(surface(e['c'][None]))[0][0])
    for k,g in enumerate((.0011,.0023,.0036,.005,.0066,.0085,.0115)):
        m=np.roll(e['out'],-1,0)-np.roll(e['out'],1,0);nn=np.c_[m[:,1],-m[:,0]];nn/=np.linalg.norm(nn,axis=1)[:,None]
        if (nn*(e['out']-e['c'])).sum()<0: nn=-nn
        ring=e['out']+nn*g
        if k>4: ring=ring[::2]
        q,_=toparam(surface(ring));pts.append(q);n0+=len(q)
mm=[]
for a in np.linspace(-MH,MH,27):
    ln=float(mline(a))
    for dy in(-LU,-LU*.55,-LU*.22,0,LD*.13,LD*.38,LD*.7,LD):
        k=max(1-(abs(a)/(MH*1.08))**2,.12);mm.append(px(CX+a,ln+dy*k))
q,_=toparam(surface(np.array(mm)));pts.append(q)
A=triangle.triangulate(dict(vertices=np.concatenate(pts),segments=np.array(segs),holes=np.array(holes)),'pq25a0.007')
Q=A['vertices'];TR=A['triangles'];print('patch',len(Q),len(TR))
def patchpos(Q):
    r=field(R,Q[:,0],Q[:,1]);P=C+dirs(Q[:,0],Q[:,1])*r[:,None]
    front=(np.abs(Q[:,0])<.95)
    P2=P.copy();P2[front]=surface(P[front,:2])
    # surface() keeps x,y; use its z only where the patch faces the front
    w=np.clip((.95-np.abs(Q[:,0]))/.25,0,1)*np.clip((Q[:,1]+.95)/.25,0,1);P=P*(1-w[:,None])+P2*w[:,None]
    ed=edge(Q);off=np.interp(ed,[0,.9,1],[.0006,.0004,-.0022])
    off=off-.007*np.clip(field(HAIR,Q[:,0],Q[:,1])*1.5-.25,0,1);d=P-C;return P+d/np.linalg.norm(d,axis=1)[:,None]*off[:,None]
P=patchpos(Q)
for e in eyes:
    i=e['i0'];P[i:i+36]=surface(e['out'])
front2=lambda P:np.c_[P[:,0]/S+450,450-(P[:,1]-1.63)/S]
# ---- shape keys on the patch
def smile(P):
    B=P.copy();f=front2(P);a=f[:,0]-CX;w=np.exp(-((np.abs(a)-MH)/42)**2-((f[:,1]-MC)/36)**2)
    B[:,0]+=np.sign(a)*w*8*S;B[:,1]+=w*13*S;ck=np.exp(-((np.abs(a)-MH-27)/45)**2-((f[:,1]-MC+62)/38)**2);B[:,2]+=ck*.0035;B[:,1]+=ck*4*S
    return B
Pb,Ps=P.copy(),smile(P)
# ---- texture 1024: skin in the left/top 1024x880, eye disc in the bottom strip
W=1024;SK=(0,0,1,.84)
def uvskin(Q): return np.c_[(Q[:,0]+1.36)/2.72,(Q[:,1]+1.10)/2.20*.84+.16]
uv=uvskin(Q)
yy,xx=np.mgrid[0:W,0:W];u=(xx+.5)/W;v=1-(yy+.5)/W
t=u*2.72-1.36;p=(v-.16)/.84*2.20-1.10;Pw=C+dirs(t,p)*field(R,t,p)[...,None];f=np.stack([Pw[...,0]/S+450,450-(Pw[...,1]-1.63)/S],-1)
g=(back(f)*RK).astype(np.float32)
M=np.zeros(REF.shape[:2],np.uint8);cv2.fillPoly(M,[np.round(np.array(K['skin'])*RK).astype(np.int32)],255)
lum=cv2.GaussianBlur(REF.mean(-1),(0,0),1.5);keep=np.zeros(lum.shape,bool)
for x0,y0,x1,y1 in K['keep']: keep[int(y0*RK):int(y1*RK),int(x0*RK):int(x1*RK)]=True      # brows, eyes, mouth stay as painted
hair=((lum<.40)&~keep).astype(np.uint8);M[cv2.dilate(hair,np.ones((15,15)))>0]=0
wgt=((M>0)&(lum>.45)).astype(np.float32);sg=80
low=np.stack([cv2.GaussianBlur(REF[...,k]*wgt,(0,0),sg)/np.maximum(cv2.GaussianBlur(wgt,(0,0),sg),1e-3) for k in range(3)],-1)
rskin=np.array([np.median(REF[...,k][wgt>0]) for k in range(3)])
gm=((OC.mean(-1)>.42)&(OC[...,0]>OC[...,2]*1.25)&~core|((fy>YB[-1]-85)&(OC.mean(-1)>.4))).astype(float);sg=9
nw=np.array([sum(x.weight for x in v.groups if x.group==ng) for v in me.vertices])
nk=np.array([nw[list(p.vertices)].mean()>.5 and p.normal.y<-.3 for p in me.polygons])&(fc.mean(1)>.42)&(fc[:,0]>fc[:,2]*1.25)
bskin=np.array(K['neck']) if 'neck' in K else (np.median(fc[nk],0) if nk.sum()>8 else rskin)
gain=(bskin/rskin)**K.get('match',.8);skin=rskin*gain;print('skin portrait',rskin,'neck',bskin,'n',nk.sum(),flush=True)
flat=REF*(rskin/np.maximum(low,.05))**.35*gain
ms=cv2.GaussianBlur(cv2.erode(M,np.ones((17,17))).astype(np.float32)/255,(0,0),9)
smp=lambda I:cv2.remap(I.astype(np.float32),g[...,0],g[...,1],cv2.INTER_AREA if 0 else cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
tex=smp(flat);m=np.clip(smp(ms),0,1)*np.clip((1.05-np.abs(t))/.25,0,1)
tex=tex*m[...,None]+skin*(1-m[...,None])
oc=np.stack([field(gaussian_filter(OC[...,k]*gm,sg)/np.maximum(gaussian_filter(gm,sg),1e-3),t,p) for k in range(3)],-1);cf=np.clip(field(gaussian_filter(gm,sg),t,p)*6,0,1)[...,None];oc=oc*cf+skin*(1-cf)
bl=np.clip((wide(np.stack([t,p],-1))-.74)/.24,0,1)[...,None];bl=bl*bl*(3-2*bl);tex=tex*(1-bl)+oc*bl
hc=np.stack([map_coordinates(OH[...,k],[(p-P0)/(P1-P0)*(N2-1),(t-T0)/(T1-T0)*(N2-1)],order=1,mode='nearest') for k in range(3)],-1)
far=np.clip(np.round(HL),-3000,3000).astype(np.int32);HM=np.zeros((900,900),np.uint8);cv2.fillPoly(HM,[far],255);HM=cv2.GaussianBlur(HM.astype(np.float32)/255,(0,0),2.2)
hm=cv2.remap(HM,f[...,0].astype(np.float32),f[...,1].astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)*(np.abs(t)<1.3);hm=np.clip(hm*1.6-.1,0,1)[...,None];tex=tex*(1-hm)+hc*hm
# inside the eye openings only a thin lid edge shows: no white may bleed in through the mip levels
for e in eyes:
    o=front2(np.c_[e['out'],np.zeros(36)]).astype(np.float32);cc_=o.mean(0)
    sel=(np.abs(f[...,0]-cc_[0])<95)&(np.abs(f[...,1]-cc_[1])<80);ds=np.full((W,W),99,np.float32)
    ds[sel]=[-cv2.pointPolygonTest(o,(float(a),float(b)),True) for a,b in f[sel]]
    k=np.clip((1.6-ds)/1.6,0,1)*np.where(f[...,1]<cc_[1]+8,1,0);tex=tex*(1-k[...,None])+np.array(K['liner'])*k[...,None]
    k=np.clip((1.6-ds)/1.6,0,1)*np.where(f[...,1]<cc_[1]+8,0,1);tex=tex*(1-k[...,None])+skin*np.array([.72,.6,.55])*k[...,None]
# eye texture: disc strip
ES=150;ec=(ES//2+6,W-ES//2-6);ey=np.zeros((W,W),bool)
dx=(xx-ec[0])/(ES/2);dyy=(yy-ec[1])/(ES/2);r=np.hypot(dx,dyy);a=np.arctan2(dyy,dx);zone=yy>=W-160
e=eyes[1];ix,iy,ir=IRIS[1];IR=ir*(SX+SY)/2*S/(e['rad']*np.sin(.98)/.98)
scl=np.array([.97,.94,.90])*(1-.16*np.clip((r-.5)/.5,0,1))[...,None]
sm=lambda e0,e1,x:np.clip((x-e0)/(e1-e0),0,1)
qx=ix+dx/IR*ir;qy=iy+dyy/IR*ir;er=np.array(K['eye_r'],np.float32)
def port(x,y): return cv2.remap(REF,(x*RK).astype(np.float32),(y*RK).astype(np.float32),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
di=np.full((W,W),-9.,np.float32);sz=zone&(r<IR*1.1);di[sz]=[cv2.pointPolygonTest(er,(float(a),float(b)),True) for a,b in zip(qx[sz],qy[sz])]
iris=port(qx,qy);vis=np.clip((di-1.5)/2.5,0,1)[...,None];iris=iris*vis+port(qx,2*iy-qy)*.55*(1-vis)
k=sm(IR+.012,IR-.012,r)[...,None];eyec=scl*(1-k)+iris*k
eyec*=(1-.38*sm(.0,-.62,dyy))[...,None]
tex=np.where(zone[...,None],eyec,tex)
lash=(zone&(xx>220));tex[lash]=(.05,.03,.025);lz=zone&(xx>165)&(xx<=215);q_=np.clip((W-yy-20)/115,0,1)[...,None];tex=np.where(lz[...,None],skin*np.array([.80,.72,.68])*(1-q_)+skin*np.array([.93,.88,.86])*q_,tex)
cv2.imwrite(TMP+'/face_diffuse.png',cv2.cvtColor((np.clip(tex,0,1)*255).astype(np.uint8),cv2.COLOR_RGB2BGR))
rough=np.full((W,W),.52,np.float32);lx=f[...,0]-CX;ln=mline(lx);lip=(np.abs(lx)<MH*.93)&(f[...,1]>ln-LU)&(f[...,1]<ln+LD);rough[lip]=.34;rough=cv2.GaussianBlur(rough,(0,0),3);rough[zone]=.12;rough[lash]=.7;rough[zone&(xx>165)&(xx<=215)]=.5
orm=np.zeros((W,W,3),np.uint8);orm[...,1]=(rough*255);cv2.imwrite(TMP+'/face_orm.png',cv2.cvtColor(orm,cv2.COLOR_RGB2BGR)[::4,::4])
# ---- eyeballs + rims + lashes geometry
CO=[np.zeros_like(P)];VV=[P];BB=[Pb];SS=[Ps];UU=[uv];FF=[TR];nv=len(P)
def add(p,b,s,u,f,e=None,g=.0010):
    global nv;c=np.zeros_like(p)
    if e is not None: mid=(p+b)/2;c[:,2]=np.maximum(ballz(e,mid[:,:2],g)-mid[:,2],0)
    CO.append(c);VV.append(p);BB.append(b);SS.append(s);UU.append(u);FF.append(np.array(f)+nv);nv+=len(p)
for e in eyes:
    # front cap of the ball, gaze straight ahead and slightly inward
    i_=px(*fwd(IRIS[e['sx']][:2]));q_=(i_-e['cen'][:2])/e['rad'];gz=np.array([q_[0],q_[1],np.sqrt(1-(q_**2).sum())]);ax=np.cross([0,1,0],gz);ax/=np.linalg.norm(ax);ay=np.cross(gz,ax)
    p=[e['cen']+gz*e['rad']];uu=[(0,0)];fs=[];nr,ns=10,36
    for i in range(1,nr+1):
        an=i/nr*1.35
        for j in range(ns):
            q=j/ns*2*np.pi;p.append(e['cen']+e['rad']*(np.cos(an)*gz+np.sin(an)*(np.cos(q)*ax+np.sin(q)*ay)));k=min(np.sin(an)/np.sin(.98)*.98,1) if an<1.57 else 1;uu.append((k*np.cos(q),k*np.sin(q)))
    for j in range(ns): fs.append((0,1+j,1+(j+1)%ns))
    for i in range(nr-1):
        for j in range(ns): A0,B0=1+i*ns+j,1+i*ns+(j+1)%ns;fs+=[(A0,A0+ns,B0+ns),(A0,B0+ns,B0)]
    p=np.array(p);uu=np.array(uu);p[:,2]-=2*np.maximum(sd(e['out'],p[:,:2])-.001,0)   # nothing of the ball may show outside its opening
    U=np.c_[(ec[0]+uu[:,0]*ES/2)/W,1-(ec[1]-uu[:,1]*ES/2)/W];add(p,p,p,U,fs)
    i=e['i0'];o=P[i:i+36];ob=Pb[i:i+36]
    inn=o.copy();inn[:,:2]=e['c']+(o[:,:2]-e['c'])*.96;inn[:,2]=ballz(e,inn[:,:2],-.005);ib=ob.copy();ib[:,2]-=.003
    x0,x1=o[:,0].min(),o[:,0].max();n=19;xs=(x0+x1)/2+(x1-x0)/2*np.sin(np.linspace(-np.pi/2,np.pi/2,n))
    cl=np.r_[o,o[:1]]
    def cross(x):
        c=[a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]) for a,b in zip(cl[:-1],cl[1:]) if (a[0]-x)*(b[0]-x)<=0 and a[0]!=b[0]];return max(c),min(c)
    ul=np.array([cross(x) for x in np.clip(xs,x0+1e-5,x1-1e-5)]);up_,lo_=ul[:,0],ul[:,1]
    m=9;op=[];sh=[]
    for k in range(m):
        q=k/(m-1);yo=up_+.0035*(1-q)+.0004*q;ys=up_+.0035-(up_+.0035-lo_+.0004)*q
        op.append(np.c_[xs,yo,ballz(e,np.c_[xs,yo],.0003)-.0004*(1-q)]);sh.append(np.c_[xs,ys,ballz(e,np.c_[xs,ys],.0005+.0003*q)])
    op,sh=np.concatenate(op),np.concatenate(sh);fs=[]
    for k in range(m-1):
        for j in range(n-1): A0=k*n+j;fs+=[(A0,A0+n,A0+n+1),(A0,A0+n+1,A0+1)]
    vv=np.repeat(np.arange(m)/(m-1),n);U=np.c_[np.full(m*n,190/W),(20+vv*115)/W];add(op,sh,op,U,fs,e)
    # lash line: follows the lid edge; thicker and longer toward the outer corner
    ln_=.0010+K['lash']*np.clip(((xs-e['c'][0])*e['sx']/.022+.8)/1.8,0,1)**1.4
    def strip(y,z,dn):
        b_=np.c_[xs,y,z+.0004];d=np.c_[(xs-e['c'][0])*.55,np.full(n,.016*dn)];d/=np.linalg.norm(d,axis=1)[:,None]
        return np.r_[b_-[0,.0011,0],b_+np.c_[d*ln_[:,None],np.full(n,.0026)]]
    lo_s=strip(up_,ballz(e,np.c_[xs,up_],.0008),1);cl_s=strip(lo_-.0002,ballz(e,np.c_[xs,lo_],.0014),-.35)
    fs=[]
    for j in range(n-1): q=[(j,j+1,n+j+1),(j,n+j+1,n+j)];fs+=q+[x[::-1] for x in q]
    add(lo_s,cl_s,lo_s,np.tile([.6,.06],(2*n,1)),fs,e,.0018)
VV,BB,SS,UU,FF,CO=map(np.concatenate,(VV,BB,SS,UU,FF,CO));print('new face tris',len(FF))
# ---- drop original face triangles under the patch
GW=[{x.group:x.weight for x in v.groups} for v in me.vertices]
Wt=np.array([g_.get(hg,0)+g_.get(ng,0) for g_ in GW]);qv,rv=toparam(V);ed=edge(qv);wd=wide(qv)
fpx=np.c_[V[:,0]/S+450,450-(V[:,1]-1.63)/S]
inh=np.array([cv2.pointPolygonTest(HL,(float(a),float(b)),False)>0 for a,b in fpx])
cen=np.array([V[list(p)].mean(0) for p in F]);first=np.zeros(len(F),bool)
for k,c_ in enumerate(cen):
    if np.linalg.norm(c_-C)<.3: h=bvh.ray_cast(Vector(C),Vector(c_-C));first[k]=h[2]==k
core_=(fpx[:,1]>EY-100)&(np.abs(fpx[:,0]-CX)<205)&(V[:,2]>.03)&(np.abs(rv-field(raw,qv[:,0],qv[:,1]))<.03)
import bmesh
drop,shared=[],[]
cpx=np.c_[cen[:,0]/S+450,450-(cen[:,1]-1.63)/S]
overeye=np.zeros(len(F),bool)
for e in eyes:
    o_=front2(np.c_[e['out'],np.zeros(36)]).astype(np.float32)
    dv=np.array([cv2.pointPolygonTest(o_,(float(a),float(b)),True) for a,b in fpx]);dc=np.array([cv2.pointPolygonTest(o_,(float(a),float(b)),True) for a,b in cpx])
    overeye|=((np.array([dv[list(p)].max() for p in F])>-6)|(dc>-10))&(cen[:,2]>e['cen'][2])
thm=np.array([np.abs(qv[list(p),0]).mean() for p in F])
for k,p in enumerate(F):
    v=list(p)
    if Wt[v].min()<.5 or V[v,2].min()<-.06: continue
    if overeye[k] and (first[k] or core_[v].any()) and ed[v].max()<1.02: drop.append(k)
    elif ed[v].max()<.90 and (first[k] or core_[v].all()) and not (inh[v].any() and fhair[k]): drop.append(k)
    elif wd[v].max()<.99 and first[k] and not (fhair[k] and (inh[v].all() or (thm[k]>.6 and inh[v].any()))): shared.append(k)   # stays, but wears the new skin: no colour seam
bm=bmesh.new();bm.from_mesh(me);bm.faces.ensure_lookup_table();df=[bm.faces[k] for k in drop+shared]
bmesh.ops.delete(bm,geom=df,context='FACES');bm.to_mesh(me);bm.free();print('dropped',len(drop),'reskinned',len(shared))
sv=sorted({v for k in shared for v in F[k]});sx_={v:len(VV)+i for i,v in enumerate(sv)}
SW=[GW[v] for v in sv];NH=len(VV);add_=V[sv]
VV,BB,SS,CO=np.r_[VV,add_],np.r_[BB,add_],np.r_[SS,smile(add_)],np.r_[CO,np.zeros_like(add_)]
UU=np.r_[UU,uvskin(qv[sv])];FF=np.r_[FF,[[sx_[v] for v in F[k]] for k in shared]] if shared else FF
# ---- Blender object
back_=lambda P:np.c_[P[:,0],-P[:,2],P[:,1]]
Mi=np.linalg.inv(MW);loc=lambda P:back_(P)@Mi[:3,:3].T+Mi[:3,3]
nm=bpy.data.meshes.new('av2_face');nm.from_pydata(loc(VV).tolist(),[],FF.tolist());ob=bpy.data.objects.new('av2_face',nm);bpy.context.scene.collection.objects.link(ob);ob.parent=body.parent;ob.matrix_world=body.matrix_world
ul=nm.uv_layers.new();li=np.array([l.vertex_index for l in nm.loops]);ul.data.foreach_set('uv',UU[li].ravel())
nm.shade_smooth();gn=[g_.name for g_ in body.vertex_groups]
for n in gn: ob.vertex_groups.new(name=n)
ob.vertex_groups['Head'].add(list(range(NH)),1,'REPLACE')
for i,g_ in enumerate(SW):
    for a,b in g_.items(): ob.vertex_groups[gn[a]].add([NH+i],b,'REPLACE');md=ob.modifiers.new('a','ARMATURE');md.object=arm
ob.shape_key_add(name='Basis')
for n,B in(('blink',BB),('smile',SS),('blinkMid',VV+CO)): k=ob.shape_key_add(name=n);k.data.foreach_set('co',loc(B).ravel())
mt=bpy.data.materials.new('av2_face');mt.use_nodes=True;nt=mt.node_tree;bs=nt.nodes['Principled BSDF']
i1=nt.nodes.new('ShaderNodeTexImage');i1.image=bpy.data.images.load(TMP+'/face_diffuse.png');nt.links.new(i1.outputs[0],bs.inputs['Base Color'])
i2=nt.nodes.new('ShaderNodeTexImage');i2.image=bpy.data.images.load(TMP+'/face_orm.png');i2.image.colorspace_settings.name='Non-Color';sp=nt.nodes.new('ShaderNodeSeparateColor');nt.links.new(i2.outputs[0],sp.inputs[0]);nt.links.new(sp.outputs[1],bs.inputs['Roughness']);bs.inputs['Metallic'].default_value=0
nm.materials.append(mt)
# one smooth shading field for the patch and the body skin around it, so the join does not catch the light
Pg=C+D*R[...,None];Pp=patchpos(np.stack([TH,PH],-1).reshape(-1,2)).reshape(N,N,3);Pp=np.stack([gaussian_filter(Pp[...,k],1.0) for k in range(3)],-1)
def gnorm(G): a=np.gradient(G,axis=1);b=np.gradient(G,axis=0);n_=np.cross(a,b);return n_/np.maximum(np.linalg.norm(n_,axis=-1,keepdims=True),1e-9)
raws=C+D*gaussian_filter(np.minimum(raw,.17),2.0)[...,None];Na,Nb=gnorm(Pp),gnorm(raws)
wn=np.clip((edge(np.stack([TH,PH],-1))-.62)/.3,0,1)[...,None];wn=wn*wn*(3-2*wn);Nf=Na*(1-wn)+Nb*wn
nm.update();VN=np.array([v.normal for v in nm.vertices]);R3=Mi[:3,:3]/np.linalg.norm(Mi[:3,0])
def setn(idx,q,keep=None):
    n_=np.stack([field(Nf[...,k],q[:,0],q[:,1]) for k in range(3)],-1)
    if keep is not None:
        o_=np.array([me_n[v] for v in sv]);w_=np.clip((wide(q)-.80)/.17,0,1)[:,None];w_=np.maximum(w_,np.array([[1.] if inh[v] else [0.] for v in sv]));n_=n_/np.linalg.norm(n_,axis=1)[:,None]*(1-w_)+o_*w_
    n_/=np.linalg.norm(n_,axis=1)[:,None];VN[idx]=back_(n_)@R3.T
setn(np.arange(len(Q)),Q)
if sv: setn(np.arange(NH,len(VV)),qv[sv],True)
nm.normals_split_custom_set_from_vertices(VN.tolist())
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',export_image_format='WEBP',export_image_quality=88,export_animations=True,export_morph=True,export_morph_normal=False)
