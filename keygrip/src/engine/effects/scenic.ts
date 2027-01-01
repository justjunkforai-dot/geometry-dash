import type { Effect } from './types.ts';

/* Shared tools. Each effect gets its own copy under its own name, because several effects can end up in one shader. */

/** Surface normal of the layer being drawn. Reads the depth map wider than one texel, because the depth of far things is coarse. `bump` adds relief from the picture itself. */
const normalOf = (f: string) => /* glsl */ `
float ${f}_mid(vec2 q){vec2 k=textureLod(uMid,q,0.).rg;return k.g>.9?k.r:-9.;}
/* depth of the sheet being drawn; the mesh is coarser than the map, so the map decides */
float ${f}_disp(vec2 q){return uLayer>.75?textureLod(uMaps,q,0.).r:uLayer>.25?${f}_mid(q):textureLod(uMaps,q,0.).g;}
/* Slopes to both sides, each trusted less the bigger the step: no hard choice, so no speckle along edges, and a surface never leans toward what is behind it. */
float ${f}_centre=-1.;
float ${f}_here(Surface s){if(${f}_centre<0.){${f}_centre=${f}_disp(padded(s.uv));if(${f}_centre<0.)${f}_centre=s.disp;}return ${f}_centre;}
vec2 ${f}_slope(float a,float d,float b,float soft){vec2 v=vec2(d-a,b-d),w=exp(-v*v/(soft*soft))*soft/(v*v*300.+soft);return vec2(dot(v,w),w.x+w.y);}
vec2 ${f}_lean(vec2 q,float d,vec2 e,float soft,float even){vec2 h=${f}_slope(${f}_disp(q-vec2(e.x,0)),d,${f}_disp(q+vec2(e.x,0)),soft),v=${f}_slope(${f}_disp(q-vec2(0,e.y)),d,${f}_disp(q+vec2(0,e.y)),soft);return vec2(h.x/(h.y+even),v.x/(v.y+even));}
vec3 ${f}_solid(Surface s){
  vec2 q=padded(s.uv),e=uTexel*mix(5.,3.,clamp(s.iz,0.,1.)),t=(s.uv-.5)*vec2(2,-2)*uRelief.zw; float far=1.-smoothstep(.15,.5,s.iz),d=${f}_here(s);
  vec2 g=mix(${f}_lean(q,d,e,.022,.06),${f}_lean(q,d,e*2.8,.045,.06)/2.8,.7)*vec2(1,-1)/e*uRelief.x*uInner/(2.*uRelief.zw);
  return normalize(normalize(vec3(-g,s.iz-dot(g,t)))+vec3(0,0,far*.5));
}
vec3 ${f}_bump(Surface s,vec3 n,float bump){
  if(uLayer<.25)return n; vec2 o=1.5/vec2(textureSize(uFront,0));
  #define ${f}_L(x,y) luma(textureLod(uFront,s.uv+vec2(x,y)*o,1.).rgb)
  return normalize(n+bump*vec3(${f}_L(-1,0)-${f}_L(1,0),${f}_L(0,1)-${f}_L(0,-1),0));
}
vec3 ${f}_normal(Surface s,float bump){return ${f}_bump(s,${f}_solid(s),bump);}`;
/** Average light of the photo, and the colour it has around one spot. */
const ambient = (f: string) => /* glsl */ `
vec3 ${f}_mean(){return toLinear(textureLod(uFront,vec2(.5),12.).rgb);}
vec3 ${f}_around(vec2 uv,float lod){vec2 o=exp2(lod)*.8/vec2(textureSize(uFront,0));vec3 c=vec3(0);for(int i=0;i<4;i++)c+=textureLod(uFront,uv+o*vec2(i&1,i>>1)-.5*o,lod).rgb;return toLinear(c*.25);}`;
/** Screen-door noise that looks even to the eye, for hiding the steps of a march. Turns with time so motion blur averages it away. */
const grainOf = (f: string) => /* glsl */ `float ${f}_grain(float t){return fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*floor(fract(t*3.7)*61.),vec2(.06711056,.00583715))));}`;
/** How bright the scene is now compared with the photo, so haze goes dark when another effect brings the night. Full-screen pass only; needs ambient. */
const airOf = (f: string) => /* glsl */ `float ${f}_air(){float l=0.;for(int i=0;i<6;i++)l+=luma(compress(tap(vec2(.18+.32*float(i%3),.25+.5*float(i/3)))));return clamp(l/6./(luma(${f}_mean())+1e-3)*1.25,.04,1.);}`;
/** The photo is not among the inputs of the full-screen pass by default. */
const PHOTO = /* glsl */ `
#ifndef SCREEN_PHOTO
#define SCREEN_PHOTO
uniform sampler2D uFront;
#endif
`;

/** The photo's own tonal key: 0 a night shot, 1 a bright day. Dark pictures need less darkening. */
const dayOf = (f: string) => /* glsl */ `float ${f}_day(){return smoothstep(.015,.16,luma(toLinear(textureLod(uFront,vec2(.5),12.).rgb)));}`;
/** Where a world point sits in the photo. */
const photoOf = (f: string) => /* glsl */ `vec2 ${f}_photo(vec3 w){return vec2(.5)+vec2(.5,-.5)*w.xy/max(-w.z,.02)/uRelief.zw;}`;
/** Shadow of everything in the photo along L, found by walking over the depth map. Needs normalOf and photoOf. */
const shadowOf = (f: string, steps = 8) => /* glsl */ `float ${f}_shadow(Surface s,vec3 N,vec3 L,float len,float j){
  vec3 w=placeAt(s.uv,izOf(${f}_here(s)))+N*.006;float o=0.;for(int i=uLayer>.75?0:1;i<${steps};i++){float k=(float(i)+.25+j)/${steps}.;vec3 q=w+L*len*k*k;if(q.z>-.06)break;vec2 u=${f}_photo(q);if(u.x<0.||u.y<0.||u.x>1.||u.y>1.)break;
    vec4 m=textureLod(uMaps,padded(u),0.);float g=izOf(uLayer<.25?m.g:m.r)*-q.z-1.;o=max(o,smoothstep(.045,.13,g)*smoothstep(2.2,1.2,g)*(1.-k*.5));}return 1.-o;}`;
/** Light that catches the silhouette of near things from behind. Needs normalOf. dir points to the light in photo space, y down. */
const rimOf = (f: string, steps = 3) => /* glsl */ `float ${f}_rim(Surface s,vec2 dir,float w){if(uLayer<.25)return 0.;
  float r=0.,d=${f}_here(s);for(int i=1;i<=${steps};i++){float k=float(i)/${steps}.;r+=smoothstep(.04,.16,d-textureLod(uMaps,padded(s.uv+dir*w*k*min(s.iz,1.6)),0.).r)*(1.-.6*k);}return r*${(1.65 / steps).toFixed(2)}*smoothstep(.07,.03,abs(d-textureLod(uMaps,padded(s.uv-dir*w*.5),0.).r));}`;
/** What a wet surface mirrors: walks the reflected ray over the depth map, samples the photo where it lands. Needs photoOf. */
const mirrorOf = (f: string) => /* glsl */ `float ${f}_gap(vec3 q){return izOf(textureLod(uMaps,padded(clamp(${f}_photo(q),0.,1.)),0.).r)*-q.z-1.;}
vec3 ${f}_mirror(vec3 w,vec3 r,float rough){
  float a=0.,b=.05;bool hit=false;for(int i=0;i<8;i++){vec3 q=w+r*b;if(q.z>-.08)break;float g=${f}_gap(q);if(g>.012&&g<.9){hit=true;break;}a=b;b*=2.;}
  if(hit)for(int i=0;i<3;i++){float m=.5*(a+b);if(${f}_gap(w+r*m)>.012)b=m;else a=m;}else b=min(b,-(w.z+.1)/max(r.z,1e-3)*step(0.,r.z)+b*step(r.z,0.));
  vec2 u=clamp(${f}_photo(w+r*b),.01,.99); return expand(toLinear(textureLod(uFront,u,rough).rgb));}`;
/** The photo with most of its own lighting divided out, so new light can take over. */
const paintOf = (f: string) => /* glsl */ `vec3 ${f}_paint(Surface s){vec3 c=compress(s.color);return min(c*mix(1.,.2/(luma(toLinear(textureLod(uFront,s.uv,6.).rgb))+.05),.6),1.1);}`;
/** Night falls on the picture: dark, blue, drained. Lamps, lit windows and other small bright things keep burning. */
const duskOf = (f: string) => /* glsl */ `${dayOf(f)}
float ${f}_lamp(Surface s){vec3 b=textureLod(uFront,s.uv,5.5).rgb;return uLayer<.25?0.:smoothstep(.2,.45,s.luma-luma(b))*smoothstep(.72,.95,s.luma);}
vec3 ${f}_dusk(Surface s,float k){vec3 c=s.color;float l=luma(c),q=l/(1.+.5*l);vec3 n=mix(vec3(l),c,.38)*vec3(.5,.74,1.24)*(.042+.035*q);return exp(mix(log(c+1e-4),log(n+1e-4),k*mix(.4,1.,${f}_day())));}`;
/** A sheet of paper, petal or foil in a round sprite: where the view ray meets a curved, rotated sheet z = a*x*x + b*y*y. */
const SHEET = /* glsl */ `
mat3 sheet_turn(vec3 a){vec3 s=sin(a),c=cos(a);return mat3(c.y*c.z,c.y*s.z,-s.y,s.x*s.y*c.z-c.x*s.z,s.x*s.y*s.z+c.x*c.z,s.x*c.y,c.x*s.y*c.z+s.x*s.z,c.x*s.y*s.z-s.x*c.z,c.x*c.y);}
/* two candidate hits, nearest first */
vec2 sheet_hits(vec3 o,vec3 d,vec2 k){float A=k.x*d.x*d.x+k.y*d.y*d.y,B=2.*(k.x*o.x*d.x+k.y*o.y*d.y)-d.z,C=k.x*o.x*o.x+k.y*o.y*o.y-o.z;
  if(abs(A)<1e-3)return vec2(-C/(abs(B)<1e-3?1e-3:B));float D=B*B-4.*A*C;if(D<0.)return vec2(-1);D=sqrt(D);vec2 t=vec2(-B-D,-B+D)/(2.*A);return t.x<t.y?t:t.yx;}`;

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Shafts of window light from the upper left. `to` points at the lamp. */
const BEAM = (f: string) => /* glsl */ `
const vec3 ${f}_to=vec3(-.5774,.7217,.3818);
float ${f}_beam(vec3 w,float t){ vec3 x=normalize(cross(${f}_to,vec3(0,0,1))), y=cross(x,${f}_to); vec2 q=vec2(dot(w-uSubject,x),dot(w-uSubject,y));
  float n=vnoise(vec2(q.x*4.2+t*.03,q.y*.9+3.7)), m=vnoise(vec2(q.x*9.+5.,q.y*1.7-t*.04)); return smoothstep(.4,.66,n*.7+m*.3)*exp(-q.x*q.x*1.6); }`;

