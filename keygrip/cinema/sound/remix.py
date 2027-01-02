# The song, taken apart for the film. Every musical sound in here is a piece of the recording itself: cut, repeated, slowed, turned round, distorted.
# The only thing added are two shouts.   python remix.py   writes heavy-music.wav (room for the voices), heavy-shout.wav and remix-solo.wav (to listen to)
import os, numpy as np, wave, sys
D=os.environ.get('FILM_WORK', './work/')+'film/'; R=48000; q=60/115.83; O=8.287; PAD=2.; BEATS=112; LEN=int(round(BEATS*q*R)); rng=np.random.default_rng(7)
raw=np.load(D+'song.npy',mmap_mode='r'); raw=np.array(raw[int((O-PAD)*R):int((O-PAD)*R)+3840000],dtype=np.float64)
# ---- tools
GOOD=sorted(2**a*3**b*5**c for a in range(4,24) for b in range(4) for c in range(5)); good=lambda n: next(g for g in GOOD if g>=n)
def band(y,a=0,z=0,s=6):
    """Keep what lies between a and z hertz."""
    N=good(len(y)); f=np.fft.rfftfreq(N,1/R); f[0]=1e-3; h=np.ones_like(f)
    if a: h/=np.sqrt(1+(a/f)**s)
    if z: h/=np.sqrt(1+(f/z)**s)
    return np.fft.irfft(np.fft.rfft(y,N,axis=0)*(h[:,None] if y.ndim>1 else h),N,axis=0)[:len(y)]
