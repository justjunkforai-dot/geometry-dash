/** GLSL shared by every pass. */
export const COMMON = /* glsl */ `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
#define PI 3.14159265
#define TAU 6.2831853
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
vec4 h14(float p){vec4 q=fract(vec4(p)*vec4(.1031,.1030,.0973,.1099));q+=dot(q,q.wzxy+33.33);return fract((q.xxyz+q.yzzw)*q.zywx);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float vnoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
const mat2 ROT=mat2(.8,.6,-.6,.8);
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vnoise(p);p=ROT*p*2.03+17.1;a*=.5;}return s;}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vnoise(p);p=p*2.03+vec3(17.1,9.2,3.7);p.xy=ROT*p.xy;a*=.5;}return s;}
float ridged(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*(1.-abs(vnoise(p)*2.-1.));p=p*2.1+7.3;a*=.5;}return s;}
/* distance to nearest cell point, distance to cell border, cell id */
vec3 voronoi(vec2 x){vec2 n=floor(x),f=fract(x),mg=vec2(0),mr=vec2(0);float md=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(i,j),r=g+h22(n+g)-f;float d=dot(r,r);if(d<md){md=d;mr=r;mg=g;}}
  float d1=md;md=8.;for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){vec2 g=mg+vec2(i,j),r=g+h22(n+g)-f;if(dot(mr-r,mr-r)>1e-5)md=min(md,dot(.5*(mr+r),normalize(r-mr)));}
  return vec3(sqrt(d1),md,h21(n+mg));}
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 toLinear(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 toSrgb(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
/* The photo's highlights are opened up so blur and glow behave like light; the finish pass closes them again exactly. */
vec3 expand(vec3 c){return c/(1.-.78*min(luma(c),1.));}
vec3 compress(vec3 c){return c/(1.+.78*max(luma(c),0.));}
/* colour of a glowing body, 0 dark red .. 1 white hot */
vec3 heat(float t){t=clamp(t,0.,1.3);return vec3(smoothstep(0.,.45,t)*1.25,pow(smoothstep(.15,.95,t),1.5),pow(smoothstep(.5,1.25,t),2.2))*(.15+4.5*t*t);}
float remap(float v,float a,float b){return clamp((v-a)/(b-a),0.,1.);}
`;

export const SCENE_UNIFORMS = /* glsl */ `
uniform sampler2D uMaps; /* front disparity, back disparity, front opacity, subject */
uniform sampler2D uMid;  /* middle disparity, where it is drawn */
uniform vec2 uInner;  /* photo size as a fraction of the padded canvas */
uniform vec4 uRelief; /* k, disparity at the subject, tanX, tanY */
uniform mat4 uView,uProj;
uniform vec3 uEye;
uniform vec3 uSubject; /* world position the camera looks at */
uniform vec4 uBox;     /* subject bounds in the photo: x0,y0,x1,y1 */
float izOf(float d){return max(.06,1.+uRelief.x*(d-uRelief.y));}
vec2 padded(vec2 uv){return (uv-.5)*uInner+.5;}
vec3 placeAt(vec2 uv,float iz){return vec3((uv.x-.5)*2.*uRelief.z,-(uv.y-.5)*2.*uRelief.w,-1.)/iz;}
`;

export const MESH_VERT = /* glsl */ `
${SCENE_UNIFORMS}
layout(location=0) in vec2 aUv;
uniform float uLayer;
out vec2 vUv; out vec3 vWorld; out float vDisp;
struct Vertex{vec2 uv;float disp;float subject;float layer;};
//DISPLACE_FUNCS
void main(){
  vec4 m=textureLod(uMaps,aUv,0.);
  float d=uLayer>.75?m.r:m.g;
  if(uLayer>.25&&uLayer<.75)d=textureLod(uMid,aUv,0.).r;
  vUv=(aUv-.5)/uInner+.5; vDisp=d;
  vec3 w=placeAt(vUv,izOf(d));
  Vertex v=Vertex(vUv,d,m.a,step(.25,uLayer));
//DISPLACE_CALLS
  vWorld=w;
  gl_Position=uProj*uView*vec4(w,1);
}`;