/** Lightning far away inside the clouds, at .3, .46, .62, .78 and .94 of the shot: triple pulses, and which side of the sky they come from. */
const FLICKER = /* glsl */ `
float storm_flash(vec4 p){float s=0.,d=p.z/max(p.x,1e-3);for(int i=0;i<5;i++){float a=(p.x-.3-.16*float(i))*d;if(a<0.)continue;s+=(exp(-a*13.)+.8*exp(-abs(a-.17)*26.)+.5*exp(-abs(a-.3)*18.))*(.55+.45*h11(float(i)*3.+p.w));}return s*p.y;}
float storm_side(vec4 p){float i=floor((p.x-.3)/.16+.02);return (fract(h11(p.w)+max(i,0.)*.618)-.5)*.8;}`;
/** Falling water, near and far, plus the crowns it throws up where it lands. wind 0 falls straight, 1 blows sideways. */
const rainfall = (f: string, count: number, wind: number): Effect['particles'] => [{
  count, blend: 'alpha',
  vertex: /* glsl */ `${ambient(f)}${wind ? FLICKER : ''}
  void fx(inout Particle q, vec4 h, vec4 p){
    float k=(float(gl_InstanceID)+.5)/uCount, d=.22+7.*(1.-k), t=p.z; if(h.w>${wind ? '.3+.7*smoothstep(-.1,.4,p.x)' : '.35+.65*smoothstep(-.2,.3,p.x)'})return;
    vec2 box=vec2(d*.66+.45,d*.55+.5); float v=2.5+.9*h.w, gust=${wind ? '.5+.5*sin(t*1.9+.6+d*.35)' : '.5'}, wx=${wind ? '-1.5*v*(.62+.5*gust)' : '-.055*v'};
    vec3 w; w.x=(fract(h.x+${wind ? '(-1.5*v*(.87*t-.13*cos(t*1.9+.6+d*.35)))' : 'wx*t'}/(2.*box.x))-.5)*2.*box.x; w.y=(fract(h.y-t*v/(2.*box.y))-.5)*2.*box.y; w.z=-d;
    float iz=1./max(.05,-(uView*vec4(w,1)).z), near=smoothstep(1.4,4.,iz); vec3 A=${f}_mean(); float a=sqrt(luma(A));
    q.pos=w; q.dir=normalize(vec3(wx,-v,.06)); float big=fract(h.z*31.); q.size=vec2(.0005+.0006*big*big,(.03+.05*big)*(1.+.12*d)*${wind ? '1.2' : '1.'}); q.size.x*=1.+near*3.+.05*d;
    q.tint=vec4(mix(vec3(a),A/max(a,.02),.5)*vec3(1.9,2.05,2.25)*${wind ? '.62' : '1.'}+.05, mix(.24+.34*big,.2,near)*${wind ? '(.3+.7*gust)*(.5+.9*vnoise(vec2(w.x*1.3/d+t*1.4,d+t*.6)))' : '1.'}*smoothstep(7.4,5.,d));
    ${wind ? `q.tint.rgb*=1.+2.5*${f}_flash(p);` : ''}
    float px=q.size.x*iz*uProj[1][1]*uRes.y*.5; if(px<.75){q.tint.a*=pow(px/.75,.55);q.size.x*=.75/px;} q.data.x=near;
  }`,
  fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=(1.-c.x*c.x)*mix(1.,1.-abs(c.x),d.x)*smoothstep(1.,.55,c.y)*smoothstep(-1.,.2,c.y)*t.a;return vec4(t.rgb*a*1.15,a*.72);}`,
}, {
  count: 2200, blend: 'add',
  vertex: /* glsl */ `${ambient(f)}
  void fx(inout Particle q, vec4 h, vec4 p){
    float life=.2+.14*h.x, x=p.z/life+h.y*9., n=floor(x), a=fract(x); vec4 r=h14(float(gl_InstanceID)*3.7+n*13.1+p.w); if(r.w>p.y*smoothstep(-.3,.35,p.x)*1.1)return;
    vec2 uv=r.xy, e=uTexel_(); bool edge=h.z<.3; float spray=0.;
    if(edge){ uv.x=mix(uBox.x,uBox.z,r.x); float y=uBox.y-.03; bool hit=false; for(int i=0;i<22;i++){ if(textureLod(uMaps,padded(vec2(uv.x,y)),0.).a>.5){hit=true;break;} y+=.014; } if(!hit)return; uv.y=y+.004; }
    vec2 m=padded(uv); float d=textureLod(uMaps,m,0.).r, iz=izOf(d); if(d<.03)return;
    if(!edge){ vec2 g=vec2(textureLod(uMaps,m+vec2(e.x,0),0.).r-textureLod(uMaps,m-vec2(e.x,0),0.).r,textureLod(uMaps,m-vec2(0,e.y),0.).r-textureLod(uMaps,m+vec2(0,e.y),0.).r)*.5/e;
      if(max(abs(g.x)*e.x,abs(g.y)*e.y)>.03)return; g*=uRelief.x*uInner/(2.*uRelief.zw); vec2 t=(uv-.5)*vec2(2,-2)*uRelief.zw; if(normalize(vec3(-g,iz-dot(g,t))).y<.55)return; }
    float s=(edge?.006:.0125)*(.5+.9*r.z*r.z)*min(1.+.25/iz,1.8); vec3 A=${f}_around(uv,5.)+${f}_mean(); q.pos=placeAt(uv,iz*1.012)+vec3(${wind ? '-.02*a' : '0'},s*.55,0); q.size=vec2(s,s*.8);
    q.tint=vec4(A*vec3(1.1,1.18,1.3)+.03,(edge?.3:.55)*(1.-a*a)); q.data=vec4(a,r.x*20.,edge?1.:0.,0);
  }`.replace('uTexel_()', '4./vec2(textureSize(uMaps,0))'),
  fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){
    float a=d.x,s=0.; for(int i=0;i<6;i++){float k=float(i),g=(k+h11(k+d.y))*1.05;vec2 o=vec2(cos(g)*a*(.55+.4*h11(k*3.+d.y)),-.7+(1.9+1.3*h11(k*5.+d.y))*a-2.1*a*a); s+=smoothstep(.13,.02,length(c-o));}
    vec2 e=(c-vec2(0,-.7))*vec2(1.,3.4); float ring=smoothstep(.16,.02,abs(length(e)-a*.95))*(1.-d.z); return vec4(t.rgb*(s*.8+ring*.4)*t.a,0);}`,
}];
/** Wet surfaces: darker and richer, mirroring what stands on them, with rings where drops land. `sky` and `N` stay in scope for `more`. */
const soaked = (f: string, grow: string, sheen: string, more: string) => /* glsl */ `${normalOf(f)}${ambient(f)}${dayOf(f)}${photoOf(f)}${mirrorOf(f)}${more ? rimOf(f) + FLICKER : ''}
vec2 ${f}_rings(vec2 x,float t){vec2 g=vec2(0);for(int k=0;k<2;k++){vec2 q=x*(k<1?15.:23.)+float(k)*7.3,i=floor(q),f=fract(q);vec2 h=h22(i);float a=t*(1.1+.5*h.x)+h.y*7.,n=floor(a);a-=n;
  vec2 d=f-(.3+.4*h22(i+n*3.1));float r=length(d)+1e-4;g+=d/r*sin((r-a*.34)*46.)*exp(-abs(r-a*.34)*16.)*(1.-a)*smoothstep(.48,.3,r);}return g;}
void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
  float g=${grow}; vec3 N=${f}_normal(s,1.), V=normalize(s.world-uEye); float sky=smoothstep(.002,.0004,s.disp), up=smoothstep(.5,.9,N.y)*(1.-sky), l=luma(s.color);
  s.color=mix(s.color,mix(vec3(l)*vec3(.93,1.,1.08),s.color,mix(1.05,.55,sky)),g);
  float flat_=smoothstep(.72,.97,N.y), pool=smoothstep(.56,.4,fbm(vec3(s.world.xz*2.3,p.w))+.22*(1.-flat_))*flat_, near=smoothstep(.3,.8,s.iz);
  s.color*=mix(1.,mix(.72,.5,up)*(1.-.22*pool*up),g*(1.-sky)); s.color*=mix(1.,.8,sky*g);
  if(up*g>.02){
    vec2 r=${f}_rings(s.world.xz,p.z)*near*.3+(vec2(vnoise(s.world.xz*34.+p.z*2.),vnoise(s.world.xz*31.-p.z*2.2))-.5)*.05;
    vec3 M=normalize(mix(mix(N,vec3(0,1,0),.8),vec3(0,1,0),pool)+vec3(r.x,0,r.y)); float F=.05+.95*pow(1.-clamp(dot(-V,M),0.,1.),4.);
    vec3 R=reflect(V,M); R.y=abs(R.y); vec3 m=${f}_mirror(s.world,R,mix(4.8,2.8,pool)); s.color=mix(s.color,m*${sheen},up*(.35+.65*flat_)*g*clamp(F*mix(.85,1.25,pool)+.1*pool,0.,.85));
  }
  float F=pow(1.-clamp(dot(-V,N),0.,1.),3.); s.color+=${f}_mean()*vec3(.9,1.,1.15)*F*.9*g*(1.-sky)*(1.-up)*smoothstep(.1,.4,s.iz);
  ${more}
}`;
/** Sheets of rain hanging between the layers of the scene. */
const veils = (f: string, grow: string, slant: string, air: string) => /* glsl */ `${PHOTO}${ambient(f)}${airOf(f)}
void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
  float d=1./s.iz, g=${grow}; vec2 v=s.ray.xy/max(-s.ray.z,.2); v.x+=v.y*${slant}*-1.; vec3 A=${f}_mean()*${f}_air(); float a=0.;
  for(int i=0;i<3;i++){float z=1.5+float(i)*2.4, k=smoothstep(z-.3,z+1.2,d); if(k<=0.)continue; vec2 q=vec2(v.x*(38.+30.*float(i))+p.z*${slant}*3.,v.y*2.2+p.z*(9.-1.6*float(i)))+float(i)*19.; a+=k*(.35+.65*vnoise(q))*(.35+.9*vnoise(vec2(v.x*2.6+p.z*${slant}*.8+float(i)*5.,p.z*.5+v.y)));}
  float haze=1.-exp(-max(0.,min(d,11.)-.8)*.05*g); vec3 m=mix(vec3(luma(A)),A,.5)*vec3(.96,1.02,1.1)*${air};
  c=mix(c,m*1.15+.008,clamp(haze*.75+a*.14*g,0.,.8));
}`;

