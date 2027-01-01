import type { Effect } from './types.ts';

/* When each point of the subject lets go, as progress. The surface and the dust share it, so grains leave exactly where it erodes. */
const DUST = /* glsl */ `
float disintegrate_side(){return uBox.x+uBox.z<1.06?1.:-1.;}
float disintegrate_when(vec2 uv,vec4 p){
  vec2 b=(uv-uBox.xy)/max(uBox.zw-uBox.xy,vec2(.05)),q=(uv-.5)*uRelief.zw*2.+p.w*.37;
  float x=disintegrate_side()>0.?1.-b.x:b.x,f=.62*x+.2*b.y+.62*(fbm(q*6.5)-.48)+.17*(vnoise(q*42.)-.5)+.13*(vnoise(q*115.+9.)-.5)+.08*(vnoise(q*260.)-.5);
  return .15+.62*pow(clamp(f+.06,.01,1.),1.2)/mix(.34,1.,p.y);
}
vec3 disintegrate_drift(vec3 w,float a,float v){
  float s=disintegrate_side(); vec3 f=w*vec3(3.2,5.5,4.)+vec3(-s*a*.55,0,a*.3),g=f*3.3+5.;
  vec3 n=vec3(vnoise(f),vnoise(f+31.7),vnoise(f+57.1))-.5,m=vec3(vnoise(g),vnoise(g+31.7),vnoise(g+57.1))-.5;
  return w+vec3(s,.15,.18)*(.05*a+.19*a*a)*v+n*vec3(.2,.42,.35)*a*sqrt(a)+m*.13*a;
}`;

/* Real Voronoi cells around an impact point: many thin ones near it, large ones far away. Shared by the cracks and the loose shards. */
const SHARDS = /* glsl */ `
#define SHATTER_NS 34.
#define SHATTER_NR 7.
vec2 shatter_q(vec2 uv){return (uv-.5)*uRelief.zw*2.;}
vec2 shatter_uv(vec2 q){return q/(uRelief.zw*2.)+.5;}
vec2 shatter_hub(){return shatter_q(mix(uBox.xy,uBox.zw,vec2(.46,.4)));}
float shatter_reach(){return length((uBox.zw-uBox.xy)*uRelief.zw)*1.55;}
vec2 shatter_seed(vec2 ij,float seed){
  vec2 h=h22(vec2(mod(ij.x,SHATTER_NS),ij.y)*1.37+seed+3.);
  float r=shatter_reach()*pow(max(ij.y+.5+.9*(h.y-.5),.02)/SHATTER_NR,1.4),a=(ij.x+.5*mod(ij.y,2.)+.85*h.x)/SHATTER_NS*TAU;
  return shatter_hub()+r*vec2(cos(a),sin(a));
}
/* how far inside shard ij the point lies, negative outside */
float shatter_in(vec2 q,vec2 ij,float seed){
  vec2 m=shatter_seed(ij,seed)-q; float d=9.;
  for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){vec2 n=ij+vec2(i,j);if((i==0&&j==0)||n.y<-.5||n.y>SHATTER_NR-.5)continue;vec2 r=shatter_seed(n,seed)-q;d=min(d,dot(.5*(m+r),normalize(r-m)));}
  /* close to the impact the other side of the circle is a neighbour too */
  if(ij.y<2.5)for(int e=0;e<10;e++){vec2 r=shatter_seed(vec2(ij.x+3.+float(e)*3.,mod(float(e),2.)),seed)-q;d=min(d,dot(.5*(m+r),normalize(r-m)));}
  return d;
}`;

/* Centre and radius of the ring; it stands just behind the subject. */
const PORTAL = /* glsl */ `
vec4 portal_ring(vec4 p){
  float D=1.16; vec2 b=(uBox.zw-uBox.xy)*uRelief.zw*2.; vec3 c=placeAt(vec2((uBox.x+uBox.z)*.5,mix(uBox.y,uBox.w,.47)),1./D);
  float g=remap(p.x,.05,.42),R=clamp(.53*length(b),.19,.92*min(uRelief.z,uRelief.w))*D*mix(.75,1.,p.y); return vec4(c,R*((1.-pow(1.-g,3.))*(1.+.1*sin(g*PI)*g)+.07*smoothstep(.42,1.,p.x)));
}
float portal_wob(vec2 h,vec4 p){vec2 u=normalize(h+1e-5);return vnoise(vec3(u*2.5,p.z*1.7))*2.-1.+.5*(vnoise(vec3(u*9.,p.z*4.))*2.-1.);}`;

/* Order in which the subject is drawn, 0 first, and how far the light has come. Complete at .5. */
const REVEAL = /* glsl */ `
float reveal_at(vec2 uv,vec4 p){vec2 b=(uv-uBox.xy)/max(uBox.zw-uBox.xy,vec2(.05));return clamp(.86*(1.-b.y)+.1*b.x+.05*(vnoise(uv*14.+p.w)-.5),0.,1.);}
float reveal_front(vec4 p){float t=remap(p.x,.08,.5);return mix(t,t*t*(3.-2.*t),.5)*1.05-.05+step(.5,p.x);}`;

