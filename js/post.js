import * as THREE from 'three';
// Turns the rendered frame into something that looks brushed on: colour grade, then an
// edge-preserving Kuwahara filter with wobbling strokes, canvas weave and a vignette.
const vs = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
export class Painter {
  constructor(renderer) {
    this.r = renderer; this.q = 1;
    this.a = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(4, 4) });
    this.b = new THREE.WebGLRenderTarget(4, 4);
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.grade = new THREE.ShaderMaterial({ vertexShader: vs, depthTest: false, depthWrite: false, uniforms: { t: { value: this.a.texture }, shadow: { value: new THREE.Color() }, light: { value: new THREE.Color() }, exposure: { value: 1 } }, fragmentShader: `
      varying vec2 vUv;uniform sampler2D t;uniform vec3 shadow,light;uniform float exposure;
      void main(){vec4 src=texture2D(t,vUv);vec3 c=src.rgb*exposure;c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);c=pow(clamp(c,0.,1.),vec3(1./2.2));
      float l=dot(c,vec3(.3,.59,.11));c=mix(vec3(l),c,.86);c=mix(c,c*shadow*2.,(1.-smoothstep(0.,.55,l))*.55);c=mix(c,c*light*1.6,smoothstep(.4,1.,l)*.45);
      c=mix(c,smoothstep(0.,1.,c),.15);c=c*.95+shadow*.07;gl_FragColor=vec4(c,src.a);}` });
    this.paint = new THREE.ShaderMaterial({ vertexShader: vs, depthTest: false, depthWrite: false, uniforms: { t: { value: this.b.texture }, dep: { value: this.a.depthTexture }, px: { value: new THREE.Vector2() }, res: { value: new THREE.Vector2() }, near: { value: .1 }, far: { value: 1000 }, amt: { value: 1 } }, fragmentShader: `
      varying vec2 vUv;uniform sampler2D t,dep;uniform vec2 px,res;uniform float near,far,amt;
      float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){vec2 s=vUv*res;float z=texture2D(dep,vUv).r;float d=near*far/(far-z*(far-near));
        float sign=clamp((1.-texture2D(t,vUv).a)*2.2,0.,1.);float k=mix(.45,1.35,smoothstep(2.5,30.,d))*amt*(1.-.72*sign); // lettering gets a finer brush
        vec2 wob=(vec2(n(s*.045),n(s*.045+40.))-.5)*3.4*k;vec2 uv=vUv+wob*px;
        vec3 best=texture2D(t,uv).rgb,raw=best;float bv=1e9;
        if(amt>.01)for(int q=0;q<4;q++){vec2 g=vec2(q==0||q==2?-1.:1.,q<2?-1.:1.);vec3 m=vec3(0),v=vec3(0);
          for(int i=0;i<4;i++)for(int j=0;j<4;j++){vec3 c=texture2D(t,uv+vec2(float(i),float(j))*g*px*k*1.25).rgb;m+=c;v+=c*c;}
          m/=16.;v=abs(v/16.-m*m);float e=v.r+v.g+v.b;if(e<bv){bv=e;best=m;}}best=mix(best,raw,sign*.8);
        vec2 r=mat2(.86,-.5,.5,.86)*s+vec2(n(s*.02),n(s*.02+7.))*34.;
        float stroke=n(r*vec2(.05,.42))-n(r*vec2(.05,.42)+vec2(0.,.5));best*=1.+stroke*.085*amt;
        best*=1.+(sin(s.x*2.1)*sin(s.y*2.1))*.012*amt;
        vec2 c=vUv-.5;best*=1.-dot(c,c)*.75;gl_FragColor=vec4(best,1.);}` });
    this.tri = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.grade); this.tri.frustumCulled = false; this.scene.add(this.tri);
  }
  resize(w, h) {
    const k = Math.min(devicePixelRatio, 2, Math.sqrt(1.5e6 * this.q / (w * h))), W = Math.max(2, w * k | 0), H = Math.max(2, h * k | 0);
    this.r.setPixelRatio(1); this.r.setSize(W, H, false); this.a.setSize(W, H); this.b.setSize(W, H);
    const s = H / 800; this.paint.uniforms.px.value.set(s / W, s / H); this.paint.uniforms.res.value.set(W / s, H / s);
  }
  render(scene, cam) {
    this.paint.uniforms.near.value = cam.near; this.paint.uniforms.far.value = cam.far;
    this.r.setRenderTarget(this.a); this.r.render(scene, cam);
    this.tri.material = this.grade; this.r.setRenderTarget(this.b); this.r.render(this.scene, this.cam);
    this.tri.material = this.paint; this.r.setRenderTarget(null); this.r.render(this.scene, this.cam);
  }
}