export const MESH_FRAG = /* glsl */ `
${SCENE_UNIFORMS}
uniform sampler2D uFront,uBack; uniform float uLayer; uniform vec2 uTexel; /* one map texel */ uniform float uClipY;
in vec2 vUv; in vec3 vWorld; in float vDisp;
layout(location=0) out vec4 oColor; layout(location=1) out vec4 oData;
struct Surface{vec3 color;float alpha;vec3 world;vec3 normal;vec2 uv;float disp;float iz;float subject;float layer;vec3 emit;float luma;};
vec3 normalAt(vec2 puv,float d){
  vec2 e=uTexel*2.;
  #define D(o) (uLayer>.75?textureLod(uMaps,puv+o,0.).r:uLayer>.25?textureLod(uMid,puv+o,0.).r:textureLod(uMaps,puv+o,0.).g)
  float l=D(vec2(-e.x,0)),r=D(vec2(e.x,0)),t=D(vec2(0,-e.y)),b=D(vec2(0,e.y));
  /* across a tear, trust the smoother side */
  float dx=abs(l-d)<abs(r-d)?d-l:r-d, dy=abs(t-d)<abs(b-d)?d-t:b-d;
  if(abs(l-d)<.03&&abs(r-d)<.03)dx=(r-l)*.5; if(abs(t-d)<.03&&abs(b-d)<.03)dy=(b-t)*.5;
  vec2 st=e/uInner; vec3 P=placeAt(vUv,izOf(d));
  vec3 n=cross(placeAt(vUv+vec2(0,st.y),izOf(d+dy))-P,placeAt(vUv+vec2(st.x,0),izOf(d+dx))-P);
  return normalize(dot(n,P)>0.?-n:n);
}
//SURFACE_FUNCS
void main(){
  if(vWorld.y<uClipY)discard;
  vec2 puv=padded(vUv); vec4 m=texture(uMaps,puv);
  float a=1.; vec3 c;
  if(uLayer>.25&&uLayer<.75){
    /* under a nearer surface this sheet was never photographed: blue and alpha say where to borrow from */
    vec4 k=texture(uMid,puv); a=clamp((k.g-.5)*2.06,0.,1.); if(a<.04||abs(vDisp-k.r)>.035)discard;
    
    /* offsets are whole pixels; blending two of them would land inside the near surface */
    ivec2 size=textureSize(uMid,0); c=texture(uFront,vUv+texelFetch(uMid,clamp(ivec2(puv*vec2(size)),ivec2(0),size-1),0).ba).rgb;
    /* what lies tucked behind the subject is not the subject */
    m.a*=smoothstep(.06,.03,m.r-vDisp); m.r=vDisp;
  }else if(uLayer>.5){
    /* a triangle stretched between near and far belongs to neither; the layer behind has the same picture */
    /* only where depth really breaks: a steep slope is still one surface */
    if(abs(vDisp-m.r)>.035&&(m.b<.97||abs(vDisp-m.r)>.06))discard;
    a=min(1.,m.b*1.0625); if(a<.04)discard;
    c=texture(uFront,vUv).rgb;
  }else{
    if(abs(vDisp-m.g)>.05)discard;
    vec4 b=texture(uBack,puv); c=mix(texture(uFront,vUv).rgb,b.rgb,smoothstep(.05,.6,b.a));
  }
  Surface s;
  s.color=expand(toLinear(c)); s.luma=luma(c); s.alpha=a; s.world=vWorld; s.uv=vUv; s.disp=vDisp; s.iz=izOf(vDisp);
  s.subject=m.a; s.layer=step(.25,uLayer); s.emit=vec3(0); s.normal=vec3(0,0,1);
#ifdef NORMALS
  s.normal=normalAt(puv,uLayer>.25?m.r:m.g);
#endif
//SURFACE_CALLS
  if(s.alpha<.04)discard;
  float z=-(uView*vec4(s.world,1)).z;
  oColor=vec4(s.color+s.emit,s.alpha);
  oData=vec4(1./max(z,.02),s.subject*s.layer,0,1);
}`;