def drive(y,g):
    """Distortion without the harsh mirror tones: it happens at four times the rate."""
    n=len(y); N=good(n); X=np.fft.rfft(y,N,axis=0); up=np.fft.irfft(np.concatenate([X,np.zeros((N*2+1-len(X),*y.shape[1:]))]),N*4,axis=0)*4; return np.fft.irfft(np.fft.rfft(np.tanh(up*g),axis=0)[:N//2+1],N,axis=0)[:n]/4
def wide(y,k): m=y.mean(1,keepdims=True); return m+(y-m)*k
def rms(y): return np.sqrt((y**2).mean())
def sweep(y,lo,hi):
    """A band whose edges move: lo and hi are hertz at the start, on the way and at the end."""
    n,h=2048,512; w=np.hanning(n+1)[:n]; P=np.pad(y,((n,n),(0,0))); K=(len(P)-n)//h+1; I=np.arange(n)[None]+h*np.arange(K)[:,None]; F=np.fft.rfft(P[I]*w[None,:,None],axis=1); f=np.fft.rfftfreq(n,1/R)+1; k=np.linspace(0,1,K); e=lambda p:np.exp(np.interp(k,np.linspace(0,1,len(p)),np.log(p)))[:,None]; F*=(1/np.sqrt(1+(e(lo)/f[None])**6)/np.sqrt(1+(f[None]/e(hi))**6))[:,:,None]; G=np.fft.irfft(F,n,axis=1); out=np.zeros_like(P)
    for i in range(K): out[i*h:i*h+n]+=G[i]
    return (out/2)[n:n+len(y)]
def room(y,d=1.1,g=.35,seed=3):
    r=np.random.default_rng(seed); n=int(d*R); ir=r.normal(size=(n,2))*np.exp(-np.arange(n)/R*6.9/d)[:,None]; ir/=np.sqrt((ir**2).sum(0)); z=np.pad(y,((0,n),(0,0))); N=1<<int(np.ceil(np.log2(len(z)+n))); w=np.fft.irfft(np.fft.rfft(z,N,axis=0)*np.fft.rfft(ir,N,axis=0),N,axis=0)[:len(z)]; return z+band(w,220,6500)*g
# ---- the song in five states
import os; KEEP=D+'song-states.npz'
if os.path.exists(KEEP) and os.path.getmtime(KEEP)>os.path.getmtime(D+'remix.states'): Z=np.load(KEEP); HEAVY,BRUTE,DARK,THIN=(Z[k].astype(np.float64) for k in('HEAVY','BRUTE','DARK','THIN'))
else:
    low,mid,top=band(raw,0,150),band(raw,150,4200),band(raw,4200,0)
    growl=band(drive(low,7.),110,1100)                                   # the bass, so that a phone can play it
    air=band(np.abs(band(raw,2200,6500)),5500,15000)                      # the slowed record has no top of its own any more: made from its middle
    HEAVY=low*.95+growl*.20+wide(mid,1.2)*1.45+wide(top,1.8)*2.6+wide(air,1.6)*1.5; HEAVY*=10**(-6.5/20)/rms(HEAVY[int((PAD+49*q)*R):int((PAD+60*q)*R)])
    BRUTE=low*.95+growl*.42+drive(wide(mid,1.2)*1.3+growl*.3,3.2)*.50+wide(top,1.8)*2.6+wide(air,1.6)*1.9; BRUTE*=10**(-6./20)/rms(BRUTE[int((PAD+49*q)*R):int((PAD+60*q)*R)])
    DARK=band(HEAVY,0,240,8)*1.25; THIN=band(HEAVY,520,3600,8)*1.3
    np.savez(KEEP,**{k:v.astype(np.float32) for k,v in(('HEAVY',HEAVY),('BRUTE',BRUTE),('DARK',DARK),('THIN',THIN))})
def take(v,b,d,rate=1.):
    """A piece of a state: from beat b of the song, d seconds long. rate may be a curve: 1 is the record, .5 an octave down, below 0 backwards."""
    n=int(round(d*R)); r=np.interp(np.linspace(0,1,n),np.linspace(0,1,len(rate)),rate) if np.ndim(rate) else np.full(n,float(rate)); p=(PAD+b*q)*R+np.r_[0,np.cumsum(r)[:-1]]; p=np.clip(p,2,len(v)-4); i=p.astype(int); t=(p-i)[:,None]; a,b_,c,e=v[i-1],v[i],v[i+1],v[i+2]; return b_+.5*t*(c-a+t*(2*a-5*b_+4*c-e+t*(3*(b_-c)+e-a)))
def soft(y,a=.003,z=.006):
    y=y.copy(); i=min(len(y)//2,max(1,int(a*R))); j=min(len(y)//2,max(1,int(z*R))); y[:i]*=np.linspace(0,1,i)[:,None]; y[-j:]*=np.linspace(1,0,j)[:,None]; return y
def gate(y,step,duty=.55,deep=1.,at=0.):
    """Chopped on the grid: step in beats."""
    t=(np.arange(len(y))/R/q+at)%step/step; g=np.where(t<duty,1.,1-deep); m=int(.003*R); return y*np.convolve(np.pad(g,(m,m),mode='edge'),np.ones(2*m+1)/(2*m+1),'valid')[:,None]
def arrange(solo):
    M=np.zeros((LEN+R*4,2)); C=np.zeros((LEN+R*4,2))
    def put(b,y,g=1.,to=None,pan=0.):
        i=int(round(b*q*R)); t=M if to is None else to; j=max(0,-i); i=max(i,0); m=min(len(y)-j,len(t)-i)
        if m>0: t[i:i+m]+=y[j:j+m]*g*np.array([min(1,1-pan),min(1,1+pan)])
    def play(b,e,src,v=HEAVY,g=1.,rate=1.,f=None): y=take(v,src,(e-b)*q,rate); y=f(y) if f else y; put(b,soft(y),g)
    def chops(b,steps,src,v=HEAVY,g0=.5,g1=1.,r0=1.,r1=1.,pan=.35,duty=.9):
        """One slice again and again, faster and higher."""
        t=0; T=sum(steps)
        for i,s in enumerate(steps): k=t/T; put(b+t,soft(take(v,src,s*q*duty,r0*(r1/r0)**k),.002,.004),g0+(g1-g0)*k,pan=pan*(-1)**i); t+=s
    def suck(e,n,src=48,v=HEAVY,g=.8,to=None):
        """The piece after a blow, backwards: it pulls into the cut at beat e."""
        y=take(v,src+n,n*q,-1.); put(e-n,soft(y*(np.linspace(0,1,len(y))**2.4)[:,None],.01,.002),g,to)
    sig=lambda b,g=1.,v=HEAVY: [put(b+i*.1274,soft(take(v,56.5,.060,(.8,.95,1.12,1.34)[i]),.001,.006),g*(.75+.09*i),pan=(-.5,-.15,.15,.5)[i]) for i in range(4)]   # four strokes, one for each letter of his name
    def stop(b,n,src,v=HEAVY,g=1.): play(b,b+n,src,v,g,(1-np.linspace(0,1,60))**1.15)
    rook=lambda b,k=2,g=1.,p=1.,far=0.: put(b-.03,crowd(ROOKS[k],p,far),g,C)
    hook=lambda b,g=1.,p=1.: (rook(b,0,g,p),rook(b+.75,1,g,p),rook(b+1.5,2,g,p))                            # 3 + 3 + 2, the step of every baile funk
    nao=lambda b,k,g=1.,p=1.,far=0.: put(b,crowd(NAO[k],p,far,10),g,C)
    talk=lambda a: a if not solo else min(1.,a*1.7+.18)
    # ---- day. Straight into the drop, and his name lands on it
    play(0,2.78,48,BRUTE,1.,1.,None if solo else (lambda y: (y-band(y,500,3600,4)*np.interp(np.arange(len(y))/R/q,[0,.13,.26],[0,0,.86])[:,None])*np.interp(np.arange(len(y))/R/q,[0,.13,.26],[1,1,.50])[:,None])); sig(2.875,1.25,BRUTE); rook(2.90,2,1.15); play(3.40,3.9,48,BRUTE,1.); stop(3.9,1.5,48.5,BRUTE,.85)
    play(5,12,5,HEAVY,talk(.55),1.,lambda y: gate(y,1,.72,.45)); play(8,12,16,THIN,talk(.10),1.,lambda y: gate(y,.5,.5,.9)); play(12,14.6,12,HEAVY,talk(.42),1.,lambda y: gate(y,.5,.6,.55)); chops(14.5,[.25]*2+[.125]*4,48,THIN,.10,.45,1.,1.5); suck(16,1.5,48,BRUTE,.8)
    # ---- the storm
    put(16,soft(take(BRUTE,48,.95*q)),.9); play(17,19,17,BRUTE,.80); play(16,19,32,DARK,.6,.5); chops(19,[.25]*2+[.125]*2+[.0625]*4,56.5,BRUTE,.6,.95,.9,1.35)
    play(20,22.9,48,DARK,talk(.50),1.,lambda y: gate(y,.5,.6,.5)); play(20,22.9,20,THIN,talk(.10))
    if solo: play(23,25,23,HEAVY,.55); sig(24.4,.7)
    else: suck(25,.9,48,DARK,.5); sig(24.45,.25,THIN)
    play(25,29,52,DARK,talk(.52),1.,lambda y: gate(y,.25,.6,.55)); play(25,29,24,THIN,talk(.10))
    if solo: play(29,31,29,HEAVY,.6)
    nao(30.75,0,.30,.9,.9); suck(32,1.25,48,HEAVY,.7); chops(31,[.25]*2+[.125]*4,56.5,THIN,.1,.5,1.,1.6)
    play(32,34.5,32,BRUTE,.95); play(32,34.5,48,DARK,.45); nao(31.95,2,1.1); chops(34.5,[.125]*2+[.0625]*4,56.5,BRUTE,.7,1.,1.,1.4)
    play(35,38,48,DARK,talk(.55),1.,lambda y: gate(y,.25,.55,.7)); play(35,38,35,THIN,talk(.12))
    if solo: play(38,41,38,HEAVY,.6); nao(39.9,1,.8)
    play(41,43.5,49,BRUTE,talk(.34),1.,lambda y: gate(sweep(y,[30,30],[260,420]),.25,.6,.8)); chops(43.5,[.125]*4,48,BRUTE,.5,.8,1.,.5)
    if solo: play(44,46.1,44,HEAVY,.7)
    # ---- the last second before it: his warning, faster and faster, and then nothing at all
    st=[.25]*3+[.125]*4+[.0625]*4; t=0
    for i,s in enumerate(st): k=t/1.5; y=crowd(NAO[3],1.+.35*k,0.,4)[:int(s*q*R*1.0)]; put(46.12+t,soft(y,.002,.005),.22+.62*k,C,.4*(-1)**i); t+=s
    chops(46.12,st,56.5,THIN,.10,.75,.9,1.9); suck(47.62,1.5,48,BRUTE,.55)
    # ---- it opens
    put(48,soft(take(BRUTE,48,.9*q,.5),.001,.2),.55); play(48,54,48,BRUTE,1.12); hook(48,1.1,.94); nao(51,0,.85,.84); rook(52,2,1.,.84)
    play(54,55.72,54,BRUTE,1.,[1,.92,.7,.5,.42,.36]); sig(55.5,1.1,BRUTE); play(56,57,48,BRUTE,1.); rook(56,2,1.1,.70)
    play(57,61,61,DARK,talk(.62),-1.); play(57,61,61,THIN,talk(.16),-1.)                                        # the world stands on its head, so does the record
    if solo: play(61,63,45,HEAVY,.7)
    chops(63.05,[.25]*1+[.125]*2+[.0625]*6,56.5,BRUTE,.15,.85,.8,1.7); suck(64,.95,48,BRUTE,.85)
    # ---- the street goes
    put(64,soft(take(BRUTE,48,.9*q,.5),.001,.2),.6); play(64,68,64,BRUTE,1.15); play(64,68,64.5,THIN,.22,1.,lambda y: gate(y,.25,.5,1.)); hook(64,1.1,.84); nao(67,1,.9,.8)
    play(68,71,68,BRUTE,talk(.78),[1,.74,1.22,.66,1.3,.6,1.],None if solo else (lambda y: y-band(y,700,3200,4)*.6))                    # the houses bend, the song with them
    for b in (71,72): chops(b,[.25]*2+[.125]*4,48 if b==71 else 52,BRUTE,talk(.8),talk(.3),1.,.72)
    play(73,74,73,DARK,talk(.4)); suck(75,1.3,48,BRUTE,.95)
    # ---- one blow for each, the same piece of the song and every time deeper
    for b,n,r in ((75,1,1.),(76,1,.92),(77,1,.80),(78,1,.64),(79,1.0,.5)):
        y=take(BRUTE,48,n*q,r); y=y*.8+drive(y,2.+3*(1-r))*(.25+.5*(1-r)); put(b,soft(y),.80); rook(b,2 if b!=76 else 1,1.05+.2*(1-r),r if r>.55 else .55)
        if b>75: suck(b,.24,48,BRUTE,.6)
    chops(76.5,[.125]*4,56.5,BRUTE,.5,.8,1.,1.5)
    if solo: put(80,soft(take(DARK,48,2*q,np.linspace(.5,.2,20)),.003,.6),.8)
    # ---- shut. Everything is normal, only the song still looks over its shoulder
    play(82,82.55,48,BRUTE,1.); play(82.55,84.25,82.55,THIN,talk(.30)); sig(84.3,.55); play(84.85,88,84.85,HEAVY,.55,1.,lambda y: gate(y,1,.8,.4)); play(88,92,88,HEAVY,.60); chops(91.5,[.125]*4,88,THIN,.5,.2,1.,.6); play(92,95.6,92,DARK,talk(.50)); play(92,95.6,92,THIN,talk(.10))
    if solo: play(96,97.6,96,HEAVY,.5)
    suck(97.75,.6,96,DARK,.5); play(97.75,102,97.75,HEAVY,.50,1.,lambda y: sweep(y,[25,25],[300,900])); sig(99.03,.5); play(102,108,102,HEAVY,.66,1.,lambda y: sweep(y,[25,25],[900,2500,14000])); rook(104,2,.16,.8,1.); rook(106,2,.26,.8,.9)
    play(108,110.9,48,DARK,talk(.58),1.,lambda y: gate(y,.5,.6,.5)); st=[.25]*1+[.125]*3+[.0625]*6; chops(110.95,st,56.5,BRUTE,.2,.95,.8,1.8); suck(112,1.0,48,BRUTE,.9)                # and straight back into the first picture
    return M[:LEN],C[:LEN]
# ---- two voices become a crowd
def cut(f,a,z): x=np.load(D+f'chant/{f}.npy').astype(np.float64)[int(a*R):int(z*R)]; x=x/np.abs(x).max(); return soft(np.stack([x,x],1),.004,.02)[:,0]
ROOKS=[cut('rook',.19,.37),cut('rook',.93,1.14),cut('rook',1.64,2.22)]; NAO=[cut('nao',.10,.56),cut('nao',.94,1.47),cut('nao',1.94,3.46),cut('nao',.10,.24)]; seen={}
def crowd(x,p=1.,far=0.,n=16):
    key=(id(x),p,far,n)
    if key in seen: return seen[key]
    r=np.random.default_rng(11); out=np.zeros((int(len(x)/p*1.3)+R//3,2))
    for i in range(n+2):
        near=i<2; s=p*(1. if i==0 else .5 if i==1 else 2**(r.uniform(-3.5,2.5)/12)); s=max(s,.42); k=np.arange(int(len(x)/s)-2)*s; y=np.interp(k,np.arange(len(x)),x); d=0 if near else int(r.uniform(0,.045)*R); a=0. if near else r.uniform(-.95,.95); g=(1.,.55)[i] if near else r.uniform(.25,.5); y=y[:len(out)-d]; out[d:d+len(y)]+=y[:,None]*g*np.array([np.sqrt((1-a)/2),np.sqrt((1+a)/2)])*1.41
    out=band(drive(out/np.abs(out).max(),2.6),140,9000); out=room(out,1.2+far,.30+far*.9); out=band(out,0,1100) if far>.5 else out; out=soft(out,.002,.1); out*=.62/np.abs(out).max(); seen[key]=out; return out
def save(n,x): w=wave.open(D+n,'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(R); w.writeframes((np.clip(x,-1,1)*32767).astype('<i2').tobytes()); w.close()
def under(M,C):
    """The song steps back for as long as the crowd shouts."""
    e=np.sqrt(np.convolve((C**2).mean(1),np.ones(1200)/1200,'same')); return M*(1-.42*np.clip(e/.16,0,1))[:,None]
if __name__=='__main__':
    M,C=arrange(False); M=under(M,C); pk=np.abs(M).max(); print('film: peak of the song',round(pk,2),'of the shouts',round(np.abs(C).max(),2)); save('heavy-music.wav',np.tanh(M*.78)); save('heavy-shout.wav',C*.78)
    M,C=arrange(True); save('solo-raw.wav',np.tanh((under(M,C)+C)*.72))
