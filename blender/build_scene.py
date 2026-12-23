# pip install bpy pillow numpy   (bpy = Blender as a Python module; made with 5.3.1)
# python3 blender/build_scene.py -> battlecup.blend, scene.glb, ../model.js, ../shadow.png
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=os.path.dirname(HERE)
print('Blender',bpy.app.version_string)
bpy.ops.wm.read_factory_settings(use_empty=True)
C=bpy.context
def mat(n,c,r=.5,m=0):
    x=bpy.data.materials.new(n); x.use_nodes=True
    b=next(k for k in x.node_tree.nodes if k.type=='BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=r; b.inputs['Metallic'].default_value=m
    return x
def obj(n,vs,fs,m,smooth=True):
    me=bpy.data.meshes.new(n); me.from_pydata(vs,[],fs); me.validate()
    bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free()
    if smooth: me.shade_smooth()
    me.materials.append(m); o=bpy.data.objects.new(n,me); C.collection.objects.link(o); return o
def lathe(n,prof,m,seg=96,f=lambda r,z,a:(r*math.cos(a),r*math.sin(a),z)):
    k=len(prof); vs=[f(r,z,2*math.pi*i/seg) for i in range(seg) for r,z in prof]
    fs=[(i*k+j,((i+1)%seg)*k+j,((i+1)%seg)*k+j+1,i*k+j+1) for i in range(seg) for j in range(k-1)]
    return obj(n,vs,fs,m)
def bevel(o,w,s=5):
    b=o.modifiers.new('b','BEVEL'); b.width=w; b.segments=s; b.limit_method='ANGLE'
    o.modifiers.new('n','WEIGHTED_NORMAL').keep_sharp=True
def arc(cx,cz,r,a0,a1,n=6):
    return [(cx+r*math.cos(math.radians(a0+(a1-a0)*i/n)),cz+r*math.sin(math.radians(a0+(a1-a0)*i/n))) for i in range(n+1)]
# scale: 1 unit = 10 cm
TOP=.36
p=[(.85,.05),(.85,TOP),(-.72,TOP),(-1.02,.05)]; W=.88
vs=[(x,y,z) for x in(-W,W) for y,z in p]
body=obj('ScaleBody',vs,[(0,1,2,3),(7,6,5,4)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)],mat('Body',(.9,.91,.89),.42),False)
bevel(body,.07,7)
lathe('ScalePlate',[(0,TOP),(.3,TOP),(.3,TOP+.035)]+arc(.655,TOP+.055,.02,-90,90)+[(.63,TOP+.068),(0,TOP+.068)],mat('Steel',(.72,.74,.75),.24,1),128)
ft=mat('Rubber',(.05,.06,.065),.8)
for i,(x,y) in enumerate([(-.68,-.75),(.68,-.75),(-.68,.65),(.68,.65)]):
    o=lathe(f'Foot{i}',[(0,0),(.09,0),(.1,.02),(.1,.07),(0,.07)],ft,32); o.location=(x,y,0)
# lcd on the slope
mid=Vector((0,-.87,(TOP+.05)/2)); t=Vector((0,.3,.31)).normalized(); nr=Vector((0,-t.z,t.y))
def slab(n,w,h,off,m,uv=False):
    q=[mid+Vector((sx*w,0,0))+t*sy*h+nr*off for sx,sy in((-1,-1),(1,-1),(1,1),(-1,1))]
    me=bpy.data.meshes.new(n); me.from_pydata([tuple(v) for v in q],[],[(0,1,2,3)])
    l=me.uv_layers.new(); [setattr(l.data[i],'uv',u) for i,u in enumerate([(0,0),(1,0),(1,1),(0,1)])]
    me.materials.append(m); o=bpy.data.objects.new(n,me); C.collection.objects.link(o); return o