/** Takes the subject apart. All of these cut the photo away with alpha so the painted clean plate shows. */
const BREAK: Effect[] = [
  {
    id: 'disintegrate', family: 'break', label: 'Disintegrate', hint: 'Turns to dust and blows away', prompt: 'the subject slowly disintegrates into fine dust from one side, flakes and ash peeling off and drifting away on the wind until nothing is left',
    surface: /* glsl */ `${DUST}
    void fx(inout Surface s, vec4 p){
      if(s.layer<.5||s.subject<.03||p.x<.1)return;
      float k=p.x-disintegrate_when(s.uv,p),e=smoothstep(-.075,0.,k),g=luma(s.color);
      s.color=mix(s.color,g*vec3(.46,.41,.38),e*e*.85);
      s.alpha*=1.-smoothstep(-.003,.003,k)*smoothstep(.03,.3,s.subject);
    }`,
    particles: [{
      count: 240, blend: 'alpha',
      vertex: /* glsl */ `${DUST}
      void fx(inout Particle q,vec4 h,vec4 p){
        float id=float(gl_InstanceID); vec2 uv=vec2(0); vec4 m=vec4(0); q.tint=vec4(0);
        for(int i=0;i<7;i++){uv=mix(uBox.xy,uBox.zw,h22(vec2(id*.731+float(i)*57.3,p.w+float(i)*3.1)));m=textureLod(uMaps,padded(uv),0.);if(m.a>.5)break;}
        float a=(p.x-disintegrate_when(uv,p))*p.z/max(p.x,.001),life=1.6+1.4*h.x; if(m.a<.5||a<0.||a>life)return;
        q.pos=disintegrate_drift(placeAt(uv,izOf(m.r)),a,.7+.4*h.y);
        float g=luma(expand(toLinear(textureLod(uFront,uv,4.).rgb)));
        q.tint=vec4(g*vec3(.62,.57,.54)+.01,.2*smoothstep(0.,.25,a)*smoothstep(life,life*.3,a)*p.y); q.size=vec2(.025+.055*a); q.spin=h.z*TAU+a*.4; q.data=h;
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,.1,length(c)*(.75+.6*fbm(c*1.6+d.xy*30.)))*t.a;return vec4(t.rgb*a,a);}`,
    }, {
      count: 8600, blend: 'alpha',
      vertex: /* glsl */ `${DUST}
      void fx(inout Particle q,vec4 h,vec4 p){
        float id=float(gl_InstanceID); vec2 uv=vec2(0); vec4 m=vec4(0); q.tint=vec4(0);
        for(int i=0;i<7;i++){uv=mix(uBox.xy,uBox.zw,h22(vec2(id*.731+float(i)*57.3,p.w+float(i)*3.1)));m=textureLod(uMaps,padded(uv),0.);if(m.a>.5)break;}
        float a=(p.x-disintegrate_when(uv,p))*p.z/max(p.x,.001),life=1.3+1.7*h.x,chip=step(.93,h.z); if(m.a<.5||a<0.||a>life)return;
        q.pos=disintegrate_drift(placeAt(uv,izOf(m.r)),a,.6+.7*h.y+.25*chip)+(h.wxy-.5)*.05*a;
        vec3 c=expand(toLinear(textureLod(uFront,uv,1.).rgb)); float g=luma(c);
        q.tint=vec4(mix(c*1.1,g*vec3(.66,.59,.55)+.015,.15+.5*smoothstep(0.,1.4,a)),smoothstep(life,life*.4,a));
        q.size=vec2(chip>.5?mix(.002,.005,h.w*h.w):.0034+.005*min(a,1.5)); q.spin=h.w*TAU+a*chip*(h.y-.5)*6.; q.data=vec4(chip,h.y,a,h.w);
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){
        float a=0.,px=fwidth(c.x)+fwidth(c.y)+1e-4;
        if(d.x>.5){float w=abs(cos(d.z*(3.+5.*d.y)+d.w*9.)),r=length(vec2(c.x/max(.2,w*.7),c.y))*(.75+.9*vnoise(c*2.6+d.w*40.));a=smoothstep(.85+px*.5,.85-px*.5,r)*t.a;return vec4(t.rgb*(.5+.95*w*w)*a,a);}
        for(int i=0;i<9;i++){vec4 k=h14(d.w*911.+float(i)*7.3);float r=.08+.13*k.z*k.z,R=max(r,px*.4);a+=smoothstep(R,R*.3,length(c-(k.xy-.5)*1.6))*(r*r)/(R*R);}
        a=min(a,1.)*t.a; return vec4(t.rgb*a,a);
      }`,
    }],
  },
  {
    id: 'shatter', family: 'break', label: 'Shatter', hint: 'Cracks like glass, then falls', prompt: 'cracks race across the subject and it shatters into glass shards that burst apart in slow motion, catch the light and fall to the ground',
    exposure: (t) => 1 + 0.22 * (t > 0.3 ? Math.exp(-(t - 0.3) * 40) : 0),
    surface: /* glsl */ `${SHARDS}
    void fx(inout Surface s, vec4 p){
      if(s.layer<.5||s.subject<.03||p.x<.16)return;
      if(p.x>=.3){s.alpha*=1.-smoothstep(.03,.25,s.subject);return;}
      vec2 q=shatter_q(s.uv)+(vnoise(s.uv*70.)-.5)*.0016,d=q-shatter_hub(),best=vec2(0); float R=shatter_reach(),r=length(d),near=9.;
      float j0=floor(pow(r/R,1./1.4)*SHATTER_NR),a0=atan(d.y,d.x)/TAU*SHATTER_NS;
      for(int j=-1;j<=1;j++)for(int i=-2;i<=2;i++){vec2 n=vec2(0,clamp(j0+float(j),0.,SHATTER_NR-1.));n.x=floor(a0-.5*mod(n.y,2.))+float(i);vec2 v=shatter_seed(n,p.w)-q;float l=dot(v,v);if(l<near){near=l;best=n;}}
      vec2 id=vec2(mod(best.x,SHATTER_NS),best.y),h=h22(id*3.7+p.w); float front=R*1.15*pow(remap(p.x,.17,.295),.7)*(.75+.5*h.x),on=smoothstep(front,front-.03,r);
      if(on<=0.)return;
      float e=shatter_in(q,best,p.w),px=fwidth(q.x)+.0002,line=smoothstep(max(px*(.4+.55*h.y),.0006),0.,e)*on;
      vec2 slip=(h-.5)*.02*on*smoothstep(.2,.3,p.x);
      s.color=mix(s.color,expand(toLinear(texture(uFront,s.uv+slip).rgb))*(1.+(h.y-.5)*.5*on),on);
      s.color=mix(s.color,s.color*.3,smoothstep(px*2.4,px*.6,e)*on*.75)+vec3(.85,.97,1.)*line*(1.2+5.*smoothstep(.05,0.,abs(front-r)));
    }`,
    particles: [{
      count: 2200, blend: 'alpha',
      vertex: /* glsl */ `${SHARDS}
      flat out vec4 vShA,vShU,vShV; flat out vec2 vShK;
      vec3 shatter_rot(vec3 v,vec3 k,float a){return v*cos(a)+cross(k,v)*sin(a)+k*dot(k,v)*(1.-cos(a));}
      void fx(inout Particle q,vec4 h,vec4 p){
        /* later instances draw on top, so they are also the ones thrown hardest towards the lens */
        float id=float(gl_InstanceID),N=SHATTER_NS*SHATTER_NR,big=step(id,N-.5),n=mod(id*97.+31.,N); q.tint=vec4(0); if(p.x<.3||id>1000.)return;
        vec2 ij=vec2(mod(n,SHATTER_NS),floor(n/SHATTER_NS)),hub=shatter_hub(),sq=big>.5?shatter_seed(ij,p.w):shatter_q(mix(uBox.xy,uBox.zw,h.xy)); vec4 m=vec4(0);
        for(int i=0;i<6;i++){m=textureLod(uMaps,padded(shatter_uv(mix(sq,hub,float(i)*.09))),0.);if(m.a>.5)break;if(big<.5)return;}
        vec2 home=abs(shatter_uv(sq)-.5); if(m.a<.5||max(home.x,home.y)>.54)return;
        float R=shatter_reach(),iz=izOf(m.r),far=length(sq-hub)/R,t=(p.x-.3)/.7,sim=max(0.,.15*(1.-exp(-t*11.))+.28*t+1.05*t*t*t-.03*far),g=.9,force=mix(.45,1.,p.y); vec4 k=h14(id*3.1+p.w);
        vec2 dir=normalize(sq-hub+1e-4); vec3 w=vec3(sq.x,-sq.y,-1.)/iz,v=vec3(dir.x,-dir.y,0)*(.1+.3*k.x)*(1.3-far);
        v.y+=.12*k.y; v.z=big>.5?mix(-.12,.34,id/N)+.08*k.z:mix(-.2,.6,k.z); v*=force*(big>.5?1.:1.5);
        float yg=uBox.w>.96?-9.:placeAt(vec2(.5,uBox.w),iz).y,tl=(v.y+sqrt(v.y*v.y+2.*g*max(w.y-yg,0.)))/g;
        if(yg>-8.){ /* feel for the real ground under the landing spot in the clean plate */
          vec3 l=w+v*tl; l.xz+=v.xz*.3; float low=yg; yg=-9.; for(int i=0;i<14;i++){float y=low-.14+.03*float(i);vec2 o=vec2(.5+l.x/-l.z*.5/uRelief.z,.5-y/-l.z*.5/uRelief.w);vec4 gm=textureLod(uMaps,padded(o),0.);if(o.y<1.04&&-l.z<1./izOf(gm.a>.3?gm.g:max(gm.r,gm.g))+.004){yg=y;break;}}
          tl=(v.y+sqrt(v.y*v.y+2.*g*max(w.y-yg,0.)))/g; }
        float a=min(sim,tl),b=max(0.,sim-tl),up=v.y-g*tl;
        vec3 P=w+v*a; P.y=w.y+v.y*a-.5*g*a*a; if(b>0.){P.xz+=v.xz*.3*(1.-exp(-4.*b));P.y=yg+max(0.,-up*.22*b-.5*g*b*b)+.002;}
        vec3 ax=normalize(k.xyz-.5),U,V; float turn=(k.w-.5)*9.*a+(.35+.8*k.x)*(1.-exp(-4.*a))*sign(k.y-.5); ax=normalize(mix(ax,vec3(-dir.y,-dir.x,0),.5));
        U=shatter_rot(vec3(1,0,0),ax,turn);V=shatter_rot(vec3(0,1,0),ax,turn);
        if(yg>-8.){float f=smoothstep(tl-.04,tl+.1,sim),c=cos(k.z*TAU),e=sin(k.z*TAU);vec3 Nn=normalize(vec3((k.xy-.5)*.5+vec2(0,.12),1.)).xzy,Uu=normalize(cross(Nn,vec3(c,0,e)));U=normalize(mix(U,Uu,f));V=mix(V,cross(Nn,Uu),f);V=normalize(V-U*dot(U,V));}
        float ext[12]; for(int i=0;i<12;i++)ext[i]=(ij.y<2.5?.05:.16)*R; vec2 me=sq;
        if(big>.5)for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){vec2 o=ij+vec2(i,j);if((i==0&&j==0)||o.y<-.5||o.y>SHATTER_NR-.5)continue;o=shatter_seed(o,p.w)-me;for(int e=0;e<12;e++){float x=dot(o,vec2(cos(float(e)*.5236),sin(float(e)*.5236)));if(x>0.)ext[e]=min(ext[e],.5*dot(o,o)/x);}}
        float reach=0.; for(int i=0;i<12;i++)reach=max(reach,ext[i]);
        float rad=big>.5?reach*1.12+.001:.0008+.016*R*k.w*k.w*k.w;
        float lift=1.-.035*smoothstep(0.,.1,b); q.pos=uEye+(P-uEye)*lift; q.size=vec2(rad/(big>.5?iz:1.)*lift);
        q.tint=vec4(expand(toLinear(textureLod(uFront,shatter_uv(sq),2.).rgb)),1); q.data=vec4(P.x/-P.z,-P.y/-P.z,1./-P.z,k.w);
        vShA=vec4(ij,iz/lift,big); vShU=vec4(mat3(uView)*U,q.size.x); vShV=vec4(mat3(uView)*V,smoothstep(0.,.06,t)); vec3 e3=(uView*vec4(P,1)).xyz; vShK=e3.xy/e3.z;
      }`,
      fragment: /* glsl */ `uniform sampler2D uMaps,uFront,uBack; uniform vec2 uInner; uniform vec4 uRelief,uBox; flat in vec4 vShA,vShU,vShV; flat in vec2 vShK; ${SHARDS}
      vec2 shatter_pad(vec2 uv){return (uv-.5)*uInner+.5;}
      vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){
        vec3 U=vShU.xyz,V=vShV.xyz,N=cross(U,V); /* seen along the real view ray, so shards lying on the ground keep their shape */
        vec2 o=c*vShU.w,u=U.xy-vShK*U.z,w=V.xy-vShK*V.z; float det=u.x*w.y-u.y*w.x,sg=det<0.?-1.:1.; det=sg*max(abs(det),.05); N*=sg;
        vec2 ab=vec2(o.x*w.y-o.y*w.x,u.x*o.y-u.y*o.x)/det; vec3 L=normalize(vec3(-.35,.75,.55)),H=normalize(L+vec3(0,0,1)); vec2 bow=clamp(ab/vShU.w,-1.,1.)*.16; N=normalize(N+U*bow.x+V*bow.y);
        float spec=pow(max(dot(N,H),0.),120.)*4.+pow(max(dot(N,normalize(vec3(.6,.25,.75))),0.),260.)*6.,diff=.5+.65*max(dot(N,L),0.),loose=vShV.w; spec*=loose; diff=mix(1.,diff,loose);
        if(vShA.w<.5){vec2 e=ab/vShU.w;float a=step(max(max(e.x*.8+e.y*.6,-e.x*.9+e.y*.3),-e.y*.9-e.x*.2),.55+.2*d.w)*t.a;return vec4((t.rgb*diff*.9+vec3(.9,.97,1.)*(.06+spec))*a,a);}
        vec2 sd=shatter_seed(vShA.xy,p.w),q=sd+vec2(ab.x,-ab.y)*vShA.z,o2=o+(N.xy-vShK*N.z)*.0045*loose/vShA.z; vec2 ab2=vec2(o2.x*w.y-o2.y*w.x,u.x*o2.y-u.y*o2.x)/det,q2=sd+vec2(ab2.x,-ab2.y)*vShA.z;
        float px=length(vec2(fwidth(q.x),fwidth(q.y)))*.7+1e-5,e=shatter_in(q,vShA.xy,p.w),e2=shatter_in(q2,vShA.xy,p.w);
        vec2 uv=shatter_uv(q); float body=smoothstep(-px,px,e)*smoothstep(.3,.6,texture(uMaps,shatter_pad(uv)).a),side=smoothstep(-px,px,e2)*smoothstep(.3,.6,texture(uMaps,shatter_pad(shatter_uv(q2))).a);
        float a=max(body,side); if(a<.01)return vec4(0);
        vec3 behind=expand(toLinear(textureLod(uBack,shatter_pad(shatter_uv(d.xy+vec2(o.x,-o.y)*d.z+N.xy*.05)),2.).rgb)),face=expand(toLinear(texture(uFront,uv).rgb))*diff;
        float fres=pow(1.-abs(N.z),3.),rim=smoothstep(.0024,.0004,e)*loose*.8;
        vec3 glass=behind*vec3(.76,.9,.87)+vec3(.3,.4,.385)*(.1+.7*max(N.y,0.)); face=mix(face,behind*.9+.2,.05*loose+.4*fres)+spec; face=mix(face,glass*1.15+spec*.6,rim*.7);
        return vec4(mix(glass*(.55+.9*max(L.x*N.x+L.y*N.y,0.)),face,body)*a,a);
      }`,
    }],
  },
  {
    id: 'voxel', family: 'break', label: 'Voxels', hint: 'Rebuilds the scene from small cubes', prompt: 'the whole scene resolves into thousands of small lit 3D cubes in a wave from near to far, then the cubes melt back into the real picture',
    screen: /* glsl */ `
    float voxel_on(vec3 cell,float z,vec4 p){
      float d=clamp((log2(z)+1.6)/5.,0.,1.),h=h31(cell+p.w),a=.03+.19*d+.05*h,b=.66+.2*d+.05*h;
      return smoothstep(a,a+.09,p.x)*(1.-smoothstep(b,b+.09,p.x));
    }
    void fx(inout vec3 c, Screen s, vec4 p){
      if(p.x<.02||p.x>.995)return;
      vec3 rd=s.ray,fw=-vec3(uInvView[2][0],uInvView[2][1],uInvView[2][2]); float cosv=max(dot(rd,fw),.1),base=mix(.015,.03,p.y),near=s.iz,wide=uEdges.y-uEdges.x;
      for(int i=0;i<6;i++){float a=float(i)*1.0472+.4;near=max(near,dataAt(s.uv+vec2(cos(a),sin(a)*s.aspect)*base*max(1.,min(s.iz*2.,2.))/wide*.75).r);}
      float zn=1./near,zo=1./s.iz; bool two=near>s.iz*1.12; vec3 cell,inv=1./(rd+sign(rd)*1e-5+step(abs(rd),vec3(0))*1e-5),st=sign(inv),side,nrm=vec3(0,0,1),hit=vec3(0); float size=1.,t=0.,g=0.,T=-1.,deep=0.;
      for(int i=0;i<22;i++){
        if(i==0||(i==9&&two)){float z=i==0&&two?zn:zo;size=base*exp2(max(floor(log2(z)+.35),0.));t=max((z-2.2*size)/cosv,.03);vec3 q=uEye+rd*t;cell=floor(q/size);side=((cell+max(st,0.))*size-uEye)*inv;}
        vec3 C=(cell+.5)*size; float z=-C.z;
        if(z>.03){
          vec2 uv=vec2(.5+C.x/z*.5/uRelief.z,.5-C.y/z*.5/uRelief.w); float zs=1./izOf(textureLod(uMaps,padded(uv),0.).r)+size*1.1*(h21(cell.xy+size*91.)-.5);
          if(z>zs-size*.55&&z<zs+size*3.5){
            g=voxel_on(cell,z,p);
            if(g>.01){float w=size*.5*g*(.97+.1*sin(g*PI));vec3 k=(C-uEye)*inv,e=w*abs(inv),lo=k-e,hi=k+e;float a=max(max(lo.x,lo.y),lo.z),b=min(min(hi.x,hi.y),hi.z);
              if(b>a&&a>0.){T=a;nrm=-st*step(lo.yzx,lo.xyz)*step(lo.zxy,lo.xyz);hit=(uEye+rd*a-C)/w;deep=(z-zs)/size;break;}}
          }
        }
        if(side.x<side.y&&side.x<side.z){cell.x+=st.x;side.x+=abs(inv.x)*size;}else if(side.y<side.z){cell.y+=st.y;side.y+=abs(inv.y)*size;}else{cell.z+=st.z;side.z+=abs(inv.z)*size;}
      }
      if(T<0.){size=base*exp2(max(floor(log2(zo)+.35),0.));cell=floor(s.world/size);g=voxel_on(cell,zo,p);T=length(s.world-uEye);deep=1.5;}
      vec3 C=(cell+.5)*size,k=screenOf(C); float r=size*.22/wide*k.z; vec3 v=(tap(k.xy+vec2(r,r*s.aspect))+tap(k.xy-vec2(r,r*s.aspect))+tap(k.xy+vec2(r,-r*s.aspect))+tap(k.xy+vec2(-r,r*s.aspect)))*.25;
      vec3 f=abs(hit)*(1.-abs(nrm)); float e=max(max(f.x,f.y),f.z),pix=wide*T/uRes.x/size*2.,edge=smoothstep(.9-pix,.95,e),birth=4.*g*(1.-g);
      float lit=.62+.62*max(dot(nrm,normalize(vec3(-.4,.8,.45))),0.); lit*=1.-.5*clamp(deep*.33,0.,1.); lit*=mix(1.,1.3,edge*step(0.,hit.y))*mix(1.,.55,smoothstep(.96-pix,1.,e));
      v=v*lit*(.9+.2*h31(cell+3.))+(vec3(.55,.8,1.)*.5+v*.5)*birth*(edge*2.6+.3);
      c=mix(c,v,smoothstep(0.,.12,g));
    }`,
  },
  {
    id: 'points', family: 'break', label: 'Point cloud', hint: 'A laser scan of the photo', prompt: 'the image dissolves into a LiDAR point cloud floating in black space, the camera drifts around it, then the points reassemble into the real scene',
    displace: /* glsl */ `void fx(inout vec3 w, Vertex v, vec4 p){
      float e=smoothstep(.06,.34,p.x)*(1.-smoothstep(.66,.95,p.x)); if(e<=0.)return;
      vec3 n=vec3(vnoise(w*3.+p.z*.25),vnoise(w*3.+19.-p.z*.2),vnoise(w*3.+41.))-.5; w+=n*vec3(.03,.05,.09)*e*p.y*min(-w.z,3.);
      float a=.2*sin((p.x-.06)/.89*TAU*.94)*e*p.y; vec3 d=w-uSubject; w=uSubject+vec3(d.x*cos(a)+d.z*sin(a),d.y,d.z*cos(a)-d.x*sin(a));
    }`,
    surface: /* glsl */ `
    float points_on(float iz,vec4 p){float f=clamp((1.9-iz)/1.8,0.,1.);return smoothstep(0.,.13,p.x-.03-.17*f)*(1.-smoothstep(0.,.13,p.x-.68-.16*f));}
    void fx(inout Surface s, vec4 p){
      float k=points_on(s.iz,p); if(k<=0.)return;
      vec2 q=(s.uv-.5)*uRelief.zw*2.,g=q*mix(300.,240.,p.y); vec2 gx=dFdx(g),gy=dFdy(g); float row=floor(g.y),cellpx=1./max(max(length(gx),length(gy)),1e-4); g.x+=h11(row+7.)*3.+.5*mod(row,2.);
      vec2 id=vec2(floor(g.x),row),h=h22(id+p.w),o=fract(g)-.5-(h-.5)*vec2(.55,.3);
      vec2 w=vec2(gy.y*o.x-gy.x*o.y,gx.x*o.y-gx.y*o.x)/max(abs(gx.x*gy.y-gx.y*gy.x),1e-6);
      float r=cellpx*mix(1.5,.2+.17*h.x*h.x,smoothstep(0.,.75,k)),dot1=smoothstep(r+.55,r-.55,length(w))*mix(1.,step(.1,h.y),k);
      float f=clamp((1.9-s.iz)/1.8,0.,1.),ping=0.; for(int i=0;i<2;i++){float u=fract(p.z*.42+float(i)*.5)*1.25-f;ping+=exp(-abs(u)*70.)+.25*exp(-u*9.)*step(0.,u);}
      float front=exp(-pow((k-.45)/.22,2.)),shade=s.layer<.5?smoothstep(.04,.14,izOf(texture(uMaps,padded(s.uv)).r)-s.iz):0.,sky=smoothstep(1.35,1.05,s.iz/izOf(0.));
      vec3 col=s.color*mix(1.,1.5*pow(luma(s.color)+.015,-.42),k)+vec3(.015,.04,.06)*k+vec3(.35,.8,1.)*(luma(s.color)*.5+.12)*ping*2.2*k+vec3(.5,.85,1.)*front*(.1+.4*luma(s.color));
      float seen=(1.-shade*smoothstep(.1,.5,k))*(1.-sky*smoothstep(0.,.8,k));
      if(s.layer<.5){s.color=col*dot1*seen;}else{s.color=col;s.alpha*=dot1;}
    }`,
    screen: /* glsl */ `void fx(inout vec3 c, Screen s, vec4 p){float k=smoothstep(.1,.33,p.x)*(1.-smoothstep(.8,.97,p.x));c*=1.-k*smoothstep(1.2,1.,s.iz/izOf(0.));}`,
    particles: [{
      count: 5200, blend: 'add',
      vertex: /* glsl */ `void fx(inout Particle q,vec4 h,vec4 p){
        float e=smoothstep(.08,.36,p.x)*(1.-smoothstep(.62,.9,p.x)); q.tint=vec4(0); if(e<=0.)return;
        vec4 m=textureLod(uMaps,padded(h.xy),0.); float iz=izOf(m.r); if(iz<izOf(0.)*1.3)return; vec3 w=placeAt(h.xy,iz),f=w*2.5+p.z*.12;
        float lift=e*e*(.02+.3*h.z*h.z*h.z)*p.y; w+=(vec3(vnoise(f),vnoise(f+13.),vnoise(f+29.))-.45)*vec3(1.6,1.8,1.6)*lift/max(iz,.4);
        float a=.2*sin((p.x-.06)/.89*TAU*.94)*smoothstep(.06,.34,p.x)*(1.-smoothstep(.66,.95,p.x))*p.y; vec3 d=w-uSubject; w=uSubject+vec3(d.x*cos(a)+d.z*sin(a),d.y,d.z*cos(a)-d.x*sin(a));
        q.pos=w; q.size=vec2(.0011+.0008*h.w)/clamp(iz,.35,2.); q.tint=vec4(expand(toLinear(textureLod(uFront,h.xy,1.).rgb))*1.6+.06,e*(.5+.5*sin(p.z*3.+h.w*40.)));
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){return vec4(t.rgb*smoothstep(1.,.3,length(c))*t.a,0);}`,
    }],
  },
  {
    id: 'portal', family: 'break', label: 'Portal', hint: 'Sparks cut open another world', prompt: 'a spinning ring of orange sparks opens behind the subject, a portal to a darker, colder, warped version of the place, sparks bouncing off the ground and lighting the scene',
    normals: true,
    surface: /* glsl */ `${PORTAL}
    void fx(inout Surface s, vec4 p){
      vec4 o=portal_ring(p); if(o.w<=0.)return; float open=smoothstep(.06,.3,p.x);
      vec3 d=s.world-uEye,n=s.normal; float t=(o.z-uEye.z)/min(d.z,-1e-3),mine=s.subject*s.layer; vec2 r=s.world.xy-o.xy; float amb=mix(1.,.34,open*p.y);
      vec3 near=vec3(o.xy+normalize(r+1e-4)*o.w,o.z),l=near-s.world,lc=vec3(o.xy,o.z+.12)-s.world; float d2=dot(l,l),flick=.8+.4*vnoise(vec2(p.z*13.,3.)),wrap=max((dot(n,l/sqrt(d2+1e-5))+.35)/1.35,0.);
      vec3 warm=vec3(1.,.36,.07)*(.034/(d2+.012))*wrap*flick*open*p.y,cold=vec3(.1,.35,.8)*.05/(dot(lc,lc)+.05)*max(dot(n,normalize(lc))+.3,0.)*open*p.y;
      float riml=pow(1.-max(n.z,0.),2.)*exp(-d2*22.)*open*p.y; vec3 alb=s.color;
      s.color=alb*amb+alb*(warm*2.2+cold)+vec3(1.,.4,.09)*riml*1.3*(.15+luma(alb));
      if(t<=0.||t>=1.||mine>.6)return;
      vec2 h=uEye.xy+d.xy*t-o.xy; float len=length(h),R=o.w*(1.+.012*portal_wob(h,p)),in1=smoothstep(.002,-.004,len-R)*(1.-smoothstep(.3,.6,mine)); if(in1<=0.)return;
      float e=(R-len)/o.w,tw=1.5*exp(-e*5.)+.12*sin(e*9.-p.z*1.3)+.15*p.z*.3; vec2 c0=o.xy/-o.z,T=d.xy/-d.z-c0; T=mat2(cos(tw),sin(tw),-sin(tw),cos(tw))*T*(1.15-.35*exp(-e*6.))*vec2(-1,1)+c0;
      T+=(vec2(vnoise(T*9.+p.z*.3),vnoise(T*9.+40.-p.z*.3))-.5)*.03; vec2 uv=padded(vec2(.5+T.x*.5/uRelief.z,.5-T.y*.5/uRelief.w)); uv=1.-abs(mod(uv,2.)-1.);
      vec3 w=expand(toLinear(textureLod(uBack,uv,1.).rgb)); float g=luma(compress(w)); g=pow(g,2.)*.85;
      float fog=fbm(vec3(T*5.,p.z*.22)); vec3 cool=g*vec3(.07,.27,.62)*.75+g*g*g*vec3(.35,.8,1.15)*.8+vec3(.01,.045,.1)*fog*fog*2.5;
      float veil=ridged(vec3(T*3.1+fog*.6,p.z*.15)); cool+=vec3(.012,.07,.16)*pow(veil,5.)*3.+vec3(.02,.1,.24)*exp(-len*len/(o.w*o.w)*5.)*(.5+fog); cool*=mix(1.,.35+1.3*fog,.6)*smoothstep(0.,.12,e+.04); cool+=vec3(1.,.38,.08)*exp(-e*26.)*1.5*flick;
      s.color=mix(s.color,cool,in1);
    }`,
    screen: /* glsl */ `${PORTAL}
    void fx(inout vec3 c, Screen s, vec4 p){
      vec4 o=portal_ring(p); if(o.w<=0.)return; float t=(o.z-uEye.z)/min(s.ray.z,-1e-3); if(t<=0.)return;
      vec3 h3=uEye+s.ray*t; float dist=1./s.iz,plane=dist*t/max(length(s.world-uEye),1e-3); vec2 h=h3.xy-o.xy; float seen=smoothstep(-.02,.01,dist-plane)*(1.-smoothstep(.3,.7,s.subject));
      float len=length(h),R=o.w*(1.+.012*portal_wob(h,p)),x=(len-R)/o.w,a=atan(h.y,h.x); vec2 u=h/max(len,1e-4);
      float ang=p.z*5.; vec2 v=mat2(cos(ang),sin(ang),-sin(ang),cos(ang))*u; float drawn=smoothstep(0.,.08,smoothstep(.04,.17,p.x)*1.1-fract(a/TAU+.25));
      float fil=pow(ridged(vec3(v*3.2,x*16.-p.z*2.)),3.),wisp=vnoise(vec3(v*9.,x*50.+p.z*3.));
      float core=exp(-abs(x)*110.)*(.5+1.3*wisp)+exp(-max(x,0.)*16.)*step(0.,x)*fil*.55+exp(-max(-x,0.)*34.)*step(x,0.)*fil*.5;
      c+=(vec3(1.,.42,.1)*core*7.+vec3(1.,.8,.5)*exp(-abs(x)*260.)*9.*(.4+wisp))*drawn*seen*(.35+.65*p.y);
    }`,
    particles: [{
      count: 5600, blend: 'add',
      vertex: /* glsl */ `${PORTAL}
      void fx(inout Particle q,vec4 h,vec4 p){
        vec4 k=h14(float(gl_InstanceID)*2.77+91.); float life=.35+1.1*h.x*h.x,a=fract(p.z/life+h.y)*life,dur=p.z/max(p.x,1e-3),pb=(p.z-a)/dur; q.tint=vec4(0); if(pb<.04)return;
        vec4 o=portal_ring(vec4(pb,p.yzw)); float turn=floor(p.z/life+h.y),an=(h.z+h11(turn+k.x*50.))*TAU; if(fract(an/TAU+.25)>smoothstep(.04,.17,pb)*1.1||o.w<=0.)return;
        vec2 u=vec2(cos(an),sin(an)); float sp=(.25+.75*k.y*k.y)*(.5+.5*p.y); vec3 v=vec3(vec2(-u.y,u.x)*.75+u*(.12+.5*k.z*k.z),(k.w-.35)*.5)*sp,w=vec3(o.xy+u*o.w,o.z)+v*a; w.y-=.55*a*a; v.y-=1.1*a;
        float yg=uBox.w>.97?-9.:placeAt(vec2(.5,uBox.w),1.).y; if(w.y<yg){w.y=yg+(yg-w.y)*.3;v.y=-v.y*.3;}
        float f=a/life; q.pos=w; q.dir=v; q.size=vec2(.00075+.0008*k.x,.003+.021*length(v)*(1.-.5*f)); q.tint=vec4(mix(vec3(1.,.62,.28)*7.,vec3(1.,.2,.03)*3.5,smoothstep(0.,.6,f))*(.5+k.y),(1.-f)*smoothstep(0.,.05,a)); q.data=k;
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,0.,abs(c.x))*smoothstep(-1.,.7,c.y)*smoothstep(1.,.8,c.y);return vec4(t.rgb*a*t.a,0);}`,
    }],
  },
  {
    id: 'reveal', family: 'break', label: 'Reveal', hint: 'Light draws the subject into place', prompt: 'an empty set; a thin line of white light rises and draws the product into existence, contour first, then surface, until it stands there complete',
    normals: true,
    surface: /* glsl */ `${REVEAL}
    void fx(inout Surface s, vec4 p){
      float F=reveal_front(p),mine=s.subject*s.layer,body=smoothstep(.05,.45,mine),live=smoothstep(.02,.1,p.x)*(1.-smoothstep(.46,.56,p.x));
      vec3 own=s.color; if(body<1.&&live>0.){
        vec3 a=placeAt(uBox.xw,1.),b=placeAt(uBox.zy,1.); float y=mix(a.y,b.y,clamp(F/1.05,0.,1.)); vec3 L=vec3(clamp(s.world.x,a.x+.15*(b.x-a.x),b.x-.15*(b.x-a.x)),y,uSubject.z)-s.world; float d2=dot(L,L);
        s.color*=1.-.82*live*p.y; s.color+=s.color*vec3(1.,.95,.86)*(.05/(d2+.016))*(.35+.65*max(dot(s.normal,L/sqrt(d2+1e-5)),0.))*live*p.y*1.5;
      }
      if(mine<.02)return;
      float f=reveal_at(s.uv,p),d=F-f; if(d>1.2&&live<=0.&&p.x>.95)return;
      vec2 e=vec2(1.,0.)*.0016; float gx=luma(texture(uFront,s.uv+e.xy).rgb)-luma(texture(uFront,s.uv-e.xy).rgb),gy=luma(texture(uFront,s.uv+e.yx).rgb)-luma(texture(uFront,s.uv-e.yx).rgb);
      float ink=smoothstep(.05,.3,length(vec2(gx,gy)))+smoothstep(.55,.1,s.normal.z)*.5,sil=smoothstep(.02,.3,s.subject)*smoothstep(.97,.6,s.subject);
      float solid=smoothstep(0.,.006,d),lead=smoothstep(-.34,-.02,d)*(1.-solid),trail=exp(-max(d,0.)*11.)*solid;
      vec3 lamp=vec3(1.,.96,.9)*live*mix(.5,1.,p.y); float flow=.55+.9*vnoise(vec2(s.uv.x*60.,s.uv.y*60.-p.z*6.));
      s.alpha*=mix(1.,max(solid,clamp(lead*(sil*1.5+ink*lead*.8),0.,1.)*step(.25,s.subject+sil)),smoothstep(.02,.06,mine));
      s.color=mix(s.color,mix(own*(.1*lead),own*mix(1.,.3+.9*trail,live*p.y),solid),body);
      s.emit+=lamp*(exp(-abs(d)/.0065)*7.5*flow+(ink*2.2+.1)*trail*trail+lead*lead*(sil*2.6+ink*1.1)*flow);
      float w=(p.x-.54)/.36,b=dot(s.uv-uBox.xy,vec2(.8,-.45))/max(dot(uBox.zw-uBox.xy,vec2(.8,0.)),.05)+.45*(uBox.w-uBox.y)/max(.8*(uBox.z-uBox.x),.05),x=b-mix(-.3,1.9,w);
      if(w>0.&&w<1.)s.emit+=vec3(1.,.97,.92)*(.25+s.color)*exp(-x*x*60.)*(.25+.75*pow(max(dot(s.normal,normalize(vec3(-.5,.5,.75))),0.),4.))*sin(w*PI)*.9*p.y*smoothstep(.3,.8,s.subject);
    }`,
    particles: [{
      count: 2200, blend: 'add',
      vertex: /* glsl */ `${REVEAL}
      void fx(inout Particle q,vec4 h,vec4 p){
        vec2 uv=mix(uBox.xy,uBox.zw,h.xy); vec4 m=textureLod(uMaps,padded(uv),0.); q.tint=vec4(0); if(m.a<.5)return;
        float born=.08+.42*(reveal_at(uv,p)+.05)/1.05,a=(p.x-born)*p.z/max(p.x,.001),life=.5+1.3*h.z*h.z; if(a<0.||a>life)return; vec3 w=placeAt(uv,izOf(m.r)),f=w*5.;
        w+=vec3(vnoise(f+a*.6)-.5,.1+.35*h.w,.12*h.z)*a*.5+(vec3(vnoise(f*4.+a),vnoise(f*4.+9.+a),.5)-.5)*.06*a; q.pos=w; q.size=vec2(.0008+.0011*h.w*h.w); q.tint=vec4(vec3(1.,.93,.82)*(2.+5.*h.w),smoothstep(life,0.,a)*(.6+.4*sin(a*30.+h.x*50.))*p.y);
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,0.,length(c));return vec4(t.rgb*a*a*t.a,0);}`,
    }],
  },
];

