# some.py <w> <h> <samples> <folder> <shot@frame> ...
import sys,os,time; D=os.path.dirname(os.path.abspath(__file__))+'/'; sys.path.insert(0,D); import bpy,stage; from reel import Reel
w,h,n,o=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]),sys.argv[4]; os.makedirs(D+o,exist_ok=True); last=None
for a in sys.argv[5:]:
    s,i=a.split('@'); i=int(i); t0=time.time()
    if s!=last: R=Reel(s); S=stage.Stage(s,w,h,n); last=s
    i=i%(R.n); d=R.moment(i); S.frame(d,d['t'],R.moment(i+1),R.long); S.s.render.filepath=f'{D}{o}/{R.a+i:05d}.png'; bpy.ops.render.render(write_still=True); print('DONE',s,i,round(time.time()-t0,1),flush=True)