LCDW,LCDH=.47,.12
slab('LcdFrame',.5,.145,.004,mat('Frame',(.03,.04,.045),.3)); slab('Lcd',.47,.12,.009,mat('LcdMat',(.7,.8,.7),.4))
# mountain: ridges and peaks used on the floor of the first glass
from mathutils import noise
RI=.44; B=TOP+.068; F=B+.055
def peak(x,y,px,py,h,w,ph,k=5):
    dx,dy=x-px,y-py; d=math.hypot(dx,dy); a=math.atan2(dy,dx)
    rid=abs(math.sin(a*k/2+ph+2.2*noise.noise((x*5,y*5,ph))))          # ridges running down from the summit
    return h*max(0,1-d/(w*(.72+.5*rid)))**1.12
def hill(x,y):
    hs=[peak(x,y,-.09,.03,.47,.44,.4),peak(x,y,.13,.05,.40,.36,1.9),peak(x,y,.0,-.17,.21,.30,3.1),peak(x,y,.27,-.06,.17,.22,.9),peak(x,y,-.27,-.08,.17,.2,2.4)]
    k=26; h=math.log(sum(math.exp(k*v) for v in hs))/k-math.log(len(hs))/k
    rg=noise.ridged_multi_fractal((x*4.2+3,y*4.2,1.7),1.0,2.1,3,1.0,2.0)
    h=max(0,h)*(1+.17*(rg-1.1))+.006*noise.noise((x*22,y*22,4))*min(1,h*8)
    e=max(0,min(1,(.432-math.hypot(x,y))/.10)); return max(0,h)*e*e*(3-2*e)+.004
K=88
# ---- eight glasses. inner: (radius,height) of the space water fills; it is scaled so the volume is exact
def smooth(pts,n=36):   # curve through the points, by distance along it, so it never bulges out
    P=np.array(pts,float); d=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T)**.5)]; q=np.linspace(0,d[-1],n)
    m=np.gradient(P,d,axis=0); i=np.clip(np.searchsorted(d,q,side='right')-1,0,len(d)-2); hh=(d[i+1]-d[i])[:,None]; t=((q-d[i])[:,None])/hh
    v=(2*t**3-3*t**2+1)*P[i]+(t**3-2*t**2+t)*hh*m[i]+(-2*t**3+3*t**2)*P[i+1]+(t**3-t**2)*hh*m[i+1]
    v[:,1]=np.maximum.accumulate(v[:,1]+np.arange(n)*1e-6); return [(float(max(r,0)),float(z)) for r,z in v]
def bowl(r,c,n=8):   # rounded inner bottom corner
    return [(r-c+c*math.sin(k/n*math.pi/2),c-c*math.cos(k/n*math.pi/2)) for k in range(n+1)]
def tri(x): return abs((x%1)*2-1)
def octa(a): 
    q=(a+math.pi/8)%(math.pi/4)-math.pi/8; return math.cos(math.pi/8)/math.cos(q)
