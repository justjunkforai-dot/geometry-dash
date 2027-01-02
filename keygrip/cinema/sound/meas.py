import wave,json,numpy as np; D=os.environ.get('FILM_WORK', './work/') + 'film/'; R=48000
def L(n): w=wave.open(D+n+'.wav'); return np.frombuffer(w.readframes(w.getnframes()),np.int16).reshape(-1,2).mean(1)/32768.
B=json.load(open('../bl/beats.json')); q=60/115.83; m,v,b=L('final-song'),L('heavy-voice'),L('final-bare'); n=min(map(len,(m,v,b))); m,v,b=m[:n],v[:n],b[:n]
def band(x): X=np.fft.rfft(x); f=np.fft.rfftfreq(len(x),1/R); X[(f<300)|(f>4000)]=0; return np.fft.irfft(X,len(x))
mb,vb,bb=band(m),band(v),band(b); db=lambda x:10*np.log10((x**2).mean()+1e-9); at=0
for k,c in B.items():
    i,j=int(at*q*R),min(n,int((at+c)*q*R)); at+=c; s=f'{k:9s} song-mix {db(m[i:j]):6.1f} bare {db(b[i:j]):6.1f}'; on=np.convolve(np.abs(v[i:j])>.02,np.ones(4800),'same')>0
    if on.sum()>4000:
        o=[]
        for M in (mb,bb): a=M[i:j][on]; t=vb[i:j][on]; g=(a@t)/(t@t); rest=a-g*t; o.append(10*np.log10((g*g*(t@t))/(rest@rest)))
        s+=f'   voice over everything else: song {o[0]:5.1f} dB, bare {o[1]:5.1f} dB'
    print(s)
