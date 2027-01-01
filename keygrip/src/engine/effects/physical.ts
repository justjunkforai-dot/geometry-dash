import type { Effect } from './types.ts';

/* Shared GLSL. Effects can be stacked in one shader, so every helper carries the id of the effect that owns it. */

/** A street or a landscape may have no subject; the renderer then reports this stand-in box, and the whole near scene takes the part. */
const bare = (id: string) => /* glsl */ `
bool ${id}_bare(){return length(uBox-vec4(.3,.3,.7,.85))<.001;}
vec4 ${id}_box(){return ${id}_bare()?vec4(0,0,1,1):uBox;}
`;

const relief = (id: string) => /* glsl */ `${bare(id)}
/* Never finer than the screen can show, or the relief turns to sparkle. */
float ${id}_lod(vec2 uv,float l){vec2 z=vec2(textureSize(uFront,0)),a=dFdx(uv)*z,b=dFdy(uv)*z;return max(0.,max(l+log2(z.x/1024.),.5*log2(max(dot(a,a),dot(b,b))+1e-6)+.6));}
float ${id}_h(vec2 uv,float l){return luma(textureLod(uFront,uv,l).rgb);}
/* Slope of the photo read as a height map, x right and y up. */
vec2 ${id}_grad(vec2 uv,float l){l=${id}_lod(uv,l);vec2 e=exp2(l)/vec2(textureSize(uFront,0));
  return vec2(${id}_h(uv+vec2(e.x,0),l)-${id}_h(uv-vec2(e.x,0),l),${id}_h(uv-vec2(0,e.y),l)-${id}_h(uv+vec2(0,e.y),l))*.5;}
/* Broad surface normal from a ring of depth samples; w is the subject mask, grown to the edge of whatever shares its depth. */
vec4 ${id}_shape(Surface s,float rad){
  vec2 q=padded(s.uv),e=uTexel*rad,gx=vec2(0),gy=vec2(0); vec4 m=textureLod(uMaps,q,0.); float d=m.r,grown=0.;
  for(int i=0;i<8;i++){float a=float(i)*PI*.25+.2;vec2 o=vec2(cos(a),sin(a))*(i%2==0?1.:.6);vec4 t=textureLod(uMaps,q+o*e,0.);
    float k=t.r-d,w=exp(-k*k*2600./rad);gx+=w*vec2(k*o.x,o.x*o.x);gy+=w*vec2(k*o.y,o.y*o.y);if(i%2==1&&o.y>-.3)grown=max(grown,t.a*smoothstep(.17,.09,abs(k)));}
  /* thin parts the mask missed still stand clear of the painted background, in depth and in colour */
  vec4 plate=textureLod(uBack,q,2.5); float differs=length(textureLod(uFront,s.uv,2.5).rgb-plate.rgb);
  if(m.a<.6){float solid=smoothstep(.05,.12,m.r-m.g)*smoothstep(.1,.22,differs);if(solid>0.)for(int i=0;i<4;i++){float a=float(i)*PI*.5+.5;grown=max(grown,solid*textureLod(uMaps,q+vec2(cos(a),sin(a))*uTexel*26.,0.).a);}}
  vec2 g=vec2(gx.x/max(gx.y,.05),gy.x/max(gy.y,.05)),st=e/uInner; vec3 P=placeAt(s.uv,izOf(d));
  vec3 n=normalize(cross(placeAt(s.uv+vec2(0,st.y),izOf(d+g.y))-P,placeAt(s.uv+vec2(st.x,0),izOf(d+g.x))-P));
  if(dot(n,P)>0.)n=-n; float mask=max(m.a,grown*smoothstep(.75,.5,n.y));
  if(${id}_bare())return vec4(n,smoothstep(.22,.4,s.iz));
  /* feet often carry the depth of the ground they stand on; they still face us */
  n=normalize(mix(n,vec3(n.x,-.15,.9),smoothstep(.2,.55,n.y)*smoothstep(.65,.8,(s.uv.y-uBox.y)/(uBox.w-uBox.y))*.8));
  /* the sheet tucked in behind the outline is scenery, not subject */
  return vec4(n,smoothstep(.3,.7,mask)*(s.layer>.5?smoothstep(.07,.03,m.r-s.disp):1.-smoothstep(.05,.5,plate.a)));}
bool ${id}_near(Surface s){vec2 a=uBox.xy-.03,b=uBox.zw+.03;return ${id}_bare()||(all(greaterThan(s.uv,a))&&all(lessThan(s.uv,b)));}
`;

const metal = (id: string, blur: number) => /* glsl */ `${relief(id)}
/* The scene without its subject, wrapped around as an environment, plus two studio windows so metal always has something to catch. */
vec3 ${id}_env(vec3 r,float lod,float turn){
  float wide=min(length(fwidth(r)),${blur}); lod=max(lod,log2(wide*420.+1e-4));
  float m=2.*sqrt(max(r.x*r.x+r.y*r.y+(r.z+1.)*(r.z+1.),.02)),w=min(wide*.6,.4); vec2 uv=vec2(.5+r.x/m*1.15+turn*.25,.5-r.y/m*.95);
  vec3 c=expand(toLinear(textureLod(uBack,1.-abs(mod(padded(uv),2.)-1.),lod+log2(float(textureSize(uBack,0).x)/1024.)).rgb));
  float l=luma(c); c=mix(c,vec3(l),.35)*(.25+1.5*smoothstep(.0,.9,l));
  float a=atan(r.x,r.z)+turn*2.2, key=smoothstep(.34+w,.2-w,abs(a+.75))*smoothstep(.12-w,.3+w,r.y)*smoothstep(.95+w,.75-w,r.y)/(1.+w*2.), rim=smoothstep(.16+w,.08-w,abs(a-1.5))*smoothstep(-.5,-.2,r.y)*smoothstep(.8,.5,r.y)/(1.+w*5.);
  c*=(.22+.78*smoothstep(-.42,.05,r.y)+.25*smoothstep(-.3,-.8,r.y))*(1.-.55*smoothstep(.3,.95,r.y));
  c+=vec3(.95,.97,1.)*.16*smoothstep(-.35,.9,r.y+.35*sin(a*2.+1.)); /* even a dark room has a ceiling */
  return c+vec3(1.,.97,.92)*key*4.2+vec3(.85,.93,1.)*rim*2.6;
}`;

/** Sine turbulence folds like a fluid, never lines up with a grid and costs a fraction of value noise. */
const flow = (id: string) => /* glsl */ `
vec3 ${id}_turb(vec3 q,float amp,vec3 drift){float f=1.;for(int i=0;i<4;i++){q+=amp*sin(q.yzx*f+drift*f)/f;q.xz=ROT*q.xz;f*=1.8;}return q;}
float ${id}_gyr(vec3 q){return dot(sin(q),cos(q.zxy))*.333;}
/* Rounded lumps with sharp creases between them, the way smoke and fireballs boil. About -.5..1. */
float ${id}_puff(vec3 q){return abs(${id}_gyr(q))*1.7+abs(${id}_gyr(q.yzx*2.15+1.3))*.85+abs(${id}_gyr(q.zxy*4.7+2.1))*.42+abs(${id}_gyr(q*9.9+.7))*.2-.62;}
`;
/** World point back to photo coordinates, and the front surface found there. */
const photo = (id: string) => /* glsl */ `
vec2 ${id}_uv(vec3 w){return vec2(.5+w.x/max(-w.z,.05)/uRelief.z*.5,.5-w.y/max(-w.z,.05)/uRelief.w*.5);}
vec3 ${id}_ground(){vec2 g=vec2(.5*(uBox.x+uBox.z),min(uBox.w-.015,.97));return placeAt(g,izOf(textureLod(uMaps,padded(g),0.).r));}
`;
/** Seconds since the moment `at` (0..1 through the shot); negative before it. */
const since = (id: string, at: number) => /* glsl */ `float ${id}_age(vec4 p){return p.x<${at}?-1.:p.z*(1.-${at}/max(p.x,.001));}
`;

const smooth01 = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/** At full strength the water passes eye level at about .78 and the lens goes under. */
const floodLevel = (t: number, a: number) => 0.02 + a * (0.36 * smooth01(t / 0.52) + 0.28 * Math.max(0, a * 1.25 - 0.25) * smooth01((t - 0.5) / 0.42));
const FLOOD = /* glsl */ `
/* the same curve as floodLevel, in world height */
float flood_level(vec4 p){
  float a=p.y,v=.02+a*(.36*smoothstep(0.,.52,p.x)+.28*max(0.,a*1.25-.25)*smoothstep(.5,.92,p.x)),tx=uRelief.z,ty=uRelief.w;
  float hy=min(1.,(tx/ty)/(uProj[1][1]/uProj[0][0]))*ty,cy=clamp(uSubject.y,hy-ty,ty-hy);return cy-hy+2.*hy*v;}
/* light focused by ripples: bright lines where two warped waves cancel */
float flood_net(vec2 q,float t){for(int i=0;i<3;i++){q+=.55*sin(q.yx*1.3+vec2(t,-t*.8)+float(i)*1.9);q=ROT*q*1.25;}float a=abs(sin(q.x)+sin(q.y));return pow(clamp(1.-a*.55,0.,1.),5.);}
`;
const BOOM = /* glsl */ `${since('boom', 0.28)}
float boom_radius(float e){return .07+.47*(1.-exp(-e*6.))+.08*e;}
vec3 boom_center(float e){
  /* as far behind the subject as the scene has room for */
  vec2 q=vec2(.5+uSubject.x*.5/uRelief.z,.5-uSubject.y*.5/uRelief.w); float far=1./izOf(max(textureLod(uMaps,padded(q+vec2(.13,-.1)),0.).g,textureLod(uMaps,padded(q+vec2(-.13,-.1)),0.).g));
  return vec3(uSubject.x*.8+.05,uSubject.y+.08+.22*e-.03*e*e,-clamp(far-.12,1.12,1.85));}
`;
const SHOCK = /* glsl */ `${since('shock', 0.3)}${photo('shock')}${flow('shock')}
float shock_radius(float e){return 1.9*(1.-exp(-e*1.5))+.55*e;}
float shock_high(float e){return .06+.12*sqrt(max(e,0.));}
/* positive inside the dust */
float shock_dust(vec3 w,float e,vec4 p,out float n){
  vec3 G=shock_ground(); float r=length((w.xz-G.xz)*vec2(1.,1.1)),R=1.05*(1.-exp(-e*1.9))+.16*e,x=R-r,up=w.y-G.y+.02,top=shock_high(e);
  float body=min(x*.8,min(top*(.12+1.1*exp(-max(x-.1,0.)*3.6))-up,up+.06)); n=0.; if(body<-.2)return body+.08; vec2 o=(w.xz-G.xz)/max(r,.05);
  vec3 k=shock_turb(vec3(w.x-o.x*R*.8,up*1.3-e*.1,w.z-o.y*R*.8)*9.+p.w,.34,vec3(e*.5,-e*.9,1.3)); n=shock_puff(k*1.3); return body+n*(.06+.5*top)-.015;}
float shock_when(float r){return r/2.4+.09*r*r;}
`;
const BURN = /* glsl */ `
/* Signed distance to the burning rim in photo widths: positive is paper still whole, negative is gone. */
float burn_edge(vec2 uv,vec4 p){
  vec2 q=uv*vec2(1.,uRelief.w/uRelief.z); float n=(vnoise(q*4.3+p.w)-.5)*.3+(vnoise(q*11.+3.)-.5)*.14+(vnoise(q*27.+9.)-.5)*.055+(vnoise(q*61.)-.5)*.022;
  return uv.x+n-mix(-.28,1.3,p.x*(.55+.45*p.x))*mix(.45,1.,smoothstep(0.,.7,p.y));}
`;

