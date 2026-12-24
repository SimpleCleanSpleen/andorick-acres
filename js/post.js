import * as THREE from 'three';
import { lite } from './util.js';
// Finishing passes: contact shading, bloom, sun rays, haze, film tone and colour, and (P key) the old brushwork.
const vs = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', V = v => ({ value: v });
const mat = (uniforms, fragmentShader, o = {}) => new THREE.ShaderMaterial({ vertexShader: vs, depthTest: false, depthWrite: false, uniforms, fragmentShader: 'varying vec2 vUv;' + fragmentShader, ...o });
const LV = 5, SMALL = { type: THREE.HalfFloatType, format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F' }; // half the memory traffic of a full half-float picture
// Not every phone can draw into that format, so try it and step down to one that works.
function format(r) { const gl = r.getContext(); for (const f of [SMALL, { type: THREE.HalfFloatType }]) { const t = new THREE.WebGLRenderTarget(8, 8, { ...f, samples: 4 }), u = new THREE.WebGLRenderTarget(8, 8, f); let ok = true; for (const x of [t, u]) { r.setRenderTarget(x); ok &&= gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; } r.setRenderTarget(null); t.dispose(); u.dispose(); if (ok) return f; } return {}; }
export class Painter {
  constructor(renderer) {
    this.r = renderer; this.q = 1; this.budget = lite ? .85e6 : 1.35e6; const LEAN = format(renderer), H = { ...LEAN, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(4, 4, { ...LEAN, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) }); this.b = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.o1 = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); this.o2 = this.o1.clone(); this.ray = new THREE.WebGLRenderTarget(4, 4, H); this.mip = Array.from({ length: LV }, () => new THREE.WebGLRenderTarget(4, 4, H)); this.up = Array.from({ length: LV - 1 }, () => new THREE.WebGLRenderTarget(4, 4, H));
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); const dep = V(this.a.depthTexture), near = V(.1), far = V(1000), proj = V(new THREE.Vector4()), res = V(new THREE.Vector2()); Object.assign(this, { near, far, proj, res });
    const lin = 'uniform sampler2D dep;uniform float near,far;uniform vec4 proj;float lz(vec2 u){float z=texture2D(dep,u).r;return near*far/(far-z*(far-near));}vec3 pos(vec2 u,float z){return vec3((u*2.-1.)*proj.xy*z,-z);}';
    this.ao = mat({ dep, near, far, proj, res }, lin + `uniform vec2 res;
      float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){float z=lz(vUv);if(z>140.){gl_FragColor=vec4(1.);return;}vec2 e=1./res;vec3 P=pos(vUv,z);
        vec3 r=pos(vUv+vec2(e.x,0),lz(vUv+vec2(e.x,0)))-P,l=P-pos(vUv-vec2(e.x,0),lz(vUv-vec2(e.x,0))),t=pos(vUv+vec2(0,e.y),lz(vUv+vec2(0,e.y)))-P,b=P-pos(vUv-vec2(0,e.y),lz(vUv-vec2(0,e.y)));
        vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b));float a0=ign(gl_FragCoord.xy)*6.2831853,s=0.,big=0.;
        for(int k=0;k<2;k++){float R=k==0?.55:2.6,px=min(.24,R/(z*proj.y*2.)),acc=0.;for(int i=0;i<6;i++){float f=(float(i)+.5)/6.,a=a0+float(i)*2.3999632+float(k);vec2 u=vUv+vec2(cos(a)*proj.y/proj.x,sin(a))*px*f;vec3 v=pos(u,lz(u))-P;float d2=dot(v,v),h=max(0.,dot(v,n)-.012*z*.12-.012);acc+=max(0.,1.-d2/(R*R))*h/(sqrt(d2)+1e-3);}if(k==0)s=acc/6.;else big=acc/6.;}
        gl_FragColor=vec4(clamp(1.-s*1.55,0.,1.)*clamp(1.-big*1.25,0.,1.));}`);
    this.blur = mat({ t: V(null), dep, near, far, proj, dir: V(new THREE.Vector2()) }, lin + `uniform sampler2D t;uniform vec2 dir;void main(){float z=lz(vUv),s=0.,w=0.;for(int i=-3;i<=3;i++){vec2 u=vUv+dir*float(i);float k=exp(-abs(lz(u)-z)*(14./(1.+z*.35)))*(1.-abs(float(i))*.16);s+=texture2D(t,u).r*k;w+=k;}gl_FragColor=vec4(s/w);}`);
    this.down = mat({ t: V(null), px: V(new THREE.Vector2()), first: V(0) }, `uniform sampler2D t;uniform vec2 px;uniform float first;vec3 g(vec2 o){vec3 c=min(texture2D(t,vUv+o*px).rgb,vec3(30.));if(first>.5){float l=max(c.r,max(c.g,c.b));c*=max(0.,l-1.05)/(l+1e-4);c/=1.+l*.05;}return c;}
      void main(){vec3 c;if(first>.5){c=(g(vec2(1,1))+g(vec2(-1,1))+g(vec2(1,-1))+g(vec2(-1,-1)))*4.;}else c=g(vec2(0))*4.+(g(vec2(1,1))+g(vec2(-1,1))+g(vec2(1,-1))+g(vec2(-1,-1)))*2.+(g(vec2(2,0))+g(vec2(-2,0))+g(vec2(0,2))+g(vec2(0,-2)));gl_FragColor=vec4(c/16.,1.);}`);
    this.upm = mat({ t: V(null), lo: V(null), px: V(new THREE.Vector2()) }, `uniform sampler2D t,lo;uniform vec2 px;void main(){vec3 c=vec3(0);for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)c+=texture2D(lo,vUv+vec2(i,j)*px).rgb*(2.-abs(float(i)))*(2.-abs(float(j)));gl_FragColor=vec4(texture2D(t,vUv).rgb+c/16.*.95,1.);}`);
    this.rays = mat({ t: V(this.a.texture), dep, sun: V(new THREE.Vector3()), asp: V(1) }, `uniform sampler2D t,dep;uniform vec3 sun;uniform float asp;float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){vec2 s=(sun.xy-vUv)/28.;vec2 u=vUv+s*ign(gl_FragCoord.xy);vec3 c=vec3(0);float w=1.;for(int i=0;i<28;i++){vec2 q=clamp(u,0.,1.);if(texture2D(dep,q).r>.99999)c+=min(texture2D(t,q).rgb,vec3(6.))*w;w*=.955;u+=s;}vec2 e=(vUv-sun.xy)*vec2(asp,1.);gl_FragColor=vec4(c/28.*sun.z*exp(-dot(e,e)*1.6),1.);}`);
    this.grade = mat({ t: V(this.a.texture), ao: V(this.o1.texture), bloom: V(this.up[0].texture), rays: V(this.ray.texture), dep, near, far, proj, res, atmo: V(null), inv: V(new THREE.Matrix4()), eye: V(new THREE.Vector3()), sun: V(new THREE.Vector3()), sunc: V(new THREE.Color()), fog: V(new THREE.Vector4(.001, 40, 0, 0)), fogTint: V(new THREE.Color(1, 1, 1)), exposure: V(1), glow: V(.5), warm: V(new THREE.Color(1, 1, 1)), cool: V(new THREE.Color(1, 1, 1)), sat: V(1.1), time: V(0), hurt: V(0) }, lin + `
      uniform sampler2D t,ao,bloom,rays,atmo;uniform mat4 inv;uniform vec3 eye,sun,sunc,fogTint,warm,cool;uniform vec4 fog;uniform vec2 res;uniform float exposure,glow,sat,time;
      vec3 film(vec3 x){x=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*x;vec3 a=x*(x+.0245786)-.000090537,b=x*(.983729*x+.4329510)+.238081;return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.);}
      void main(){vec4 src=texture2D(t,vUv);vec3 c=src.rgb;float raw=texture2D(dep,vUv).r;
        if(raw<.999999){float z=lz(vUv);vec3 P=pos(vUv,z),w=(inv*vec4(P,0.)).xyz;float d=length(P);vec3 v=w/d;float o=mix(1.,texture2D(ao,vUv).r,smoothstep(140.,90.,z));float lum=dot(c,vec3(.3,.6,.1));c*=mix(o,1.,smoothstep(.5,2.2,lum*exposure)*.55);
          float y0=eye.y-fog.z,hf=fog.y,k=v.y*d/hf,den=exp(-max(y0,0.)/hf)*(abs(k)>1e-3?(1.-exp(-k))/k:1.);float a=1.-exp(-max(0.,d-fog.w)*fog.x*den);
          vec3 h=normalize(vec3(v.x,max(.035,v.y+.03),v.z));vec3 f=texture2D(atmo,vec2(atan(h.z,h.x)*.1591549+.5,sqrt(h.y))).rgb*fogTint;f+=sunc*pow(max(0.,dot(v,sun)),12.)*.05;c=mix(c,f,clamp(a,0.,1.));}
        c+=texture2D(bloom,vUv).rgb*glow+texture2D(rays,vUv).rgb;c*=exposure;
        vec2 q=vUv-.5;q.x*=.8;c*=1.-dot(q,q)*.62;c=film(c*1.55);float l=dot(c,vec3(.2126,.7152,.0722));c=max(vec3(0),mix(vec3(l),c,sat));c*=mix(cool,vec3(1.),smoothstep(.0,.34,l));c*=mix(vec3(1.),warm,smoothstep(.25,.9,l));
        c=mix(12.92*c,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));c=mix(c,c*c*(3.-2.*c),.16);
        float g=fract(sin(dot(gl_FragCoord.xy+fract(time)*61.,vec2(12.9898,78.233)))*43758.5453)-.5;c+=g*.016;gl_FragColor=vec4(c,src.a);}`);
    this.paint = mat({ t: V(this.b.texture), dep, px: V(new THREE.Vector2()), res: V(new THREE.Vector2()), near, far, amt: V(0) }, `uniform sampler2D t,dep;uniform vec2 px,res;uniform float near,far,amt;
      float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){vec2 s=vUv*res;float z=texture2D(dep,vUv).r;float d=near*far/(far-z*(far-near));float sign=clamp((1.-texture2D(t,vUv).a)*2.2,0.,1.);float k=mix(.45,1.35,smoothstep(2.5,30.,d))*(1.-.72*sign);
        vec2 wob=(vec2(n(s*.045),n(s*.045+40.))-.5)*3.4*k;vec2 uv=vUv+wob*px;vec3 best=texture2D(t,uv).rgb,raw=best;float bv=1e9;
        for(int q=0;q<4;q++){vec2 g=vec2(q==0||q==2?-1.:1.,q<2?-1.:1.);vec3 m=vec3(0),v=vec3(0);for(int i=0;i<4;i++)for(int j=0;j<4;j++){vec3 c=texture2D(t,uv+vec2(float(i),float(j))*g*px*k*1.25).rgb;m+=c;v+=c*c;}m/=16.;v=abs(v/16.-m*m);float e=v.r+v.g+v.b;if(e<bv){bv=e;best=m;}}best=mix(best,raw,sign*.8);
        vec2 r=mat2(.86,-.5,.5,.86)*s+vec2(n(s*.02),n(s*.02+7.))*34.;float stroke=n(r*vec2(.05,.42))-n(r*vec2(.05,.42)+vec2(0.,.5));best*=1.+stroke*.085;gl_FragColor=vec4(best,1.);}`);
    this.tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.grade); this.tri.frustumCulled = false; this.scene.add(this.tri); this.sunDir = new THREE.Vector3(0, 1, 0); this.black = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.black.needsUpdate = true;
  }
  resize(w, h) {
    const k = Math.min(devicePixelRatio, 2, Math.sqrt(this.budget * this.q / (w * h))), W = Math.max(2, w * k | 0), H = Math.max(2, h * k | 0); this.W = W; this.H = H; this.r.setPixelRatio(1); this.r.setSize(W, H, false); this.a.setSize(W, H); this.b.setSize(W, H);
    const w2 = W >> 1, h2 = H >> 1; this.o1.setSize(w2, h2); this.o2.setSize(w2, h2); this.res.value.set(w2, h2); this.ray.setSize(W >> 2, H >> 2); this.mip.forEach((m, i) => m.setSize(Math.max(1, W >> i + 2), Math.max(1, H >> i + 2))); this.up.forEach((m, i) => m.setSize(Math.max(1, W >> i + 2), Math.max(1, H >> i + 2)));
    const s = H / 800; this.paint.uniforms.px.value.set(s / W, s / H); this.paint.uniforms.res.value.set(W / s, H / s);
  }
  pass(m, to) { this.tri.material = m; this.r.setRenderTarget(to); this.r.render(this.scene, this.cam); }
  render(scene, cam) {
    const r = this.r, t2 = Math.tan(cam.fov * Math.PI / 360); this.near.value = cam.near; this.far.value = cam.far; this.proj.value.set(t2 * cam.aspect, t2, 0, 0); r.setRenderTarget(this.a); r.render(scene, cam);
    this.pass(this.ao, this.o1); const b = this.blur.uniforms; b.t.value = this.o1.texture; b.dir.value.set(1 / this.o1.width, 0); this.pass(this.blur, this.o2); b.t.value = this.o2.texture; b.dir.value.set(0, 1 / this.o1.height); this.pass(this.blur, this.o1);
    const d = this.down.uniforms; let src = this.a; this.mip.forEach((m, i) => { d.t.value = src.texture; d.px.value.set(1 / src.width, 1 / src.height); d.first.value = i ? 0 : 1; this.pass(this.down, m); src = m; });
    const u = this.upm.uniforms; let lo = this.mip[LV - 1]; for (let i = LV - 2; i >= 0; i--) { u.t.value = this.mip[i].texture; u.lo.value = lo.texture; u.px.value.set(1 / lo.width, 1 / lo.height); this.pass(this.upm, this.up[i]); lo = this.up[i]; }
    const g = this.grade.uniforms, p = P.copy(this.sunDir).multiplyScalar(500).add(cam.position).project(cam), f = P2.copy(this.sunDir).transformDirection(cam.matrixWorldInverse), on = f.z < 0 && Math.abs(p.x) < 1.7 && Math.abs(p.y) < 1.7 && this.shafts > .01;
    if (on) { const y = this.rays.uniforms; y.sun.value.set(p.x * .5 + .5, p.y * .5 + .5, this.shafts * Math.min(1, (1.7 - Math.max(Math.abs(p.x), Math.abs(p.y))) * 1.6)); y.asp.value = cam.aspect; this.pass(this.rays, this.ray); } g.rays.value = on ? this.ray.texture : this.black;
    g.inv.value.copy(cam.matrixWorld); g.eye.value.copy(cam.position); g.sun.value.copy(this.sunDir); g.time.value = performance.now() / 1000 % 10; const brush = this.paint.uniforms.amt.value > 0; this.pass(this.grade, brush ? this.b : null); if (brush) this.pass(this.paint, null);
  }
}
const P = new THREE.Vector3(), P2 = new THREE.Vector3();