CUPS=[
 dict(id='mountain',cc=500,inner=bowl(.44,.02)+[(.44,.94)],t=.025,base=.055,hill=1),
 dict(id='classic',cc=300,inner=bowl(.275,.12)+[(.30,.5),(.325,1.1)],t=.022,base=.13),
 dict(id='octagon',cc=420,inner=bowl(.29,.07)+[(.325,.45),(.40,1.2)],t=.03,base=.09,form='octa'),
 dict(id='egg',cc=350,inner=smooth([(0,0),(.17,.03),(.27,.15),(.345,.4),(.375,.7),(.37,.95)]),t=.012,base=.13,double=[(.23,0),(.27,.02),(.36,.25),(.42,.55),(.425,.75)],tint=1),
 dict(id='tall',cc=450,inner=smooth([(0,0),(.15,.03),(.25,.15),(.32,.45),(.355,.85),(.36,1.3)]),t=.012,base=.12,double=[(.24,0),(.275,.02),(.35,.35),(.41,.8),(.41,1.05)],tint=1),
 dict(id='mug',cc=580,inner=smooth([(0,0),(.36,.02),(.45,.13),(.475,.33),(.455,.6),(.41,.82),(.39,.95)]),t=.02,base=.04,handle=1),
 dict(id='diamond',cc=330,inner=bowl(.30,.02)+[(.335,1.0)],t=.02,base=.26,form='gem'),
 dict(id='mixer',cc=700,inner=bowl(.40,.05)+[(.43,1.3)],t=.045,base=.12,form='cut'),
]
J=[]
gm=mat('GlassMat',(.9,.97,1),.05); rm=mat('RockMat',(1,1,1),.05); tm=mat('TintMat',(1,.7,.1),.05); hm=mat('HandleMat',(.05,.1,.6),.05)
yy,xx=np.mgrid[0:K,0:K]; 
for c in CUPS:
    id_=c['id']; p=np.array(c['inner'],float); 
    q=np.linspace(0,p[-1,1],1200); rr=np.interp(q,p[:,1],p[:,0]); vol=np.trapezoid(math.pi*rr**2,q); rock=0; grid=None
    if c.get('hill'):
        cell=2*RI/K; grid=[[hill(-RI+(i+.5)*cell,-RI+(j+.5)*cell) for i in range(K)] for j in range(K)]
        rock=sum(grid[j][i] for j in range(K) for i in range(K) if math.hypot(i+.5-K/2,j+.5-K/2)*cell<RI)*cell*cell
        p[-1,1]+=(c['cc']/1000+rock-vol)/(math.pi*RI*RI); k=1
    else: k=(c['cc']/1000/vol)**(1/3); p*=k
    t=c['t']; F=B+c['base']; top=p[-1,1]; R=F+top; ro=float(p[-1,0]); form=c.get('form')
    q=np.linspace(0,top,49); J.append(dict(id=id_,cc=c['cc'],floor=round(F,4),depth=round(float(top),4),r=[round(float(v),4) for v in np.interp(q,p[:,1],p[:,0])]))
    if grid: J[-1]['hill']=[round(v*1000) for row in grid[::-1] for v in row]
    inn=[(float(r),F+float(z)) for r,z in p if r>0 or z==0]
    if inn[0][0]>0: inn=[(0,F)]+inn
    # outer wall, from the bottom up
    if c.get('double'):
        d=[(r*k,z*k) for r,z in c['double']]; zt=top+c['base']; d=[(r,z) for r,z in d if z<zt*.86]+[(ro+.035,zt*.93),(ro+t,zt-.01)]
        out=[(0,B)]+[(r,B+z) for r,z in smooth(d,40)]
    else:
        out=[(0,B)]; 
        for i in range(1,44):
            z=(i/43)**1.25*(top+c['base']-.01); r=float(np.interp(z-c['base'],p[:,1],p[:,0])) if z>c['base']+.12 else float(np.interp(.12,p[:,1],p[:,0]))
            cr=.09 if id_=='classic' else .025
            if z<cr: r-=cr-math.sqrt(max(0,cr*cr-(cr-z)**2))
            out.append((r+t,B+z))
        out.insert(1,(out[1][0]-.02,B))
    H=R-B
    def f(r,z,a,form=form,H=H,R=R,ro=ro,t=t):
        u=(z-B)/H
        if form=='octa' and u<.56 : 
            e=min(1,(.56-u)/.05); r*=1+e*(octa(a)*1.055-1)
        if form=='gem' and z<F-.02: r*=1-.035*tri(a*14/math.tau+(z-B)*5)*(1 if z>B+.002 else 0)
        if form=='cut' and u<.42:
            w=tri(a*10/math.tau); r*=1-.075*max(0,min(1,(.42-u)/.1))*abs(w-tri((u/.42)*1.0))
        x,y,zz=r*math.cos(a),r*math.sin(a),z
        if form=='cut' and u>.9:
            da=(a-math.pi*.75+math.pi)%math.tau-math.pi; g=math.exp(-(da/.2)**2)*((u-.9)/.1)**2; x+=.10*g*math.cos(a); y+=.10*g*math.sin(a)
        return (x,y,zz)
    sg=120 if form else 84
    lathe(id_+'_glass',out+arc(ro+t/2,R-.004,t/2,0,180,6),gm,sg,f)
    lathe(id_+('_tint' if c.get('tint') else '_in'),inn[::-1],tm if c.get('tint') else gm,sg,(lambda r,z,a,f=f:f(r,z,a)) if form=='cut' and 0 else (lambda r,z,a:(r*math.cos(a),r*math.sin(a),z)))
    if grid:
        nr_,ns=64,150; vs=[(0,0,F+hill(0,0))]
        for i in range(1,nr_+1):
            r=.436*i/nr_; vs+=[(r*math.cos(math.tau*j/ns),r*math.sin(math.tau*j/ns),F+hill(r*math.cos(math.tau*j/ns),r*math.sin(math.tau*j/ns))) for j in range(ns)]
        fs=[(0,1+j,1+(j+1)%ns) for j in range(ns)]+[(1+(i-1)*ns+j,1+i*ns+j,1+i*ns+(j+1)%ns,1+(i-1)*ns+(j+1)%ns) for i in range(1,nr_) for j in range(ns)]
        obj(id_+'_rock',vs,fs,rm)
    elif not c.get('double') and id_!='mug':
        n=96; vs=[];fs=[]   # solid crystal base, inside the outer wall
        ob=[(r,z) for r,z in out if z<=F+.001]; ob=[(max(r-.004,0),z+.002) for r,z in ob]; ob+=[(ob[-1][0]-t*.6,F-.004),(0,F-.012)]
        if form=='gem':
            ob=[(0,B+.03)]+[(ro*k2,B+.002+(.05 if i%2 else 0)) for i,k2 in enumerate([.2,.4,.6,.8])]+ob[2:]
        o=lathe(id_+'_rock',ob,rm,n,f)
        if form in('gem','cut'): o.data.shade_flat()
    if c.get('handle'):
        cu=bpy.data.curves.new('h','CURVE'); cu.dimensions='3D'; cu.bevel_depth=.034; cu.bevel_resolution=6; cu.resolution_u=20
        s_=cu.splines.new('BEZIER'); s_.bezier_points.add(3); r1=float(np.interp(.76*top,p[:,1],p[:,0]))+t; r2=float(np.interp(.25*top,p[:,1],p[:,0]))+t
        for b_,(x,z) in zip(s_.bezier_points,[(r1,F+.76*top),(r1+.24,F+.74*top),(r1+.25,F+.42*top),(r2,F+.25*top)]): b_.co=(x,0,z); b_.handle_left_type=b_.handle_right_type='AUTO'
        o=bpy.data.objects.new(id_+'_handle',cu); C.collection.objects.link(o); cu.materials.append(hm); o.rotation_euler=(0,0,math.radians(205))
        bpy.ops.object.select_all(action='DESELECT'); C.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.convert(target='MESH'); bpy.ops.object.transform_apply(rotation=True); C.object.data.shade_smooth()
    print(id_,c['cc'],'scale',round(k,3),'rim',round(R,3),'r',round(ro,3),'rock',round(rock*1000))
