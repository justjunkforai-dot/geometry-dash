import type { Effect } from './types.ts';

/** Weather and light. */
export const SCENIC: Effect[] = [
  {
    id: 'snow', family: 'weather', label: 'Snow', hint: 'Heavy flakes, near and far', prompt: 'heavy snowfall, large soft snowflakes drifting past the lens',
    particles: [{
      count: 2600, blend: 'alpha',
      vertex: /* glsl */ `void fx(inout Particle q, vec4 h, vec4 p){
        float depth=mix(.18,1.,h.z*h.z)*7.; vec3 box=vec3(depth*1.5+.6,depth*1.1+.5,1.);
        float fall=(.16+.12*h.w)*(1.+.15*depth); vec3 w;
        w.x=(h.x-.5)*box.x*2.; w.y=(fract(h.y-p.z*fall/box.y*.5)-.5)*2.*box.y; w.z=-depth;
        w.x+=sin(p.z*(.6+h.w)+h.x*40.)*.07+p.z*.05; w.z+=cos(p.z*.7+h.y*30.)*.05;
        q.pos=w; q.size=vec2(.0042+.0055*h.w*h.w)*(1.+.08*depth); q.tint=vec4(vec3(1.25,1.3,1.4),.9);
      }`,
      fragment: /* glsl */ `vec4 fx(vec2 c,vec4 t,vec4 d,vec4 p){float a=smoothstep(1.,.15,length(c))*t.a;return vec4(t.rgb*a,a);}`,
    }],
    surface: /* glsl */ `void fx(inout Surface s, vec4 p){s.color*=mix(vec3(1),vec3(.86,.93,1.02),.6*p.y);}`,
  },
  {
    id: 'fog', family: 'weather', label: 'Fog bank', hint: 'Rolls in from the back', prompt: 'thick fog rolls in from the background, swallowing the scene layer by layer',
    screen: /* glsl */ `void fx(inout vec3 c, Screen s, vec4 p){
      float far=1./s.iz, thick=p.y*smoothstep(0.,.65,p.x)*1.15, sum=0.; vec3 w=s.world;
      float n=fbm(vec3(w.xy*1.1+vec2(p.z*.09,-p.z*.02),far*.55-p.z*.07));
      float low=smoothstep(.55,-.35,w.y/max(far*.4,.5)), d=max(0.,far-.75);
      float a=1.-exp(-d*thick*(.25+1.1*n)*(.35+low)); c=mix(c,vec3(.52,.58,.64)*(.75+.5*n),clamp(a,0.,.97));
    }`,
  },
];
