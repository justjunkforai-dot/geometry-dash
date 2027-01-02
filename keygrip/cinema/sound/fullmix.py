# The sound of the film: real recordings on the frame, over the drawn sounds, the voices and the song.
# python3 fullmix.py            writes final-song.wav, final-bare.wav and real.wav
import json, subprocess, wave, glob, os, sys, numpy as np
D=os.environ.get('FILM_WORK', './work/'); R=48000; B=json.load(open(D+'bl/beats.json')); q=60/115.83; AT={}; b=0
for k,n in B.items(): AT[k]=b*q; b+=n
LEN=int(round(b*q*R)); RAW={os.path.basename(f).rsplit('.',1)[0]:f for f in glob.glob(D+'sfx/raw/*')}; memo={}
def load(k,pitch=1.,af=''):
    if (k,pitch,af) in memo: return memo[k,pitch,af]
    import hashlib; os.makedirs(D+'sfx/cache',exist_ok=True); c=D+'sfx/cache/'+hashlib.sha1(f'{k}{pitch}{af}'.encode()).hexdigest()[:16]+'.npy'
    if os.path.exists(c): memo[k,pitch,af]=np.load(c).astype(np.float64); return memo[k,pitch,af]
    f='aresample=48000'+(f',asetrate={int(R*pitch)},aresample=48000' if pitch!=1 else '')+(','+af if af else ''); lim=['-t','150'] if k.startswith('aporee') or k in('R27-29','R26-19') else []
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error',*lim,'-i',RAW[k],'-af',f,'-f','f32le','-ac','2','-ar',str(R),'-'],capture_output=True).stdout,np.float32).reshape(-1,2).astype(np.float64); x=x/max(1e-6,np.abs(x).max()); np.save(c,x.astype(np.float32)); memo[k,pitch,af]=x; return x
def onsets(x):
    """Where something is struck, the strongest first."""
    n=480; e=np.sqrt((x.mean(1)[:len(x)//n*n].reshape(-1,n)**2).mean(1))+1e-5; p=np.concatenate([np.full(8,e[:8].mean()),e]); base=np.array([p[i:i+8].mean() for i in range(len(e))]); s=e*np.clip(np.log(e/base),0,None); out=[]
    for i in np.argsort(-s):
        if all(abs(i-j)>25 for j in out): out.append(i)
        if len(out)>14: break
    res=[]
    for i in out: a=max(0,(i-1)*n); w=np.abs(x[a:a+3*n].mean(1)); res.append(a+int(np.argmax(w>w.max()*.35)))
    return res
BUS={k:np.zeros((LEN+R*4,2)) for k in('hit','bed','wet','day')}
def put(bus,t,y,gain,pan=0.,send=0.):
    i=int(round(t*R)); y=y*gain*np.array([min(1,1-pan),min(1,1+pan)]); j=max(0,-i); i=max(0,i); m=min(len(y)-j,LEN+R*4-i)
    if m<=0: return
    BUS[bus][i:i+m]+=y[j:j+m]
    if send: BUS['wet'][i:i+m]+=y[j:j+m]*send
def hit(k,shot,t,gain,d=1.5,n=0,pitch=1.,af='',pan=0.,send=.15,pre=.004,fade=.35,level=1.):
    """The n-th strongest blow of a recording, exactly on the frame."""
    x=load(k,pitch,af); o=onsets(x); a=max(0,o[min(n,len(o)-1)]-int(pre*R)); y=x[a:a+int(d*R)].copy(); y/=max(1e-6,np.abs(y[:int(.5*R)]).max()); f=min(len(y),int(fade*R)); y[-f:]*=np.linspace(1,0,f)[:,None]**1.5; g=min(len(y),int(pre*R)); y[:g]*=np.linspace(0,1,g)[:,None]; put('hit',AT[shot]+t,y,gain,pan,send)
def back(k,shot,t,gain,d=.5,n=0,pitch=1.,af='',send=.1):
    """The same blow backwards: it sucks the ear into the cut at t."""
    x=load(k,pitch,af); o=onsets(x); a=o[min(n,len(o)-1)]; y=x[a:a+int(d*R)][::-1].copy(); y/=max(1e-6,np.abs(y).max()); y*=(np.linspace(0,1,len(y))**2.2)[:,None]; e=min(len(y),144); y[-e:]*=np.linspace(1,0,e)[:,None]; put('hit',AT[shot]+t-len(y)/R,y,gain,0,send)
def bed(k,a,z,pts,start=0.,pitch=1.,af='',bus='bed'):
    """A place that goes on: pts are (second, level) from a."""
    x=load(k,pitch,af); n=int((z-a)*R); s=int(start*R); y=x[s:s+n]; 
    while len(y)<n: c=int(.4*R); t=x[int(.5*R):]; w=np.linspace(0,1,c)[:,None]; y=np.concatenate([y[:-c],y[-c:]*(1-w)+t[:c]*w,t[c:]])
    y=y[:n].copy(); y/=np.sqrt((y**2).mean())*5; T=np.arange(n)/R; y*=np.interp(T,[p[0] for p in pts],[p[1] for p in pts])[:,None]; f=int(.01*R); y[:f]*=np.linspace(0,1,f)[:,None]; y[-f:]*=np.linspace(1,0,f)[:,None]; put(bus,a,y,1.)
S=lambda k,t=0.: AT[k]+t
def steps(shot,at,d,k,g):
    t=.06;i=0
    while t<d: hit('R11-14',shot,at+t,g,.30,n=i%6,pan=.12*(-1)**i,send=.06,fade=.12); hit('R26-19',shot,at+t+.03,g*.30,.28,n=(i*2+1)%9,pitch=1.15,af='highpass=f=1800',pan=-.1*(-1)**i,send=.10,fade=.15); t+=1/k;i+=1
# ---- day: the rain that is only his
bed('aporee_42286_48219',0,S('last',1.2),[(0,.42),(S('last'),.34),(S('last',1.2),0)],start=6,af='highpass=f=250'); steps('street',.12,2.3,1.9,.42); steps('umbrella',.25,1.5,1.9,.26); hit('R26-20','umbrella',.05,.14,.8,n=2,send=.05); hit('R29-08','umbrella',1.35,.12,.5,n=1,pitch=1.3,send=.3)
back('R22-13','last',1.68,.45,1.3); bed('R22-19',S('last'),S('rise',1.),[(0,0),(1.5,.5),(2.1,.55),(3.,0)],start=1.5); hit('R22-13','last',1.68,.85,2.6,send=.3)
# ---- the storm. The real downpour carries every shot of it and stops dead when the umbrella opens
a,z=S('last',.9),S('snap',.1); lv=[('rise',0,.50),('who',0,.44),('me',0,.20),('hides',0,.44),('okay',0,.20),('wave',0,.48),('open',0,.36),('notfor',0,.19),('openit',0,.44),('sure',0,.13)]; P=[(0,0),(.9,.5)]
for (k,t,v),nx in zip(lv,lv[1:]+[None]): e=S(nx[0]) if nx else S('click'); P+=[(S(k)-a+.02,v),(e-a-.02,v)]
P+=[(S('click',-.3)-a,.10),(S('click')-a,.035),(z-a,.05)]; bed('R30-25a',a,z,P); bed('R22-18',S('wave'),S('open'),[(0,.1),(1.5,.5)]); bed('R27-29',S('rise'),S('sure'),[(0,.25),(1.9,.6),(2.2,.5),(S('sure')-S('rise')-1.2,.45),(S('sure')-S('rise'),0)],start=20,af='lowpass=f=160')
bed('R11-29',S('rise'),S('who',-.1),[(0,.35),(1.6,.4),(1.97,0)],start=24,af='highpass=f=180'); hit('R30-28','rise',1.25,1.0,2.4,send=.35); hit('R11-54','rise',1.25,.55,2.,n=0,pitch=.8); hit('R22-14','who',.05,.0,.5); hit('R30-30','who',1.3,.35,1.6,af='lowpass=f=1400'); hit('R30-29','hides',1.5,.9,2.2,send=.35); hit('R30-28','hides',.55,.34,1.5,n=1,af='lowpass=f=900')
bed('R23-21',S('wave'),S('open',.5),[(0,.2),(1.3,.95),(1.55,.9),(2.05,0)],start=3); bed('R29-03',S('wave'),S('notfor'),[(0,.1),(1.4,.65),(2.9,.1)],start=2,af='lowpass=f=300'); hit('R30-30','open',.9,.55,2.,send=.3); hit('R11-54','openit',.05,.55,1.5,n=1,pitch=.75)
back('R30-29','click',.0,.30,1.1,af='highpass=f=400')
hit('R27-08','click',.46,.34,.12,pitch=1.5,af='highpass=f=900',send=.25,fade=.08); hit('R29-08','click',.462,.30,.35,n=0,pitch=1.2,send=.35)
# ---- it opens: one blow, and then the world holds its breath
hit('R09-47','snap',.02,1.15,2.6,pitch=.8,send=.4); hit('R24-18','snap',.02,.85,.9,n=0,send=.25); hit('R17-26','snap',.03,.55,.5,n=0,pitch=.8); hit('R30-28','snap',.02,.60,1.4,n=0,send=.4); hit('R28-12','snap',.16,.16,1.8,n=1,pitch=.7,af='highpass=f=3000',send=.9); bed('R23-05',S('snap',.5),S('pour'),[(0,0),(.8,.10),(6,.10),(S('pour')-S('snap')-.5,.22)],af='lowpass=f=500')
bed('R26-10',S('turn',.2),S('turn',1.3),[(0,0),(.35,.35),(1.05,0)],start=4); hit('R24-18','turn',1.7,.45,.7,n=2,send=.2); hit('R26-19','turn',1.9,.18,.6,n=3,send=.2); hit('R27-08','upside',1.55,.20,.5,n=2,pitch=.6,send=.3); bed('R22-12',S('turn'),S('pour'),[(0,0),(1,.10),(4,.12),(5.5,.2)],start=1)
back('R09-48','pour',0,.75,1.0,pitch=.8)
# ---- the street, block by block
hit('R09-48','pour',.01,.95,2.6,pitch=.85,send=.3); hit('R30-01','pour',.01,.8,2.4,n=0,pitch=.8,send=.3); r=np.random.default_rng(4); t=.12
while t<S('cling')-S('pour'):
    dens=.5+t*1.1; far=S('witness')-S('pour')<t<S('bend')-S('pour'); hit('R26-22','pour',t,(.20+.28*r.random())*(.6 if far else 1),.5,n=int(r.integers(0,14)),pitch=float(r.choice([.6,.75,.9,1.1])),pan=float(r.uniform(-.7,.7)),af='lowpass=f=1200' if far else '',send=.2,fade=.2); t+=r.exponential(.16/dens)+.02
for i,t in enumerate((.5,1.05,2.0,2.9,3.6)): hit('R29-28','pour',t,.28,1.2,n=i,pitch=.8,pan=(-.5,.5,.3,-.4,.5)[i],send=.3)
bed('R29-03',S('pour'),S('earth'),[(0,.4),(1.5,.75),(4,.8),(5.1,.5),(S('earth')-S('pour'),.3)],start=3,pitch=.85); bed('R27-28',S('pour'),S('earth'),[(0,.1),(1.5,.45),(4.4,.75),(4.9,.35),(S('earth')-S('pour'),.5)],start=8,pitch=1.15)
bed('R27-12',S('bend'),S('waitwait',.5),[(0,.3),(.5,.85),(1.5,.9),(2.05,0)],start=10); bed('R13-57',S('bend'),S('waitwait'),[(0,.3),(1.5,.7)],start=1,pitch=.6); hit('R23-25','bend',.0,.7,1.4,pitch=.7,send=.3); hit('R29-33','waitwait',.0,.55,1.1,pitch=.9); bed('R22-14',S('waitwait'),S('cling',.15),[(0,.2),(.95,.9),(1.1,.5),(1.18,0)],start=5,pitch=1.4); hit('R04-31','cling',-.01,.45,.3,pitch=.55,send=.3); back('R09-47','earth',0,.8,.55,pitch=.9)
# ---- one beat for each: every blow deeper and wider than the one before
for k,f1,p1,f2,p2 in (('earth','R09-50',.8,'R26-22',.5),('jupiter','R30-01',.62,'R11-54',.6),('sun','R09-47',.55,'R29-33',.6),('galaxy','R09-47',.42,'R28-09',.45)):
    hit(f1,k,.0,1.1,.9,pitch=p1,send=.45,fade=.4); hit(f2,k,.01,.6,.7,n=1,pitch=p2,send=.5,fade=.4)
for k,nx in (('earth','jupiter'),('jupiter','sun'),('sun','galaxy'),('galaxy','nothing')): back('R22-19',nx,-.0,.55,.34,pitch={'jupiter':1.,'sun':.85,'galaxy':.7,'nothing':1.3}[nx])
bed('R27-32',S('sun'),S('galaxy'),[(0,.7),(.5,.8)],start=2,pitch=.7)
# ---- nothing. Then a button, and everything is back at once
hit('R27-08','nothing',.96,.36,.12,pitch=1.5,af='highpass=f=900',send=.15,fade=.08); hit('R29-08','nothing',.962,.26,.3,n=0,pitch=1.2,send=.2); back('R29-33','shut',.0,.7,.10,pitch=1.)
hit('R19-29','shut',0,1.0,1.1,n=0,pitch=.7,send=.35); hit('R09-47','shut',0,.9,1.2,pitch=.9,send=.35,fade=.8); hit('R24-18','shut',.0,.6,.5,n=1); hit('R26-22','shut',.03,.5,.6,n=0,pitch=.7,send=.25); hit('R26-22','shut',.14,.25,.5,n=3,send=.2); bed('R30-19',S('shut',.25),S('hat',.9),[(0,0),(.3,.42),(1.3,.25),(2.1,0)],start=1); hit('R26-19','shut',.55,.14,.5,n=5)
hit('R11-28','hat',.2,.0,.3); hit('R23-25','hat',1.05,.34,.5,n=1,pitch=1.5,send=.1); hit('R27-11','hat',1.05,.30,.4,n=0,pitch=1.3); hit('R04-31','hiccup',1.5,.42,.25,n=1,pitch=1.7,send=.2); hit('R15-04','tag',.1,.40,.8,send=.08,fade=.3); bed('aporee_42286_48219',S('tears',1.7),LEN/R,[(0,0),(.4,.34),(1.4,.38),(LEN/R-S('tears',1.7),.42)],start=30,af='highpass=f=250'); hit('R24-18','tears',1.35,.38,.6,n=3,send=.1); steps('again',.6,1.05,1.9,.40)
# ---- birds, when the sun is back: the quiet half of the film needs a place too
DAY=S('tears',1.5)-S('shut',.5); bed('aporee_64313_74208',S('shut',.5),LEN/R,[(0,0),(.8,.30),(DAY,.30),(DAY+1,.14),(LEN/R-S('shut',.5),.12)],start=12,af='highpass=f=600',bus='day'); bed('R23-05',S('shut',.5),LEN/R,[(0,0),(.8,.12),(LEN/R-S('shut',.5),.12)],start=2,af='highpass=f=300',bus='day')
# ---- the camera has weight: air for every whip over a cut, for the orbit and for the world that turns over
def air(t,d,top,gain,side=0.,low=180.,high=3800.,peak=.5,send=.12,seed=0):
    """Wind past the ear: noise whose band climbs and falls and that crosses from one side to the other. t: when it is loudest."""
    n=int(d*R); g=np.random.default_rng(seed+int(t*977)); k=np.linspace(0,1,n); e=np.where(k<peak,(k/peak)**2.4,np.exp(-(k-peak)/(1-peak)*4.2)); f=low*(high/low)**np.clip(e**.55*top,0,1); x=g.normal(size=n); y1=y2=0.; out=np.empty(n); w=2*np.sin(np.pi*np.minimum(f,9000)/R/1.); lo=bd=0.; damp=.55
    for i in range(n): lo+=w[i]*bd; hi=x[i]-lo-damp*bd; bd+=w[i]*hi; out[i]=bd
    out*=e; out/=max(1e-6,np.abs(out).max()); pan=side*np.clip((k-peak)*3.2,-1,1); y=np.stack([out*np.sqrt((1-pan)/2),out*np.sqrt((1+pan)/2)],1)*1.3; put('hit',t-peak*d,y,gain,0,send)
sys.path.insert(0,D+'bl'); import re as _re; CUT=eval(_re.search(r"^CUT = (\{.*\})",open(D+'bl/moves.py').read(),_re.M).group(1))
SOFT={'umbrella':.20,'never':.18,'hat':.24,'hiccup':.18,'tiny':.14,'tag':.16,'tears':.14,'me':.34,'okay':.34,'notfor':.34,'iknow':.30,'sure':.26,'click':.20}
for k,c in CUT.items():
    if k in('pour','nothing','shut'): continue
    air(S(k)+.02,.42 if c in'LRUD' else .55,1. if c in'LRUD' else .8,SOFT.get(k,.30),{'L':-.9,'R':.9}.get(c,0.),high=5200 if c in'LRUD' else 3000,send=.1)
air(.30,.9,.85,.30,0.,high=3200,peak=.45)                                            # the fall out of the sky
for i,n in enumerate((0,1,2,3)): hit('R29-33','street',1.49+.066*i,.42+.08*i,.5,n=n,pitch=1.25-.09*i,pan=(-.35,-.12,.12,.35)[i],send=.22,fade=.25); hit('R26-22','street',1.49+.066*i,.34,.3,n=n+2,pitch=.8,pan=(-.35,-.12,.12,.35)[i],send=.15,fade=.15)
hit('R30-28','street',1.69,.30,.9,n=1,af='lowpass=f=700',send=.2)
air(S('snap',.72),1.0,.7,.34,.9,high=2400,peak=.5,send=.3); air(S('snap',1.55),1.1,.7,.34,-.9,high=2200,peak=.55,send=.3)      # once around him
air(S('turn',1.05),1.9,.55,.42,.6,low=70,high=1100,peak=.55,send=.35); air(S('upside',1.02),.8,.7,.34,-.7,low=90,high=1800,peak=.5,send=.3)   # the world turns over, and back
for i in range(7): hit('R26-22','snap',.16+.09*i,.30*(1-i*.11),.3,n=i+1,pitch=.72+.05*i,pan=.5*(-1)**i,send=.25,fade=.15); hit('R26-22','turn',1.90+.08*i,.24*(1-i*.11),.3,n=i+2,pitch=.7+.05*i,pan=-.5*(-1)**i,send=.2,fade=.15)   # the cobbles land again
# ---- a room for it all
r=np.random.default_rng(1); n=int(2.4*R); T=np.arange(n)/R; ir=r.normal(size=(n,2))*np.exp(-T*2.9)[:,None]*(1-np.exp(-T*60))[:,None]
def conv(x,h): m=len(x)+len(h); N=1<<int(np.ceil(np.log2(m))); return np.stack([np.fft.irfft(np.fft.rfft(x[:,c],N)*np.fft.rfft(h[:,c],N),N)[:len(x)] for c in(0,1)],1)
w=conv(BUS['wet'],ir/np.sqrt((ir**2).sum(0))); N=len(w); f=np.fft.rfftfreq(N,1/R); W=np.fft.rfft(w,axis=0); W*=((f>140)/(1+(f/6500)**4))[:,None]; w=np.fft.irfft(W,N,axis=0)
day=BUS['day'][:LEN]; real=(BUS['hit']+BUS['bed']+w*.5)[:LEN]
def wav(k): x=wave.open(D+f'film/heavy-{k}.wav'); y=np.frombuffer(x.readframes(x.getnframes()),np.int16).reshape(-1,2)/32768.; y=y[:LEN]; return np.pad(y,((0,LEN-len(y)),(0,0)))
voice,foley,song=wav('voice'),wav('foley'),wav('music')
# The blackness is black for the ear too: what is left rings out, and nothing comes after it until the button.
T=np.arange(LEN)/R; gap=np.interp(T,[S('nothing')-.01,S('nothing',.03),S('nothing',.95),S('shut'),S('shut',.01)],[1,.06,.05,.05,1]); tail=np.interp(T,[S('nothing'),S('nothing',.5),S('nothing',.94),S('nothing',.95)],[1,.12,.03,1])
song=song*gap[:,None]; real*=tail[:,None]; foley=foley*tail[:,None]
env=np.sqrt(np.maximum(0,np.convolve((voice**2).mean(1),np.ones(2400)/2400,'same'))); k=np.clip(env/.05,0,1); m=int(.10*R); k=np.convolve(np.maximum.reduce([np.roll(k,i) for i in(-m,-m//2,0,m//2,m)]),np.ones(m)/m,'same'); k=np.clip(k,0,1)
def limit(x,ceil=10**(-1.3/20)):
    N=len(x); X=np.fft.rfft(x,axis=0); up=np.fft.irfft(np.concatenate([X,np.zeros((N*4//2+1-len(X),2))]),N*4,axis=0)*4; p=np.abs(up).max(1).reshape(N,4).max(1); n=48; M=-(-N//n); pk=np.pad(p,(0,M*n-N)).reshape(M,n).max(1); g=np.minimum(1,ceil/np.maximum(pk,1e-9)); G=g.copy()
    for s in range(1,7): G[:-s]=np.minimum(G[:-s],g[s:]); G[s:]=np.minimum(G[s:],g[:-s])
    rel=np.exp(-1/90); o=np.empty(M); c=1.
    for i,v in enumerate(G): c=v if v<c else min(v,1-(1-c)*rel); o[i]=c
    o=np.minimum(np.convolve(np.pad(o,(3,3),mode='edge'),np.ones(7)/7,'valid'),1); o=np.interp(np.arange(N),np.arange(M)*n+n/2,o); return x*o[:,None]
def save(n,x): w=wave.open(D+f'film/{n}.wav','wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(R); w.writeframes((np.clip(x,-1,1)*32767).astype('<i2').tobytes()); w.close()
def loud(n): t=subprocess.run(['ffmpeg','-hide_banner','-i',D+f'film/{n}.wav','-af','ebur128=peak=true','-f','null','-'],capture_output=True,text=True).stderr[-700:]; g=lambda k:float(t.split(k)[1].split()[0]); return g('I:'),g('Peak:')
def master(n,x,goal=-13.):
    g=1.; 
    for _ in range(3): y=limit(x*g); save(n,y); i,p=loud(n); g*=10**((goal-i)/20)
    print(n,'loudness',i,'peak',p,'gain',round(g,2)); return y
duck=lambda a:(1-a*k)[:,None]
fx=real*.62*duck(.62)+foley*.5*duck(.5)
if __name__=='__main__': save('real',real*.5); master('final-song',song*.80*duck(.30)+fx+day*.35*duck(.5)+voice*1.25); master('final-bare',fx*1.25+day*.9*duck(.5)+voice*1.25,-14.)