import json
open(OUT+'/cups.js','w').write('// Inner shape of each glass, from Blender (blender/build_scene.py). Units: 1 = 10 cm. r = inner radius at even steps from floor to rim.\n// hill = height map of the glass mountain (88 x 88, thousandths). Capacity is exact.\nexport const SHAPES=[\n'+',\n'.join(json.dumps(x,separators=(',',':')) for x in J)+'\n];\n')
# ceramic jug, spout toward +x
def g(x,s): return math.exp(-(x/s)**2)
def spout(r,z,a):
    d=(a+math.pi)%(2*math.pi)-math.pi; h=max(0,(z-.42)/.28)
    r2=r*(1-.10*h*g(abs(d)-.75,.35))+.17*h**1.6*g(d,.34)
    return (r2*math.cos(a),r2*math.sin(a),z+.05*h**2*g(d,.4))
out=[(0,0)]+arc(.2,.04,.04,-90,-20)+[(.275,.12),(.3,.22),(.295,.33),(.265,.45),(.238,.55),(.232,.62),(.245,.70)]
# smooth outer profile
z=np.linspace(.03,.70,34); pr=np.array(out[3:]); 
co=np.polyfit(pr[:,1],pr[:,0],5); outer=[(0,0),(.2,0),(.225,.008)]+[(float(np.polyval(co,k)),float(k)) for k in z]
inner=[(max(r-.022,.0),k) for r,k in outer[3:]][::-1]
ce=mat('Ceramic',(.95,.95,.93),.22)
jug=lathe('Jug',outer+[(outer[-1][0]-.011,.711)]+inner+[(0,.03)],ce,80,spout)
cu=bpy.data.curves.new('h','CURVE'); cu.dimensions='3D'; cu.bevel_depth=.032; cu.bevel_resolution=8; cu.resolution_u=20
s=cu.splines.new('BEZIER'); s.bezier_points.add(2)
for b,(c,l,r) in zip(s.bezier_points,[((-.225,0,.6),(-.15,0,.58),(-.36,0,.66)),((-.47,0,.44),(-.48,0,.6),(-.46,0,.29)),((-.275,0,.2),(-.4,0,.19),(-.2,0,.2))]):
    b.co=c;b.handle_left=l;b.handle_right=r