/** Behind everything: the painted background, mirrored and soft, for the rare frame that looks past the margin. */
export const SKIRT_FRAG = /* glsl */ `
${SCENE_UNIFORMS}
uniform sampler2D uBack; uniform mat4 uInvView; uniform vec4 uEdges; in vec2 vQ;
layout(location=0) out vec4 oColor; layout(location=1) out vec4 oData;
void main(){
  vec3 d=mat3(uInvView)*vec3(mix(uEdges.x,uEdges.y,vQ.x),mix(uEdges.z,uEdges.w,vQ.y),-1.);
  vec2 uv=padded(vec2(.5+d.x/max(-d.z,.1)/uRelief.z*.5,.5-d.y/max(-d.z,.1)/uRelief.w*.5));
  uv=1.-abs(mod(uv,2.)-1.);
  oColor=vec4(expand(toLinear(textureLod(uBack,uv,3.).rgb)),1); oData=vec4(.06,0,0,1);
}`;

export const QUAD_VERT = /* glsl */ `
layout(location=0) in vec2 aUv; out vec2 vQ;
void main(){vQ=aUv;gl_Position=vec4(aUv*2.-1.,0,1);}`;

export const WATER_VERT = /* glsl */ `
${SCENE_UNIFORMS}
layout(location=0) in vec2 aUv; uniform float uLevel,uTime; out vec3 vWorld;
void main(){ float z=.25+18.*aUv.y*aUv.y*aUv.y; vec3 w=vec3((aUv.x-.5)*(z*2.4+1.),uLevel,-z); vWorld=w; gl_Position=uProj*uView*vec4(w,1);}`;

export const WATER_FRAG = /* glsl */ `
${SCENE_UNIFORMS}
uniform sampler2D uMirror; uniform float uTime; uniform vec2 uRes; in vec3 vWorld;
layout(location=0) out vec4 oColor; layout(location=1) out vec4 oData;
float wave(vec2 p){return fbm(p*2.2+vec2(uTime*.35,uTime*.2))+.5*vnoise(p*7.-vec2(uTime*.6,-uTime*.45));}
void main(){
  vec2 p=vWorld.xz; float e=.02,w=wave(p); vec2 g=vec2(wave(p+vec2(e,0))-w,wave(p+vec2(0,e))-w)/e;
  float dist=length(vWorld-uEye); vec3 V=normalize(vWorld-uEye),N=normalize(vec3(-g.x*.05,1,-g.y*.05));
  float fres=.04+.96*pow(1.-max(dot(-V,N),0.),4.);
  vec2 q=gl_FragCoord.xy/uRes+N.xz*vec2(.35,.7)/(.6+dist*.6);
  vec3 refl=texture(uMirror,clamp(q,.002,.998)).rgb;
  float glint=pow(max(0.,N.x*.6+N.z*.5+.2),18.)*2.;
  oColor=vec4(mix(vec3(.006,.022,.03),refl*.92,clamp(fres+.28,0.,1.))+glint*refl,mix(.72,.97,fres));
  oData=vec4(1./max(-(uView*vec4(vWorld,1)).z,.02),0,0,1);
}`;