/** One curved petal, lit from above and glowing where the sun comes through. data: three angles, blur + 2 * variety. */
const PETAL = /* glsl */ `${SHEET}
vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){
  float v=floor(d.w*.5), soft=mix(.05,.6,d.w-2.*v), var=h11(v+3.); mat3 R=sheet_turn(d.xyz); vec3 o=vec3(c,2.)*R, r=vec3(0,0,-1)*R; vec2 K=vec2(.55+.3*var,-.28-.2*var), T=sheet_hits(o,r,K); vec3 col=vec3(0); float A=0.;
  for(int i=0;i<2;i++){ float k=i<1?T.x:T.y; if(k<=0.||A>.5)continue; vec2 q=(o+r*k).xy; float u=(q.y+.84)/1.68, x=abs(q.x); if(u<-.1||u>1.15)continue;
    float w=.66*sqrt(max(0.,sin(PI*clamp(pow(max(u,0.),.8),0.,1.))))*(1.-.12*u), tip=.985-.15*(1.-smoothstep(0.,.2,x)), a=smoothstep(-soft*.3,soft,w-x)*smoothstep(-soft*.3,soft,tip-u);
    if(a<=A)continue; vec3 n=normalize(R*vec3(-2.*K.x*q.x,-2.*K.y*q.y,1.)); float s=dot(n,normalize(vec3(-.35,.85,.4))), f=n.z<0.?-1.:1.; s*=f;
    vec3 base=mix(vec3(.93,.34,.5),mix(vec3(1.,.83,.87),vec3(1.,.72,.8),var),smoothstep(-.05,.5,u)); base*=1.-.1*smoothstep(.5,.95,vnoise(vec2(q.x*16./(.35+u),u*2.)));
    col=base*(.42+.85*max(s,0.)+.5*max(-s,0.)*vec3(1.,.62,.66)); A=a; }
  A*=t.a; return vec4(col*t.rgb*A,A);}`;

/** Twelve fireflies that the surfaces know about, hovering just in front of something in the photo. xyz, brightness. */
const FLIES = /* glsl */ `
vec4 fireflies_at(int i,vec4 p){ vec4 h=h14(float(i)*7.7+p.w*3.1+.5); float t=p.z*(.5+.25*h.w), k=float(i); vec2 uv=vec2(.1+.8*fract(k*.618+h.x*.2),.3+.58*h.y); float iz=clamp(izOf(textureLod(uMaps,padded(uv),0.).r)*1.1+.06,.34,1.7);
  vec3 w=placeAt(uv,iz)+vec3(sin(t+h.x*40.)+.4*sin(t*2.6+h.y*50.),.7*sin(t*1.2+h.z*30.)+.3*sin(t*2.9+h.x*20.),.6*sin(t*.8+h.w*40.))*.075/sqrt(iz);
  float b=pow(.5+.5*sin(p.z*(1.1+.7*h.z)+h.w*40.+k),1.8); return vec4(w,(.05+.95*b)*smoothstep(k*.03,k*.03+.1,p.x)); }`;

/** A sun behind and above the scene, on whichever side the photo's own sky is brighter, and the broken cloud it shines through. */
const SUN = (f: string) => /* glsl */ `
vec3 ${f}_sun(){float l=luma(textureLod(uFront,vec2(.15,.15),7.).rgb),r=luma(textureLod(uFront,vec2(.85,.15),7.).rgb);return vec3(mix(-.72,.72,smoothstep(-.12,.12,r-l))*uRelief.z,uRelief.w*1.28,-1.)*3.3;}
float ${f}_gobo(vec3 w,vec3 Q,float t){vec3 d=w-Q;vec2 q=vec2(atan(d.x,-d.y+.3*abs(d.z)),d.z/length(d));float n=vnoise(vec2(q.x*9.+t*.09,q.y*2.2+1.7))*.55+vnoise(vec2(q.x*21.-t*.13,q.y*3.+8.))*.45;return smoothstep(.46,.68,n);}`;

/** The lamp's path: in from the left, across the front, round the back of the subject and out again. */
const KEY = (f: string) => /* glsl */ `vec3 ${f}_key(vec4 p){float a=-1.25+6.1*p.x;vec3 c=vec3((uBox.x+uBox.z-1.)*uRelief.z,-(uBox.y*.62+uBox.w*.38-.5)*2.*uRelief.w,-1.);return c+vec3(sin(a)*.72,.2+.09*cos(a*1.3),cos(a)*.56-.04);}`;

/** Strikes at .22, .55 and .62 of the shot. `now`: where the channel stands, how bright it burns, seconds since it hit. */
const BOLT = (f: string) => /* glsl */ `
vec3 ${f}_now(vec4 p){ float d=p.z/max(p.x,1e-3), a=-1.,n=0.; vec3 T=vec3(.22,.55,.62); for(int i=0;i<3;i++){float u=(p.x-T[i])*d;if(u>-.07){a=u;n=float(i);}}
  float cx=(uBox.x+uBox.z-1.)*uRelief.z, o=n<.5?-.3:n<1.5?.27:.36, x=cx+o*uRelief.z*1.7; if(abs(x)>uRelief.z*.86)x=cx-o*uRelief.z*1.7; x=clamp(x,-.86*uRelief.z,.86*uRelief.z);
  float e=a<0.?0.:(exp(-a*9.)+.7*exp(-abs(a-.11)*30.)+.55*exp(-abs(a-.21)*24.)+.25*exp(-abs(a-.36)*16.))*(n<1.5&&n>.5?.8:1.); return vec3(x,a<-.06||a>1.4?0.:e*p.y,a<-.06||a>.75?-1.:a+n*10.); }
float ${f}_jag(float y,float s){float i=floor(y),k=y-i;return mix(h11(i+s),h11(i+1.+s),k)-.5;}
float ${f}_path(float y,float s){return .17*${f}_jag(y*5.,s)+.075*${f}_jag(y*13.,s+40.)+.034*${f}_jag(y*31.,s+80.)+.014*${f}_jag(y*83.,s+120.);}
vec3 ${f}_bolt(vec2 v,vec3 B,vec4 p){
  float n=floor(B.z/10.+.02), a=B.z-n*10., s=p.w*3.+n*31.7, top=uRelief.w*1.25, fall=a<0.?mix(top,-.05,smoothstep(-.06,0.,a)):-1.; if(a>.75)return vec3(0);
  float glow=0.,core=0., y=v.y, x0=${f}_path(top*.55,s); vec2 px=vec2(dFdx(v.x),dFdy(v.y)); float fine=max(length(px)*.55,.0007);
  float X=B.x+${f}_path(y,s)-x0+(top-y)*(.25*(h11(s)-.5)), D=abs(v.x-X)*.8; float on=smoothstep(fall-.01,fall+.01,y); core+=on*smoothstep(fine+.0017,fine*.3,D); glow+=on/(1.+D*D*9e4)+on*.1/(1.+D*D*2400.);
  for(int i=0;i<8;i++){ float k=float(i), ys=mix(top*.95,-.02,(k+.2+.6*h11(s+k*3.))/8.), len=.1+.24*h11(s+k*5.)*(1.-k*.06), u=(ys-y)/len, dir=(h11(s+k*9.)<.5?-1.:1.)*(.5+.9*h11(s+k*11.)); if(u<0.||u>1.)continue;
    float bx=B.x+${f}_path(ys,s)-x0+(top-ys)*(.25*(h11(s)-.5))+dir*(ys-y)+(${f}_path(y*1.35+k,s+k*17.)-${f}_path(ys*1.35+k,s+k*17.))*.8; D=abs(v.x-bx)*.72; float w=(1.-u)*on; core+=.55*w*smoothstep(fine+.0009,fine*.3,D); glow+=w*(.5/(1.+D*D*2.2e5)+.03/(1.+D*D*5000.)); }
  float live=a<0.?.12:max(B.y/max(p.y,.05),.14*smoothstep(.75,.1,a)); return (vec3(13.,14.5,18.)*min(core,1.)+vec3(1.5,1.9,4.2)*glow)*live; }`;

/** Upright tubes passing on both sides, three in the air per side. Magenta left, cyan right. */
const TUBES = /* glsl */ `
void neon_tube(int i,vec4 p,out vec3 o,out vec3 col){ float side=i<3?-1.:1., k=float(i<3?i:i-3)+(i<3?0.:.5), z=fract(k/3.+p.z*.21); float b=smoothstep(0.,.12,z)*smoothstep(1.,.95,z);
  o=vec3(side*(uRelief.z*1.02+.1+.2*(1.-z)),.06,mix(-4.6,.35,z)); col=(i<3?vec3(1.,.035,.55):vec3(.02,.66,1.))*b*(.93+.07*sin(p.z*71.+k*9.)); }`;

/** Two beacons just out of frame, red left and blue right, each throwing two opposite beams, turning once a second against each other. */
const BEACON = /* glsl */ `
void police_lamp(int i,out vec3 o,out vec3 c){ o=vec3((i<1?-1.:1.)*(uRelief.z*1.08+.12),.1*uRelief.w,i<1?-1.35:-1.25); c=i<1?vec3(1.,.022,.03):vec3(.03,.13,1.25); }
float police_turn(int i,float t){return t*TAU*1.05*(i<1?1.:-1.)+(i<1?.6:PI*1.1);}
vec2 police_aim(int i,float t){float a=police_turn(i,t);return vec2(sin(a),-cos(a));}
float police_beam(vec3 d,int i,float t){ float a=police_turn(i,t), x=atan(d.x,-d.z)-a; x=abs(mod(x+PI*.5,PI)-PI*.5); float y=abs(mod(x+PI,TAU)-PI); return (exp(-x*x*30.)+.22*exp(-x*x*4.))*exp(-d.y*d.y*3.5); }`;