h=bpy.data.objects.new('JugHandle',cu); C.collection.objects.link(h)
cu.materials.append(mat('Accent',(.05,.3,.8),.35))
C.view_layer.objects.active=h; h.select_set(True); bpy.ops.object.convert(target='MESH'); h=C.object; h.data.shade_smooth(); h.parent=jug
# scale the jug so it really holds 500 ml
vol=sum(math.pi*((inner[i][0]+inner[i+1][0])/2)**2*(inner[i][1]-inner[i+1][1]) for i in range(len(inner)-1)); q=(.5/vol)**(1/3); print('jug scale',q)
for v in jug.data.vertices: v.co*=q
for v in h.data.vertices: v.co*=q
# bake contact shadow of the scale on the table
S=C.scene; S.render.engine='CYCLES'; S.cycles.samples=192; S.cycles.device='CPU'
w=bpy.data.worlds.new('w'); S.world=w; w.light_settings.distance=1.6
bpy.ops.mesh.primitive_plane_add(size=6); pl=C.object; pl.name='Table'
m=mat('T',(1,1,1)); im=bpy.data.images.new('ao',768,768); nd=m.node_tree.nodes.new('ShaderNodeTexImage'); nd.image=im; m.node_tree.nodes.active=nd; pl.data.materials.append(m)
for o_ in bpy.data.objects:
    if o_.type=='MESH' and not o_.name.startswith(('Scale','Foot','Lcd','Table')): o_.hide_render=True
bpy.ops.object.select_all(action='DESELECT'); pl.select_set(True); C.view_layer.objects.active=pl
bpy.ops.object.bake(type='AO',margin=0)
a=np.array(im.pixels[:]).reshape(768,768,4)[::-1,:,0]
from PIL import Image,ImageFilter
al=np.clip((np.percentile(a,97)-a)*1.05,0,.8); yy,xx=np.mgrid[-1:1:768j,-1:1:768j]; al*=np.clip((1-np.hypot(xx,yy))*4,0,1)
A=Image.fromarray((al*255).astype('uint8')).filter(ImageFilter.GaussianBlur(3))
z0=Image.new('L',A.size,8); Image.merge('RGBA',(z0,z0,z0,A)).save(OUT+'/shadow.png',optimize=True)
bpy.data.objects.remove(pl)
for o_ in bpy.data.objects: o_.hide_render=False
bpy.ops.wm.save_as_mainfile(filepath=HERE+'/battlecup.blend')
bpy.ops.export_scene.gltf(filepath=HERE+'/scene.glb',export_apply=True,export_yup=True,export_texcoords=False,export_animations=False)

import base64
b=base64.b64encode(open(HERE+'/scene.glb','rb').read()).decode()
open(OUT+'/model.js','w').write('// scene.glb exported from Blender (blender/build_scene.py), as base64\nexport default "'+b+'";\n')