/** Looks at the scene through a machine. */
const SIGNAL: Effect[] = [
  {
    id: 'thermal', family: 'signal', lens: true, label: 'Thermal', hint: 'Infrared camera, warm bodies glow', prompt: 'seen through a thermal infrared camera, iron palette, the warm subject glowing yellow and white against a cold violet background, slight sensor noise',
    screen: /* glsl */ `
    vec3 thermal_iron(float t){
      t=clamp(t,0.,1.); vec3 c=mix(vec3(.01,.005,.05),vec3(.13,.02,.38),smoothstep(0.,.2,t)); c=mix(c,vec3(.55,.03,.56),smoothstep(.17,.4,t)); c=mix(c,vec3(.9,.2,.24),smoothstep(.38,.56,t));
      c=mix(c,vec3(1.,.52,.04),smoothstep(.54,.7,t)); c=mix(c,vec3(1.,.86,.2),smoothstep(.69,.86,t)); return mix(c,vec3(1.,1.,.93),smoothstep(.85,1.,t));
    }
    void fx(inout vec3 c, Screen s, vec4 p){
      float on=smoothstep(.02,.1,p.x),f=floor(p.z*24.); if(on<=0.)return; vec2 asp=vec2(1.,s.aspect)*min(1.,1./s.aspect);
      float core=0.,halo=0.,ju=h21(floor(s.uv*vec2(s.aspect,1.)*260.)+f*1.3); for(int i=0;i<8;i++){float a=float(i)*2.39996+ju*TAU,r=sqrt((float(i)+.5)/8.);vec2 o=vec2(cos(a),sin(a))*asp*r;core+=dataAt(s.uv+o*.042).g;halo+=dataAt(s.uv+o*.16).g;} core*=.125;halo*=.125;
      vec2 e=asp*.0022,w=asp*.013; float soft=luma(compress((tap(s.uv+w)+tap(s.uv-w))*.5)),l=luma(compress((c*2.+tap(s.uv+e)+tap(s.uv-e)+tap(s.uv+e*vec2(1,-1))+tap(s.uv+e*vec2(-1,1)))/6.)),wide=luma(compress(tap(s.uv+asp*vec2(.2,.09))))+luma(compress(tap(s.uv-asp*vec2(.2,.09))))+luma(compress(tap(s.uv+asp*vec2(-.09,.2))))+luma(compress(tap(s.uv-asp*vec2(-.09,.2)))),m=smoothstep(.15,.85,s.subject);
      /* warm air climbs off the body in slow wisps */
      vec2 q=vec2(s.uv.x*s.aspect,s.uv.y); float wisp=fbm(vec3(q*vec2(9.,4.5)-vec2(0.,p.z*.55),p.z*.25)); vec2 sway=vec2((wisp-.5)*.07,0.); float plume=0.;
      for(int i=0;i<5;i++){float u=(float(i)+ju)*.045;plume+=dataAt(s.uv+sway*(1.+u*12.)+vec2((ju-.5)*.02,-u)).g*(1.-u*4.2)*.8;} plume=plume*.5*smoothstep(.36,.68,wisp)*(1.-m);
      float air=exp(-.16/max(s.iz,.05)),bg=.05+.3*pow(l,.8)*mix(.55,1.,air)+.07*air+.16*halo*(1.-m)*smoothstep(.35,1.1,s.iz)+plume*.2+.62*smoothstep(.3,.85,l-wide*.3)*smoothstep(1.05,1.3,s.iz/izOf(0.));
      float body=.45+.37*core*core+.2*pow(l,.75)+clamp((l-soft)/(soft+.06),-1.,1.)*.1+.1*(vnoise(q*9.+p.z*.3)+.5*vnoise(q*23.)-.75),build=smoothstep(.02,.38,p.x),T=mix(bg,mix(bg+.2,body,build),m);
      T+=.018*sin(p.z*1.7)+.05*exp(-abs(p.x-.1)*60.);
      vec2 cell=floor(s.uv*vec2(s.aspect,1.)*260.); float n=h21(cell+f*3.7)+h21(cell*1.3+f*1.9+9.)-1.; T+=n*.028+(h11(cell.x+3.)-.5)*.012+(h11(cell.y+f)-.5)*.006;
      vec3 v=expand(toLinear(thermal_iron(T)))*(1.+.5*smoothstep(.8,1.,T)); float wipe=smoothstep(0.,.02,on*1.05-s.uv.y); v*=mix(.45+1.3*l,1.,smoothstep(.1,.9,p.y)); c=mix(c,v,wipe);
    }`,
  },
  {
    id: 'nightvision', family: 'signal', lens: true, label: 'Night vision', hint: 'Green tube, grain and bloom', prompt: 'military night vision footage, green phosphor image intensifier, blooming lights, sparkling grain, round lens edge, infrared lamp falling off with distance',
    exposure: (t) => 0.06 + 0.94 * Math.min(1, t < 0.05 ? 1 - t * 18 : Math.max(0, (t - 0.055) * 22)) + 0.7 * Math.exp(-Math.abs(t - 0.115) * 55),
    screen: /* glsl */ `void fx(inout vec3 c, Screen s, vec4 p){
      if(p.x<.053)return; vec2 v=(s.uv-.5)*vec2(s.aspect,1.)/max(min(s.aspect,1.),.001); float wide=max(s.aspect,1./s.aspect),R=mix(.78,.56,p.y)*mix(1.,wide,.34),r=length(v)/R;
      vec2 uv=(s.uv-.5)*(1.-.07*(1.-r*r)*p.y)+.5; float ca=.0018*r*r; vec3 a=tap(uv); vec2 d=dataAt(uv); float l=luma(a*vec3(1.3,1.,.5)),halo=0.,f=floor(p.z*24.);
      vec2 cell=floor(s.uv*s.res*max(1.,540./s.res.y)/max(1.,s.res.y/540.)); float j=h21(cell+f*5.1);
      for(int i=0;i<12;i++){float t=float(i)*2.39996+j*TAU,k=sqrt((float(i)+.5)/12.);float b=luma(tap(uv+vec2(cos(t)/s.aspect,sin(t))*k*.05));halo+=smoothstep(1.6,4.,b);}
      /* the lamp on the goggles: bright close by, black at the horizon */
      float lamp=min(d.x*d.x,3.)*exp(-dot(v,v)*1.6),E=luma(compress(vec3(l))); E=pow(E,1.25)*.16+pow(E,.72)*lamp*1.05+.025+halo/12.*.5;
      E*=1.+.05*sin(p.z*31.)*h11(f)+.03*(h11(f+5.)-.5); E*=mix(.8,1.1,p.y);
      float n=h21(cell+f*3.3),n2=h21(cell*1.7+f*7.9),shot=(n+n2-1.)*.34*sqrt(E+.01); E=max(E+shot+step(.9986,h21(cell+f*11.7))*(.35+n),0.);
      E*=1.+.05*(vnoise(v*190.)-.5); float tube=smoothstep(1.,.955,r),rim=exp(-pow((r-.972)/.011,2.));
      vec3 g=mix(vec3(.05,.62,.12),vec3(.5,1.,.55),smoothstep(.25,1.1,E))*E*2.5*mix(1.,.55,smoothstep(.45,1.,r));
      c=mix(mix(c*.2,g,smoothstep(.1,.5,p.y+.3)),vec3(0),1.-tube)+vec3(.03,.3,.07)*rim*(.35+.5*E);
    }`,
  },
  {
    id: 'blueprint', family: 'signal', lens: true, label: 'Blueprint', hint: 'Redraws the photo as a plan', prompt: 'the photo turns into a technical blueprint, fine white lines on deep blue paper, hatching in the shadows, dimension lines measuring the subject',
    screen: /* glsl */ `
    float blueprint_seg(vec2 p,vec2 a,vec2 b){vec2 q=p-a,d=b-a;return length(q-d*clamp(dot(q,d)/max(dot(d,d),1e-6),0.,1.));}
    /* one drafted numeral, built from strokes, in a 1 x 2 cell */
    float blueprint_digit(vec2 p,int n){
      int m=n==0?63:n==1?6:n==2?91:n==3?79:n==4?102:n==5?109:n==6?125:n==7?7:n==8?127:111; float d=9.;
      vec2 A=vec2(.0,2.),B=vec2(.8,2.),C=vec2(0.,1.),D=vec2(.8,1.),E=vec2(0),F=vec2(.8,0);
      if((m&1)!=0)d=min(d,blueprint_seg(p,A,B)); if((m&2)!=0)d=min(d,blueprint_seg(p,B,D)); if((m&4)!=0)d=min(d,blueprint_seg(p,D,F)); if((m&8)!=0)d=min(d,blueprint_seg(p,E,F));
      if((m&16)!=0)d=min(d,blueprint_seg(p,C,E)); if((m&32)!=0)d=min(d,blueprint_seg(p,A,C)); if((m&64)!=0)d=min(d,blueprint_seg(p,C,D)); return d;
    }
    /* "0.00" centred on the origin, in digit heights */
    float blueprint_number(vec2 p,float v){
      p=p*2.+vec2(2.35,1.); if(p.x<-.6||p.x>5.3||abs(p.y-1.)>1.6)return 9.; int n=int(v*100.+.5); float d=blueprint_digit(p,(n/100)%10); d=min(d,length(p-vec2(1.35,.05))); d=min(d,blueprint_digit(p-vec2(1.9,0),(n/10)%10)); return min(d,blueprint_digit(p-vec2(3.3,0),n%10))*.5;
    }
    /* dimension line from a to b in pixels, offset along n, with ticks, extension lines and its length */
    float blueprint_dim(vec2 P,vec2 a,vec2 b,vec2 n,float off,float value,float grow,float th){
      if(grow<=0.)return 0.; vec2 c=(a+b)*.5,A=mix(c,a,grow)+n*off,B=mix(c,b,grow)+n*off,t=normalize(b-a); float h=th*12.; vec2 L=(P-c-n*off); vec2 up=vec2(-t.y,t.x); if(up.y<-.1||(abs(up.y)<.1&&up.x>0.)){up=-up;} vec2 tx=vec2(up.y,-up.x);
      float num=blueprint_number(vec2(dot(L,tx),dot(L,up))/(h*1.15),value*grow)*h*1.15,gap=step(h*2.1,abs(dot(L,t))),line=blueprint_seg(P,A,B)+(1.-gap)*99.;
      line=min(line,min(blueprint_seg(P,A-(t+n)*th*3.,A+(t+n)*th*3.),blueprint_seg(P,B-(t+n)*th*3.,B+(t+n)*th*3.)));
      float ext=min(blueprint_seg(P,a+n*off*.18,a+n*(off+th*4.)),blueprint_seg(P,b+n*off*.18,b+n*(off+th*4.)));
      return max(smoothstep(th,th*.35,min(line,num))*grow,smoothstep(th,th*.3,ext)*.55*smoothstep(.2,.8,grow));
    }
    void fx(inout vec3 c, Screen s, vec4 p){
      vec2 P=s.uv*s.res; float th=max(1.,s.res.y/620.),z=1./s.iz,when=.03+.24*smoothstep(0.,1.,s.uv.x*.75+.25*(1.-s.uv.y))+.07*fbm(s.uv*5.),k=smoothstep(when,when+.05,p.x); if(k<=0.)return;
      vec2 e=vec2(max(1.,s.res.y/560.))/s.res; vec2 o[4]; o[0]=vec2(e.x,0);o[1]=vec2(0,e.y);o[2]=e;o[3]=vec2(e.x,-e.y);
      float l0=luma(compress(c)),crease=0.,edge=0.,lap=0.,grad=0.,mean=l0;
      /* inverse depth is linear across a flat surface, so its second difference marks only folds and silhouettes */
      for(int i=0;i<4;i++){vec2 a=dataAt(s.uv+o[i]*1.5),b=dataAt(s.uv-o[i]*1.5);float u=luma(compress(tap(s.uv+o[i]))),v=luma(compress(tap(s.uv-o[i])));crease=max(crease,(2.*s.iz-a.x-b.x)/s.iz);edge=max(edge,abs(a.y-b.y));grad=max(grad,abs(u-v));lap+=u+v-2.*l0;mean+=u+v;} mean/=9.;
      float rel=grad/(mean+.12),line=max(smoothstep(.045,.12,crease)*smoothstep(.1,.0,abs(edge-.04)-.04+edge*.5)*.8,smoothstep(.5,.12,abs(s.subject-.5)/max(edge,.05))*smoothstep(.04,.15,edge)),thin=smoothstep(.22,.6,rel)*(.35+.65*smoothstep(-.02,.1,lap));
      vec2 q=s.world.xy/-min(s.world.z,-.01); float px=(uEdges.y-uEdges.x)/s.res.x,wide=(luma(compress(tap(s.uv+vec2(.13,.05))))+luma(compress(tap(s.uv-vec2(.13,.05))))+luma(compress(tap(s.uv+vec2(-.05,.15))))+luma(compress(tap(s.uv-vec2(-.05,.15)))))*.25,dark=(1.-smoothstep(.25,1.15,mean/(wide+.04)))*(1.-smoothstep(.1,.55,mean)),sky=smoothstep(.08,.14,s.iz);
      float h1=abs(fract((q.x+q.y)*92.)-.5)/(92.*1.41*px),h2=abs(fract((q.x-q.y)*92.)-.5)/(92.*1.41*px),hatch=smoothstep(.95,.2,h1)*smoothstep(.1,.55,dark)+smoothstep(.95,.2,h2)*smoothstep(.6,.95,dark); hatch*=.3*sky*(.6+.4*vnoise(q*60.));
      float pen=smoothstep(when+.03,when+.12,p.x),pen2=smoothstep(when+.1,when+.3,p.x);
      vec2 pg=s.uv*vec2(s.aspect,1.)*18.,pf=abs(fract(pg)-.5),pw=fwidth(pg); float grid=max(smoothstep(.5-pw.x*1.1,.5,pf.x),smoothstep(.5-pw.y*1.1,.5,pf.y));
      vec3 paper=vec3(.012,.066,.235)*(.82+.4*fbm(s.uv*vec2(s.aspect,1.)*3.5)+.12*(h21(P)-.5))*(1.-.35*dot(s.uv-.5,s.uv-.5)*2.); paper*=1.+.5*(l0-.3)*(1.-.4*sky); paper+=vec3(.01,.045,.1)*s.subject;
      float ink=max(max(line*pen,thin*.72*pen2),hatch*pen2*(1.-line))*mix(.8,1.,h21(floor(P*.5)));
      paper=mix(mix(vec3(.008,.05,.2),vec3(.55,.85,1.)*1.1,pow(mean,1.3)),paper,smoothstep(.1,.85,p.y));
      vec3 v=paper+vec3(.03,.1,.2)*grid*.55+vec3(.62,.9,1.)*ink*mix(.75,1.5,clamp(line+s.subject*.35,0.,1.));
      /* marks are pinned to the subject's box in space, so they travel with it */
      vec2 a=screenOf(placeAt(uBox.xw,1.)).xy*s.res,b=screenOf(placeAt(uBox.zw,1.)).xy*s.res,d=screenOf(placeAt(uBox.zy,1.)).xy*s.res,u=screenOf(placeAt(uBox.xy,1.)).xy*s.res; float off=s.res.y*.055,g1=smoothstep(.36,.56,p.x),g2=smoothstep(.44,.64,p.x);
      vec2 size=(uBox.zw-uBox.xy)*uRelief.zw*2.*2.4; /* below and to the right if there is room, else on the other side, else inside */
      float low=min(a.y,b.y)>off*1.7?-1.:max(u.y,d.y)<s.res.y-off*1.7?1.:0.,right=max(b.x,d.x)<s.res.x-off*1.7?1.:min(a.x,u.x)>off*1.7?-1.:0.;
      float mark=blueprint_dim(P,low>0.?u:a,low>0.?d:b,vec2(0,low==0.?1.:low),off,size.x,g1,th); mark=max(mark,blueprint_dim(P,right<0.?a:b,right<0.?u:d,vec2(right==0.?-1.:right,0),off,size.y,g2,th));
      vec2 m=(a+d)*.5,w=P-m; float cr=s.res.y*.03*smoothstep(.5,.6,p.x),cross1=min(abs(w.x)+step(cr*1.6,abs(w.y))*99.,abs(w.y)+step(cr*1.6,abs(w.x))*99.); mark=max(mark,.7*smoothstep(th,th*.3,min(cross1,abs(length(w)-cr)))*step(1.,cr));
      v+=vec3(.75,.95,1.)*mark*1.6;
      float wet=exp(-pow((p.x-when-.035)/.02,2.)); v+=vec3(.25,.6,1.)*wet*.8; c=mix(c,v,k);
    }`,
  },
  {
    id: 'hologram', family: 'signal', label: 'Hologram', hint: 'Subject becomes a projection', prompt: 'the subject turns into a flickering blue hologram projected from the floor, scan lines and displaced slices, glowing edges, a cone of light rising from below',
    normals: true,
    displace: /* glsl */ `void fx(inout vec3 w, Vertex v, vec4 p){
      if(v.layer<.5||v.subject<.05||p.x<.08)return; float f=floor(p.z*11.),b=floor(w.y*17.+f*.37),h=h21(vec2(b,f)),burst=step(.72,h11(f*1.3+p.w))+exp(-pow((p.x-.2)/.07,2.))*1.5;
      w.x+=smoothstep(.1,.7,v.subject)*p.y*smoothstep(.08,.16,p.x)*(step(.7,h)*(h21(vec2(b,f+9.))-.5)*.075*burst+.0016*sin(w.y*160.+p.z*26.));
    }`,
    surface: /* glsl */ `void fx(inout Surface s, vec4 p){
      float y0=placeAt(uBox.xw,1.).y,y1=placeAt(uBox.xy,1.).y,hgt=max(y1-y0,.05),v=(s.world.y-y0)/hgt,rise=mix(-.15,1.2,smoothstep(.06,.36,p.x)),on=smoothstep(.0,-.03,v-rise),f=floor(p.z*24.),live=smoothstep(.05,.22,p.x);
      float flick=.9+.1*sin(p.z*57.)-.38*step(.91,h11(f*1.7+p.w)),env=live*mix(.45,1.,p.y);
      if(s.layer<.5||s.subject<.5){
        vec3 b=vec3(placeAt(vec2((uBox.x+uBox.z)*.5,uBox.w),1.)),d=s.world-b; float hd=length(d.xz),base=exp(-abs(d.y)*9.),lamp=.05/(dot(d,d)+.035);
        float rings=(exp(-pow((hd-.085)/.005,2.))+.6*exp(-pow((hd-.125-.02*sin(p.z*1.4))/.003,2.)))*base*smoothstep(.3,.8,s.normal.y);
        vec3 c=s.color*mix(1.,.11,env)+s.color*vec3(.12,.6,1.1)*lamp*env*flick*1.1; c+=vec3(.1,.6,1.)*rings*env*3.*flick; s.color=mix(c,s.color,s.layer>.5?smoothstep(.05,.5,s.subject):0.); if(s.layer<.5||s.subject<.05)return;
      }
      if(on<=0.)return; vec3 V=normalize(uEye-s.world); float fr=pow(1.-max(dot(s.normal,V),0.),3.4),l=luma(compress(s.color)),px=fwidth(s.world.y);
      float sc=mix(1.,.68+.32*sin(s.world.y*1050.+p.z*9.),smoothstep(.0055,.0022,px)),sc2=.8+.2*sin(s.world.y*95.-p.z*5.),band=exp(-pow((fract(v*.5-p.z*.21)-.5)*16.,2.));
      vec2 k=vec2(.004,0.)*(1.+3.*step(.72,h11(floor(p.z*11.)*1.3+p.w))); float lr=luma(texture(uFront,s.uv+k).rgb),lb=luma(texture(uFront,s.uv-k).rgb),ed=clamp(abs(lr-lb)*3.,0.,1.),mean=luma(textureLod(uFront,mix(s.uv,(uBox.xy+uBox.zw)*.5,.5),7.5).rgb),near=luma(textureLod(uFront,s.uv,4.5).rgb); l=min(.3*pow(s.luma/(mean+.04),2.4)*clamp(1.+3.*(s.luma-near)/(near+.05),.15,2.6),1.3); lb=min(.3*pow(lb/(mean+.04),2.),1.2);
      vec3 back=expand(toLinear(texture(uBack,padded(s.uv)).rgb))*mix(1.,.11,env),holo=vec3(.05,.42,1.)*(.05+.9*lb*lb)+vec3(.1,.8,1.)*(.9*l*l+.3*l)+vec3(.35,.95,1.)*(fr*1.1+ed*.5);
      holo*=sc*sc2*flick; holo+=vec3(.3,.9,1.)*band*(.25+l)*.8; holo*=1.+.25*(h21(floor(s.uv*900.)+f)-.5);
      float m=on*smoothstep(.03,.4,s.subject); s.color=mix(s.color,back*.55+holo*mix(1.,1.3,p.y),m); s.emit+=vec3(.5,.95,1.)*exp(-pow((v-rise)*38.,2.))*4.*step(rise,1.15)*s.subject;
    }`,
    screen: /* glsl */ `void fx(inout vec3 c, Screen s, vec4 p){
      vec3 b=placeAt(vec2((uBox.x+uBox.z)*.5,uBox.w),1.); float h=placeAt(uBox.xy,1.).y-b.y,hw=(uBox.z-uBox.x)*uRelief.z,t=(b.z-uEye.z)/min(s.ray.z,-1e-3),k=smoothstep(.05,.25,p.x); if(t<=0.||k<=0.)return;
      vec3 q=uEye+s.ray*t; float v=(q.y-b.y)/h; if(v<-.02||v>1.5)return; float wide=mix(.045,hw*1.12,pow(clamp(v,0.,1.5),.8)),u=(q.x-b.x)/wide; if(abs(u)>1.15)return;
      float beam=vnoise(vec2(u*7.+3.,p.z*.9))*.6+vnoise(vec2(u*23.,p.z*1.7+5.))*.55,side=smoothstep(1.1,.8,abs(u))*(.55+.9*smoothstep(.5,1.,abs(u))),dust=.6+.8*vnoise(vec3(q.xy*26.-vec2(0.,p.z*.5),p.z*.4)),fall=(.055/(v+.06)+.16)*smoothstep(1.5,.7,v)*smoothstep(-.02,.02,v);
      float front=mix(.5,1.,smoothstep(.5,0.,s.subject))*smoothstep(-.25,.02,1./s.iz-1.),f=floor(p.z*24.),flick=.9+.1*sin(p.z*57.)-.3*step(.91,h11(f*1.7+p.w));
      c+=vec3(.08,.48,1.)*beam*side*dust*fall*front*flick*k*mix(.5,1.25,p.y)*2.2;
    }`,
  },
  {
    id: 'scan', family: 'signal', label: 'Depth scan', hint: 'A laser sheet maps the scene', prompt: 'a red laser sheet sweeps through the scene from front to back, mapping the geometry and leaving a fading contour grid on every surface',
    screen: /* glsl */ `void fx(inout vec3 c, Screen s, vec4 p){
      float live=smoothstep(.04,.14,p.x)*(1.-smoothstep(.86,1.,p.x)); if(live<=0.)return; float z=max(-s.world.z,.05),lo=izOf(0.),hi=clamp(izOf(.92),1.3,1.9),iz=1./z,F=(p.x-.1)/.7,at=clamp((hi-iz)/(hi-lo*1.15),-.2,1.2),age=F-at;
      vec2 e=1./s.res; vec3 W=s.world; vec3 a=worldAt(s.uv+vec2(e.x,0),max(dataAt(s.uv+vec2(e.x,0)).r,.012))-W,b=W-worldAt(s.uv-vec2(e.x,0),max(dataAt(s.uv-vec2(e.x,0)).r,.012)),u=worldAt(s.uv+vec2(0,e.y),max(dataAt(s.uv+vec2(0,e.y)).r,.012))-W,d=W-worldAt(s.uv-vec2(0,e.y),max(dataAt(s.uv-vec2(0,e.y)).r,.012));
      vec3 X=dot(a,a)<dot(b,b)?a:b,Y=dot(u,u)<dot(d,d)?u:d,n=normalize(cross(X,Y)),D=abs(X)+abs(Y)+1e-6; float px=(uEdges.y-uEdges.x)/s.res.x*z,sky=smoothstep(1.02,1.2,iz/lo);
      float lod=exp2(floor(log2(z)+.5)),th=max(1.,s.res.y/700.); vec3 sp=vec3(.055,.055,.055)*lod,g=(.5-abs(fract(W/sp)-.5))*sp/D,g2=(.5-abs(fract(W/sp/4.)-.5))*sp*4./D,ok=smoothstep(.12*px,.35*px,D);
      vec3 ln=smoothstep(th*1.25,th*.35,g)*ok,ln2=smoothstep(th*1.7,th*.6,g2)*ok; float grid=max(max(ln.x,ln.y),ln.z)*.5+max(max(ln2.x,ln2.y),ln2.z);
      float past=step(0.,age),fade=past*(exp(-age*7.)+.22*exp(-age*1.6)),l=luma(c),face=.35+.65*max(dot(n,normalize(uEye-W)),0.);
      float core=exp(-abs(age)*230.)*2.2+exp(-abs(age)*46.)*.55,stripe=smoothstep(.55,1.,cos(age*520.))*smoothstep(-.1,-.01,age)*(1.-past); float spark=.55+.9*h21(floor(s.uv*s.res*.5)+floor(p.z*24.));
      vec3 red=vec3(1.,.09,.035); c*=mix(1.,.2,live*p.y); float gain=live*mix(.35,1.,p.y)*sky;
      c+=red*(.1+l*.5)*exp(-abs(age)*13.)*face*1.7*gain;
      c+=(red*core*5.+vec3(1.,.55,.35)*exp(-abs(age)*420.)*7.)*spark*(.35+min(l,1.5))*face*gain+red*stripe*1.3*(.3+l)*face*gain;
      c+=mix(red,vec3(1.,.5,.3),exp(-max(age,0.)*16.))*grid*fade*2.5*gain;
      /* the scan is complete: everything it found about the subject answers once */
      float done=exp(-pow((p.x-.83)/.035,2.)); c+=vec3(1.,.3,.16)*done*s.subject*(grid*2.2+pow(1.-max(dot(n,normalize(uEye-W)),0.),2.)*1.1)*p.y;
    }`,
  },
  {
    id: 'glitch', family: 'signal', lens: true, label: 'Glitch', hint: 'The stream breaks, then recovers', prompt: 'datamosh glitch in short bursts, macroblocks dragging and smearing along the motion, colour channels splitting, the image freezing and snapping back',
    screen: /* glsl */ `
    float glitch_hit(float x,float a,float b){return step(a,x)*step(x,b)*remap(x,a,b);}
    void fx(inout vec3 c, Screen s, vec4 p){
      /* ramps that grow through a burst and reset at the next key frame */
      float x=p.x,b1=glitch_hit(x,.1,.145),b2=glitch_hit(x,.27,.39),b3=glitch_hit(x,.52,.57),b4=glitch_hit(x,.66,.79),b5=glitch_hit(x,.89,1.),g=(b1*.5+b2*.85+b3*.6+b4+b5*1.15)*p.y,any=step(1e-4,g); if(any<.5&&x<.1)return;
      float key=b1>0.?1.:b2>0.?2.:b3>0.?3.:b4>0.?4.:5.,f=floor(p.z*24.),hold=floor(p.z*(8.+5.*h11(key)))+key*17.; vec2 grid=vec2(s.aspect,1.)*18.;
      vec2 B=floor(s.uv*grid),B2=floor(s.uv*grid*4.); float big=step(.5,h21(floor(B*.5)+key*3.)); vec2 cell=big>.5?floor(B*.5)*2.+1.:B+.5,mid=cell/grid; vec2 dm=dataAt(mid); vec4 r=h14(dot(cell,vec2(1.,57.))+key*131.),r2=h14(dot(B2,vec2(1.,113.))+hold*7.);
      /* near blocks carry more motion than far ones, as they would in a real stream */
      float near=clamp(dm.x,.12,1.8),hitb=step(1.-g*(.35+.5*near*.6+.25*dm.y),r.x); vec2 flow=vec2(vnoise(mid*3.+key*9.)-.5,vnoise(mid*3.+key*9.+40.)-.5)*2.+vec2(.5*sign(r.w-.5),-.12); vec2 mv=flow*near*g*.16;
      vec2 uv=s.uv; float smear=hitb*any;
      if(smear>.5){uv-=mv*(.45+.55*r.y); vec2 k=uv-s.uv; uv=mix(uv,(floor(uv*grid*4.)+.5)/grid/4.,step(.6,r2.x)*.9); uv-=mv*(vnoise(vec2(dot(s.uv,vec2(-mv.y,mv.x))/max(length(mv),.001)*26.,key*7.))-.35)*.9;}
      float row=floor(s.uv.y*(14.+30.*h11(hold))),tear=step(1.-.3*g,h21(vec2(row,hold)))*(h21(vec2(row,hold+3.))-.5)*.16*g; uv.x+=tear;
      float split=any*(.0025+.016*g*step(.35,h11(hold+1.)))*(1.+near*.5)*p.y+.0009*p.y; vec2 o=vec2(split,split*.15*(h11(hold)-.5));
      vec3 v=vec3(tap(uv+o).r,tap(uv).g,tap(uv-o).b);
      if(smear>.5){ /* old chroma under new detail */
        vec3 old=tap((floor(uv*grid*2.)+.5)/grid/2.); float a=luma(v),b=luma(c),soft=luma(tap(s.uv+vec2(.006,.004)))*.5+luma(tap(s.uv-vec2(.006,.004)))*.5; v=mix(v,old*(a+.05)/(luma(old)+.05),.55+.4*r.z); v*=1.+clamp((b-soft)/(soft+.1),-.6,1.4)*.8*g; if(h21(floor(B2*vec2(.25,1.))+hold)>.985)v=vec3(v.g,v.b,v.r)*1.3; }
      float dead=step(1.-.018*g,r2.y)*any; v=mix(v,tap((floor(s.uv*grid)+.5)/grid+vec2(r2.z-.5,0.)*.2),dead);
      float line=step(.985,h21(vec2(floor(s.uv.y*s.res.y/2.),f)))*g; v*=1.+line*1.2; c=mix(c,v,max(any,.999*step(.1,x)));
    }`,
  },
  {
    id: 'pixelsort', family: 'signal', lens: true, label: 'Pixel sort', hint: 'Bright columns melt and run down', prompt: 'pixel sorting effect, vertical columns of pixels melt downwards from the brightest areas in long clean streaks, the nearest objects dissolving first',
    screen: /* glsl */ `void fx(inout vec3 c, Screen s, vec4 p){
      if(p.x<.05)return; float cols=s.res.x/max(1.,floor(s.res.y/250.)),col=floor(s.uv.x*cols),x=(col+.5)/cols; float w=vnoise(vec2(col*.045,p.w))*.55+vnoise(vec2(col*.21,p.w+7.))*.3+h11(col+3.)*.25;
      float t=remap(p.x,.05,.95),len=(.02+.62*t*t*(3.-2.*t))*(.25+1.1*w)*mix(.3,1.,p.y); if(len<.004)return;
      float stp=len/15.,y0=(floor(s.uv.y/stp)+h11(col*1.7+1.))*stp; vec3 best=c; float score=-1.,here=s.iz;
      for(int i=0;i<16;i++){
        float y=y0+float(i)*stp; if(y<s.uv.y||y>.999)continue; vec2 q=vec2(x,y); vec2 d=dataAt(q); vec3 v=tap(q); float l=luma(compress(v)),run=(y-s.uv.y)/len;
        /* light pixels run furthest; a streak may cover what is behind it but never what is in front */
        float start=smoothstep(.0,.3,t*1.5-.45*(1.-clamp(d.x*.8,0.,1.))),reach=(.12+1.05*smoothstep(.15,.85,l)+.45*d.y)*start; if(run>reach||d.x<here*.93-.01)continue;
        float k=l*(1.-.55*run/max(reach,.01))+.3*d.y*(.3+h21(vec2(col,floor(y/stp+.5)))); if(k>score){score=k;best=v*mix(1.08,.72,run/max(reach,.01));}
      }
      float base=luma(compress(c)); if(score<0.||score<base*(mix(1.15,.55,t)-.6*t*s.subject))return; c=mix(c,best,smoothstep(.05,.12,p.x));
    }`,
  },
];

/** Effects that take the subject apart, and effects that look at the scene through a machine. */
export const DIGITAL: Effect[] = [...BREAK, ...SIGNAL];