/** Weather and light. */
export const SCENIC: Effect[] = [
  {
    id: 'snow', family: 'weather', label: 'Snow', hint: 'Heavy flakes that settle on everything', prompt: 'heavy snowfall, large soft snowflakes drift past the lens and slowly settle on every surface',
    particles: [{
      count: 5600, blend: 'alpha',
      vertex: /* glsl */ `${ambient('snow')}
      void fx(inout Particle q, vec4 h, vec4 p){
        float k=(float(gl_InstanceID)+.5)/uCount, d=.2+8.*(1.-k), t=p.z+p.w; if(h.z>.35+.65*smoothstep(-.1,.45,p.x))return;
        vec2 box=vec2(d*.66+.35,d*.5+.4); float gust=.5+.5*sin(t*.5+d*.3);
        vec3 w; w.x=(fract(h.x+(t*.1+.16*sin(t*.43)+.08*gust)/box.x*(.6+.5*h.w))-.5)*2.*box.x;
        w.y=(fract(h.y-t*(.17+.13*h.w)/box.y)-.5)*2.*box.y; w.z=-d;
        w+=vec3(sin(t*(.7+h.w)+h.x*40.),.35*sin(t*(1.3+h.x)+h.y*50.),cos(t*.8+h.y*30.))*(.03+.03*h.z);
        float iz=1./max(.05,-(uView*vec4(w,1)).z), near=smoothstep(1.6,4.5,iz); vec3 a=snow_mean();
        q.pos=w; q.size=vec2(.0036+.0062*h.w*h.w)*(1.+.1*d)*(1.+near*.9); q.spin=h.x*6.+t*(h.y-.5);
        q.tint=vec4(vec3(.98,1.02,1.1)*(.55+1.1*sqrt(luma(a))),mix(.95,.4,near)*smoothstep(8.5,6.,d)); q.data=vec4(near,h.x*50.,h.y*50.,0);
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){
        float r=length(c)*(1.+.55*(vnoise(c*2.1+d.yz)-.45)), a=smoothstep(1.,mix(.35,.1,d.x),r)*t.a; return vec4(t.rgb*(1.-.14*r)*a,a);}`,
    }],
    surface: /* glsl */ `${normalOf('snow')}${ambient('snow')}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      vec3 N=snow_normal(s,.5), A=snow_mean(), w=s.world; float g=smoothstep(.02,1.,p.x)*p.y, sky=smoothstep(.002,.0004,s.disp);
      float n=mix(.5,fbm(w*vec3(7.,11.,7.)*min(1.,s.iz*1.6+.2)+p.w),clamp(s.iz*1.8,.25,1.)), fine=vnoise(w*90.)*smoothstep(.5,1.2,s.iz);
      float lie=N.y*1.05+(n-.5)*1.5+.14*fine-(1.-s.luma)*.1, cover=smoothstep(0.,.26,lie-1.5+1.18*g)*(1.-sky)*smoothstep(.1,.45,N.y)*mix(.35,1.,smoothstep(.1,.35,s.iz));
      float l=luma(snow_around(s.uv,4.)), shade=clamp(sqrt(luma(A))*(.25+1.5*smoothstep(0.,.45,l))*(.62+.38*N.y)+.3*luma(s.color)*(1.-.6*cover),.03,1.9)*(.74+.26*smoothstep(.0,.5,lie-1.5+1.18*g));
      vec3 snow=mix(vec3(.72,.86,1.12),vec3(1.,1.,1.02),smoothstep(.15,1.,shade))*shade*(.86+.2*n+.12*fine);
      s.color=mix(vec3(luma(s.color)),s.color,1.-.35*p.y*smoothstep(0.,.5,p.x))*mix(vec3(1),vec3(.74,.82,.93),.85*p.y*smoothstep(0.,.3,p.x));
      s.color=mix(s.color,snow,cover*.94);
    }`,
    screen: /* glsl */ `${PHOTO}${ambient('snow')}${airOf('snow')}
    void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
      float d=1./s.iz, g=p.y*smoothstep(-.1,.8,p.x); vec2 v=s.ray.xy/max(-s.ray.z,.2); vec3 A=snow_mean()*snow_air();
      float veil=fbm(vec3(v*vec2(2.2,1.2)+vec2(-p.z*.22,p.z*.3),d*.25+p.z*.1)), a=1.-exp(-max(0.,d-.9)*g*(.03+.2*veil*veil));
      c=mix(c,mix(vec3(.5,.56,.64),vec3(1.02,1.07,1.14),smoothstep(.02,.35,luma(A)))*(.3+.85*sqrt(luma(A)))*(.8+.4*veil),a*.9);
    }`,
  },
  {
    id: 'rain', family: 'weather', label: 'Rain', hint: 'Streaks, splashes and wet ground', prompt: 'steady heavy rain, long falling streaks at every distance, splashes on the ground, wet reflective surfaces',
    particles: rainfall('rain', 5200, 0),
    exposure: (t, a) => 1 - 0.1 * a * Math.min(1, t * 4),
    surface: soaked('rain', 'smoothstep(-.35,.35,p.x)*p.y', '.92', ''),
    screen: veils('rain', 'smoothstep(-.35,.4,p.x)*p.y', '.12', '1.'),
  },
  {
    id: 'storm', family: 'weather', label: 'Storm', hint: 'Sideways rain under a flickering sky', prompt: 'violent storm, rain driven sideways by gusts of wind, the sky darkens and distant lightning flickers inside the clouds',
    particles: rainfall('storm', 7600, 1),
    exposure: (t, a) => 1 - 0.24 * a * smooth(0, 0.4, t),
    kick: ({ t, s }, a) => { const g = a * Math.min(1, t * 3) * (0.55 + 0.45 * Math.sin(s * 1.9 + 0.6)); return { yaw: g * 0.28 * Math.sin(s * 7.3), pitch: g * 0.2 * Math.sin(s * 9.1 + 1), roll: g * 0.35 * Math.sin(s * 5.2 + 2) }; },
    surface: soaked('storm', 'smoothstep(-.15,.4,p.x)*p.y', 'mix(vec3(luma(m)),m,.5)/max(m,1e-3)*.2', /* glsl */ `
      s.color*=mix(vec3(1),vec3(.36,.42,.52)*mix(1.,2.,1.-storm_day()),g);
      float x=storm_flash(p), side=storm_side(p);
      if(sky>0.){
        vec2 v=(s.uv-.5)*vec2(2,-2)*uRelief.zw, q=v*vec2(2.,4.2)+vec2(-p.z*.16,0), c=(v-vec2(side,.17))*vec2(1.,1.7); float a=fbm(q+p.w), b=fbm(q*1.7+2.2*a+vec2(-p.z*.1,p.z*.03));
        vec3 cloud=mix(vec3(.01,.013,.02),vec3(.26,.305,.38),smoothstep(.36,.74,b))*mix(.07,1.,storm_day())*(.5+.9*smoothstep(.35,-.1,v.y));
        cloud+=x*vec3(1.6,1.9,2.9)*(exp(-dot(c,c)*16.)*smoothstep(.25,.7,a)*(.3+6.5*b*b)+.1*b); s.color=mix(s.color,cloud+s.color*.12,sky*g*mix(.5,.92,storm_day()));
      }
      float lam=max(0.,dot(N,normalize(vec3(side*2.,.9,-.35))))+.15; s.color+=s.color*vec3(.9,1.1,1.6)*x*lam*1.6*(1.-sky);
      s.color+=vec3(.5,.6,.9)*x*storm_rim(s,normalize(vec2(side*2.,-.7)),.018)*(.3+s.color);`),
    screen: veils('storm', 'smoothstep(-.1,.45,p.x)*p.y', '1.5', '.42'),
  },
  {
    id: 'embers', family: 'weather', label: 'Embers', hint: 'Sparks rise on hot air', prompt: 'glowing embers and sparks rise and twist through the frame on hot air, warm firelight flickers from below',
    particles: [{
      count: 4200, blend: 'add',
      vertex: /* glsl */ `
      vec3 embers_path(vec4 h,float d,float by,float t){ float v=.2+.34*h.w, f=fract(h.y+t*v/(2.*by)); vec3 w=vec3((h.x-.5)*(1.3*d+.3),(f-.5)*2.*by,-d); float s=.035+.05*f;
        w.x+=s*(1.3*sin(w.y*4.+h.x*30.+t*.8)+.7*sin(w.y*10./(.5+d)-t*1.7+h.z*40.)+.3*sin(t*5.3+h.w*60.)); w.z+=s*(cos(w.y*5.+h.x*50.-t*.9)+.5*sin(t*2.3+h.w*40.)); return w; }
      void fx(inout Particle q, vec4 h, vec4 p){
        float d=.22+4.6*pow(h.z,1.35), by=d*.5+.12, x=h.y+p.z*(.2+.34*h.w)/(2.*by), f=fract(x); vec4 r=h14(float(gl_InstanceID)*2.9+floor(x)*17.3+p.w); if(r.w>mix(.03,1.,pow(smoothstep(0.,.9,p.x),1.4)))return;
        float end=.25+.85*sqrt(r.x), a=f/end; if(a>1.)return; vec4 k=vec4(h.x,h.y,h.z,h.w); vec3 w=embers_path(k,d,by,p.z), w2=embers_path(k,d,by,p.z+.012); if(w2.y<w.y-.5)w2=w+vec3(0,.004,0);
        float iz=1./max(.05,-(uView*vec4(w,1)).z), near=smoothstep(2.,4.4,iz), hot=(1.-a*a)*(.7+.4*r.y)*(.7+.3*sin(p.z*(14.+22.*r.x)+r.z*50.)), v=length(w2-w)/.012;
        q.pos=w; q.dir=w2-w; q.size=vec2(.00065+.0014*r.y*r.y*r.y,0)*(1.+.16*d)*(1.+1.8*near); q.size.y=q.size.x*(1.+(1.-near)*(1.+5.*v));
        q.tint=vec4(mix(vec3(2.8,.3,.03),vec3(11.,3.4,.6),hot*hot)*(.5+hot),smoothstep(0.,.05,f)*smoothstep(1.,.8,a)*mix(1.,.16,near)); q.data=vec4(near,r.x*9.,0,0);
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float r=length(c),a=mix(exp(-r*r*3.2)*smoothstep(1.,.8,r),smoothstep(1.,.55,r)*(.7+.3*r),d.x);return vec4(t.rgb*a*t.a,0);}`,
    }],
    surface: /* glsl */ `${grainOf('embers')}${normalOf('embers')}${duskOf('embers')}${paintOf('embers')}${photoOf('embers')}${shadowOf('embers')}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.85,p.x), sky=smoothstep(.002,.0004,s.disp); vec3 N=embers_normal(s,1.2), A=embers_paint(s), w=s.world; s.color=embers_dusk(s,.84*g);
      float fl=.72+.2*sin(p.z*9.+sin(p.z*5.3)*2.)+.25*(vnoise(vec2(p.z*7.,1.))-.5)+.12*sin(p.z*23.), base=-(uBox.w-.5)*2.*uRelief.w; vec3 e=vec3(0);
      for(int i=0;i<3;i++){ float k=float(i)-1.; vec3 L=vec3(uSubject.x+k*.62+.07*sin(p.z*3.+k*4.),base-.06,uSubject.z+.42-abs(k)*.25)-w; float r2=dot(L,L); L/=sqrt(r2);
        e+=max(0.,dot(N,L)*.9+.1)*(i==1?embers_shadow(s,N,L,.5,embers_grain(p.z)):1.)/(.12+r2)*(.8+.4*vnoise(vec2(p.z*6.,k*9.))); }
      s.emit+=A*vec3(3.1,1.25,.32)*e*fl*g*.34*(1.-sky);
    }`,
    screen: /* glsl */ `void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.9,p.x), y=s.ray.y/max(-s.ray.z,.2), low=smoothstep(.12,-.42,y), d=min(1./s.iz,6.);
      vec2 o=(vec2(vnoise(vec2(s.uv.x*22.,s.uv.y*14.-p.z*5.)),vnoise(vec2(s.uv.x*19.+40.,s.uv.y*13.-p.z*4.4)))-.5)*.006*low*g; c+=tap(s.uv+o)-tap(s.uv);
      float n=fbm(vec3(s.ray.xy*vec2(2.6,2.)+vec2(0,-p.z*.35),d*.2+p.z*.12)); c+=vec3(1.5,.42,.07)*g*(1.-exp(-d*.5))*(low*low*.5+.05)*(.25+1.3*n*n)*(.85+.15*sin(p.z*8.));
    }`,
  },
  {
    id: 'dust', family: 'weather', label: 'Dust motes', hint: 'Specks drift through a shaft of light', prompt: 'dust motes drift through a soft shaft of warm light, shallow depth of field, quiet air',
    kick: ({ t }, a) => ({ defocus: 0.17 * a * smooth(0, 0.35, t) }),
    particles: [{
      count: 3200, blend: 'add',
      vertex: /* glsl */ `${ambient('dust')}${BEAM('dust')}
      void fx(inout Particle q, vec4 h, vec4 p){
        float d=.16+2.9*pow(h.z,1.25), t=p.z; vec2 box=vec2(d*.62+.12,d*.5+.12); vec3 w=vec3((fract(h.x+t*.012*(h.w-.3)/box.x)-.5)*2.*box.x,(fract(h.y-t*.011*(.4+h.w)/box.y)-.5)*2.*box.y,-d);
        w+=.022*vec3(sin(t*.61+h.x*40.)+.5*sin(t*1.7+h.y*50.),sin(t*.53+h.y*40.)+.5*sin(t*1.9+h.z*50.),cos(t*.47+h.w*40.));
        float b=dust_beam(w,t), tw=.35+.65*pow(.5+.5*sin(t*(1.3+3.*h.w)+h.x*60.),2.); vec3 A=dust_mean();
        q.pos=w; q.size=vec2(.0009+.0019*h.w*h.w); q.tint=vec4(mix(vec3(1.9,1.5,1.),A/max(luma(A),.02),.3)*(1.1+8.*b)*tw,p.y*smoothstep(-.05,.35,p.x)*(.16+b)*smoothstep(0.,.08,d-.14));
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float r=length(c);return vec4(t.rgb*exp(-r*r*3.)*smoothstep(1.,.7,r)*t.a,0);}`,
    }],
    surface: /* glsl */ `${normalOf('dust')}${ambient('dust')}${dayOf('dust')}${paintOf('dust')}${BEAM('dust')}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.6,p.x), b=dust_beam(s.world,p.z), sky=smoothstep(.002,.0004,s.disp); vec3 N=dust_normal(s,1.); float l=max(0.,dot(N,dust_to))*b; vec3 P=dust_paint(s);
      s.color*=mix(vec3(1),vec3(.24,.23,.25)*mix(2.2,1.,dust_day()),g*.9); s.color+=P*vec3(2.6,1.95,1.15)*l*g*1.9*(1.-sky);
    }`,
    screen: /* glsl */ `${grainOf('dust')}${BEAM('dust')}
    void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.6,p.x), T=min(1./max(s.iz,.01),4.)/max(-s.ray.z,.3), j=dust_grain(p.z), a=0.;
      for(int i=0;i<12;i++){float t=.15+(T-.15)*(float(i)+j)/12.; vec3 w=uEye+s.ray*t; a+=dust_beam(w,p.z)*(.75+.5*vnoise(w*5.+vec3(p.z*.1,-p.z*.07,0)));}
      c+=vec3(1.35,1.02,.62)*a/12.*(1.-exp(-T*.8))*1.05*g;
    }`,
  },
  {
    id: 'ash', family: 'weather', label: 'Ash', hint: 'Grey flakes over a muted world', prompt: 'grey ash flakes drift down through smoke-stained light, colour drains from the world, the last embers glow on their edges',
    particles: [{
      count: 3400, blend: 'alpha',
      vertex: /* glsl */ `${ambient('ash')}
      void fx(inout Particle q, vec4 h, vec4 p){
        float k=(float(gl_InstanceID)+.5)/uCount, d=.24+5.4*(1.-k), t=p.z; if(h.z>.25+.75*smoothstep(-.1,.5,p.x))return; vec2 box=vec2(d*.64+.35,d*.5+.35); vec3 w;
        w.x=(fract(h.x+(t*.035+.05*sin(t*.4+d))/box.x)-.5)*2.*box.x; w.y=(fract(h.y-t*(.05+.07*h.w)/box.y)-.5)*2.*box.y; w.z=-d;
        float sw=t*(1.1+h.x)+h.y*40.; w+=vec3(sin(sw)*.05,.018*cos(2.*sw),cos(sw*.7)*.04); float iz=1./max(.05,-(uView*vec4(w,1)).z), near=smoothstep(2.,4.5,iz); vec3 A=ash_mean(); float a=sqrt(luma(A));
        q.pos=w; q.spin=h.x*6.3+.8*sin(sw*.8); q.size=vec2(.0032+.0085*h.w*h.w*h.w)*(1.+.1*d); q.size.y*=.28+.72*abs(cos(sw*.9+h.z*9.)); float hot=step(.9,fract(h.z*37.));
        float shade=mix(.22,1.5,fract(h.y*53.))*(.25+.95*a)*(.75+.35*cos(sw)); q.tint=vec4(vec3(1.02,1.,.97)*shade,mix(.92,.42,near)*smoothstep(5.7,4.4,d)); q.data=vec4(h.x*60.,near,hot*(.55+.45*sin(t*7.+h.w*50.)),h.y*60.);
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){
        float n=vnoise(c*1.7+d.xw)*.65+vnoise(c*4.3+d.wx)*.35, e=.98-length(c)-(n-.28)*.95, w=mix(.1,.5,d.y), a=smoothstep(0.,w,e)*t.a; vec3 k=t.rgb*(.72+.55*n);
        k+=heat(.62)*d.z*smoothstep(.2,.02,e)*2.2; return vec4(k*a,a);}`,
    }],
    surface: /* glsl */ `${normalOf('ash')}${ambient('ash')}${dayOf('ash')}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.75,p.x), sky=smoothstep(.002,.0004,s.disp), l=luma(s.color), n=fbm(s.world*vec3(8.,13.,8.)*min(1.,s.iz*1.6+.2)+p.w); vec3 N=ash_normal(s,.9);
      s.color=mix(s.color,mix(vec3(l),s.color,.24)*vec3(.66,.6,.55),g); s.color=mix(s.color,s.color*vec3(.8,.66,.54),sky*g);
      float cover=smoothstep(0.,.7,N.y*1.15+(n-.5)*1.1-1.1+.95*g)*(1.-sky)*clamp(s.iz*2.,.35,1.), m=luma(ash_around(s.uv,4.5));
      s.color=mix(s.color,vec3(.5,.49,.48)*clamp(.15*sqrt(luma(ash_mean()))+1.25*m+.35*l,.02,1.5)*(.55+.75*vnoise(s.world*70.)*min(1.,s.iz)+.2*n),cover*.8);
    }`,
    screen: /* glsl */ `${PHOTO}${ambient('ash')}${airOf('ash')}
    void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
      float d=1./s.iz, g=p.y*smoothstep(0.,.9,p.x); vec2 v=s.ray.xy/max(-s.ray.z,.2); vec3 A=ash_mean()*ash_air(); float a=sqrt(luma(A)), n=fbm(vec3(v*vec2(1.5,2.4)+vec2(-p.z*.05,-p.z*.03),d*.16+p.z*.05));
      vec3 smoke=mix(vec3(.34,.29,.26),vec3(.8,.52,.34),smoothstep(.16,-.2,v.y)*.55)*(.12+1.15*a)*(.6+.8*n); c=mix(c,smoke,clamp((1.-exp(-max(0.,d-.75)*(.07+.5*n*n)*g)),0.,.9)); c*=1.-.26*g;
    }`,
  },
  {
    id: 'petals', family: 'weather', label: 'Petals', hint: 'Cherry blossom tumbles on the wind', prompt: 'cherry blossom petals tumble through the scene on a soft wind, catching the light, some close to the lens',
    particles: [{
      count: 2300, blend: 'alpha',
      vertex: /* glsl */ `${ambient('petals')}
      void fx(inout Particle q, vec4 h, vec4 p){
        float k=(float(gl_InstanceID)+.5)/uCount, d=.24+4.2*pow(1.-k,1.15), t=p.z; if(h.z>.2+.8*smoothstep(-.02,.55,p.x))return; vec2 box=vec2(d*.62+.4,d*.48+.35);
        float blow=t*.17+.1*sin(t*.8+d*.5)+.035*sin(t*2.1+d), sw=t*(1.5+1.3*h.w)+h.x*40.; vec3 w=vec3((fract(h.x+blow*(.75+.5*h.w)/box.x)-.5)*2.*box.x,(fract(h.y-t*(.07+.06*h.w)/box.y)-.5)*2.*box.y,-d);
        w+=vec3(sin(sw)*.045,cos(sw*2.)*.014+.03*sin(t*1.1+d+h.x*6.),cos(sw*.8+h.y*9.)*.05); float iz=1./max(.05,-(uView*vec4(w,1)).z), near=smoothstep(2.4,5.,iz); vec3 A=petals_mean();
        q.pos=w; q.size=vec2(.0092+.0046*h.w)*(1.+.07*d); q.tint=vec4(mix(vec3(1),A/max(luma(A),.02),.35)*(.34+1.25*sqrt(luma(A))),mix(1.,.55,near)*smoothstep(4.6,3.6,d));
        q.data=vec4(h.x*6.3+sw*1.05+.5*sin(sw),h.y*6.3+sw*.62,h.w*6.3+.7*sin(sw*.5),near+floor(h.z*97.)*2.);
      }`,
      fragment: PETAL,
    }, {
      count: 1500, blend: 'alpha',
      vertex: /* glsl */ `${ambient('petals')}
      void fx(inout Particle q, vec4 h, vec4 p){
        if(h.w>smoothstep(.12,1.05,p.x))return; vec2 uv=h.xy, m=padded(uv), e=4./vec2(textureSize(uMaps,0)); vec4 M=textureLod(uMaps,m,0.); float iz=izOf(M.r); if(M.r<.05)return;
        vec2 g=vec2(textureLod(uMaps,m+vec2(e.x,0),0.).r-textureLod(uMaps,m-vec2(e.x,0),0.).r,textureLod(uMaps,m-vec2(0,e.y),0.).r-textureLod(uMaps,m+vec2(0,e.y),0.).r)*.5/e; if(max(abs(g.x)*e.x,abs(g.y)*e.y)>.025)return;
        g*=uRelief.x*uInner/(2.*uRelief.zw); vec2 t=(uv-.5)*vec2(2,-2)*uRelief.zw; vec3 N=normalize(vec3(-g,iz-dot(g,t))); if(N.y<.6)return; vec3 A=petals_around(uv,5.)*1.3+petals_mean()*.35;
        q.pos=placeAt(uv,iz*1.01); q.size=vec2(.0095+.004*h.z); q.tint=vec4(mix(vec3(luma(A)),A,.6)*1.5+.05,1.); q.data=vec4(-1.15-.35*h.z,h.z*.5-.25,h.w*60.,floor(h.z*97.)*2.);
      }`,
      fragment: PETAL,
    }],
    surface: /* glsl */ `void fx(inout Surface s, vec4 p){float g=p.y*smoothstep(0.,.4,p.x);s.color=mix(s.color,(s.color+.02*g)*vec3(1.05,.95,1.),g*.6);}`,
  },
  {
    id: 'confetti', family: 'weather', label: 'Confetti', hint: 'One loud pop, then a slow fall', prompt: 'two confetti cannons fire, foil and paper confetti bursts across the frame, then flutters slowly down',
    kick: ({ t, s }, a) => { const u = t > 0.08 ? (s * (t - 0.08)) / t : -1, e = u < 0 ? 0 : a * Math.exp(-u * 7); return { pitch: 0.5 * e * Math.sin(u * 46), roll: 0.35 * e * Math.sin(u * 37 + 1) }; },
    particles: [{
      count: 4200, blend: 'alpha',
      vertex: /* glsl */ `${ambient('confetti')}
      void fx(inout Particle q, vec4 h, vec4 p){
        float u=(p.x-.08)*p.z/max(p.x,1e-3), k=(float(gl_InstanceID)+.5)/uCount; if(u<0.)return; vec4 r=h14(float(gl_InstanceID)*5.3+p.w); vec3 w; float d, floorY=-(uBox.w-.5)*2.*uRelief.w, vt=.13+.13*r.x, rest=0.;
        if(r.w<.62){
          u-=.16*r.z*r.z; if(u<0.)return; float side=h.w<.5?-1.:1., K=2.3+1.1*r.y, e=(1.-exp(-K*u))/K; d=mix(2.6,.35,k);
          vec3 v=vec3(-side*(.25+2.5*h.x*h.x),(1.5+2.6*h.y)*uRelief.w*1.9,0.)*(.75+.5*h.z); w=vec3(side*uRelief.z*1.12,-uRelief.w*1.08,-.9)+v*e; w.y-=vt*(u-e); w.z=mix(-.9,-d,1.-exp(-u*3.2)); w.xy*=mix(1.,d/.9,1.-exp(-u*3.2));
        }else{ u-=.35; if(u<0.)return; d=mix(4.,.5,k); w=vec3((h.x-.5)*(1.4*d+.4),uRelief.w*d*1.1+.1+h.y*1.3-vt*1.25*u,-d); }
        float sw=u*(2.6+2.*h.z)+h.x*50.; w+=vec3(sin(sw)*.03,.012*cos(2.*sw),cos(sw*.8)*.03)*min(1.,u*1.5);
        if(w.y<floorY+.004){ w.y=floorY+.004; rest=1.; }
        float iz=1./max(.05,-(uView*vec4(w,1)).z), near=smoothstep(2.6,5.,iz); q.pos=w; q.size=vec2(.0078+.0044*r.y)*(1.+.06*d);
        float spin=u*(5.+6.*r.z)*(.5+.5*exp(-u*.8)); q.data=vec4(rest>.5?vec3(-1.4,.1,h.x*6.):vec3(h.x*6.3+spin,h.y*6.3+spin*.55,h.z*6.3),near+2.*floor(h.w*96.));
        vec3 A=confetti_mean(); q.tint=vec4(mix(vec3(1),A/max(luma(A),.02),.25)*(.3+1.35*sqrt(luma(A))),mix(1.,.5,near));
      }`,
      fragment: /* glsl */ `${SHEET}
      vec3 confetti_ink(float k){return k<1.?vec3(1.05,.62,.1):k<2.?vec3(.93,.09,.13):k<3.?vec3(.95,.93,.88):k<4.?vec3(.02,.5,.52):k<5.?vec3(.95,.25,.5):vec3(.07,.2,.8);}
      vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){
        float v=floor(d.w*.5), soft=mix(.07,.6,d.w-2.*v), id=floor(h11(v+1.7)*6.); mat3 R=sheet_turn(d.xyz); vec3 o=vec3(c,2.)*R, r=vec3(0,0,-1)*R; vec2 K=vec2(.5*h11(v+9.)-.1,.2*h11(v+5.)), T=sheet_hits(o,r,K), half_=vec2(.52,.3+.24*h11(v+3.)); vec3 col=vec3(0); float A=0.;
        bool foil=id<1.||h11(v+21.)<.3; vec3 ink=confetti_ink(id);
        for(int i=0;i<2;i++){float k=i<1?T.x:T.y; if(k<=0.||A>.5)continue; vec2 q=abs((o+r*k).xy); float a=smoothstep(-soft*.4,soft,half_.x+.04-q.x)*smoothstep(-soft*.4,soft,half_.y+.04-q.y); if(a<=A)continue; vec2 x=(o+r*k).xy;
          vec3 n=normalize(R*vec3(-2.*K*x,1.)); if(n.z<0.)n=-n; float l=dot(n,normalize(vec3(-.4,.8,.45))); vec3 H=normalize(vec3(-.3,.75,1.)); float g=pow(max(dot(n,H),0.),foil?38.:12.);
          col=ink*(.34+.9*max(l,0.)+.25*max(-l,0.))+(foil?ink*4.5+1.2:vec3(.25))*g; if(foil)col+=ink*(.5+.5*sin(n.y*7.+n.x*5.))*.5; A=a; }
        A*=t.a; return vec4(col*t.rgb*A,A);}`,
    }],
    surface: /* glsl */ `${normalOf('confetti')}
    void fx(inout Surface s, vec4 p){ float u=(p.x-.08)*p.z/max(p.x,1e-3); if(u<0.||u>.9)return; vec3 N=confetti_normal(s,.6); float e=exp(-u*8.)*p.y;
      for(int i=0;i<2;i++){vec3 L=vec3((i<1?-1.:1.)*uRelief.z*1.05,-uRelief.w*.8,-.75)-s.world;float r=dot(L,L);s.emit+=s.color*vec3(1.6,1.15,.65)*max(0.,.25+.75*dot(N,L/sqrt(r)))/(.25+r*2.)*e;} }`,
  },
  {
    id: 'fireflies', family: 'weather', label: 'Fireflies', hint: 'Dusk, and small lights that wander', prompt: 'at dusk fireflies wander slowly through the scene, blinking, each one casting a small warm glow on what is near it',
    kick: ({ t }, a) => ({ defocus: 0.1 * a * smooth(0, 0.5, t) }),
    particles: [{
      count: 64, blend: 'add',
      vertex: /* glsl */ `${FLIES}
      void fx(inout Particle q, vec4 h, vec4 p){ if(gl_InstanceID>11)return; vec4 f=fireflies_at(gl_InstanceID,p); q.pos=f.xyz; q.size=vec2(.0052); q.tint=vec4(vec3(1.,.74,.16)*14.,f.w*min(1.,p.y*1.3)); }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float r=length(c);return vec4((t.rgb*exp(-r*r*7.)+vec3(3.,3.2,2.)*exp(-r*r*34.))*smoothstep(1.,.7,r)*t.a,0);}`,
    }, {
      count: 760, blend: 'add',
      vertex: /* glsl */ `void fx(inout Particle q, vec4 h, vec4 p){
        float d=.6+5.*h.z*h.z, t=p.z*(.55+.3*h.w); if(h.w>smoothstep(-.2,.65,p.x))return; vec3 w=vec3((h.x-.5)*(1.25*d+.2),(h.y-.62)*(.8*d+.15),-d);
        w+=vec3(sin(t*.9+h.y*40.)+.45*sin(t*2.3+h.x*50.),.6*sin(t*1.1+h.x*30.)+.3*sin(t*2.7+h.z*50.),cos(t*.8+h.w*40.))*.085*(1.+.2*d); float b=pow(max(0.,sin(p.z*(.9+.9*h.x)+h.y*60.)),2.2);
        q.pos=w; q.size=vec2(.0019+.0014*h.x)*(1.+.14*d); q.tint=vec4(mix(vec3(1.,.68,.14),vec3(.8,.95,.2),h.y)*9.,b*.95*min(1.,p.y*1.3)); }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float r=length(c);return vec4(t.rgb*exp(-r*r*4.)*smoothstep(1.,.7,r)*t.a,0);}`,
    }],
    surface: /* glsl */ `${normalOf('fireflies')}${duskOf('fireflies')}${paintOf('fireflies')}${FLIES}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.55,p.x), sky=smoothstep(.002,.0004,s.disp); vec3 N=fireflies_normal(s,1.1), A=fireflies_paint(s), e=vec3(0); s.color=fireflies_dusk(s,.86*g);
      for(int i=0;i<12;i++){vec4 f=fireflies_at(i,p);vec3 L=f.xyz-s.world;float r=dot(L,L);e+=vec3(1.,.8,.22)*f.w*(.2+.8*max(0.,dot(N,L/sqrt(r+1e-5))))/(.0022+r);}
      s.emit+=A*e*.021*min(1.,p.y*1.3)*(1.-sky);
    }`,
    screen: /* glsl */ `void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65); float g=p.y*smoothstep(0.,.7,p.x), d=min(1./s.iz,9.), y=s.world.y; float n=fbm(vec3(s.ray.xy*vec2(2.,4.)+vec2(p.z*.03,0),d*.3-p.z*.04)); c=mix(c,vec3(.05,.085,.13),g*(1.-exp(-max(0.,d-.8)*.16))*smoothstep(.5,-.3,y/max(d,.5))*(.25+.9*n)*.8); }`,
  },
  {
    id: 'bubbles', family: 'weather', label: 'Soap bubbles', hint: 'Drift up, mirror the room, pop', prompt: 'iridescent soap bubbles float upward through the scene, thin-film rainbow colours, each reflecting its surroundings, some pop',
    particles: [{
      count: 240, blend: 'alpha',
      vertex: /* glsl */ `void fx(inout Particle q, vec4 h, vec4 p){
        float k=(float(gl_InstanceID)+.5)/uCount, d=.34+2.9*pow(1.-k,2.1), t=p.z, by=d*.5+.3, v=.055+.06*h.w, x=h.y+t*v/(2.*by), n=floor(x), f=x-n; vec4 r=h14(float(gl_InstanceID)*6.1+n*11.3+p.w); if(r.w>.5+.5*smoothstep(0.,.5,p.x))return;
        float pop=mix(.45,1.25,r.z), u=(f-pop)*2.*by/v/.16; if(u>1.)return; float sz=mix(.014,.072,r.x*r.x*r.x)*(1.+.12*d)*mix(.5,1.,smoothstep(.35,.95,d)); vec3 w=vec3((r.y-.5)*(1.3*d+.3)+t*.02,(f-.5)*2.*by,-d);
        w+=vec3(sin(t*.7+h.x*30.)+.4*sin(t*1.6+h.z*30.),.35*sin(t*.9+h.y*30.),cos(t*.6+h.x*20.))*.055; float wob=.035*sin(t*(3.+2.*h.x)+h.y*20.)*smoothstep(.02,.045,sz);
        q.pos=w; q.size=sz*vec2(1.+wob,1.-wob)*(1.+.12*max(u,0.)); q.spin=.3*sin(t*.5+h.x*9.); q.tint=vec4(1.,1.,1.,min(1.,p.y*1.4)); q.data=vec4(r.x*40.,max(u,0.),t*.16+r.z*9.,r.y);
      }`,
      fragment: /* glsl */ `uniform sampler2D uFront;
      vec3 bubbles_env(vec2 v,float lod){return expand(toLinear(textureLod(uFront,clamp(.5+v*vec2(1,-1),.02,.98),lod).rgb));}
      vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){
        float r=length(c), edge=smoothstep(1.,.965,r); if(r>=1.)return vec4(0); float z=sqrt(1.-r*r), F=pow(1.-z,2.6); vec3 n=vec3(c,z);
        vec2 q=c*1.3+d.x; float s=vnoise(q*1.3+d.z)+.5*vnoise(q*3.1-d.z*1.7), th=.62-.34*c.y+.42*s+.25*vnoise(vec2(q.x*2.+s*2.,q.y*7.+s*3.)); th*=mix(1.25,.72,z);
        vec3 film=.5-.5*cos(TAU*th*vec3(1.54,1.89,2.22)*1.5); film=mix(vec3(luma(film)),film,.8); vec3 R=reflect(vec3(0,0,-1),n);
        vec3 a=bubbles_env(R.xy*.48/(1.+max(R.z,0.)*.6),3.2), b=bubbles_env(-c*(.5-.14*z),3.4), m=expand(toLinear(textureLod(uFront,vec2(.5),12.).rgb));
        vec3 col=(a*(.07+.95*F)+b*(.05+.4*F)+m*(.03+.6*F))*mix(vec3(.6),film*1.8,.78);
        float h1=smoothstep(.09,.02,length((c-vec2(-.5,.58))*mat2(.77,.64,-.64,.77)*vec2(.55,1.5))), h2=smoothstep(.07,.015,length((c-vec2(.47,-.6))*mat2(.77,.64,-.64,.77)*vec2(.5,1.5))); col+=(h1*2.2+h2*.9)*(m*1.6+.35)*mix(vec3(1),film,.35);
        float gone=d.y>0.?smoothstep(d.y*1.5-.2,d.y*1.5,vnoise(c*5.+d.x)*.5+(c.y*-.5+.5)*.9):1.; float al=(.045+.42*F)*edge*gone*t.a; col*=edge*gone*t.a; 
        if(d.y>0.){float a0=atan(c.y,c.x),k=floor(a0*4.+.5)/4.;col+=m*2.*smoothstep(.05,.0,length(c-vec2(cos(k),sin(k))*(.72+.25*d.y)))*(1.-d.y);}
        return vec4(col,al);}`,
    }],
  },
  {
    id: 'fog', family: 'weather', label: 'Fog bank', hint: 'Rolls in from the back', prompt: 'a dense fog bank rolls in from the background along the ground, swallowing the scene layer by layer',
    screen: /* glsl */ `${grainOf('fog')}${PHOTO}${ambient('fog')}${airOf('fog')}
    float fog_density(vec3 w,float front,float rise,float base,vec4 p,out float n){
      float z=-w.z; vec3 q=w*vec3(1.5,2.3,1.5)/(1.+.1*z)+vec3(p.z*.1,-p.z*.05,-p.z*.22)+p.w;
      n=vnoise(q)*.62+vnoise(q*2.63+vec3(p.z*.12,0,3.))*.38; float y=(w.y-base)/(rise*(.45+.42*z));
      return smoothstep(-.5,.9,(z-front)/(.35+.3*front)+(n-.5)*2.6)*smoothstep(.22,.72,n+.3-.42*max(y,0.))*exp(-max(0.,y)*.9);
    }
    void fx(inout vec3 c, Screen s, vec4 p){
      vec3 V=s.world-uEye; float T=min(length(V),15.), j=fog_grain(p.z), t0=.12, sum=0., lit=0., n; vec3 rd=s.ray;
      float go=1.-pow(1.-min(p.x*1.04,1.),1.5), front=.5+12.*pow(1.-go,2.4), rise=mix(.4,1.35,go), base=-(uBox.w-.5)*2.*uRelief.w-.04;
      float a=t0, n0=max(.12,min(front-1.6-.5*front,T)), k=pow(max(T,n0+.01)/n0,1./14.); a=n0;
      for(int i=0;i<14;i++){ float b=a*k, m=mix(a,b,j); vec3 w=uEye+rd*m;
        float d=fog_density(w,front,rise,base,p,n)*(b-a)*p.y*1.75, tr=exp(-sum); float e=1.-exp(-d); sum+=d; lit+=tr*e*(.3+1.9*n*n); a=b; }
      vec2 uv=.5+rd.xy/max(-rd.z,.1)/uRelief.zw*vec2(.5,-.5); vec3 A=fog_mean()*fog_air(), L=fog_around(clamp(uv,.06,.94),7.)*fog_air();
      vec3 col=mix(vec3(luma(A)),A,.6)*.55+L*.75; col=mix(vec3(luma(col)),col,.75)*vec3(.97,1.,1.05)*1.35+.012;
      float al=1.-exp(-sum); c=mix(c,col*lit/max(al,.001),al*.985);
    }`,
  },
  {
    id: 'rays', family: 'light', label: 'God rays', hint: 'Sun breaks through from behind', prompt: 'volumetric god rays break through haze from above and behind, shafts of light carve around the subject',
    surface: /* glsl */ `${normalOf('rays')}${SUN('rays')}${paintOf('rays')}${rimOf('rays')}${dayOf('rays')}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.7,p.x), sky=smoothstep(.002,.0004,s.disp); vec3 N=rays_normal(s,1.2), Q=rays_sun(), L=normalize(Q-s.world), P=rays_paint(s); float b=rays_gobo(s.world,Q,p.z);
      vec2 a=vec2(.5)+vec2(.5,-.5)*Q.xy/-Q.z/uRelief.zw-s.uv; s.color*=mix(vec3(1),vec3(.22,.26,.34)*mix(2.4,1.,rays_day()),g*.85);
      s.color+=P*vec3(2.9,2.2,1.35)*max(0.,dot(N,L))*(.1+1.15*b)*g*(1.-sky)+vec3(3.,2.3,1.4)*rays_rim(s,normalize(a),.014)*(.2+1.5*P)*(.25+.75*b)*g;
    }`,
    screen: /* glsl */ `${grainOf('rays')}${PHOTO}${SUN('rays')}
    void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.7,p.x), T=min(length(s.world-uEye),6.5), j=rays_grain(p.z), a=0.; vec3 Q=rays_sun();
      for(int i=0;i<18;i++){ float k=(float(i)+j)/18., t=.1+(T-.1)*k*k; vec3 w=uEye+s.ray*t, D=Q-w; float r=length(D); D/=r; float b=rays_gobo(w,Q,p.z);
        vec3 q=screenOf(w+D*min(r,1.6)*(.04+.5*fract(j+float(i)*.618))); if(q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.){float z=dataAt(q.xy).r/q.z;b*=1.-smoothstep(1.03,1.12,z)*smoothstep(3.2,2.,z);}
        a+=b*(.22+1.5*pow(max(0.,dot(s.ray,D)),6.))*2.*k/(1.+.035*r*r); }
      a*=T/18.; c+=vec3(1.5,1.15,.7)*a*g*mix(.26,.46,smoothstep(.02,.2,luma(toLinear(textureLod(uFront,vec2(.5),12.).rgb)))); c=mix(c,c*vec3(1.03,1.,.94),g);
    }`,
  },
  {
    id: 'relight', family: 'light', label: 'Orbiting key', hint: 'A lamp circles the scene', prompt: 'the room goes dark and a single warm key light travels around the subject, real shadows sweep across the scene',
    surface: /* glsl */ `${grainOf('relight')}${normalOf('relight')}${KEY('relight')}${photoOf('relight')}${shadowOf('relight')}${paintOf('relight')}${rimOf('relight')}${dayOf('relight')}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.3,p.x), sky=smoothstep(.002,.0004,s.disp); vec3 N=relight_normal(s,1.5), K=relight_key(p), D=K-s.world, P=relight_paint(s), V=normalize(uEye-s.world); float r2=dot(D,D); vec3 L=D/sqrt(r2);
      float nl=smoothstep(-.06,1.1,dot(N,L))*1.05, sh=relight_shadow(s,N,L,min(sqrt(r2),.8),relight_grain(p.z)), sp=pow(max(0.,dot(N,normalize(L+V))),26.)*(.25+s.luma);
      vec2 a=relight_photo(vec3(K.xy,min(K.z,-.1)))-s.uv; float back=smoothstep(.1,-.45,K.z-uSubject.z), e=1./(.13+r2);
      s.color*=mix(vec3(1),vec3(.06,.07,.095)*mix(2.6,1.,relight_day()),g); s.color+=vec3(1.,.8,.55)*(P*nl*1.55+sp*.55)*sh*e*g*(1.-.85*sky)+vec3(1.,.8,.55)*relight_rim(s,normalize(a+1e-4),.022)*(.3+P)*back*e*3.2*g;
    }`,
    screen: /* glsl */ `${KEY('relight')}
    void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65); float g=p.y*smoothstep(0.,.3,p.x), T=length(s.world-uEye); vec3 o=relight_key(p)-uEye; float b=dot(o,s.ray), h=sqrt(max(dot(o,o)-b*b,0.)+.0009);
      c+=vec3(1.,.77,.5)*(atan((T-b)/h)+atan(b/h))/h*.021*g; }`,
  },
  {
    id: 'lightning', family: 'light', label: 'Lightning', hint: 'Three strikes behind the subject', prompt: 'the sky turns black and branching lightning strikes three times behind the subject, each flash lights every edge in the scene',
    exposure: (t, a) => 1 - 0.12 * a * smooth(0, 0.18, t),
    surface: /* glsl */ `${normalOf('lightning')}${BOLT('lightning')}${rimOf('lightning')}${dayOf('lightning')}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.2,p.x), sky=smoothstep(.002,.0004,s.disp); vec3 B=lightning_now(p), N=lightning_normal(s,1.2); vec2 v=(s.uv-.5)*vec2(2,-2)*uRelief.zw; float l=luma(s.color), day=lightning_day();
      vec3 base=s.color; s.color=mix(vec3(l),s.color,mix(1.,.45,g))*mix(vec3(1),vec3(.1,.13,.19)*mix(3.,1.,day),g);
      if(sky>0.){ vec2 q=v*vec2(2.1,4.6)+vec2(p.z*.05,0); float a=fbm(q+p.w), b=fbm(q*1.6+2.*a-vec2(p.z*.04,0)); vec3 cloud=mix(vec3(.02,.025,.04),vec3(.15,.18,.25),smoothstep(.3,.8,b))*mix(.4,1.,day);
      vec2 c=(v-vec2(B.x,.2))*vec2(1.,1.25); cloud+=B.y*vec3(1.25,1.45,2.3)*(exp(-dot(c,c)*9.)*(.25+1.7*b*b)+.12*b); s.color=mix(s.color,cloud+s.color*.5,sky*g*.85); }
      vec3 L=normalize(vec3(B.x*6.,2.4,-4.)-s.world*vec3(1,1,.3)); float nl=mix(.45,max(0.,dot(N,normalize(L+vec3(0,0,.55)))),smoothstep(.08,.4,s.iz));
      s.color+=compress(base)*vec3(1.35,1.7,2.7)*B.y*(nl*.36+.03)*(1.-sky)+vec3(2.9,3.5,5.2)*B.y*lightning_rim(s,normalize(vec2(B.x,-.28)-vec2(v.x,-v.y)),.02)*(.3+compress(base));
      vec3 R=reflect(normalize(s.world-uEye),normalize(mix(N,vec3(0,1,0),.97)));
      if(B.y>.01&&N.y>.9&&R.z<-.1){vec2 o=9./vec2(textureSize(uFront,0)); float e=0.; for(int i=0;i<6;i++)e=max(e,abs(s.luma-luma(textureLod(uFront,s.uv+o*vec2(cos(float(i)*1.05),sin(float(i)*1.05))*(1.+float(i&1)),1.).rgb))); float calm=smoothstep(.06,.02,e)*smoothstep(.9,.99,N.y)*(1.-sky); vec2 r=R.xy/-R.z; r.x+=.006*sin(s.world.z*90.)*(vnoise(s.world.xz*12.)-.3); if(calm>.01)s.color+=lightning_bolt(r,B,p)*.16*calm*p.y;}
    }`,
    screen: /* glsl */ `${BOLT('lightning')}
    void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
      vec3 B=lightning_now(p); if(B.z<-.5)return; vec3 w=vec3(s.ray.xy/max(-s.ray.z,.1),0); vec2 eye=uEye.xy/9.; float d=1./s.iz, hide=smoothstep(.05,.018,(-1./min(s.world.z,-.05)-1.)/uRelief.x+uRelief.y); w.xy+=eye;
      c+=lightning_bolt(w.xy,B,p)*hide*p.y; c+=vec3(.16,.19,.3)*B.y*(1.-exp(-d*.09));
    }`,
  },
  {
    id: 'neon', family: 'light', label: 'Neon sweep', hint: 'Magenta left, cyan right, wet floor', prompt: 'night, magenta and cyan neon tubes sweep past on both sides, colour rakes across every surface and mirrors in the wet ground',
    surface: /* glsl */ `${normalOf('neon')}${TUBES}${duskOf('neon')}${paintOf('neon')}${rimOf('neon', 2)}${photoOf('neon')}${mirrorOf('neon')}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.3,p.x), sky=smoothstep(.002,.0004,s.disp); vec3 G=neon_solid(s), N=neon_bump(s,G,1.4), P=neon_paint(s), V=normalize(s.world-uEye), e=vec3(0), m=vec3(0); s.color=neon_dusk(s,.9*g);
      float up=smoothstep(.8,.97,G.y)*smoothstep(-.05,-.13,s.world.y-uEye.y)*(1.-sky), wet=up*(.45+.55*smoothstep(.62,.38,fbm(vec3(s.world.xz*2.1,p.w)))); vec3 M=normalize(mix(G,vec3(0,1,0),up*.93)+up*vec3(vnoise(s.world.xz*26.)-.5,0,vnoise(s.world.xz*23.+9.)-.5)*.07), R=reflect(V,M);
      for(int i=0;i<6;i++){ vec3 o,col; neon_tube(i,p,o,col); vec3 w=s.world; w.y=clamp(w.y,o.y-.42,o.y+.42); vec3 D=vec3(o.xy,o.z)-vec3(0); D.y=w.y; D-=s.world; float r=length(D); D/=r; e+=col*(max(0.,dot(N,D))*.9+.1)/(.1+r*r*1.5);
        float t=max(0.,dot(o.xz-s.world.xz,R.xz)/max(dot(R.xz,R.xz),1e-3)); vec3 h=s.world+R*t; float dx=length(h.xz-o.xz), q=(mix(.06,.012,min(wet*3.,1.))+.1*t*mix(.18,1.,1.-wet)), y=smoothstep(.5,.34,abs(h.y-o.y)); m+=col*exp(-dx*dx/(q*q)*.35)*y*(.02/q)*step(.001,t); }
      float F=.04+.96*pow(1.-max(0.,dot(-V,M)),4.); if(wet>.03)s.color=mix(s.color,neon_mirror(s.world,R,3.4)*.09,clamp(wet*F*1.3*g,0.,.9));
      s.emit+=g*(1.-sky)*(P*e*.5+m*(F*(.35+2.4*wet)+.03)*2.6); vec3 l=vec3(0),c; vec3 o; neon_tube(0,p,o,c); s.emit+=g*(neon_rim(s,vec2(-1,-.15),.01)*vec3(2.6,.12,1.5)+neon_rim(s,vec2(1,-.15),.01)*vec3(.06,1.7,2.3))*(.3+P);
    }`,
    screen: /* glsl */ `${TUBES}
    void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.3,p.x), T=length(s.world-uEye), d=1./s.iz; vec3 add=vec3(0);
      for(int i=0;i<6;i++){ vec3 o,col; neon_tube(i,p,o,col); vec3 O=o-uEye; vec2 r=s.ray.xz; float rr=max(dot(r,r),1e-4), t=max(.02,dot(O.xz,r)/rr); vec3 h=s.ray*t; float D=length(h.xz-O.xz), ey=abs(h.y-O.y)-.42; D=length(vec2(D,max(ey,0.))); float see=smoothstep(-.06,.03,T-t);
        add+=see*(mix(col,vec3(1.3)*max(col.r,col.b),.6)*9.*smoothstep(.0085,.005,D)+col*2.2*smoothstep(.016,.007,D)); add+=col*(atan((T-t)/(D+.02))+1.5)/(D+.03)*.0075*smoothstep(.55,.0,ey); }
      c+=add*g; c+=(vec3(.16,.012,.1)*smoothstep(.5,0.,s.uv.x)+vec3(.006,.09,.13)*smoothstep(.5,1.,s.uv.x))*(1.-exp(-d*.16))*g;
    }`,
  },
  {
    id: 'police', family: 'light', label: 'Police lights', hint: 'Red and blue beacons turn in haze', prompt: 'night scene lit by rotating red and blue police beacons, beams sweep through haze and rake across every surface',
    surface: /* glsl */ `${grainOf('police')}${normalOf('police')}${BEACON}${duskOf('police')}${paintOf('police')}${rimOf('police', 2)}${photoOf('police')}${shadowOf('police', 5)}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.25,p.x), sky=smoothstep(.002,.0004,s.disp); vec3 N=police_normal(s,1.4), P=police_paint(s), V=normalize(uEye-s.world); s.color=police_dusk(s,1.2*g); float up=smoothstep(.6,.9,N.y);
      for(int i=0;i<2;i++){ vec3 o,c; police_lamp(i,o,c); vec3 D=o-s.world; float r=length(D); D/=r; float b=police_beam(-D,i,p.z), sh=police_shadow(s,N,D,min(r,.8),police_grain(p.z)), sp=pow(max(0.,dot(normalize(mix(N,vec3(0,1,0),up*.8)),normalize(D+V))),22.);
        s.emit+=c*g*(1.-.9*sky)*((b*6.+.05)*(max(0.,dot(N,D))*.92+.08)*P*sh+b*sp*2.2*sh)/(.35+r*r)+c*g*police_rim(s,normalize(police_photo(vec3(o.xy,-.9))-s.uv),.02)*(b*3.4+.08)*(.35+P); }
    }`,
    screen: /* glsl */ `${BEACON}
    void fx(inout vec3 c, Screen s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.25,p.x), T=length(s.world-uEye); vec3 a=vec3(0), o, k;
      for(int i=0;i<2;i++){ police_lamp(i,o,k); vec3 O=o-uEye; vec2 B=police_aim(i,p.z), v=s.ray.xz; float x=v.x*B.y-v.y*B.x, sn=max(abs(x),.07)*(x<0.?-1.:1.), t=(O.x*B.y-O.z*B.x)/sn; vec3 h=s.ray*t-O; float r=abs(dot(h.xz,B));
        if(t>0.){ float w=.016+.042*r, n=.3+1.3*fbm(vec3((uEye+s.ray*t)*vec3(2.2,3.4,2.2)+vec3(p.z*.22,-p.z*.06,p.z*.1))); a+=k*n*exp(-h.y*h.y/(.008+.075*r*r))*w/abs(sn)/(.07+r*r*.9)*exp(-r*r*.03)*smoothstep(0.,.14,abs(x))*smoothstep(-w,w,T-t)*smoothstep(0.,.12,t); }
        float b=dot(O,s.ray), d=sqrt(max(dot(O,O)-b*b,0.)+.002); a+=k*(atan((T-b)/d)+atan(b/d))/d*.0055*(.5+3.*police_beam(normalize(uEye+s.ray*max(b,.1)-o),i,p.z)); }
      c+=a*1.9*g;
    }`,
  },
  {
    id: 'nightfall', family: 'light', label: 'Nightfall', hint: 'Day drains away, the lamps stay on', prompt: 'time lapse from day to night in one shot, the sky deepens to blue-black with stars, windows and lamps keep glowing, moonlight rims the edges',
    surface: /* glsl */ `${grainOf('nightfall')}${normalOf('nightfall')}${ambient('nightfall')}${duskOf('nightfall')}${paintOf('nightfall')}${rimOf('nightfall')}${photoOf('nightfall')}${shadowOf('nightfall', 7)}
    void fx(inout Surface s, vec4 p){ p.y=pow(p.y,.65);
      float g=p.y*smoothstep(0.,.9,p.x), gold=p.y*smoothstep(0.,.3,p.x)*smoothstep(.72,.35,p.x), sky=smoothstep(.002,.0004,s.disp), day=nightfall_day(); vec3 N=nightfall_normal(s,1.3), P=nightfall_paint(s), c0=s.color; vec2 v=(s.uv-.5)*vec2(2,-2)*uRelief.zw; float lamp=nightfall_lamp(s)*(1.-sky);
      float blue=p.y*smoothstep(.25,.5,p.x)*smoothstep(1.,.6,p.x); s.color*=mix(vec3(1),vec3(1.3,.8,.5),gold*.8)*mix(vec3(1),vec3(.78,.74,1.3),blue*.8); s.color=nightfall_dusk(s,g); vec3 deep=mix(vec3(.006,.012,.034),vec3(.04,.07,.15),smoothstep(.28,-.12,v.y)); s.color=mix(s.color,deep*(.6+1.1*compress(c0).g),smoothstep(.1,.01,s.disp)*(1.-sky)*.8*g*day); /* moonlit mist, so that what is near stands out against what is far */ s.color=mix(s.color,vec3(.05,.085,.175)*(.65+.7*compress(c0).g),smoothstep(.8,.12,s.iz)*(1.-sky)*.62*g*g*day);
      if(sky>0.){ float l=compress(c0).g, h=smoothstep(.28,-.12,v.y); deep*=.5+1.1*l; deep+=vec3(.36,.13,.045)*h*h*h*smoothstep(1.,.55,g)*smoothstep(.2,.6,g); s.color=mix(s.color,deep,sky*g*g*day);
        vec2 q=v*190.; vec2 i=floor(q); vec2 r=h22(i); float m=h21(i+41.); vec2 f=q-i-.2-.6*r; float star=step(.985-.05*fbm(v*3.+p.w),m)*exp(-dot(f,f)*mix(60.,16.,fract(m*91.)))*(.25+3.2*pow(fract(m*57.),5.))*(.75+.25*sin(p.z*(3.+5.*r.x)+r.y*50.));
        s.emit+=sky*star*vec3(.8,.9,1.1)*smoothstep(.6,1.,g)*day*mix(.3,1.,smoothstep(.95,.3,l))*smoothstep(-.1,.15,v.y)*1.5; }
      vec3 L=normalize(vec3(-.62,.72,-.18)); float sh=nightfall_shadow(s,N,L,.7,nightfall_grain(p.z)), m=smoothstep(.35,1.,g)*mix(.5,1.,day);
      s.color+=(P*(pow(max(0.,dot(N,L)*.75+.25),1.6)*.5*(.45+.55*sh)*smoothstep(.1,.45,s.iz))+nightfall_rim(s,normalize(vec2(-.62,-.72)),.016)*(.2+.9*P)*2.3)*vec3(.5,.74,1.2)*1.5*m*(.3+.7*smoothstep(.01,.12,s.disp))*(1.-sky);
      s.color=mix(s.color,c0*mix(vec3(1),vec3(1.35,1.,.62),.7*g),lamp*g); s.emit+=c0*vec3(1.3,.85,.42)*lamp*g*.8;
      vec3 b=nightfall_around(s.uv,6.); s.color+=P*vec3(1.1,.62,.26)*smoothstep(.25,.8,luma(b))*g*(1.-day)*.3;
    }`,
  },
];