export const SCREEN_FRAG = /* glsl */ `
${SCENE_UNIFORMS}
uniform sampler2D uColor,uData,uTitle,uFront,uBack; uniform mat4 uInvView; uniform vec4 uEdges; uniform vec2 uRes; uniform float uHasTitle; in vec2 vQ; out vec4 oColor;
struct Screen{vec2 uv;vec2 res;float iz;float subject;vec3 world;vec3 ray;float aspect;};
vec3 tap(vec2 uv){return textureLod(uColor,uv,0.).rgb;}
vec2 dataAt(vec2 uv){return textureLod(uData,uv,0.).rg;}
vec3 worldAt(vec2 uv,float iz){return uEye+mat3(uInvView)*(vec3(mix(uEdges.x,uEdges.y,uv.x),mix(uEdges.z,uEdges.w,uv.y),-1.)/iz);}
/* world point to screen uv; z is its inverse distance */
vec3 screenOf(vec3 w){vec4 c=uProj*uView*vec4(w,1);return vec3(c.xy/c.w*.5+.5,1./max(c.w,.001));}
//SCREEN_FUNCS
void main(){
  Screen s; s.uv=vQ; s.res=uRes; vec2 d=dataAt(vQ); s.iz=max(d.r,.012); s.subject=d.g; s.aspect=uRes.x/uRes.y;
  s.ray=normalize(mat3(uInvView)*vec3(mix(uEdges.x,uEdges.y,vQ.x),mix(uEdges.z,uEdges.w,vQ.y),-1.)); s.world=worldAt(vQ,s.iz);
  vec3 c=tap(vQ);
  if(uHasTitle>.5){vec4 t=texture(uTitle,vec2(vQ.x,1.-vQ.y));/* The word has its own place in the room, just behind the subject, wherever the camera goes. */ float hide=max(smoothstep(.25,.75,s.subject),smoothstep(1.02,1.1,1./max(.02,-s.world.z)));c=mix(c,expand(toLinear(t.rgb/max(t.a,.001))),t.a*(1.-hide));}
//SCREEN_CALLS
  oColor=vec4(c,1);
}`;

export const DOF_FRAG = /* glsl */ `
uniform sampler2D uColor,uData; uniform vec2 uRes; uniform vec4 uDof; /* focus, strength in px, max px, squeeze */ uniform float uTurn; uniform int uTaps; in vec2 vQ; out vec4 oColor;
float coc(float iz){return min(abs(iz-uDof.x)*uDof.y,uDof.z);}
void main(){
  float iz0=textureLod(uData,vQ,0.).r,c0=coc(iz0); vec3 base=textureLod(uColor,vQ,0.).rgb;
  /* how far could a blurry neighbour in front of us reach? */
  float reach=c0; for(int i=0;i<8;i++){float a=float(i)*PI*.25;vec2 o=vec2(cos(a),sin(a))*uDof.z*.55/uRes;float z=textureLod(uData,vQ+o,0.).r;if(z>iz0)reach=max(reach,coc(z));}
  if(reach<.6){oColor=vec4(base,1);return;}
  float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uTurn)*TAU;
  vec3 sum=base; float w=1.;
  for(int i=0;i<uTaps;i++){
    float k=sqrt((float(i)+.5)/float(uTaps)),r=k*reach,a=float(i)*2.39996323+n; vec2 o=vec2(cos(a)*uDof.w,sin(a)/uDof.w)*r;
    vec2 q=vQ+o/uRes; float z=textureLod(uData,q,0.).r,c=coc(z); vec3 v=textureLod(uColor,q,0.).rgb;
    /* things behind may only blur by as much as we do; things in front spill over us */
    if(z<iz0-.01)c=min(c,c0);
    float t=smoothstep(r-1.,r+1.,c)*(1.+.25*smoothstep(.75,1.,k));
    sum+=v*t; w+=t;
  }
  oColor=vec4(sum/w,1);
}`;