/** Materials and elements. */
export const PHYSICAL: Effect[] = [
  {
    id: 'freeze', family: 'material', label: 'Deep freeze', hint: 'Frost creeps over everything it touches', prompt: 'ice crystals creep over the subject and then across the ground, freezing everything solid, cold mist drifting low',
    normals: true,
    surface: /* glsl */ `${relief('freeze')}${photo('freeze')}
    mat2 freeze_rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
    /* One frost flower per cell: six feathers of needles at sixty degrees, growing out from a seed. x ice, y needles, zw facet tilt. */
    vec4 freeze_flowers(vec2 x,float grow){
      vec2 n=floor(x),f=fract(x); vec4 o=vec4(0); float top=0.;
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
        vec2 g=vec2(i,j),h=h22(n+g),r=f-g-.5-(h-.5)*.85; float len=length(r),size=.8+.45*h.y,here=grow*size*1.3-len; if(here<=max(top,0.))continue;
        float a=atan(r.y,r.x)+h.x*TAU,k=floor(a/(PI/3.)+.5); a-=k*PI/3.; float side=sign(a); vec2 q=len*vec2(cos(a),abs(sin(a)));
        float from=q.x-q.y*.577, id=h21(n+g)*50.+k*7.+side*3., fine=vnoise(vec2(from*46.+id,q.y*5.)), barb=vnoise(vec2(from*17.+id*2.,q.y*3.));
        float tip=grow*size*1.3*(.72+.5*barb)-from-q.y*.9; if(tip<=0.||from<0.)continue;
        top=here; o=vec4(smoothstep(0.,.04,tip),max(smoothstep(.045,0.,q.y)*(1.-len*.6),smoothstep(.42,.85,barb)*.75+smoothstep(.5,.95,fine)*.5),freeze_rot(k*PI/3.-h.x*TAU+1.05*side)*vec2(barb-.35,fine-.5));
      }
      return o;
    }
    void fx(inout Surface s, vec4 p){
      vec3 n=dot(s.normal,s.world)>0.?-s.normal:s.normal; vec4 b=freeze_near(s)&&!freeze_bare()?freeze_shape(s,8.):vec4(n,0); float m=b.w; n=normalize(mix(n,b.xyz,max(m,.5)));
      vec4 B=freeze_box(); vec2 u=(s.uv-B.xy)/max(B.zw-B.xy,.05); vec3 g=freeze_ground(), w=s.world;
      /* on open ground the exact plane is smoother than measured depth */
      vec3 P=placeAt(s.uv,1.); float t=g.y/min(P.y,-.02); float even=smoothstep(.45,.9,t*s.iz)*smoothstep(1.9,1.2,t*s.iz)*smoothstep(.1,.6,n.y); if(m<.5){vec2 o=uTexel*6.,c=padded(s.uv);
        #define FREEZE_D(x,y) clamp(textureLod(uMaps,c+o*vec2(x,y),0.).r,s.disp-.03,s.disp+.03)
        w=placeAt(s.uv,izOf(.25*(FREEZE_D(1,0)+FREEZE_D(-1,0)+FREEZE_D(0,1)+FREEZE_D(0,-1))));
        w=mix(w,P*t,even);}
      float rough=fbm(w*vec3(5.,5.,3.)+p.w), away=length(vec2(w.x-g.x,min(0.,g.z-w.z)*.9+max(0.,g.z-w.z)*.45));
      float at=m>.5?-.01+.26*(u.y*.7+abs(u.x-.5)*.5):.27+.3*(1.-exp(-away*1.1))+max(0.,w.y-g.y)*.5;
      float age=(p.x-at-(rough-.5)*.18)/.13; if(age<=-.3)return;
      vec2 q=vec2(w.x+.22*w.y,w.z*(1.-m)-w.y); float far=smoothstep(.38,.85,s.iz); n=normalize(mix(vec3(0,.7,.7),n,max(far,.15)));
      vec4 big=freeze_flowers(q*8.+p.w,clamp(age,0.,1.2)), small=freeze_flowers(q*27.+4.7,clamp(age*1.15-.12,0.,1.2));
      float needles=(big.y*.75+small.y*.4)*far, ice=max(max(big.x,small.x*.9)*far,smoothstep(.75,1.25,age))*mix(.45,1.,p.y)*mix(smoothstep(.16,.42,s.iz),1.,m), depth=smoothstep(.3,1.4,age);
      vec2 gr=freeze_grad(s.uv,.8)*3.+freeze_grad(s.uv,2.6)*2.; gr/=1.+length(gr)*.8; float l=freeze_h(s.uv,freeze_lod(s.uv,.8)), scene=.22+1.3*pow(freeze_h(s.uv,7.),1.6);
      vec3 N=normalize(n+vec3((big.zw*.9+small.zw*.5)*far-gr,0.)), V=normalize(w-uEye), L=normalize(vec3(-.4,.75,.5)); float nv=max(dot(-V,N),0.), dif=max(dot(N,L),0.);
      /* clear ice: the photo seen through it, colder and deeper; frost: needles that scatter white, thickest where snow would settle */
      vec3 clear=s.color*vec3(.4,.68,.88)+vec3(.02,.1,.18)*scene*(.6+.8*depth);
      float rime=clamp(needles*.62+mix(.22,.42,m)*smoothstep(.25,.9,n.y)*depth*(.5+rough)+(1.-m)*depth*2.5*(l-freeze_h(s.uv,4.))+.3*depth*(l-.35)+pow(1.-nv,2.5)*.5,0.,.95);
      vec3 c=mix(clear,vec3(.74,.9,1.)*scene*(.35+1.05*dif+.35*l),rime);
      c+=vec3(.05,.3,.55)*scene*depth*pow(1.-dif,2.)*(1.-rime)*.5;
      c+=s.color*smoothstep(1.8,4.2,luma(s.color))*.7; /* lamps shine on through the ice */
      vec3 H=normalize(L-V); float spark=step(.97,h21(floor(q*190.)+floor(dot(V.xy,vec2(90.)))))*exp(-dot(fract(q*190.)-.5,fract(q*190.)-.5)*60.)*needles*(.3+dif);
      c+=scene*(vec3(.9,1.,1.15)*pow(max(dot(N,H),0.),50.)*2.2*far+vec3(1.,1.05,1.2)*spark*12.);
      s.color=mix(s.color*mix(vec3(1),vec3(.72,.88,1.05),clamp(age+.3,0.,1.)*p.y),c,ice);
      s.emit+=vec3(.25,.75,1.2)*scene*smoothstep(.45,0.,abs(age-.35))*needles*ice*.6;
    }`,
    screen: /* glsl */ `${flow('freeze')}
    void fx(inout vec3 c, Screen s, vec4 p){
      float cold=smoothstep(.1,.75,p.x)*p.y, far=min(1./s.iz,4.), sum=0.; vec3 g=placeAt(vec2(.5*(uBox.x+uBox.z),uBox.w),1.);
      c=mix(c,c*vec3(.74,.93,1.12)+vec3(0,.004,.012),.75*cold);
      float jit=h21(s.uv*s.res+fract(p.z)*61.);
      for(int i=0;i<12;i++){float t=mix(.55,min(far,2.6),(float(i)+jit)/12.);vec3 w=uEye+s.ray*t/max(-s.ray.z,.2);if(t>far)break;
        vec3 q=freeze_turb(w*vec3(4.,7.,4.)+vec3(-p.z*.25,0,p.z*.1),.6,vec3(p.z*.25)); float h=w.y-g.y, d=smoothstep(-.1,.7,freeze_gyr(q*1.1)+.35)*exp(-max(h,0.)*9.)*smoothstep(-.25,-.02,h+.12)*exp(-1.2*length(w.xz-g.xz));
        sum+=d;}
      c=mix(c,vec3(.72,.88,1.)*1.1,(1.-exp(-sum*.13*cold)));
    }`,
    particles: [{
      count: 420, blend: 'add',
      vertex: /* glsl */ `void fx(inout Particle q, vec4 h, vec4 p){
        float k=fract(h.w+p.z*.12); vec3 c=vec3(uSubject.x,-.1,-1.); q.pos=c+vec3((h.x-.5)*1.5,(h.y-.5)*.9,(h.z-.5)*1.1)+.05*sin(vec3(1.1,.7,.9)*p.z+h.xyz*40.)+vec3(.08*k,-.1*k,0);
        float tw=pow(max(0.,sin(p.z*(3.+5.*h.w)+h.x*90.)),14.); q.size=vec2(.0011+.0012*h.w); q.tint=vec4(vec3(.75,.95,1.2)*(.5+9.*tw),smoothstep(.15,.6,p.x)*sin(k*PI));
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,.0,length(c));return vec4(t.rgb*a*a*t.a,0);}`,
    }],
  },
  {
    id: 'gold', family: 'material', label: 'Solid gold', hint: 'The subject turns to polished gold', prompt: 'a wave of liquid metal sweeps over the subject and turns it into polished solid gold with sharp reflections of its surroundings',
    surface: /* glsl */ `${metal('gold', 0.16)}
    void fx(inout Surface s, vec4 p){
      vec4 b=gold_near(s)?gold_shape(s,13.):vec4(0,0,1,0); float m=b.w;
      vec4 B=gold_box(); vec2 u=(s.uv-B.xy)/max(B.zw-B.xy,.05);
      float d=mix(-.3,1.35,smoothstep(-.03,.62,p.x))-u.x*.72-(1.-u.y)*.28-(fbm(vec3(u*3.2,p.w))-.5)*.34;
      if(m>.01&&d>-.12){
        float k=smoothstep(0.,.012,d), lip=exp(-max(d,0.)*26.);
        vec2 g=gold_grad(s.uv,.3)*5.+gold_grad(s.uv,1.6)*4.+gold_grad(s.uv,3.4)*2.5; g/=1.+length(g)*.9;
        vec3 V=normalize(s.world-uEye), n=normalize(b.xyz+vec3(-g,0)*1.2+vec3(.7,.25,0)*lip), r=reflect(V,n); float nv=max(dot(-V,n),0.);
        vec3 f0=vec3(1.,.7,.3), F=f0+(1.-f0)*pow(1.-nv,5.), e=gold_env(r,mix(5.4,3.7,p.y),.25*sin(p.x*3.+.6));
        /* the photo's own shading stays as occlusion, and light that bounced twice inside the folds is a deeper gold */
        float lit=gold_h(s.uv,gold_lod(s.uv,0.)), cave=lit/(gold_h(s.uv,5.)+.12), l=luma(e);
        vec3 c=e*F*mix(f0*vec3(1.,.8,.6),vec3(1),smoothstep(.1,2.2,l))*(.3+.8*smoothstep(.2,1.25,cave))+f0*f0*.03+f0*(luma(s.color)*.22+s.color*smoothstep(2.,4.4,luma(s.color))*.7);
        vec3 under=s.color*mix(vec3(1),vec3(1.1,.85,.5),smoothstep(-.12,0.,d));
        s.color=mix(s.color,mix(under,mix(s.color*f0,c,.55+.45*p.y),k),m);
        s.emit+=m*k*lip*vec3(1.6,.8,.2)*(.5+p.y);
      }
      float near=(1.-m)*exp(-2.2*distance(s.world,uSubject))*smoothstep(.2,.8,p.x)*p.y; s.color*=mix(vec3(1),vec3(1.16,1.02,.8),near);
    }`,
  },
  {
    id: 'chrome', family: 'material', label: 'Liquid chrome', hint: 'A living mirror in the subject\'s shape', prompt: 'liquid mercury pours down over the subject until it becomes a rippling chrome mirror reflecting the whole scene',
    surface: /* glsl */ `${metal('chrome', 0.05)}${flow('chrome')}
    void fx(inout Surface s, vec4 p){
      if(!chrome_near(s))return; vec4 b=chrome_shape(s,20.); float m=b.w; if(m<.01)return;
      vec4 B=chrome_box(); vec2 u=(s.uv-B.xy)/max(B.zw-B.xy,.05); float wide=(B.z-B.x)*uRelief.z*2.;
      /* poured from above: fingers run ahead of the sheet */
      float x=u.x*wide*16.+p.w, run=.5*vnoise(vec2(x,1.))+.3*vnoise(vec2(x*2.3,4.))+.25*(fbm(vec3(u*3.,p.w))-.5);
      float d=mix(-.5,1.3,smoothstep(.02,.62,p.x))-u.y+run*.62-.15, k=smoothstep(0.,.01,d); if(d<-.1)return;
      float lip=exp(-max(d,0.)*22.), still=1.-.65*smoothstep(.55,1.,p.x);
      vec3 w=s.world*7.; vec3 t=chrome_turb(w*vec3(1.,.7,1.)+vec3(0,p.z*.5,0),.55,vec3(p.z*.45));
      vec2 rip=vec2(chrome_gyr(t*1.3),chrome_gyr(t.zxy*1.3+2.))*.3*still;
      /* a mirror magnifies every kink, so the slope comes from a whole ring of blurred samples */
      vec2 g=vec2(0),ring=exp2(4.)/1024.*vec2(1.,uRelief.z/uRelief.w); float top=log2(float(textureSize(uFront,0).x)/1024.);
      for(int i=0;i<10;i++){float a=float(i)*TAU/10.;vec2 o=vec2(cos(a),sin(a))*(i%2==0?1.:.55);g+=vec2(o.x,-o.y)*luma(textureLod(uFront,s.uv+o*ring,2.7+top).rgb);} g=g*.9+chrome_grad(s.uv,1.8)*1.3; g/=1.+length(g)*1.1;
      vec3 V=normalize(s.world-uEye),n=normalize(b.xyz*vec3(.85,.85,1.)+vec3(rip-g*1.,0)+vec3(0,-.8,0)*lip), r=reflect(V,n); float nv=max(dot(-V,n),0.);
      vec3 e=chrome_env(r,mix(4.4,3.4,p.y),.3*sin(p.x*2.4+.3)); float l=luma(e); e=mix(vec3(l),e,.8)*smoothstep(-.3,.6,l);
      vec3 c=e*mix(vec3(.66,.7,.76),vec3(1),pow(1.-nv,4.))*1.1+.004+s.color*smoothstep(2.4,4.4,luma(s.color))*.6;
      s.color=mix(s.color,mix(s.color*(1.-.35*smoothstep(-.1,0.,d)),mix(s.color*.5,c,.6+.4*p.y),k),m);
      s.emit+=m*k*lip*vec3(.5,.6,.7)*.8;
    }`,
  },
  {
    id: 'marble', family: 'material', label: 'Marble', hint: 'Skin to stone, veins first', prompt: 'the subject slowly turns to polished white marble with fine grey veins, like a classical statue',
    surface: /* glsl */ `${relief('marble')}${flow('marble')}
    float marble_vein(vec3 q,float w){vec3 t=marble_turb(q,.75,vec3(1.3,2.1,.4));float a=abs(marble_gyr(t)+.35*marble_gyr(t*2.7+1.)+.16*marble_gyr(t*6.1));return smoothstep(w,0.,a);}
    void fx(inout Surface s, vec4 p){
      if(!marble_near(s))return; vec4 b=marble_shape(s,9.); float m=b.w; if(m<.01)return;
      vec4 B=marble_box(); vec2 u=(s.uv-B.xy)/max(B.zw-B.xy,.05); vec3 w=s.world+vec3(p.w*.37,0,0);
      float d=mix(-.3,1.45,smoothstep(-.1,.66,p.x))-(1.-u.y)*.8-abs(u.x-.5)*.3-(fbm(w*6.)-.5)*.5;
      float vein=marble_vein(w*vec3(8.,6.,8.),.2), fine=marble_vein(w.zxy*17.+5.,.13), cloud=fbm(w*9.+3.);
      /* the veins run ahead, the stone closes in behind them */
      float k=max(smoothstep(.0,.05,d),smoothstep(-.28,-.1,d)*max(vein,fine*.6)); if(k<.003)return;
      vec2 g=marble_grad(s.uv,.4)*3.4+marble_grad(s.uv,1.8)*3.2+marble_grad(s.uv,3.6)*2.; g/=1.+length(g)*.7;
      vec3 V=normalize(s.world-uEye),n=normalize(b.xyz+vec3(-g,0)*.95),soft=normalize(b.xyz+vec3(-g,0)*.35),L=normalize(vec3(-.55,.75,.45));
      /* carving: the photo's shading without its paint */
      float lit=marble_h(s.uv,marble_lod(s.uv,.6)), around=marble_h(s.uv,5.2), carve=pow(clamp((lit+.05)/(around+.05),.42,1.7),.75), scene=.72+.75*smoothstep(.05,.75,marble_h(s.uv,7.));
      float dif=max(dot(n,L),0.), wrap=max(dot(soft,L)*.55+.45,0.), sky=.5+.5*n.y;
      vec3 stone=mix(vec3(.9,.88,.84),vec3(.7,.71,.73),.55*cloud); stone=mix(stone,vec3(.2,.21,.25),clamp(vein*.85+fine*.4,0.,.9));
      vec3 c=stone*(vec3(1.,.96,.9)*dif*1.05+vec3(.85,.62,.5)*max(wrap-dif,0.)*.55+vec3(.55,.62,.72)*sky*.42)*mix(.5,1.,smoothstep(.4,1.1,carve))*(.6+.55*carve)*scene*1.25;
      vec3 H=normalize(L-V); float nv=max(dot(-V,n),0.); vec3 r=reflect(V,n);
      c+=(pow(max(dot(n,H),0.),90.)*1.5+pow(max(dot(n,H),0.),14.)*.1)*scene+pow(1.-nv,4.)*vec3(.5,.55,.6)*.5*scene;
      c+=.05*expand(toLinear(textureLod(uFront,vec2(.5+r.x*.3,.35-r.y*.3),4.).rgb));
      float edge=smoothstep(.09,0.,abs(d-.02));
      s.color=mix(s.color,mix(mix(s.color*vec3(luma(c)/(luma(s.color)+.3)),c,.45+.55*p.y),s.color*.3,edge*.55),k*m);
    }`,
  },
  {
    id: 'flood', family: 'element', label: 'Flood', hint: 'Water rises and mirrors the scene', prompt: 'the scene slowly floods, water rising past the subject with realistic reflections, ripples and foam until the lens goes under',
    water: (t, a) => floodLevel(t, a),
    surface: /* glsl */ `${FLOOD}
    void fx(inout Surface s, vec4 p){
      float lv=flood_level(p), h=s.world.y-lv; vec3 w=s.world;
      if(h<.0){float d=-h; vec2 q=w.xz*9.+w.y*4.; float a=flood_net(q,p.z*.9),b=flood_net(q*1.07+.6,p.z*.9+.3); s.color*=exp(-vec3(5.,1.6,1.2)*d); s.color+=s.color*vec3(a*.9+b*.2,a+b*.1,a*.7+b*.6)*2.2*exp(-d*3.);}
      else{float wet=smoothstep(.05,.0,h-.018*fbm(vec3(w.xz*9.,p.w))-.012*sin(w.x*20.+p.z*2.))*smoothstep(.0,.12,p.x); vec3 c=s.color; s.color=mix(c,c*c*.35+c*.34,wet*smoothstep(.07,.3,s.iz)*.8);}
    }`,
    screen: /* glsl */ `${FLOOD}${flow('flood')}${photo('flood')}
    void fx(inout vec3 c, Screen s, vec4 p){
      float lv=flood_level(p), h=s.world.y-lv;
      /* the water sheet starts a little way in front of the lens; close the gap with its own mirror image */
      float hit=uEye.z+(lv-uEye.y)/min(s.ray.y,-1e-4)*s.ray.z; if(uEye.y>lv&&s.ray.y<0.&&hit>-.26&&hit<uEye.z){vec3 E=screenOf(vec3(s.world.x,lv,min(-.27,uEye.z-.03)));c=tap(clamp(vec2(s.uv.x+.01*sin(s.uv.y*60.+p.z*2.),2.*E.y-s.uv.y+.004),.004,.996));h=1.;}
      bool sheet=abs(h)<.0035/max(s.iz,.1)&&s.subject<.01;
      if(sheet&&uEye.y>lv){
        vec2 uv=flood_uv(s.world); vec3 q=flood_turb(vec3(s.world.xz*11.,p.z*.5),.5,vec3(p.z*.6));
        float near=9.; for(int i=0;i<4;i++){float a=float(i)*PI*.5+.6;vec2 o=uv+vec2(cos(a),sin(a))*.006*s.iz;float iz=izOf(textureLod(uMaps,padded(o),0.).r);vec3 P=placeAt(o,iz);near=min(near,abs(1./iz-1./max(-1./s.world.z,.01))+max(0.,lv-P.y)*1.5);}
        float foam=smoothstep(.055,.0,near)*smoothstep(-.1,.5,flood_gyr(q*1.4)+.6*flood_gyr(q*3.1)+.4*flood_gyr(q*7.3)+.3*smoothstep(.02,0.,near));
        c=mix(c,vec3(.95,1.02,1.05)*(.35+luma(tap(vec2(.5,.85)))*.5),foam*.75*smoothstep(.1,.35,s.iz));
      }
      /* the lens itself goes under: everything below the line is seen through water */
      vec3 lens=uEye+s.ray*.09/max(-s.ray.z,.2); float swell=.007*sin(lens.x*60.+p.z*3.1)+.005*sin(lens.x*107.-p.z*4.3)+.01*sin(p.z*1.9), line=lv+swell-lens.y;
      float under=smoothstep(-.0012,.0012,line);
      if(line>-.01){
        vec2 wob=.006*vec2(sin(s.uv.y*23.+p.z*2.2),cos(s.uv.x*19.+p.z*1.7)); vec2 uv=clamp(s.uv+wob,.002,.998); float iz=max(dataAt(uv).r,.05); vec3 w=worldAt(uv,iz), dir=normalize(w-uEye); float far=length(w-uEye);
        float top=dir.y>.001?(lv-uEye.y)/dir.y:1e3, len=min(far,top); bool up=top<far+.02;
        vec3 deep=vec3(.012,.13,.17), sun=vec3(.55,.95,1.); vec3 v=tap(uv)*1.15;
        if(up){ /* the surface from below: a bright window overhead, silver ripples everywhere else */
          vec3 q=flood_turb(vec3((uEye+dir*top).xz*6.,p.z*.5),.7,vec3(p.z*.7)); float n=flood_gyr(q),win=smoothstep(.1,.5,dir.y+.2*n);
          v=mix(v,tap(clamp(uv+.04*vec2(n,flood_gyr(q.zxy+2.)),.002,.998)),.5)*mix(vec3(.75,.95,1.),vec3(1.25,1.4,1.4),win)+sun*(pow(max(0.,flood_gyr(q*1.4)+.35),3.)*.9+.12*win);}
        else{float n=flood_net(w.xz*7.+w.y*3.,p.z*.9);v*=1.+1.6*n*exp(-max(lv-w.y,0.)*2.);}
        v=mix(deep*(1.25+.9*dir.y),v,exp(-vec3(1.5,.52,.42)*len));
        float ray=0.; for(int i=0;i<8;i++){float t=(float(i)+h21(s.uv*s.res))*.14;if(t>len)break;vec3 q=uEye+dir*t;vec2 a=q.xz+(lv-q.y)*vec2(.35,.1);ray+=pow(max(0.,flood_gyr(vec3(a*13.,p.z*.6))+.25),2.)*exp(-(lv-q.y)*1.6);}
        v=(v+sun*ray*.06)*.86; c=mix(c,v,under);
        c=mix(c,vec3(.8,1.05,1.1)*.9,smoothstep(.005,.0,abs(line-.003))*.55); c*=1.-.5*smoothstep(.007,0.,abs(line+.004));
      }
    }`,
    particles: [{
      count: 420, blend: 'add',
      vertex: /* glsl */ `${FLOOD}void fx(inout Particle q, vec4 h, vec4 p){
        float lv=flood_level(p); if(uEye.y>lv+.02){q.tint.a=0.;return;}
        float z=.16+1.3*h.z*h.z,t=p.z*(.1+.16*h.w),y=fract(h.y+t); q.pos=vec3(uEye.x+(h.x-.5)*z*1.4+.01*sin(p.z*5.+h.w*50.),mix(uEye.y-.55*z,min(uEye.y+.55*z,lv),y),uEye.z-z);
        q.size=vec2(.0008+.0036*h.w*h.w*h.w)*(.5+z*.6); q.tint=vec4(vec3(.5,.9,1.),.4);
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float r=length(c),a=smoothstep(1.,.85,r)*(.12+smoothstep(.55,.95,r)*.6)+smoothstep(.35,.1,length(c-vec2(-.35,.4)))*1.6;return vec4(t.rgb*a*t.a,0);}`,
    }],
  },
  {
    id: 'fire', family: 'element', label: 'On fire', hint: 'Flames climb the subject, sparks fly', prompt: 'the subject is engulfed in real flames climbing from the ground up, embers flying, firelight flickering on the surroundings',
    normals: true,
    exposure: (t, a) => 1 - 0.3 * a * smooth01(t / 0.35),
    surface: /* glsl */ `void fx(inout Surface s, vec4 p){
      float on=smoothstep(.02,.4,p.x)*p.y, fl=.78+.22*sin(p.z*11.+sin(p.z*7.3)*2.)*sin(p.z*17.1)+.12*sin(p.z*29.);
      vec3 n=dot(s.normal,s.world)>0.?-s.normal:s.normal; float mid=.5*(uBox.y+uBox.w);
      vec2 a=placeAt(vec2(uBox.x,uBox.w),1.).xy,b=placeAt(uBox.zy,1.).xy; vec3 q=vec3(clamp(s.world.xy,a,mix(a,b,vec2(1.,.8))),uSubject.z), L=q-s.world; L.y+=.06; float d2=dot(L,L);
      float wash=(1.-s.subject*.55)*(.3+.7*max(dot(n,normalize(L)),0.))*fl*on/(.04+d2)*.055;
      s.color*=mix(vec3(1),vec3(.62,.6,.66),on*(1.-clamp(wash*1.5,0.,1.)));
      s.emit+=(s.color*1.6+.02)*vec3(1.,.42,.1)*wash*3.2;
      if(s.subject>.02){float char_=s.subject*on*smoothstep(.35,.75,fbm(s.world*vec3(11.,8.,11.))+.25*smoothstep(mid,uBox.w,s.uv.y)); s.color*=1.-.8*char_; s.emit+=vec3(1.5,.28,.03)*char_*smoothstep(.06,.0,abs(fbm(s.world*34.)-.5))*smoothstep(.45,.75,vnoise(s.world*9.-vec3(0,p.z*.3,0)))*fl;}
    }`,
    screen: /* glsl */ `${bare('fire')}${flow('fire')}${photo('fire')}
    /* with nobody to burn, the ground does */
    bool fire_lit(vec2 q,float line,vec4 p,out float d){vec4 m=textureLod(uMaps,padded(q),0.);d=m.r;if(fire_bare()){float k=(q.x-.5)/.2;m.a=step(k*k,1.)*step(.8-.03*sqrt(max(1.-k*k,0.))*(.8+.25*sin(q.x*47.+p.w)),q.y);}return m.a>.4&&q.y>line+.07*sin(q.x*31.+2.*sin(q.x*13.+p.w));}
    /* Distance straight down to the burning outline, in photo heights; the path sways so flames lean together. */
    float fire_seek(vec2 uv,float reach,vec4 p,out float iz){
      float line=mix(uBox.w+.04,uBox.y-.14,smoothstep(.0,.36,p.x)),last=0.,d,sway=.16*sin(uv.y*9.+p.z*3.1+uv.x*5.); iz=1.;
      for(int i=0;i<6;i++){float k=float(i)/5.,h=reach*k*(.35+.65*k);
        if(fire_lit(uv+h*vec2(sway,1.),line,p,d)){iz=izOf(d);if(i==0)return 0.;for(int j=0;j<4;j++){float mid=.5*(last+h);if(fire_lit(uv+mid*vec2(sway,1.),line,p,d))h=mid;else last=mid;}return h;}
        last=h;}
      return 9.;
    }
    void fx(inout vec3 c, Screen s, vec4 p){
      float size=clamp((uBox.w-uBox.y)*uRelief.w*2.,.12,.7), on=smoothstep(.01,.06,p.x)*(.55+.45*smoothstep(.1,.6,p.x)), high=(size*.34+.13)*mix(.55,1.15,p.y)*(.5+.5*smoothstep(.05,.6,p.x));
      vec3 w=uEye+s.ray*((-1.-uEye.z)/min(s.ray.z,-.05)); vec2 uv=fire_uv(w), pad=vec2(.08,high/(uRelief.w*2.)*1.3);
      if(uv.x<uBox.x-pad.x||uv.x>uBox.z+pad.x||uv.y>uBox.w+.06||uv.y<uBox.y-pad.y)return;
      float f=3.6/max(high,.1), rise=p.z*5.4, low=(uv.y-uBox.y)/(uBox.w-uBox.y), haze=0., soot=0.; vec3 glow=vec3(0);
      for(int j=0;j<3;j++){
        float J=float(j), z=(J-1.)*.05; vec3 v=uEye+s.ray*((-1.+z-uEye.z)/min(s.ray.z,-.05));
        vec3 q=vec3(v.x*f*(1.25+.3*J),v.y*f*.45-rise*(.9+.15*J),J*3.7+p.z*.6+p.w), t=fire_turb(q,.62,vec3(.4,-p.z*1.3,.9));
        float n=fire_gyr(t*1.25)*.62+fire_gyr(t*2.9+1.)*.3+fire_gyr(t*6.3+4.)*.16, strand=1.-abs(fire_gyr(vec3(t.x*2.1,t.y*.9,t.z*1.3)+3.)+.5*fire_gyr(vec3(t.x*5.3,t.y*2.1,t.z*2.)))*2.1;
        vec2 from=uv+vec2(n*.026*(1.+J*.4),0.); float iz,d=fire_seek(from,pad.y,p,iz),side=1.; if(d>8.)continue;
        /* where the outline turns away sideways there is less to burn: the sheet thins out instead of ending in a line */
        if(!fire_bare()&&d>0.){vec2 k=from+vec2(.16*d*sin(from.y*9.+p.z*3.1+from.x*5.),d+.04);side=0.;for(int i=0;i<3;i++)side+=textureLod(uMaps,padded(k+vec2((float(i)-1.)*.021,abs(float(i)-1.)*.015)),0.).a/3.;side=smoothstep(.0,1.,side+.2*n);} d*=uRelief.w*2.;
        float tall=high*(.55+.8*fire_gyr(vec3(q.x*.5,p.z*1.2-v.y*2.,J*5.))+.3*n), x=d/max(tall*(.3+.7*side),.02), body=1.-x+n*(.4+.75*x)-(1.-side)*.6; if(fire_bare()){float k=(v.x/uRelief.z*.5)/.19;body-=k*k*(.5+.9*x)+1.3*smoothstep(.785,.835,uv.y+.01*n);}
        /* on the body itself fire sits in patches that climb and tear off */
        if(d<.0008&&!fire_bare()){float patch_=fire_gyr(vec3(v.x*f*.55+J,v.y*f*.28-rise*.22,J*2.3+p.z*.5))*1.1;body=patch_+n*.9-.2+.2*smoothstep(.6,1.05,low)+.25*smoothstep(.25,.0,low)-.3*(1.-p.y);x=.35;
          body-=.9*(1.-smoothstep(.2,.8,textureLod(uMaps,padded(uv+vec2(n*.02,.03+.02*n)),0.).a));}
        float seen=s.iz<iz-.04?1.:smoothstep(-.02,.02,iz*(1.+z)+.045*J-s.iz), k=smoothstep(.0,.42,body)*seen*on, core=clamp(body,0.,1.2), hot=.5+.5*core*(.45+.55*clamp(strand,0.,1.))-.16*x;
        glow+=heat(hot)*k*mix(.2,.42,clamp(strand,0.,1.)); haze+=k*(.5+.5*core);
        soot+=smoothstep(.8,1.5,x)*smoothstep(2.3,1.2,x)*smoothstep(-.1,.5,n)*seen*on*.2;
      }
      if(haze+soot>.02)c=mix(c,tap(clamp(s.uv+.005*vec2(sin(w.y*70.-p.z*14.),cos(w.x*50.+p.z*9.)),.0,1.)),.7*(1.-clamp(haze*2.,0.,1.)));
      c=c*(1.-clamp(soot,0.,.5))*exp(-haze*.75)+glow*(.6+.5*p.y);
    }`,
    particles: [{
      count: 1600, blend: 'add',
      vertex: /* glsl */ `${bare('fire')}void fx(inout Particle q, vec4 h, vec4 p){
        float life=.7+1.3*h.w,cy=p.z/life+h.x*7.,k=fract(cy); vec4 r=h14(floor(cy)*3.7+h.y*913.+h.z*77.),b=h14(r.w*531.+h.z*19.);
        float line=mix(uBox.w+.04,uBox.y-.14,smoothstep(.0,.36,p.x-k*life*p.x/max(p.z,.01))); vec2 uv=uBox.xy; vec4 m=vec4(0);
        for(int i=0;i<4;i++){uv=mix(uBox.xy,uBox.zw,i==0?r.xy:i==1?r.zw:i==2?b.xy:b.zw);if(fire_bare())uv=vec2(.34+.32*r.x,.79+.03*r.y);m=textureLod(uMaps,padded(uv),0.);if(fire_bare())m.a=1.;if(m.a>.5&&uv.y>line)break;}
        /* most sparks leave from the outline, few from the middle */
        float rim=textureLod(uMaps,padded(uv+vec2((r.x-.5)*.09,-.05)),0.).a; if(m.a<.5||uv.y<line||p.x<.02||((rim>.5||fire_bare())&&b.y>.16)){q.tint.a=0.;return;}
        float t=k*life; vec3 v=vec3((r.z-.5)*.22,.28+.5*b.x*b.x,(b.y-.5)*.25); q.pos=placeAt(uv,izOf(m.r)+.02)+v*t*(1.-.18*t)+.045*t*vec3(sin(t*7.+h.x*40.),sin(t*5.+h.y*40.)*.5,cos(t*6.+h.z*40.));
        q.dir=v+.2*vec3(cos(t*7.+h.x*40.),0,0); q.size=vec2(.0011+.0012*h.y*h.y,.0035+.006*r.y); q.tint=vec4(heat(.95-.6*k)*2.4,smoothstep(0.,.05,k)*(1.-k*k)*(.5+.5*sin(t*40.+h.x*50.)));
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,0.,length(c));return vec4(t.rgb*a*t.a,0);}`,
    }],
  },
  {
    id: 'smoke', family: 'element', label: 'Smoke', hint: 'Dense smoke billows up from behind', prompt: 'thick dark smoke billows up from behind the subject and rolls across the frame, self-shadowed, slow and heavy',
    screen: /* glsl */ `${flow('smoke')}${photo('smoke')}
    /* A rising column that widens, leans with the wind and boils at its surface: positive inside, in world units. */
    float smoke_body(vec3 w,vec3 g,float grow,vec4 p,out float n){
      vec3 q=w-g; float up=max(q.y,0.); q.z+=.55+.35*up; q.x-=.16*up*up+.03*sin(up*5.-p.z*.6); float top=grow*1.25, wide=(.1+.34*pow(up,.8))*(.5+.6*grow)+.08*grow;
      float r=length(vec2(q.x,q.z*.9)), core=min(wide-r,(top-up)*.55+.05); n=0.; if(core<-.35)return core+.05;
      vec3 k=smoke_turb(vec3(q.x,q.y*.9-p.z*.15,q.z)*(6.2-1.2*up)+p.w,.34,vec3(p.z*.16,-p.z*.3,1.1));
      n=smoke_puff(k*1.25); return core+n*(.09+.2*min(up,1.))-.02;
    }
    void fx(inout vec3 c, Screen s, vec4 p){
      vec3 g=smoke_ground(); float grow=smoothstep(-.1,.85,p.x), far=min(1./s.iz,3.), t=.8, keep=1.; if(far<=t)return; vec3 sum=vec3(0);
      vec3 sky=(tap(vec2(.15,.94))+tap(vec2(.5,.95))+tap(vec2(.85,.94)))*.3+.03; sky=max(sky,(tap(vec2(.3,.5))+tap(vec2(.5,.45))+tap(vec2(.7,.5)))*.13); sky=mix(vec3(luma(sky)),sky,.55)/(1.+1.1*luma(sky)); /* dark smoke stays dark under a bright sky */
      t+=h21(s.uv*s.res+fract(p.z*7.)*31.)*.05;
      for(int i=0;i<24;i++){
        if(t>far||keep<.03)break; vec3 w=uEye+s.ray*t/max(-s.ray.z,.2); float n,m,body=smoke_body(w,g,grow,p,n);
        if(body<0.){t+=max(-body*.6,.03);continue;}
        float a=1.-exp(-smoothstep(0.,.06,body)*mix(.4,2.,p.y)), up=smoke_body(w+vec3(-.03,.05,.03),g,grow,p,m), lit=clamp(.24+(body-up)*6.5+.5*n,0.,1.);
        sum+=keep*a*sky*mix(vec3(.035,.035,.045),vec3(.6,.57,.54),lit*(.45+.55*smoothstep(-.1,.9,w.y-g.y))); keep*=1.-a; t+=.035;
      }
      c=c*keep+sum;
      /* what has cooled sinks and drifts past in front */
      vec3 k=smoke_turb(vec3(s.ray.x*5.-p.z*.16,s.ray.y*9.,p.z*.12+p.w),.5,vec3(p.z*.2)); float low=smoothstep(.02,-.3,s.ray.y-.1*smoke_gyr(k))*smoothstep(-.5,.9,smoke_gyr(k*1.3)+.5*smoke_gyr(k*2.9))*smoothstep(.25,1.,p.x)*smoothstep(.5,1.6,1./s.iz+.35);
      c=mix(c,sky*.5,low*.5*p.y);
    }`,
    surface: /* glsl */ `void fx(inout Surface s, vec4 p){float d=distance(s.world*vec3(1.,.6,.7),(uSubject-vec3(0,.1,.35))*vec3(1.,.6,.7));s.color*=1.-.5*p.y*smoothstep(.0,.7,p.x)*exp(-d*1.5);}`,
  },
  {
    id: 'explosion', family: 'element', label: 'Explosion', hint: 'Detonates right behind the subject', prompt: 'a huge explosion detonates behind the subject, fireball rolling into black smoke, debris and sparks flying past the camera, the camera shakes',
    normals: true,
    exposure: (t, a) => { const e = t - 0.28; return e < 0 ? 1 : 1 + 1.6 * a * Math.exp(-e / 0.018) - 0.28 * a * smooth01(e / 0.05) * (1 - 0.6 * smooth01((e - 0.2) / 0.4)); },
    kick: ({ t, s, seed }, a) => {
      const e = s * (1 - 0.28 / Math.max(t, 0.001)); if (t < 0.28) return {};
      const k = a * Math.exp(-e * 2.6), q = (f: number, o: number) => Math.sin(e * f + seed * o) * Math.sin(e * f * 0.63 + o);
      return { push: -0.07 * k * (1 - Math.exp(-e * 30)), yaw: 1.1 * k * q(61, 1.3), pitch: 1.3 * k * q(53, 2.1) + 0.9 * k * Math.exp(-e * 9), roll: 1.8 * k * q(47, 3.7), x: 0.008 * k * q(71, 4.1), y: 0.008 * k * q(67, 5.9) };
    },
    surface: /* glsl */ `${BOOM}${relief('boom')}
    void fx(inout Surface s, vec4 p){
      float e=boom_age(p); if(e<0.)return; vec3 C=boom_center(e), L=C-s.world; float d2=dot(L,L); vec3 n=s.subject>.05?boom_shape(s,10.).xyz:dot(s.normal,s.world)>0.?-s.normal:s.normal;
      float pow_=p.y*(7.*exp(-e*14.)+2.4*exp(-e*1.5)*(.85+.15*sin(e*37.)))*smoothstep(0.,.02,e), face=max(dot(n,normalize(L)),0.);
      /* things between us and the blast only catch it on their rims */
      float rim=pow(1.-max(n.z,0.),2.)*s.subject, lit=(.12+.88*face)*(1.-.8*s.subject)+rim*1.3;
      s.color*=1.-.35*p.y*smoothstep(0.,.1,e)*exp(-e*.5)*(1.-clamp(lit/(.2+d2),0.,1.));
      s.emit+=(s.color+.03)*mix(vec3(1.,.38,.08),vec3(1.,.8,.55),exp(-e*6.))*lit*pow_/(.12+d2)*.75;
    }`,
    displace: /* glsl */ `${BOOM}
    void fx(inout vec3 w, Vertex v, vec4 p){float e=boom_age(p);if(e<0.)return;vec3 C=boom_center(0.),d=placeAt(v.uv,1.)-C/-C.z;d.z=0.;float r=length(d),x=r-e*1.5;vec2 b=smoothstep(.0,.12,.5-abs(v.uv-.5));w-=d/max(r,.1)*w.z*.022*p.y*exp(-x*x*60.)*exp(-e*1.4)*b.x*b.y;}`,
    screen: /* glsl */ `${BOOM}${flow('boom')}
    /* The cloud as a signed field in units of its radius: positive inside, n is the boiling of its surface. */
    float boom_body(vec3 l,float e,float seed,out float n){
      l.xz*=1.+.55*smoothstep(.4,2.2,e)*smoothstep(.1,-1.,l.y); float r=length(l); if(r>1.75){n=0.;return 1.-r;}
      vec3 k=boom_turb(l*(2.5-.45*log(1.+e*2.))+seed,.34,vec3(e*.35,-e*.8,1.7)); n=boom_puff(k*1.55);
      return .8-r+n*.62-.5*smoothstep(1.3,3.4,e);
    }
    void fx(inout vec3 c, Screen s, vec4 p){
      float e=boom_age(p); if(e<0.)return; vec3 C=boom_center(e), rd=s.ray, o=uEye-C; float far=length(s.world-uEye), b=dot(o,rd);
      /* pressure front: a thin shell of dense air bends the light behind it */
      float R=e*2.6+.05, q=b*b-dot(o,o)+R*R; if(q>0.&&R<4.){float t=-b-sqrt(q);if(t<0.)t=-b+sqrt(q);if(t<far){float graze=pow(1.-abs(dot(normalize(o+rd*t),rd)),7.)*exp(-e*2.5)*p.y;c=mix(c,tap(clamp(s.uv-normalize(s.uv-screenOf(C).xy+1e-4)*graze*.07,0.,1.)),step(.003,graze))*(1.+graze*.5);}}
      float rad=boom_radius(e)*mix(.6,1.,p.y), cool=exp(-e*1.25);
      c+=vec3(1.,.9,.7)*14.*exp(-e*34.)*exp(-length(cross(rd,o))*3.2)*p.y*(s.iz>.75?.3:1.);
      q=b*b-dot(o,o)+rad*rad*3.; if(q<0.)return; q=sqrt(q); float t=max(-b-q,.05),end=min(-b+q,far); if(end<=t)return;
      float keep=1.; vec3 sum=vec3(0), sky=(tap(vec2(.1,.95))+tap(vec2(.9,.95))+tap(vec2(.5,.97)))*.2+.02; sky=mix(vec3(luma(sky)),sky,.5);
      t+=h21(s.uv*s.res+fract(p.z*9.)*17.)*.05*rad;
      for(int i=0;i<24;i++){
        if(t>end||keep<.03)break; vec3 l=(uEye+rd*t-C)/rad; float n,body=boom_body(l,e,p.w,n);
        if(body<0.){t+=max(-body*.55,.045)*rad;continue;}
        float m,shade=boom_body(l+vec3(-.07,.13,.07),e,p.w,m), open_=clamp(.42+(body-shade)*2.4,0.,1.)*(.55+.45*smoothstep(-1.,.8,l.y)), dt=.06*rad;
        /* soot rides on the bulges, fire shows in the folds between them and lasts longest underneath */
        float T=cool*(1.+.22*smoothstep(.5,-.8,l.y))-n*(.62+.3*smoothstep(0.,.5,e))-.16*smoothstep(.1,1.,e)+.5*body;
        float a=1.-exp(-smoothstep(0.,.16,body)*dt/rad*mix(14.,26.,p.y)*mix(1.,.5,smoothstep(1.2,3.,e)));
        vec3 ash=sky*mix(vec3(.035,.035,.04),vec3(.5,.48,.46),open_*open_)+vec3(1.,.28,.05)*cool*.25*smoothstep(.6,-.7,l.y);
        sum+=keep*a*(heat(clamp(T,0.,1.12))*smoothstep(.1,.5,T)*1.5+ash*(1.-.8*smoothstep(.3,.8,T))); keep*=1.-a; t+=dt;
      }
      c=c*keep+sum;
    }`,
    particles: [{
      count: 1700, blend: 'add',
      vertex: /* glsl */ `${BOOM}void fx(inout Particle q, vec4 h, vec4 p){
        float e=boom_age(p),life=.5+1.9*h.w*h.w; if(e<0.||e>life){q.tint.a=0.;return;}
        float a=h.x*TAU,u=h.y*1.5-.5; vec3 d=normalize(vec3(cos(a)*sqrt(max(0.,1.-u*u)),u,sin(a)*sqrt(max(0.,1.-u*u)))+.001); vec4 r=h14(h.z*731.+h.x*37.),jet=h14(floor(h.z*11.)*7.3+p.w); d=normalize(d+1.3*(jet.xyz-vec3(.5,.25,.5))*jet.w*2.); float v=(.6+3.4*r.x*r.x*(.4+jet.w))*mix(.6,1.,p.y),drag=1.8;
        float s=(1.-exp(-drag*e))/drag; q.pos=boom_center(0.)+d*(.08+v*s)+vec3(0,-.55*e*e,0)+.02*e*sin(h.xyz*50.+e*6.); q.dir=d*v*exp(-drag*e)+vec3(0,-1.1*e,0);
        float k=e/life; q.size=vec2(.0012+.0018*r.y,.004+.016*exp(-e*3.)); q.tint=vec4(heat(1.15-.85*k)*3.2,(1.-k)*(.6+.4*sin(e*50.+h.x*90.)));
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,0.,length(c));return vec4(t.rgb*a*t.a,0);}`,
    }, {
      count: 420, blend: 'alpha',
      vertex: /* glsl */ `${BOOM}void fx(inout Particle q, vec4 h, vec4 p){
        float e=boom_age(p); if(e<0.||e>3.){q.tint.a=0.;return;} vec4 r=h14(h.z*531.+h.y*77.);
        float a=h.x*TAU,u=.1+.8*h.y; vec3 d=normalize(vec3(cos(a)*.9,u,sin(a)*.7+.45)); float v=(.7+2.1*r.x*r.x)*mix(.6,1.,p.y); q.pos=boom_center(0.)+d*(.1+v*(1.-exp(-.9*e))/.9)+vec3(0,-.75*e*e,0);
        float sz=.003+.011*r.y*r.y*r.y; q.size=vec2(sz,sz*(.5+r.z)); q.spin=e*(r.w-.5)*22.+h.x*9.; q.data=vec4(r.xy*40.,0,0); q.tint=vec4(vec3(.03,.027,.025)+vec3(1.,.3,.05)*.7*exp(-e*3.5)*r.z,smoothstep(.04,.14,e));
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float m=-1.;for(int i=0;i<5;i++){float a=float(i)*1.2566+d.x+.5*sin(float(i)*3.+d.y);m=max(m,dot(c,vec2(cos(a),sin(a)))-.45-.35*fract(d.y*float(i+1)*.37));}float k=smoothstep(.0,-.12,m),f=fract(d.x*.7+step(0.,dot(c,vec2(cos(d.y),sin(d.y))))*.5);return vec4(t.rgb*(.5+1.2*f)*k,k)*t.a;}`,
    }],
  },
  {
    id: 'shockwave', family: 'element', label: 'Shockwave', hint: 'A wall of air tears past', prompt: 'a shockwave bursts out from the subject, a visible ring of compressed air bending the light and ripping dust off the ground as it passes the camera',
    normals: true,
    kick: ({ t, s, seed }, a) => {
      if (t < 0.3) return { push: 0.02 * a * smooth01((t - 0.12) / 0.18) };
      const e = s * (1 - 0.3 / t), hit = Math.max(0, e - 0.16), k = a * Math.exp(-hit * 4) * smooth01(hit / 0.05);
      return { push: 0.02 * a * Math.exp(-e * 8) - 0.03 * k, yaw: 0.9 * k * Math.sin(e * 57 + seed), pitch: 1.1 * k * Math.sin(e * 49 + seed * 2), roll: 1.6 * k * Math.sin(e * 43 + seed * 3) };
    },
    displace: /* glsl */ `${SHOCK}
    /* the ripple is measured at subject distance for every layer, so nothing tears where near meets far */
    void fx(inout vec3 w, Vertex v, vec4 p){
      vec3 d=placeAt(v.uv,1.)-shock_ground(); d.z=0.; float r=length(d),e=shock_age(p),pull=smoothstep(.1,.3,p.x)*step(p.x,.3); vec2 b=smoothstep(.0,.12,.5-abs(v.uv-.5)); w-=d*w.z*-1.*pull*.05*p.y*exp(-r*r*4.);
      if(e<0.)return; float x=(r-shock_radius(e))*7.,a=p.y*exp(-e*.9)*.032*b.x*b.y; w+=(d/max(r,.05)*.6+vec3(0,1,0)*.7)*-w.z*a*(exp(-x*x)-.5*exp(-(x+2.)*(x+2.)*.6));}`,
    surface: /* glsl */ `${SHOCK}
    void fx(inout Surface s, vec4 p){
      vec3 d=s.world-shock_ground(); float r=length(d),e=shock_age(p),pull=smoothstep(.1,.3,p.x)*step(p.x,.3); vec3 n=dot(s.normal,s.world)>0.?-s.normal:s.normal;
      s.color*=1.-.3*pull*p.y*exp(-r*2.); if(e<0.)return; float x=r-shock_radius(e), band=exp(-x*x*90.)*exp(-e*1.1)*p.y;
      s.color*=1.+band*(1.6*max(dot(n,-d/max(r,.05)),0.)-.25); s.emit+=(s.color+.02)*vec3(.75,.9,1.1)*(band*.5+1.8*exp(-e*12.)*exp(-r*3.)*p.y);
    }`,
    screen: /* glsl */ `${SHOCK}
    void fx(inout vec3 c, Screen s, vec4 p){
      vec3 G=shock_ground()+vec3(0,.05,0); vec2 mid=screenOf(G).xy, dir=(s.uv-mid)*vec2(s.aspect,1.); float off=length(dir); dir/=max(off,1e-3); dir.x/=s.aspect;
      float e=shock_age(p), pull=smoothstep(.1,.3,p.x)*step(p.x,.3)*p.y;
      if(pull>0.)c=tap(clamp(s.uv+dir*pull*.035*exp(-off*off*18.)*off*6.,0.,1.));
      if(e<0.)return; float R=shock_radius(e), far=length(s.world-uEye), str=p.y*exp(-e*1.1);
      vec3 o=uEye-G; float b=dot(o,s.ray), miss=sqrt(max(dot(o,o)-b*b,0.)), t=-b, in_=R-miss;
      /* thickness of the shell along this ray: sharp outside edge, soft inside */
      float shell=smoothstep(0.,.012,in_)*exp(-max(in_,0.)*(7./(.35+R)))*smoothstep(-.05,.1,far-t+.1)*smoothstep(0.,.25,t);
      if(shell>.002){vec2 k=dir*shell*.075*str;c=vec3(tap(clamp(s.uv-k*.95,0.,1.)).r,tap(clamp(s.uv-k,0.,1.)).g,tap(clamp(s.uv-k*1.05,0.,1.)).b);c*=1.+shell*str*.35;c+=vec3(.7,.85,1.)*smoothstep(.02,0.,abs(in_-.012))*str*.35*smoothstep(-.05,.1,far-t+.1)*smoothstep(0.,.25,t);}
      /* dust: a low rolling wall that chases the front along the ground and hangs there */
      vec3 soil=vec3(0); for(int i=0;i<4;i++){vec3 k=screenOf(shock_ground()+vec3(.22*float(i)-.33,-.01,i%2==0?.12:-.2));soil+=tap(clamp(k.xy,.03,.97))*.25;} soil=mix(soil,vec3(luma(soil)),.3)*.98+.012;
      float end=min(1./s.iz,3.5),at=.22,keep=1.; vec3 sum=vec3(0); at+=h21(s.uv*s.res+fract(p.z*5.)*13.)*.06;
      for(int i=0;i<24;i++){
        if(at>end||keep<.04)break; vec3 w=uEye+s.ray*at/max(-s.ray.z,.2); float n,m,d=shock_dust(w,e,p,n); if(d<0.){at+=clamp(-d*.7,.035,.3);continue;}
        float a=1.-exp(-smoothstep(0.,.05,d)*.85*p.y*exp(-e*.6)*smoothstep(.2,.5,at)),hi=shock_dust(w+vec3(-.02,.04,.02),e,p,m); sum+=keep*a*soil*mix(.3,1.9,clamp(.02+(d-hi)*6.+1.1*n,0.,1.)); keep*=1.-a; at+=.045;
      }
      c=c*keep+sum;
    }`,
    particles: [{
      count: 2200, blend: 'alpha',
      vertex: /* glsl */ `${SHOCK}void fx(inout Particle q, vec4 h, vec4 p){
        vec3 G=shock_ground(); float a=h.x*TAU,r0=.08+1.9*h.y; vec3 g=G+vec3(cos(a)*r0,0,sin(a)*r0); if(g.z>-.25){q.tint.a=0.;return;}
        vec2 uv=vec2(.5+g.x/-g.z/uRelief.z*.5,.5-g.y/-g.z/uRelief.w*.5); if(uv.x<0.||uv.x>1.||uv.y>1.||uv.y<0.){q.tint.a=0.;return;}
        float d=textureLod(uMaps,padded(uv),0.).r; vec3 w=placeAt(uv,izOf(d)); float e=shock_age(p),r=length(w-G),t=e-shock_when(r); if(t<0.||t>1.9||w.y>G.y+.14){q.tint.a=0.;return;}
        vec4 k=h14(h.z*911.+h.w*13.); vec3 o=normalize(vec3(w.xz-G.xz,.001)).xzy; o=vec3(o.x,0.,o.z); vec3 v=o*(.25+.7*k.x)*exp(-r*.5)+vec3(0,.35+.75*k.y*k.y,0); v*=mix(.6,1.,p.y); q.pos=w+v*t+vec3(0,-.62*t*t,0); if(q.pos.y<w.y-.01){q.tint.a=0.;return;}
        float s=.0009+.0042*k.z*k.z*k.z; q.size=vec2(s,s*(.6+.5*k.w)); q.spin=t*(k.w-.5)*25.; vec3 c=toLinear(textureLod(uFront,uv,2.).rgb); q.tint=vec4(c*.8+.01,smoothstep(1.9,1.5,t));
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,.55,length(c))*t.a;return vec4(t.rgb*(.7+.5*c.y)*a,a);}`,
    }],
  },
  {
    id: 'burn', family: 'break', label: 'Burn through', hint: 'The photo burns away like paper', prompt: 'the image burns through from one side like old paper, a glowing ember edge eating across the frame, leaving the empty scene behind',
    displace: /* glsl */ `${BURN}
    void fx(inout vec3 w, Vertex v, vec4 p){if(v.layer<.5)return;float d=burn_edge(v.uv,p);float k=smoothstep(.16,.0,d)*smoothstep(-.1,0.,d);w*=1.-.05*k*k*(.4+.6*vnoise(v.uv*9.+p.w));}`,
    surface: /* glsl */ `${BURN}
    void fx(inout Surface s, vec4 p){
      float d=burn_edge(s.uv,p), fine=(vnoise(s.uv*vec2(260.,200.))-.5)*.006+(vnoise(s.uv*vec2(90.,70.)+7.)-.5)*.012; d+=fine;
      if(d<0.&&s.layer<.5){ /* fresh air behind the sheet, still dark with soot and lit by the edge */
        float since=-d; s.color*=mix(1.,.28+.72*smoothstep(0.,.3,since),p.y*step(0.,since)); s.emit+=s.color*vec3(1.,.4,.1)*1.5*exp(-max(since,0.)*26.)*step(-.01,since); return; }
      if(d<0.){s.alpha=0.;return;}
      float fl=.75+.25*sin(p.z*13.+s.uv.y*30.)*sin(p.z*7.7), tan_=smoothstep(.19,.05,d), black=smoothstep(.075,.03,d), l=luma(s.color);
      s.color=mix(s.color,vec3(l)*vec3(.62,.34,.14)*.9,tan_*.85); s.color*=1.-.97*black; 
      float crack=smoothstep(.07,.0,abs(fbm(vec3(s.uv*vec2(55.,42.),p.w))-.47))*black;
      float edge=smoothstep(.0075,.0,d), cinder=smoothstep(.03,.004,d)*smoothstep(.42,.75,vnoise(vec3(s.uv*vec2(150.,115.),p.z*1.6)));
      s.emit+=heat(.9)*edge*1.2*fl+heat(.55)*(cinder*.9+crack*.55*smoothstep(.05,.015,d))*fl;
      s.emit+=(s.color+.01)*vec3(1.,.42,.1)*.9*exp(-d*13.)*fl;
    }`,
    screen: /* glsl */ `${BURN}${flow('burn')}${photo('burn')}
    /* small flames standing on the edge: look straight down for the nearest burning rim */
    void fx(inout vec3 c, Screen s, vec4 p){
      vec2 uv=burn_uv(s.world); float e0=burn_edge(uv,p); if(e0<-.14||e0>.14)return; float tall=.075*mix(.6,1.1,p.y);
      vec3 q=vec3(uv.x*46.,uv.y*20.+p.z*6.,p.z*.8+p.w), t=burn_turb(q,.6,vec3(.4,p.z*1.4,.8)); float n=burn_gyr(t*1.2)*.62+burn_gyr(t*2.8+1.)*.32+burn_gyr(t*6.1)*.14, hit=9., last=e0; 
      for(int i=1;i<7;i++){float h=tall*float(i)/6.;float e=burn_edge(uv+vec2(n*.006,h),p);if(e*last<0.||abs(e)<.006){hit=h-tall/6.*clamp(abs(e)/(abs(e)+abs(last)+1e-4),0.,1.);break;}last=e;}
      if(abs(e0)<.007)hit=min(hit,abs(e0)); if(hit>1.)return; float x=hit/tall, size=.5+.5*vnoise(vec2(uv.x*13.+uv.y*9.,p.z*1.7)), b=1.-x/(.35+.65*size)+n*(.25+.8*x), k=smoothstep(.02,.55,b);
      c=c*(1.-.4*k)+heat(.42+.55*clamp(b,0.,1.)*(.6+.5*n))*k*.5*p.y;
    }`,
    particles: [{
      count: 1100, blend: 'add',
      vertex: /* glsl */ `${BURN}void fx(inout Particle q, vec4 h, vec4 p){
        float life=.8+1.8*h.w,cy=p.z/life+h.x*9.,k=fract(cy),t=k*life; vec4 r=h14(floor(cy)*3.1+h.y*717.+h.z*91.); float dur=p.z/max(p.x,.001),born=p.x-t/max(dur,.1); if(born<.02||p.x<.03){q.tint.a=0.;return;}
        vec4 b=vec4(born,p.yzw); vec2 uv=vec2(.5,r.x); for(int i=0;i<5;i++)uv.x-=burn_edge(uv,b)*.85; if(uv.x<0.||uv.x>1.){q.tint.a=0.;return;}
        vec3 w=placeAt(uv,izOf(textureLod(uMaps,padded(uv),0.).r)+.02),v=vec3(-.1+.3*(r.y-.35),.12+.42*r.z*r.z,.12*(r.w-.3))/max(.6,-1./w.z); q.pos=w+v*t+.05*t*vec3(sin(t*5.+h.x*30.),sin(t*4.+h.z*30.)*.6,cos(t*4.+h.y*30.));
        q.dir=v; q.size=vec2(.0009+.0016*h.y*h.y,.0012+.003*r.y)*max(.5,-w.z); q.tint=vec4(heat(.88-.58*k)*2.6,smoothstep(0.,.04,k)*(1.-k)*(.55+.45*sin(t*31.+h.x*60.)));
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,0.,length(c));return vec4(t.rgb*a*t.a,0);}`,
    }],
  },
  {
    id: 'melt', family: 'break', label: 'Meltdown', hint: 'The subject drips into a puddle', prompt: 'the subject melts like hot wax, dripping and sagging downward into a glossy puddle that keeps its colours',
    surface: /* glsl */ `${relief('melt')}${flow('melt')}
    float melt_mask(vec2 uv){return melt_bare()?1.:textureLod(uMaps,padded(uv),0.).a;}
    float melt_base(){return melt_bare()?1.02:min(uBox.w,.93);}
    /* Where the stuff now at uv came from; z is how far it has run. The top sags as one, the underside lets go in fingers. */
    vec3 melt_from(vec2 uv,float a,vec4 p){
      vec4 B=melt_box(); float base=melt_base(),tall=B.w-B.y,mid=.5*(B.x+B.z),x=uv.x*uRelief.z*2.,low=clamp((uv.y-B.y)/tall,0.,1.3); vec2 q=uv;
      q.x+=.035*a*tall*sin(uv.y*8./tall+3.*sin(uv.x*11.+p.w)+p.z*.3)*low; q.x=mid+(q.x-mid)/(1.+a*a*.45*smoothstep(.35,1.,low));
      q.y=base-(base-q.y)/(1.-.7*pow(a,1.5)*(.8+.4*vnoise(vec2(x*9.+p.w,1.))));
      float drip=smoothstep(.25,.85,.65*vnoise(vec2(x*19.+p.w,2.))+.35*vnoise(vec2(x*43.,5.+p.w))), from=clamp((q.y-B.y)/tall,0.,1.2), run=a*tall*(.04+.72*drip*(.5+.5*a))*smoothstep(.0,.75,from);
      q.y-=run; return vec3(q,run);
    }
    void fx(inout Surface s, vec4 p){
      float a=smoothstep(.0,.86,p.x)*mix(.4,1.,p.y); if(a<.002)return; vec4 B=melt_box(); vec2 u=(s.uv-B.xy)/(B.zw-B.xy); if(u.x<-.5||u.x>1.5||u.y<-.15||u.y>1.6)return;
      float tall=B.w-B.y,wide=B.z-B.x; vec2 e=uTexel*4./uInner, mid=vec2(.5*(B.x+B.z),melt_base());
      vec3 f=melt_from(s.uv,a,p); float was=melt_mask(s.uv);
      /* scraps the mask missed go too: cut out from the background, at the depth of the subject beside them */
      if(!melt_bare()&&was<.5&&s.layer>.5&&melt_near(s)){vec2 k=padded(s.uv);float gap=smoothstep(.04,.09,s.disp-textureLod(uMaps,k,0.).g),by=0.;if(gap>0.)for(int i=0;i<8;i++){float r=float(i)*PI*.25;vec4 o=textureLod(uMaps,k+vec2(cos(r),sin(r))*uTexel*(i%2==0?14.:30.),0.);by=max(by,o.a*smoothstep(.22,.12,abs(o.r-s.disp)));}was=max(was,gap*by*smoothstep(.0,.12,a));}
      for(int i=0;i<6;i++){float k=float(i)*PI/3.;was=max(was,melt_mask(s.uv+vec2(cos(k),sin(k))*e*1.6));}
      float got=f.y<B.w+.004?melt_mask(f.xy):0.;
      /* what runs down closes the gaps below it */
      if(got<.5&&f.y<B.w+.004){float lo=0.,hi=0.;for(int i=1;i<7;i++){float k=tall*.11*float(i)*a*a;if(melt_mask(f.xy-vec2(0,k))>.5){hi=k;break;}lo=k;}
        if(hi>0.){for(int i=0;i<5;i++){float k=.5*(lo+hi);if(melt_mask(f.xy-vec2(0,k))>.5)hi=k;else lo=k;}f.y-=hi;got=1.;}} float m=smoothstep(.4,.6,got);
      /* the pool: it spreads over the ground toward us */
      vec2 o=(s.uv-mid-vec2(0,.01))/vec2(wide*(.42+.4*a),tall*(.05+.2*a)+.012); float rough=fbm(vec2(s.uv.x*13.+p.w,s.uv.y*26.))-.5, pool=smoothstep(.0,.05,a*1.25-length(o)*(1.+rough*.9)-.18)*step(.02,a)*(melt_bare()?0.:1.), flat_=pool*(1.-m);
      if(s.layer>.5)s.alpha*=1.-smoothstep(.1,.5,was)*(1.-max(m,pool)); if(max(m,pool)<.01)return;
      /* the pool is everything mixed: the mean colour of the subject, streaked with what last fell in */
      vec2 q=f.xy; vec3 mixed=vec3(0); if(flat_>.01){float sum=.001;for(int i=0;i<6;i++){vec2 k=mix(B.xy,B.zw,fract(vec2(.31,.17)+float(i)*vec2(.618,.381)));float w=melt_mask(k)+.002;mixed+=w*expand(toLinear(textureLod(uFront,k,5.).rgb));sum+=w;}mixed/=sum;}
      vec3 fa=melt_from(s.uv+vec2(e.x,0),a,p),fb=melt_from(s.uv-vec2(e.x,0),a,p); float thick=melt_mask(f.xy+vec2(-e.x*2.5,0))-melt_mask(f.xy+vec2(e.x*2.5,0)),under=m-smoothstep(.4,.6,melt_mask(f.xy+vec2(0,e.y*2.5)));
      q-=vec2(thick,melt_mask(f.xy-vec2(0,e.y*2.5))-melt_mask(f.xy+vec2(0,e.y*2.5)))*e*3.5*(1.-flat_);
      vec3 t=melt_turb(vec3(q*vec2(15.,8.)+vec2(0,-f.z*6.),p.z*.2),.45,vec3(p.z*.25)); vec2 rip=vec2(melt_gyr(t),melt_gyr(t+vec3(1.7,.4,2.)))*(.12+.3*a); float lr=melt_lod(s.uv,2.4); vec2 h=exp2(lr)/vec2(textureSize(uFront,0)), g=vec2(melt_h(q+vec2(h.x,0),lr)-melt_h(q-vec2(h.x,0),lr),melt_h(q-vec2(0,h.y),lr)-melt_h(q+vec2(0,h.y),lr))*1.6*(1.-.6*a);
      float lean=(fa.z-fb.z)/e.x*-.19; vec3 n=normalize(mix(vec3(lean/(1.+abs(lean))*.9-thick*.9,-under*1.1,1.)+vec3(rip-g,0),vec3(rip.x*.3,1.,.2+rip.y*.45),flat_));
      vec3 c=mix(expand(toLinear(textureLod(uFront,q,melt_lod(s.uv,0.)+2.*a*a).rgb)),mixed*(.62+.3*melt_gyr(t*.6)),flat_), V=normalize(s.world-uEye), R=reflect(V,n), L=normalize(vec3(-.45,.75,.5)); float gl=smoothstep(.0,.3,a), nv=max(dot(-V,n),0.), fr=.03+.97*pow(1.-nv,5.);
      vec3 env=expand(toLinear(textureLod(uBack,padded(vec2(.5+R.x*.45,clamp(.5-R.y*.6,.02,.98))),4.4-1.6*flat_).rgb)); env*=.3+1.2*smoothstep(.1,1.,luma(env));
      c*=mix(1.,.5+.75*max(dot(n,L),0.)+.25*flat_,gl); c+=gl*(env*fr*(.8-.2*flat_)+(luma(env)*.5+.2)*pow(max(dot(n,normalize(L-V)),0.),70.)*1.5*(1.-.7*flat_));
      float rim=smoothstep(.1,.9,pool)*(1.-smoothstep(.9,1.,pool))*flat_; s.color=mix(s.color*(1.-.35*pool),c*(1.-.4*rim)*mix(1.,.8,flat_),max(m,pool)); s.alpha=max(s.alpha,max(m,pool));
    }`,
  },
];
