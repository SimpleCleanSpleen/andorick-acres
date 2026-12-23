import * as THREE from 'three';
import { noise, shared } from './mat.js';
// Sunlight scattered through air: a small lookup picture of the sky, baked whenever the sun moves.
const scatter = `
const float RE=6371e3,RA=6471e3;const vec3 BR=vec3(5.5e-6,13e-6,22.4e-6),BO=vec3(.65e-6,1.881e-6,.085e-6);
vec2 rsi(vec3 o,vec3 d,float r){float b=dot(o,d),c=dot(o,o)-r*r,q=b*b-c;return q<0.?vec2(1e9,-1e9):vec2(-b-sqrt(q),-b+sqrt(q));}
vec3 sky(vec3 d,vec3 sun,float haze){vec3 o=vec3(0.,RE+60.,0.);float bm=9e-6*haze;vec2 p=rsi(o,d,RA);float len=p.y,st=len/18.;vec3 R=vec3(0),M=vec3(0);float or=0.,om=0.;float mu=dot(d,sun),g=.78;
  float pr=.0596831*(1.+mu*mu),pm=.1193662*((1.-g*g)*(1.+mu*mu))/(pow(max(1e-4,1.+g*g-2.*g*mu),1.5)*(2.+g*g));
  for(int i=0;i<18;i++){vec3 q=o+d*(float(i)+.5)*st;float h=max(0.,length(q)-RE),dr=exp(-h/8000.)*st,dm=exp(-h/1200.)*st;or+=dr;om+=dm;vec2 l=rsi(q,sun,RA);float s2=l.y/7.,jr=0.,jm=0.;
    for(int j=0;j<7;j++){float H=max(0.,length(q+sun*(float(j)+.5)*s2)-RE);jr+=exp(-H/8000.)*s2;jm+=exp(-H/1200.)*s2;}
    vec3 a=exp(-(BR*(or+jr)+BO*(or+jr)*.9+bm*1.1*(om+jm)));R+=dr*a;M+=dm*a;}
  return 20.*(pr*BR*R+pm*bm*M)+20.*.018*BR*R*3.;}
`;
const vs = 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}';
const dome = `varying vec3 d;uniform sampler2D atmo;uniform vec3 dir,sunc,zen,groundc;uniform float time,cover,night,sunSize,env;` + noise + `
  float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
  vec3 atm(vec3 v){return texture2D(atmo,vec2(atan(v.z,v.x)*.1591549+.5,sqrt(clamp(v.y,0.,1.)))).rgb;}
  void main(){vec3 v=normalize(d);vec3 u=vec3(v.x,max(v.y,.0),v.z);vec3 c=atm(normalize(u+vec3(0,1e-4,0)));float mu=dot(v,dir);
    if(night>.01&&v.y>0.){vec2 q=vec2(atan(v.z,v.x)*95.,v.y*150.);vec2 f=fract(q)-.5,i=floor(q);float r=h2(i);c+=night*smoothstep(.085,.0,length(f+(vec2(h2(i+3.),h2(i+7.))-.5)*.6))*step(.90,r)*(r-.90)*8.*smoothstep(.02,.3,v.y)*(1.-env);}
    if(v.y>0.){vec2 p=v.xz/(v.y+.09)*1.05+vec2(time*.004,time*.0015);float n=fb(p*vec2(1.,1.25)),k=smoothstep(1.-cover,1.-cover+.34,n+.12*fb(p*3.7));if(k>.001){float n2=fb(p*vec2(1.,1.25)-dir.xz*.16);float lit=clamp(.62+(n-n2)*3.4,0.,1.4),edge=pow(max(0.,mu),9.);
      vec3 amb=mix(zen,atm(normalize(vec3(v.x,.12,v.z))),.45);vec3 cl=amb*(.95-.35*k)+sunc*(.052*lit*(1.1-.55*k)+.16*edge*(1.-k)*lit);c=mix(c,cl,k*smoothstep(.0,.16,v.y)*.93);}}
    c+=sunc*(smoothstep(sunSize,sunSize+.00012,mu)*26.*(1.-env)+pow(max(0.,mu),900.)*1.4);
    if(env>.5){float a=atan(v.z,v.x),t=.085+.075*vn(vec2(a*7.,2.))+.05*vn(vec2(a*31.,5.));float w=smoothstep(t+.012,t-.012,v.y);c=mix(c,groundc*vec3(.34,.44,.26)+sunc*.012*max(0.,-dot(normalize(vec3(v.x,0,v.z)),normalize(vec3(dir.x,0,dir.z)))),w);c=mix(c,groundc,smoothstep(.0,-.05,v.y));}
    if(env>.5)c=mix(c,vec3(dot(c,vec3(.25,.6,.15))),.38);gl_FragColor=vec4(c,1.);}`;