export const PARTICLE_VERT = /* glsl */ `
${SCENE_UNIFORMS}
layout(location=0) in vec2 aUv; uniform vec4 uP; uniform vec2 uRes; uniform vec4 uDof; uniform sampler2D uFront; uniform float uCount;
out vec2 vC; flat out vec4 vTint; flat out vec4 vData; flat out float vIz; flat out float vSoft;
struct Particle{vec3 pos;vec2 size;vec3 dir;float spin;vec4 tint;vec4 data;};
//VERTEX_FUNC
void main(){
  Particle q; q.pos=vec3(0); q.size=vec2(.01); q.dir=vec3(0); q.spin=0.; q.tint=vec4(1); q.data=vec4(0);
  vec4 h=h14(float(gl_InstanceID)*1.37+uP.w*17.+3.1);
  fx(q,h,uP);
  vec3 v=(uView*vec4(q.pos,1)).xyz; vC=aUv*2.-1.; vTint=q.tint; vData=q.data; vIz=1./max(-v.z,.02);
  if(v.z>-.06||q.tint.a<=.001||q.size.x<=0.){gl_Position=vec4(2,2,2,1);return;}
  /* out-of-focus particles swell into discs and thin out */
  float px=q.size.x*vIz*uProj[1][1]*uRes.y*.5, c=min(abs(vIz-uDof.x)*uDof.y,uDof.z*1.6), minPx=.7;
  float grow=max(1.,(px+c)/max(px,1e-4)); vSoft=clamp(c/(px+c+.001)*1.3,0.,1.);
  float lift=max(1.,minPx/max(px,1e-4)); grow=max(grow,lift);
  vTint.a*=1./mix(1.,grow*grow,.82);
  vec2 k=vC*(q.size+q.size.x*(grow-1.));
  if(dot(q.dir,q.dir)>0.){vec3 d=(mat3(uView)*q.dir);vec2 a=normalize(d.xy+1e-5);k=a*k.y+vec2(-a.y,a.x)*k.x;}
  else{float cs=cos(q.spin),sn=sin(q.spin);k=mat2(cs,sn,-sn,cs)*k;}
  gl_Position=uProj*vec4(v+vec3(k,0),1);
}`;

export const PARTICLE_FRAG = /* glsl */ `
uniform vec4 uP; uniform sampler2D uData; uniform float uDepthSoft; in vec2 vC; flat in vec4 vTint; flat in vec4 vData; flat in float vIz; flat in float vSoft; out vec4 oColor;
//FRAGMENT_FUNC
void main(){
  float iz=texelFetch(uData,ivec2(gl_FragCoord.xy),0).r, seen=smoothstep(-uDepthSoft,uDepthSoft*.5,vIz-iz);
  if(seen<=0.)discard;
  vec4 c=fx(vC,vTint,vData,uP);
  float r=length(vC); vec4 disc=vec4(vTint.rgb,1)*vTint.a*smoothstep(1.,.86,r)*(.8+.35*smoothstep(.5,.9,r));
  oColor=mix(c,disc,smoothstep(.45,.95,vSoft))*seen;
}`;

export const ACCUM_FRAG = /* glsl */ `
uniform sampler2D uColor; uniform float uWeight; in vec2 vQ; out vec4 oColor; void main(){oColor=vec4(texture(uColor,vQ).rgb*uWeight,uWeight);}`;

export const DOWN_FRAG = /* glsl */ `
uniform sampler2D uColor; uniform vec2 uStep; uniform float uFirst; in vec2 vQ; out vec4 oColor;
vec3 t(vec2 o){vec3 c=texture(uColor,vQ+o*uStep).rgb;if(uFirst>.5){float l=luma(c);c*=smoothstep(.55,1.9,l)/(1.+l*.12);}return min(c,vec3(24));}
void main(){vec3 c=t(vec2(0))*.25;c+=(t(vec2(1,1))+t(vec2(-1,1))+t(vec2(1,-1))+t(vec2(-1,-1)))*.125;c+=(t(vec2(2,0))+t(vec2(-2,0))+t(vec2(0,2))+t(vec2(0,-2)))*.0625;oColor=vec4(c,1);}`;
export const UP_FRAG = /* glsl */ `
uniform sampler2D uColor; uniform vec2 uStep; uniform float uWeight; in vec2 vQ; out vec4 oColor;
void main(){vec3 c=texture(uColor,vQ).rgb*.25;for(int y=-1;y<=1;y+=2)for(int x=-1;x<=1;x+=2)c+=texture(uColor,vQ+vec2(x,y)*uStep).rgb*.125;c+=(texture(uColor,vQ+vec2(uStep.x,0)).rgb+texture(uColor,vQ-vec2(uStep.x,0)).rgb+texture(uColor,vQ+vec2(0,uStep.y)).rgb+texture(uColor,vQ-vec2(0,uStep.y)).rgb)*.0625;oColor=vec4(c*uWeight,1);}`;

