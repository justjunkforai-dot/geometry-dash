# The last step of the sound: voices, song and shouts over the finished effects.   python lastmix.py   (fullmix.py makes the effects first)
import os, json, subprocess, wave, numpy as np
D=os.environ.get('FILM_WORK', './work/'); R=48000; B=json.load(open(D+'bl/beats.json')); q=60/115.83; AT={}; b=0
for k,n in B.items(): AT[k]=b*q; b+=n
LEN=int(round(b*q*R)); S=lambda k,t=0.: AT[k]+t; Z=np.load(D+'film/fx.npz'); real,day=(Z[k].astype(np.float64) for k in('real','day'))
def wav(k): x=wave.open(D+f'film/heavy-{k}.wav'); y=np.frombuffer(x.readframes(x.getnframes()),np.int16).reshape(-1,2)/32768.; y=y[:LEN]; return np.pad(y,((0,LEN-len(y)),(0,0)))
voice,foley,song,shout=wav('voice'),wav('foley'),wav('music'),wav('shout')
# The blackness is black for the ear too: what is left rings out, and nothing comes after it until the button.
T=np.arange(LEN)/R; gap=np.interp(T,[S('nothing')-.01,S('nothing',.03),S('nothing',.95),S('shut'),S('shut',.01)],[1,.06,.05,.05,1]); tail=np.interp(T,[S('nothing'),S('nothing',.5),S('nothing',.94),S('nothing',.95)],[1,.12,.03,1])
song=song*gap[:,None]; shout=shout*gap[:,None]; real*=tail[:,None]; foley=foley*tail[:,None]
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
# What comes before the umbrella is held down a little, so that the blow has somewhere to go. The ear does not notice the way down, only the way up.
lift=np.interp(T/q,[0,3.4,7,15.6,16,20,47.8,47.95,75,80,82,83,86,108,111.4,112],[1,1,.8,.8,.9,.72,.72,1.06,1.06,1.16,1,.9,.84,.84,1,1])[:,None]
save('real',real*.5); master('final-song',(song*.95*duck(.30)+shout*.85+fx+day*.35*duck(.5)+voice*1.25)*lift,-12.5); master('final-bare',(fx*1.25+shout*.7+day*.9*duck(.5)+voice*1.25)*lift,-14.)