export class Sky {
  constructor(renderer, scene) {
    this.r = renderer; const RT = () => new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, generateMipmaps: false }); this.atmo = RT();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { sun: { value: new THREE.Vector3() }, haze: { value: 1 }, mul: { value: 1 }, add: { value: new THREE.Color() } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 vUv;uniform vec3 sun,add;uniform float haze,mul;' + scatter + 'void main(){float a=(vUv.x-.5)*6.2831853,y=vUv.y*vUv.y,h=sqrt(1.-y*y);vec3 v=vec3(cos(a)*h,y,sin(a)*h);gl_FragColor=vec4(sky(v,sun,haze)*mul+add*(1.-.55*vUv.y),1.);}' })); this.quad.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.Camera();
    this.u = { noiseT: shared.noiseT, atmo: { value: this.atmo.texture }, dir: { value: new THREE.Vector3() }, sunc: { value: new THREE.Color() }, zen: { value: new THREE.Color() }, groundc: { value: new THREE.Color() }, time: { value: 0 }, cover: { value: .5 }, night: { value: 0 }, sunSize: { value: .99992 } };
    const mk = env => new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: vs, fragmentShader: dome, uniforms: { ...this.u, env: { value: env } } }));
    this.dome = mk(0); this.dome.frustumCulled = false; this.dome.renderOrder = 5; scene.add(this.dome); this.es = new THREE.Scene(); const e = mk(1); e.frustumCulled = false; this.es.add(e); this.pm = new THREE.PMREMGenerator(renderer); this.scene = scene; this.key = '';
  }
  // How sunlight is tinted by the air it came through, and how bright the sky overhead is.
  static sun(dir, haze) { const y = Math.max(.02, dir.y), m = Math.min(12, 1 / (y + .15 * Math.pow(93.885 - Math.acos(y) * 57.296, -1.253))), R = [5.5e-6, 13e-6, 22.4e-6], O = [.65e-6, 1.881e-6, .085e-6]; return R.map((r, i) => Math.exp(-((r + O[i] * .9) * 8000 + 9e-6 * haze * 1200) * m)); }
  update(t, dt, force) { // t: the blended time-of-day settings
    this.u.time.value += dt; this.u.dir.value.copy(t.dir); this.u.sunc.value.copy(t.sunCol).multiplyScalar(t.disc); this.u.cover.value = t.cover; this.u.night.value = t.night;
    const key = [t.dir.x, t.dir.y, t.dir.z, t.haze, t.sky, t.cover].map(v => v.toFixed(force ? 3 : 2)).join(); this.wait = (this.wait || 0) - dt; if (key === this.key && !force || this.wait > 0 && !force) return; this.key = key; this.wait = .25;
    const q = this.quad.material.uniforms; q.sun.value.copy(t.atmoDir || t.dir); q.haze.value = t.haze; q.mul.value = t.sky; q.add.value.copy(t.skyAdd); const old = this.r.getRenderTarget(); this.r.setRenderTarget(this.atmo); this.r.render(this.qs, this.qc); this.r.setRenderTarget(old);
    const px = new Uint16Array(4 * 8); const rd = (x, y) => { this.r.readRenderTargetPixels(this.atmo, x, y, 1, 1, px); return [0, 1, 2].map(i => THREE.DataUtils.fromHalfFloat(px[i])); }; const z = rd(40, 120), a = rd(10, 60), b = rd(140, 60); this.u.zen.value.setRGB(...z);
    const amb = [0, 1, 2].map(i => z[i] * .4 + (a[i] + b[i]) * .3), sc = [t.sunCol.r, t.sunCol.g, t.sunCol.b]; this.u.groundc.value.setRGB(...[.17, .17, .115].map((g, i) => g * (amb[i] * 1.1 + sc[i] * t.sun * Math.max(.05, t.dir.y) * .22)));
    const o = this.env; this.env = this.pm.fromScene(this.es, 0, .1, 10); this.scene.environment = this.env.texture; o?.dispose();
  }
}