export const FINISH_FRAG = /* glsl */ `
uniform sampler2D uColor,uBloom; uniform vec2 uRes; uniform float uSeed,uHasBloom;
uniform float uExposure,uContrast,uSaturation,uGrain,uVignette,uGlow,uHalation,uFringe,uFade,uBars,uTape,uStreak,uMono;
uniform vec3 uBalance,uLift,uGamma,uGain,uShadowTint,uLightTint,uCrossR,uCrossG,uCrossB;
in vec2 vQ; out vec4 oColor;
float gauss(vec2 p){return (h21(p)+h21(p+17.3)+h21(p+41.7)+h21(p+73.1))*.5-1.;}
void main(){
  vec2 uv=vQ,c=uv-.5; float aspect=uRes.x/uRes.y,r2=dot(c*vec2(min(aspect,1.6),1.),c*vec2(min(aspect,1.6),1.));
  if(uTape>0.){float line=floor(uv.y*240.);uv.x+=uTape*((h11(line+floor(uSeed))-.5)*.0016+.006*smoothstep(.965,1.,1.-uv.y)*sin(uv.y*900.+uSeed));}
  vec3 col; float f=uFringe*.006*(r2*2.2+.04);
  if(f>1e-5||uTape>0.){vec2 o=c*f,k=vec2(uTape*.0024,0);col=vec3(texture(uColor,uv+o+k).r,texture(uColor,uv).g,texture(uColor,uv-o-k).b);}else col=texture(uColor,uv).rgb;
  if(uHasBloom>.5){
    vec3 b=texture(uBloom,uv).rgb; col+=b*uGlow*.55+b*vec3(1.,.24,.05)*uHalation*.6;
    if(uStreak>0.){vec3 s=vec3(0);for(int i=-10;i<=10;i++){float k=float(i)/10.;s+=textureLod(uBloom,uv+vec2(k*.32,0),0.).rgb*exp(-k*k*5.);}col+=s/21.*vec3(.25,.55,1.6)*uStreak;}
  }
  col*=uExposure*uBalance;
  col=compress(col);
  col=vec3(dot(col,uCrossR),dot(col,uCrossG),dot(col,uCrossB));
  vec3 g=toSrgb(col);
  g=max(vec3(0),g*uGain+uLift*(1.-g)); g=pow(g,uGamma);
  g=clamp(g,0.,1.); g=mix(1.-.54*pow((1.-g)/.54,vec3(uContrast)),.46*pow(g/.46,vec3(uContrast)),step(g,vec3(.46)));
  float l=luma(g);
  g+=uShadowTint*(1.-smoothstep(0.,.55,l))+uLightTint*smoothstep(.4,1.,l);
  l=luma(g); g=mix(vec3(l),g,uSaturation); g=mix(g,vec3(l),uMono);
  g=mix(g,vec3(.075)+g*.9,uFade);
  g*=1.-uVignette*smoothstep(.1,.72,r2)*.9;
  if(uTape>0.){g*=1.-.07*uTape*(.5+.5*sin(uv.y*uRes.y*PI*.66));}
  if(uGrain>0.){vec2 p=gl_FragCoord.xy*(1080./max(uRes.y,540.))*.72;float n=gauss(floor(p)+uSeed*3.1)*.62+gauss(floor(p*.5)+uSeed*7.7)*.38;float amp=uGrain*.085*(1.-.72*smoothstep(.35,1.,l))*(.45+.55*smoothstep(0.,.16,l));g+=n*amp*(uMono>.5?vec3(1):vec3(1.,.92,1.1));}
  if(uBars>0.){float keep=aspect/uBars;if(keep<1.&&abs(c.y)*2.>keep)g=vec3(0);else if(keep>1.&&abs(c.x)*2.>1./keep)g=vec3(0);}
  /* a little noise hides banding in skies */
  g+=(h21(gl_FragCoord.xy+uSeed)-.5)/255.;
  oColor=vec4(clamp(g,0.,1.),1);
}`;


/** Joins two finished frames. Works on display colours; blends in linear light so dissolves do not dip. */
export const JOIN_FRAG = /* glsl */ `
uniform sampler2D uA,uB,uDepth; uniform float uK,uSeed; uniform int uKind; uniform vec2 uRes; in vec2 vQ; out vec4 oColor;
vec2 fold(vec2 p){return 1.-abs(mod(p,2.)-1.);}
vec3 a(vec2 p){return toLinear(textureLod(uA,fold(p),0.).rgb);} vec3 b(vec2 p){return toLinear(textureLod(uB,fold(p),0.).rgb);}
void main(){
  vec3 c; float k=uK,n=h21(gl_FragCoord.xy+uSeed), asp=uRes.x/uRes.y;
  if(uKind==1)c=mix(a(vQ),b(vQ),smoothstep(0.,1.,k));
  else if(uKind==2){ /* the distance changes first, what is near lets go last */
    float iz=textureLod(uDepth,vQ,0.).r, order=clamp(iz/1.5,0.,1.)*.8+.2*fbm(vQ*vec2(asp,1.)*5.);
    float m=smoothstep(order-.1,order+.02,k*1.25-.08), edge=m*(1.-m)*4.; c=mix(a(vQ),b(vQ),m)*(1.+edge*.5);
  }else if(uKind==3){ /* whip: one long strip flies past */
    float e=k<.5?16.*k*k*k*k*k:1.-16.*pow(1.-k,5.), v=80.*pow(k<.5?k:1.-k,4.)*.055; c=vec3(0);
    for(int i=0;i<24;i++){float x=vQ.x*.999+e+((float(i)+n)/24.-.5)*v; vec2 q=vec2(fract(x),vQ.y); c+=x<1.?a(vec2(x,vQ.y)):b(q);} c/=24.;
  }else if(uKind==4){ /* through: fly into the first frame and out into the second */
    float s=k*k*(3.-2.*k); vec2 d=vQ-.5; vec3 x=vec3(0),y=vec3(0); float za=1./(1.+s*2.6),zb=1./(.55+.45*s),spread=.34*sin(k*PI);
    for(int i=0;i<16;i++){float g=(float(i)+n)/16.;x+=a(.5+d*za*(1.-spread*g));y+=b(.5+d*zb*(1.-spread*g));} c=mix(x,y,smoothstep(.35,.65,k))/16.;
  }else if(uKind==5){float f=pow(sin(k*PI),3.);c=mix(a(vQ),b(vQ),smoothstep(.42,.58,k))*(1.+f*5.)+f*.85;}
  else if(uKind==6){float f=abs(k-.5)*2.;c=(k<.5?a(vQ):b(vQ))*smoothstep(.0,.85,f);}
  else{ /* light leak: a door opens on the film */
    float w=fbm(vec2(vQ.x*1.7*asp-k*2.6,vQ.y*1.3+uSeed)),l=pow(sin(k*PI),1.4)*smoothstep(.28,.85,w+.32*sin(k*PI)+(vQ.x-.5)*(1.-2.*k)*.5);
    c=mix(a(vQ),b(vQ),smoothstep(.3,.7,k+(w-.5)*.35))+l*vec3(2.6,.72,.12)+l*l*vec3(1.2,.9,.55);
  }
  oColor=vec4(toSrgb(min(c,1.)),1);
}`;

/** A video frame, cropped to fill, lifted into the same light space as rendered shots so the same grade applies. */
export const FLAT_FRAG = /* glsl */ `
uniform sampler2D uPicture; uniform vec2 uCover; in vec2 vQ; out vec4 oColor;
void main(){vec2 q=(vQ-.5)*uCover+.5;oColor=vec4(expand(toLinear(texture(uPicture,vec2(q.x,1.-q.y)).rgb)),1);}`;
