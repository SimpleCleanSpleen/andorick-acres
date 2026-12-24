import * as THREE from 'three';
import { rng, clamp, Slab, toon } from './util.js';
import { mt, ID, shared, matGLSL, noise, lampLit } from './mat.js';
import { shops, handmade } from './shops.js';
import { home } from './home.js';
import { fences } from './fences.js';

export class World {
  constructor(data, tex, scene) {
    this.d = data; this.scene = scene; [this.x0, this.z0, this.x1, this.z1] = data.b;
    this.cells = new Map(); this.floors = []; this.shrubs = []; this.plants = []; this.glow = []; this.fallen = [];
    this.terrain(tex); this.roads(tex.paving.image); this.buildings(); this.props(); this.lampMap();
  }
  height(x, z) {
    const { gx, gz, h } = this.d;
    const u = clamp((x - this.x0) / (this.x1 - this.x0), 0, .99999) * (gx - 1), v = clamp((z - this.z0) / (this.z1 - this.z0), 0, .99999) * (gz - 1);
    const i = u | 0, j = v | 0, fx = u - i, fz = v - j, k = j * gx + i;
    const a = h[k], b = h[k + 1], c = h[k + gx], d = h[k + gx + 1];
    return (fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz)) / 100;
  }
  // What you stand on: the ground, or a porch.
  floor(x, z) { let h = this.height(x, z); for (const f of this.floors) if (World.push(f, x, z, .05)) h = Math.max(h, f.y + (f.tilt ? f.tilt * ((x - f.x) * Math.cos(f.yaw) - (z - f.z) * Math.sin(f.yaw)) : 0)); return h; }
  terrain(tex) {
    const { gx, gz } = this.d, pos = [], uv = [], idx = [], W = this.x1 - this.x0, D = this.z1 - this.z0;
    for (let j = -1; j <= gz; j++) for (let i = -1; i <= gx; i++) {
      const u = clamp(i / (gx - 1), 0, 1), v = clamp(j / (gz - 1), 0, 1);
      const x = this.x0 + u * W + (i < 0 ? -400 : i >= gx ? 400 : 0), z = this.z0 + v * D + (j < 0 ? -400 : j >= gz ? 400 : 0);
      pos.push(x, this.height(this.x0 + u * W, this.z0 + v * D), z); uv.push(u, 1 - v);
    }
    const n = gx + 2;
    for (let j = 0; j < gz + 1; j++) for (let i = 0; i < gx + 1; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const mat = this.groundMat = new THREE.MeshStandardMaterial({ map: tex.ground, metalness: 0 });
    mat.onBeforeCompile = s => { // surveyed pavement: red = road, green = driveway or parking, blue = sidewalk or patio
      Object.assign(s.uniforms, shared, { paving: { value: tex.paving }, paveColor: { value: tex.color } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;uniform sampler2D paving,paveColor;' + matGLSL + noise + `
        vec3 lay(float l,vec2 p,out vec3 n){vec3 u=vec3(p.x,p.y,0.)/MS[int(l)];u.z=l;n=texture(matN,u).rgb;return texture(matC,u).rgb/MA[int(l)];}`).replace('#include <map_fragment>', `
        vec2 q=vWP.xz;vec3 nA,nB,nT=vec3(.5,.5,.9);float rough=.95;vec3 p=texture2D(paving,vMapUv).rgb,w=max(fwidth(p)*.75,vec3(.03));float wob=(vn(q*3.1)-.5)*.09+(vn(q*11.)-.5)*.05;vec3 k=smoothstep(.5-w,.5+w,p+vec3(wob,wob*.35,wob*.2));
        float a=vn(q*.055),b=vn(q*.31+9.),c=vn(q*1.4);
        if(max(max(k.r,k.g),k.b)<.998){ // lawn: two scales of turf, patchy with clover, dry spots and bare soil
          vec3 g1=lay(7.,q,nA),g2=texture(matC,vec3((mat2(.8,.6,-.6,.8)*q*.37+3.7)/MS[7],7.)).rgb/MA[7];vec3 t=mix(g1,g2,.42);nT=nA;vec3 base=mix(texture2D(map,vMapUv).rgb,vec3(.115,.150,.046),.72);base*=.80+.42*a;base=mix(base,base*vec3(1.35,1.12,.72),smoothstep(.52,.86,b)*.55);base=mix(base,vec3(.105,.077,.047),smoothstep(.80,.95,b*.55+c*.5)*.55);diffuseColor.rgb=base*t; }
        float rim=smoothstep(.10,.5,max(max(p.r,p.g),p.b)+wob);diffuseColor.rgb*=1.-.30*rim*(1.-max(max(k.r,k.g),k.b));
        if(k.g+k.b>.001){vec3 pc=texture2D(paveColor,vMapUv).rgb;float l=dot(pc,vec3(.33));float tar=smoothstep(.17,.10,l);vec3 n1,n2;vec3 cc=lay(4.,q,n1)*mix(pc,vec3(l),.35)*1.05,ta=lay(6.,q,n2)*(pc*.62+.012);vec3 d=mix(cc,ta,tar);d*=.86+.22*b;d=mix(d,d*vec3(.72,.70,.66),smoothstep(.62,.9,a*.6+c*.45)*.6);float g=max(k.g,k.b);
          float seam=k.b>.5?0.:0.;diffuseColor.rgb=mix(diffuseColor.rgb,d,g);nT=mix(nT,mix(n1,n2,tar),g);rough=mix(rough,.86,g);}
        if(k.r>.001){vec3 n1;vec3 r=lay(6.,q,n1);vec3 base=vec3(.118,.118,.122)*(.80+.34*a)*(.92+.16*b);
          float sn=abs(vnh(q*.23+vn(q*.9)*.35+17.)-.5),sn2=abs(vnh(q*.41+vn(q*1.3)*.3+3.)-.52);float old=smoothstep(.46,.60,a);float tarl=max(smoothstep(.0070,.0030,sn)*old,smoothstep(.0055,.0025,sn2)*smoothstep(.55,.68,a));base=mix(base,vec3(.040,.040,.042),tarl*.72);
          float edge=smoothstep(.97,.6,p.r)*(.5+.5*b);base=mix(base,vec3(.115,.098,.074),edge*.45);diffuseColor.rgb=mix(diffuseColor.rgb,base*mix(vec3(1.),r,.85-.4*tarl),k.r);nT=mix(nT,n1,k.r);rough=mix(rough,mix(.88,.80,tarl)-.10*smoothstep(.55,.9,b),k.r);}
        float far=smoothstep(90.,20.,length(vViewPosition));vec3 bt=vec3((nT.xy*2.-1.)*far,1.);bt.z=sqrt(max(.05,1.-dot(bt.xy,bt.xy)));rough=mix(rough,rough*nT.z/.9,.5);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(rough,.2,1.);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bump(normal,-vViewPosition,vec2(q.x,-q.y),bt);'); lampLit(s, 1, false);
    };
    const K = 24, col = gx + 1, row = gz + 1; // drawn in blocks so that only the ground in view costs anything
    for (let J = 0; J < row; J += K) for (let I = 0; I < col; I += K) { const id = [], box = new THREE.Box3(), v = new THREE.Vector3(); for (let j = J; j < Math.min(row, J + K); j++) for (let i = I; i < Math.min(col, I + K); i++) { const o = (j * col + i) * 6; for (let k = 0; k < 6; k++) { const a = idx[o + k]; id.push(a); box.expandByPoint(v.set(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2])); } }
      const b = new THREE.BufferGeometry(); for (const n of ['position', 'uv', 'normal']) b.setAttribute(n, g.attributes[n]); b.setIndex(id); b.boundingBox = box; b.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); const m = new THREE.Mesh(b, mat); m.receiveShadow = true; this.scene.add(m); }
  }
  roads(img) {
    const W = this.rw = Math.ceil((this.x1 - this.x0) / 1.5), H = this.rh = Math.ceil((this.z1 - this.z0) / 1.5), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H); const px = g.getImageData(0, 0, W, H).data; this.roadMask = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) this.roadMask[i] = px[i * 4] > 110 ? 1 : px[i * 4 + 1] > 110 ? 2 : 0;
    { const w = this.pw = Math.min(3072, img.width), h = this.ph = Math.min(3072, img.height); cv.width = w; cv.height = h; g.drawImage(img, 0, 0, w, h); this.pm = new Uint8Array(w * h); for (let y = 0; y < h; y += 256) { const n = Math.min(256, h - y), d = g.getImageData(0, y, w, n).data; for (let i = 0; i < w * n; i++) this.pm[y * w + i] = Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); } }
    const lines = new Slab();
    const mid = this.d.lanes.filter(l => 'pst'.includes(l[2]) && !l[3]).map(l => l[5].reduce((a, v, i) => (i % 2 ? a.at(-1).push(v) : a.push([v]), a), []));
    for (const p of mid) { const r = { p }; // centre lines, only where there is surveyed road underneath
      for (let i = 0; i < r.p.length - 1; i++) { const [a, b] = r.p[i], [c, d] = r.p[i + 1], L = Math.hypot(c - a, d - b), n = Math.max(1, Math.ceil(L / 2)), nx = -(d - b) / L, nz = (c - a) / L; for (let k = 0; k < n; k++) { const P = t => [a + (c - a) * t / n, b + (d - b) * t / n], [p, q] = [P(k), P(k + 1)]; if (this.surface(...p) !== 1 || this.surface(...q) !== 1) continue;
        for (const o of [-.2, .2]) { const v = (e, w) => { const x = e[0] + nx * (o + w), z = e[1] + nz * (o + w); return [x, this.height(x, z) + .03, z]; }; lines.quad(v(p, -.06), v(p, .06), v(q, .06), v(q, -.06), mt('asphalt', '#b98d2c')); } } } }
    const m = new THREE.Mesh(lines.geometry(), toon({ packed: true, vertexColors: true, roughness: 1.3, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })), N = m.geometry.attributes.normal; for (let i = 0; i < N.count; i++) N.setXYZ(i, 0, 1, 0); m.receiveShadow = true; this.scene.add(m);
  }
  // Paving under a point, from the full-size survey picture: 0 none to 255.
  paved(x, z) { const i = clamp((x - this.x0) / (this.x1 - this.x0) * this.pw | 0, 0, this.pw - 1), j = clamp((z - this.z0) / (this.z1 - this.z0) * this.ph | 0, 0, this.ph - 1); return this.pm[j * this.pw + i]; }
  surface(x, z) { const i = Math.floor((x - this.x0) / 1.5), j = Math.floor((z - this.z0) / 1.5); return this.roadMask[j * this.rw + i] || 0; } // 1 road, 2 driveway, 0 grass
  onRoad(x, z) { return this.surface(x, z) > 0; }

  // ---- collision -------------------------------------------------------
  addObstacle(o) {
    const r = o.r ?? Math.hypot(o.hx, o.hz);
    for (let i = Math.floor((o.x - r) / 12); i <= Math.floor((o.x + r) / 12); i++) for (let j = Math.floor((o.z - r) / 12); j <= Math.floor((o.z + r) / 12); j++) { const k = i * 4096 + j; if (!this.cells.has(k)) this.cells.set(k, []); this.cells.get(k).push(o); }
  }
  nearby(x, z) { const s = new Set(), i = Math.floor(x / 12), j = Math.floor(z / 12); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const o of this.cells.get((i + a) * 4096 + j + b) || []) s.add(o); return s; }
  // Pushes a circle out of anything solid. Returns the corrected position and contact normal.
  resolve(x, z, r, extra = []) {
    let nx = 0, nz = 0, hit = false, what = null;
    for (let pass = 0; pass < 2; pass++) for (const o of [...this.nearby(x, z), ...extra]) {
      if (o.gone || o.fence && r < .5) continue; // people can hop a fence
      const p = World.push(o, x, z, r); if (p) { x += p[0] * p[2]; z += p[1] * p[2]; nx = p[0]; nz = p[1]; hit = true; if (o.car || !what) what = o; }
    }
    const e = 45, X = clamp(x, this.x0 + e, this.x1 - e), Z = clamp(z, this.z0 + e, this.z1 - e), edge = X !== x || Z !== z;
    if (edge) { nx = Math.sign(X - x); nz = Math.sign(Z - z); }
    return { x: X, z: Z, nx, nz, hit: hit || edge, edge, what };
  }
  static push(o, x, z, r) {
    const dx = x - o.x, dz = z - o.z;
    if (o.r !== undefined) { const d = Math.hypot(dx, dz) || 1e-4, k = o.r + r - d; return k > 0 ? [dx / d, dz / d, k] : null; }
    const c = Math.cos(o.yaw), s = Math.sin(o.yaw), u = dx * c - dz * s, v = dx * s + dz * c; // into box space
    const cu = clamp(u, -o.hx, o.hx), cv = clamp(v, -o.hz, o.hz); let a = u - cu, b = v - cv, d = Math.hypot(a, b), k;
    if (d >= r) return null;
    if (d > 1e-5) { a /= d; b /= d; k = r - d; }
    else if (o.hx - Math.abs(u) < o.hz - Math.abs(v)) { a = Math.sign(u) || 1; b = 0; k = o.hx - Math.abs(u) + r; } else { a = 0; b = Math.sign(v) || 1; k = o.hz - Math.abs(v) + r; }
    return [a * c + b * s, -a * s + b * c, k];
  }

  // Things a car can flatten remember which triangles they are, so they can vanish from the big shared mesh.
  smash(o) {
    if (o.gone) return; o.gone = true; this.fallen.push(o);
    for (const [k, a, b] of o.tris) { const at = this.propMesh[k].geometry.index; o.was ||= []; o.was.push([k, a, at.array.slice(a, b)]); at.array.fill(0, a, b); at.addUpdateRange(a, b - a); at.needsUpdate = true; }
  }
  unsmash() { for (const o of this.fallen) { o.gone = false; for (const [k, a, v] of o.was) { const at = this.propMesh[k].geometry.index; at.array.set(v, a); at.addUpdateRange(a, v.length); at.needsUpdate = true; } o.was = null; } this.fallen = []; }

  // ---- buildings -------------------------------------------------------
  buildings() {
    const chunks = new Map(); this.mail = [];
    this.d.buildings.forEach((b, n) => {
      if (handmade(b)) return;
      const key = Math.floor(b.r[0][0] / 160) + ',' + Math.floor(b.r[0][1] / 160);
      if (!chunks.has(key)) chunks.set(key, { solid: new Slab(), dark: new Slab(ID.glass), lit: new Slab(ID.glass) });
      this.building(b, rng(n * 977 + 13), chunks.get(key));
    });
    const solid = this.solidMat = toon({ packed: true, vertexColors: true }), dark = this.glassMat = toon({ packed: true, vertexColors: true, glass: true, envMapIntensity: 1.5 });
    this.litMat = toon({ packed: true, color: '#5a6468', glass: true, emissive: '#ffb45e', emissiveIntensity: 0, envMapIntensity: 1.5 });
    for (const c of chunks.values()) for (const [M, mat, sh] of [[c.solid, solid, true], [c.dark, dark, false], [c.lit, this.litMat, false]]) { if (!M.k) continue; const m = new THREE.Mesh(M.geometry(), mat); m.castShadow = sh; m.receiveShadow = true; this.scene.add(m); }
    shops(this);
  }
  // Footprint, roof shape, eave and ridge heights are measured; `b.s` is the recorded style and `b.y` the decade built.
  building(b, R, M) {
    if (b.home) return home(this, b, M);
    const pick = a => a[R() * a.length | 0], S = M.solid, yaw = b.n, c = Math.cos(yaw), s = Math.sin(yaw), [cx, cz] = b.r[0];
    const onU = Math.abs(s * Math.cos(b.t) + c * Math.sin(b.t)) > .7, toW = (x, z) => [cx + x * c + z * s, cz - x * s + z * c], G = (x, z) => this.height(...toW(x, z));
    const st = b.s || '', defH = st[0] === '3' ? 8 : st[0] === '2' ? 5.6 : 3;
    const parts = b.r.map(([x, z, w, d], i) => {
      const dx = x - cx, dz = z - cz, p = { x: dx * c - dz * s, z: dx * s + dz * c, w: onU ? d : w, d: onU ? w : d, wx: x, wz: z }, q = b.q?.[i], gy = this.height(x, z);
      if (q) { const a = q[3] ? b.t + Math.PI / 2 : b.t, ox = Math.cos(a) * q[2], oz = Math.sin(a) * q[2]; p.ridge = q[0]; p.slope = q[1]; p.off = ox * c - oz * s + ox * s + oz * c; p.type = q[4]; p.along = q[3] ? !onU : onU; } // along: ridge runs left to right
      else { p.along = p.w >= p.d; p.slope = .42; p.off = 0; p.type = 1; p.ridge = gy + (b.k === 'shed' ? 2.3 : defH) + Math.min(p.w, p.d) / 2 * .42; }
      const H = (p.along ? p.d : p.w) / 2; if (p.type === 0) p.slope = 0; p.eave = [-1, 1].map(e => p.ridge - p.slope * (H - e * p.off)); // eave heights on the - and + sides
      const low = Math.min(...p.eave) - gy, min = b.k === 'shed' ? 1.7 : 2.35; if (low < min) { p.ridge += min - low; p.eave = p.eave.map(v => v + min - low); } return p;
    });
    const main = parts[0], front = main.z + main.d / 2; let lo = 1e9; for (const p of parts) for (const i of [-1, 1]) for (const j of [-1, 1]) lo = Math.min(lo, G(p.x + i * p.w / 2, p.z + j * p.d / 2));
    const base = Math.max(G(0, front + 1), G(main.w * .3, front + 1), G(-main.w * .3, front + 1)) + .2, sink = lo - base - .6; for (const m of [S, M.dark, M.lit]) m.at(cx, base, cz, yaw);
    for (const p of parts) { p.ridge -= base; p.eave = p.eave.map(v => v - base); }
    const lum = (b.c[0] + b.c[1] + b.c[2]) / 3, roof = new THREE.Color().setRGB(...b.c.map(v => clamp(lum + (v - lum) * 1.35 - 14, 38, 150) / 255), THREE.SRGBColorSpace), white = '#e4e1d8', found = mt('concrete', '#77716a'); roof.m = ID.shingle;
    const old = b.y && b.y < 1990, inset = b.k === 'big' || b.k === 'terrace' ? .1 : .32;
    const siding = pick(b.y >= 1990 || !b.y ? ['#d9d2bd', '#cfc4a6', '#c4b48f', '#b9b4a6', '#a9adab', '#ddd8ca', '#9aa5a8', '#bfae8c', '#8f9a92'].map(c => mt('siding', c)) : ['#ddd8ca', '#d9d2bd', '#cdbf95', '#c4b48f', '#a9adab', '#8f9f97', '#b9b4a6', '#93a3ad'].map(c => mt('siding', c))), brick = mt('brick', pick(['#8f5a49', '#85503f', '#9a6552', '#7c4c40']));
    let wall = b.w ? mt('siding', b.w[0]) : b.m === 'brick' ? brick : b.m === 'stucco' ? mt('stucco', '#cbbda0') : siding, face = wall; if (!b.w && old && b.y >= 1960 && (st[0] === '1' || st === 'foyer' || st === 'level') && R() < .6) face = brick; else if (!b.w && b.y >= 1990 && R() < .25) face = brick; if (b.home) wall = face = '#a25d46';
    const dark = '#23282a', shut = b.home || b.w ? dark : pick([dark, dark, '#5d2a26', '#27424a', '#2f4636', null, null]), door = b.home ? '#e6e2d6' : pick(['#7d2f28', '#23454a', '#3c2c24', '#e0dac8', '#2f4a35', '#e0dac8']);

    // ---- roofs and walls straight from the fitted planes
    const shell = (p, col, colF) => {
      const A = p.along, H = (A ? p.d : p.w) / 2, L = (A ? p.w : p.d) / 2, o = clamp(p.off, -H * .6, H * .6), T = .16, P = (l, y, t) => A ? [p.x + l, y, p.z + t] : [p.x + t, y, p.z + l], r = p.ridge, y = t => r - p.slope * Math.abs(t - o);
      const h = H - inset, l = L - inset, hip = p.type === 2 ? Math.min(H, L - .3) : 0;
      if (p.type === 0) { S.box(p.x, r - .12, p.z, p.w, .3, p.d, roof); S.box(p.x, sink, p.z, p.w - inset * 2, r - sink - .1, p.d - inset * 2, col); return; }
      for (const e of [-1, 1]) { const E = e * H, ye = y(E);
        S.quad(P(-L + hip, r + T, o), P(L - hip, r + T, o), P(L, ye + T, E), P(-L, ye + T, E), roof); S.quad(P(-L, ye, E), P(L, ye, E), P(L, ye + T, E), P(-L, ye + T, E), white);
        S.quad(P(-L + hip, r - .02, o), P(L - hip, r - .02, o), P(L, ye - .02, E), P(-L, ye - .02, E), white);
        if (hip) { S.tri(P(e * (L - hip), r + T, o), P(e * L, y(-H) + T, -H), P(e * L, y(H) + T, H), roof); S.quad(P(e * L, y(-H), -H), P(e * L, y(H), H), P(e * L, y(H) + T, H), P(e * L, y(-H) + T, -H), white); }
        else for (const g of [-1, 1]) S.quad(P(g * L, r - .04, o), P(g * L, r + T, o), P(g * L, ye + T, E), P(g * L, ye - .04, E), white);
        const t = e * h, fc = A && e > 0 ? colF : col; S.quad(P(-l, sink, t), P(l, sink, t), P(l, y(t), t), P(-l, y(t), t), fc);
        const gc = !A && e > 0 ? colF : col, top = hip ? Math.min(y(-h), y(h)) : 0; if (hip) S.quad(P(e * l, sink, -h), P(e * l, sink, h), P(e * l, top, h), P(e * l, top, -h), gc);
        else { S.quad(P(e * l, sink, -h), P(e * l, sink, h), P(e * l, y(h), h), P(e * l, y(-h), -h), gc); S.tri(P(e * l, y(-h), -h), P(e * l, y(h), h), P(e * l, r, o), wall === face ? gc : wall); } }
    };
    const solidPart = p => this.addObstacle({ x: p.wx, z: p.wz, hx: p.w / 2 - inset, hz: p.d / 2 - inset, yaw, h: base + p.ridge });
    // window on side f: 0 front, 1 back, 2 left, 3 right
    const win = (x, y, z, w, h, f, sh = shut, lights = 1) => { const fr = f < 2, k = f === 0 || f === 3 ? 1 : -1, bx = (m, u, v, t, a, q, dd, col) => fr ? m.box(x + u, v, z + k * t, a, q, dd, col) : m.box(x + k * t, v, z + u, dd, q, a, col);
      bx(S, 0, y - .09, .03, w + .2, h + .18, .08, white); { const q = (u, v) => fr ? [x + u, v, z + k * .072] : [x + k * .072, v, z + u]; M.dark.window(q(-w / 2 * k, y), q(w / 2 * k, y), q(w / 2 * k, y + h), q(-w / 2 * k, y + h), R); } bx(S, 0, y + h / 2 - .025, .1, w, .05, .02, white); for (let i = 1; i < lights; i++) bx(S, (i / lights - .5) * w, y, .1, .08, h, .02, white); if (sh) for (const e of [-1, 1]) bx(S, e * (w / 2 + .3), y - .05, .05, .34, h + .1, .06, sh); };
    const covered = (x, z, me) => parts.some(p => p !== me && Math.abs(p.x - x) < p.w / 2 && Math.abs(p.z - z) < p.d / 2);
    const yAt = (p, x, z) => p.type === 0 ? p.ridge : p.type === 2 ? Math.min(...p.eave) : p.ridge - p.slope * Math.abs((p.along ? z - p.z : x - p.x) - p.off);
    const garage = (x, z, w) => { const g0 = clamp(G(x, z + 1) - base + .04, -.9, 0), n = w > 4 ? 2 : 1, q = n === 2 ? 2.5 : Math.min(2.7, w); for (let i = 0; i < n; i++) { const X = x + (i - (n - 1) / 2) * 2.85; S.box(X, g0, z + .02, q + .26, 2.24 - g0 * .5, .08, white); S.box(X, g0, z + .06, q, 2.1 - g0 * .5, .08, '#dcd7c9'); for (const y of [.52, 1.04, 1.56]) S.box(X, y + g0 * .6, z + .11, q, .03, .01, '#a9a498'); if (b.home) for (let j = -1.5; j < 2; j++) M.dark.box(X + j * q / 4.3, 1.68, z + .11, q / 5.4, .26, .02, '#2a3a42'); } };

    if (b.k === 'shed') { for (const p of parts) { shell(p, siding, siding); solidPart(p); } S.box(main.x, 0, front - inset + .03, Math.min(2.4, main.w * .6), 1.95, .08, white); return; }
    if (b.k === 'big') { wall = face = pick([mt('brick', '#9a6250'), mt('stucco', '#a99c84'), mt('stucco', '#b3aa97')]); for (const p of parts) { shell(p, wall, wall); solidPart(p); for (const f of [0, 1]) for (let x = -p.w / 2 + 2.5; x < p.w / 2 - 1.5; x += 4) { const z = p.z + (f ? -1 : 1) * (p.d / 2 - inset); if (!covered(p.x + x, z + (f ? -.6 : .6), p) && yAt(p, p.x + x, z) > 3) win(p.x + x, 1.1, z, 2.4, 1.5, f, null, 3); } } M.lit.box(main.x, 0, front, 2.6, 2.4, .16, '#fff'); S.box(main.x, 2.5, front + .7, 4, .22, 1.6, white); return; }
    if (b.k === 'terrace') { for (const p of parts) { shell(p, siding, siding); solidPart(p); if (p !== main) continue; const n = b.u || Math.max(2, Math.round(p.w / 6)), uw = p.w / n, e = yAt(p, p.x, front - inset), three = st[0] === '3' || e > 6.8; for (let i = 0; i < n; i++) { const x = p.x - p.w / 2 + uw * (i + .5), z = front - inset + .02, col = pick([mt('siding', '#d9d2bd'), mt('siding', '#c4b48f'), mt('siding', '#a9adab'), mt('siding', '#93a3ad'), mt('brick', '#9a6552')]); S.box(x, sink, z, uw - .04, e - sink - .1, .14, col); S.box(x - uw * .3, 0, z + .08, .95, 2.05, .1, pick(['#7d2f28', '#23454a', '#3c2c24'])); if (three) garage(x + uw * .15, z + .06, 2.6); else win(x + uw * .18, .9, z + .07, 1.6, 1.3, 0, null, 2); for (const y of three ? [3.3, 5.8] : [3.4]) if (y + 1.3 < e) { win(x - uw * .22, y, z + .07, 1, 1.25, 0, null); win(x + uw * .22, y, z + .07, 1, 1.25, 0, null); } } } return; }

    // ---- ordinary houses
    for (const p of parts) { shell(p, wall, face); solidPart(p); S.box(p.x, sink, p.z, p.w - inset * 2 + .06, -sink + .1, p.d - inset * 2 + .06, found); }
    const fz = p => p.z + p.d / 2 - inset, eF = yAt(main, main.x, front - inset), foyer = st === 'foyer' || (st[0] === '1' && !b.s.includes('.') && eF > 3.7 && eF < 5), two = !foyer && (eF > 4.5 || (st[0] === '2' && eF > 4.1)), up = two ? 3.45 : 0;
    let gx = null, gp = null, gw = 0; if (b.g) { gw = b.g[1] >= 4.6 ? 5.4 : 2.7; gp = parts.filter(p => Math.abs(p.x - b.g[0]) < p.w / 2 + .3 && p.w > gw + .5).sort((a, q) => fz(q) - fz(a))[0]; if (!gp) { gw = 2.7; gp = parts.filter(p => Math.abs(p.x - b.g[0]) < p.w / 2 && p.w > 3.4).sort((a, q) => fz(q) - fz(a))[0]; } if (gp && gp === main && main.w < 8.5) gw = Math.min(gw, main.w * .5); if (gp) { gx = clamp(b.g[0], gp.x - gp.w / 2 + gw / 2 + .7, gp.x + gp.w / 2 - gw / 2 - .7); garage(gx, fz(gp), gw); } }
    const inGar = (p, x, m) => p === gp && Math.abs(x - gx) < gw / 2 + m;
    let dp = main, dx = main.x, cand = [0, .12, -.12, .24, -.24, .34, -.34].map(k => main.x + k * main.w).filter(x => !covered(x, fz(main) + .5, main) && !inGar(main, x, 1)); if (cand.length) dx = cand[two || foyer ? 0 : Math.min(cand.length - 1, R() * 3 | 0)];
    const dz = fz(dp), dy = foyer ? .5 : 0; S.box(dx, dy, dz + .02, 1.32, 2.3, .1, white); S.box(dx, dy, dz + .07, .95, 2.1, .08, door); M.lit.box(dx + .9, dy + 1.75, dz + .08, .15, .28, .14, '#fff'); this.glow.push([...S.world(dx + .7, dz + .7), 6.5, .75, '#ffcf95']); S.box(dx, sink, dz + .75, 2.1, dy - sink + .02, 1.5, mt('concrete', '#9b958a')); S.box(dx, sink, dz + 1.7, 1.6, dy / 2 - sink - .1, .5, mt('concrete', '#8d877d'));
    if (!foyer && !two && R() < .35) { for (const e of [-1, 1]) S.box(dx + e * 1.4, 0, dz + 1.45, .14, Math.min(eF, 2.6), .14, white); S.box(dx, Math.min(eF, 2.6) - .05, dz + .75, 3.2, .16, 1.7, roof); }
    for (const p of parts) for (const f of [0, 1, 2, 3]) {
      const fr = f < 2, len = (fr ? p.w : p.d) - 2 * inset, sgn = f === 0 || f === 3 ? 1 : -1, n = Math.max(1, Math.round(len / (fr ? 3 : 4.2)));
      for (let i = 0; i < n; i++) { const t = -len / 2 + len / n * (i + .5), x = fr ? p.x + t : p.x + sgn * (p.w / 2 - inset), z = fr ? p.z + sgn * (p.d / 2 - inset) : p.z + t, ox = fr ? 0 : sgn * .5, oz = fr ? sgn * .5 : 0; if (len / n < 1.6 || covered(x + ox, z + oz, p)) continue;
        const e = yAt(p, x, z) - .2, big = f === 0 && !two && !foyer && len / n > 2.9 && (i * 7 + n) % 3 === 1, keep = f === 0 || R() < .72, rows = foyer && e > 3.6 ? [[.35, .8], [2.55, 1.2]] : [[.95, 1.25], [3.6, 1.25], [6.2, 1.2]];
        rows.forEach(([y, h], r) => { if (y + h > e || !keep) return; if (f === 0 && ((r === 0 || foyer && r === 1 && false) && (inGar(p, x, .7) || p === dp && Math.abs(x - dx) < 1.65))) return; win(x, y, z, big ? 2 : foyer && r === 0 ? 1.1 : 1, h, f, f === 0 && !(foyer && r === 0) ? shut : null, big ? 3 : 1); }); } }
    if (old ? R() < .6 : R() < .25) { const e = gx !== null ? -Math.sign(gx - main.x) || 1 : 1, X = main.x + e * (main.w / 2 - inset + .3), Z = main.z - main.d * .1; if (!covered(X, Z, main)) S.box(X, sink, Z, .7, main.ridge + .7 - sink, 1.2, brick); }
    this.yard(b, toW, main, front, dx, gp === main ? gx : 1e9, R);
  }
  yard(b, toW, main, front, dx, gx, R) {
    const [cx, cz] = b.r[0], tx = b.f[0] - cx, tz = b.f[1] - cz, L = Math.hypot(tx, tz); this.mail.push([b.f[0] - tx / L * 5.2 + tz / L * 3, b.f[1] - tz / L * 5.2 - tx / L * 3, Math.atan2(tx, tz)]);
  }
  // One picture of the whole map with a pool of light under every lamp.
  lampMap() {
    const n = 1536, cv = document.createElement('canvas'); cv.width = cv.height = n; const g = cv.getContext('2d'), W = this.x1 - this.x0, D = this.z1 - this.z0; g.fillStyle = '#000'; g.fillRect(0, 0, n, n); g.globalCompositeOperation = 'lighter';
    for (const [x, z, r, p, col] of this.glow) { const X = (x - this.x0) / W * n, Y = (z - this.z0) / D * n, R = r / W * n, c = new THREE.Color(col), f = g.createRadialGradient(X, Y, 0, X, Y, R); for (let i = 0; i <= 8; i++) { const t = i / 8, v = Math.sqrt(p * (1 - t * t) ** 2 / (1 + 7 * t * t)); f.addColorStop(t, `rgb(${[c.r, c.g, c.b].map(q => Math.sqrt(q) * v * 255 | 0)})`); } g.fillStyle = f; g.fillRect(X - R, Y - R, 2 * R, 2 * R); }
    const t = new THREE.CanvasTexture(cv); t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; shared.lampMap.value = t; shared.lampArea.value.set(this.x0, this.z0, W, D);
  }
  props() { // lights, signs, fences, decks and pools, all at surveyed positions
    const sets = [], by = new Map(), water = new Slab(ID.glass); let M, lit, wire, set; const use = (x, z) => { const k = Math.floor(x / 130) + ',' + Math.floor(z / 130); if (!by.has(k)) { by.set(k, sets.length); sets.push([new Slab(), new Slab(ID.glass), new Slab()]); } set = by.get(k); [M, lit, wire] = sets[set]; };
    const at = (x, z, yaw) => { use(x, z); const y = this.height(x, z); M.at(x, y, z, yaw); lit.at(x, y, z, yaw); };
    const mark = () => M ? [M.k, lit.k, wire.k] : [0, 0, 0], knock = (o, from, min, col) => { o.tris = [M, lit, wire].map((m, i) => [set * 3 + i, from[i], m.k]).filter(t => t[2] > t[1]); o.brk = min; o.col = col; this.addObstacle(o); };
    for (const [x, z, yaw] of this.mail) { if (this.onRoad(x, z)) continue; at(x, z, yaw); const m0 = mark(); M.box(0, -.2, 0, .1, 1.2, .1, '#6b5a48'); M.box(0, 1, .05, .22, .24, .5, '#3c4346'); M.box(.13, 1.12, .1, .03, .2, .05, '#a5402f'); knock({ x, z, r: .1, h: -1e9 }, m0, 1.5, '#6b5a48'); }
    { const [x, z, yaw] = this.homeMail; at(x, z, yaw); const m0 = mark(); M.box(0, -.3, 0, .12, 1.95, .12, '#1f2325'); M.box(0, 1.65, 0, .17, .05, .17, '#1f2325'); M.box(0, 1.7, 0, .1, .1, .1, '#1f2325'); M.box(0, .95, .12, .1, .08, .62, '#1f2325'); M.box(0, 1.03, .16, .24, .26, .54, '#23282a'); M.box(0, 1.29, .16, .16, .04, .54, '#23282a'); M.box(.14, 1.15, .2, .03, .18, .05, '#a5402f'); M.box(0, .62, .07, .5, .2, .03, '#2b3032'); knock({ x, z, r: .1, h: -1e9 }, m0, 1.5, '#1f2325'); }
    for (const [x, z, yaw, pole] of this.d.lamps) { at(x, z, yaw); const m0 = mark(); if (pole) this.addObstacle({ x, z, r: .18, h: -1e9 }); this.glow.push(pole ? [...M.world(0, 2.25), 21, .95, '#ffc58a'] : [x, z, 13, .8, '#ffe0b0']);
      if (pole) { M.box(0, -.4, 0, .26, 10.4, .26, '#5d4c3d'); M.box(0, 9.1, 0, 1.9, .12, .12, '#5d4c3d'); M.box(0, 7.7, 1.1, .08, .08, 2.2, '#8b8f8c'); M.box(0, 7.62, 2.2, .3, .15, .6, '#8b8f8c'); lit.box(0, 7.52, 2.25, .26, .1, .4, '#fff'); }
      else { M.box(0, -.3, 0, .3, .8, .3, '#23272a'); M.box(0, .4, 0, .11, 3.5, .11, '#23272a'); lit.box(0, 3.92, 0, .24, .38, .24, '#fff'); M.box(0, 3.86, 0, .34, .06, .34, '#23272a'); M.box(0, 4.3, 0, .4, .07, .4, '#23272a'); M.box(0, 4.37, 0, .2, .14, .2, '#23272a'); knock({ x, z, r: .1, h: -1e9 }, m0, 7, '#23272a'); } }
    const font = { S: 'fcf3f', T: 'f4444', O: 'f999f', P: 'f9f88', 2: 'f1f8f', 5: 'f8f1f' }, text = (t, y, h, col) => { const u = h / 5, w = t.length * 5 - 1; [...t].forEach((ch, i) => [...font[ch]].forEach((row, j) => { for (let k = 0; k < 4; k++) if (parseInt(row, 16) >> (3 - k) & 1) M.box((i * 5 + k + .5 - w / 2) * u * .8, y + (4 - j) * u, .075, u * .8, u, .01, col); })); };
    const plate = (n, r, y, col, z, rot = 0) => { for (let i = 0; i < n; i++) { const a = rot + i / n * 6.2832, b = rot + (i + 1) / n * 6.2832; M.tri([0, y, z], [Math.cos(a) * r, y + Math.sin(a) * r, z], [Math.cos(b) * r, y + Math.sin(b) * r, z], col); } };
    for (const [x, z, yaw, k] of this.d.signs) { at(x, z, yaw); const m0 = mark(); M.box(0, -.2, 0, .06, k === 'name' ? 2.9 : 2.8, .05, '#7d827f');
      if (k === 'stop') { const o = Math.PI / 8; plate(8, .41, 2.45, '#8b8f8c', .035, o); plate(8, .41, 2.45, '#e4e0d4', .045, o); plate(8, .37, 2.45, '#a8261f', .06, o); text('STOP', 2.34, .22, '#ece8dc'); }
      else if (k === 'speed') { M.box(0, 1.95, .04, .6, .76, .03, '#e4e0d4'); text('25', 2.05, .34, '#23272a'); M.box(0, 2.52, .06, .4, .05, .01, '#23272a'); }
      else if (k === 'warn') { plate(4, .5, 2.4, '#8b8f8c', .035); plate(4, .5, 2.4, '#d3a52f', .05); }
      else if (k === 'park') { M.box(0, 2.05, .04, .3, .45, .03, '#e4e0d4'); plate(10, .1, 2.33, '#a8261f', .06); }
      else { M.box(0, 2.5, 0, .85, .2, .04, '#2c5a44'); M.box(0, 2.72, 0, .04, .2, .85, '#2c5a44'); } knock({ x, z, r: .06, h: -1e9 }, m0, 2, k === 'stop' ? '#a8261f' : '#7d827f'); }
    fences(this, { begin: (x, z) => { use(x, z); return { M, wire, from: mark() }; }, end: knock });
    const poly = (G, p, top, col, skirt, scol) => { const f = THREE.ShapeUtils.triangulateShape(p.map(v => new THREE.Vector2(...v)), []); G.at(0, 0, 0, 0); for (const t of f) G.tri(...t.map(i => [p[i][0], top, p[i][1]]), col); if (skirt) p.forEach((v, i) => { const w = p[(i + 1) % p.length]; M.at(0, 0, 0, 0); M.quad([v[0], top, v[1]], [w[0], top, w[1]], [w[0], top - skirt, w[1]], [v[0], top - skirt, v[1]], scol); }); };
    const deckTop = p => Math.max(...p.map(v => this.height(...v))) + .45, inside = (x, z, p) => { let c = false; p.forEach(([a, b], i) => { const [d, e] = p[(i + 1) % p.length]; if (b > z !== e > z && x < (d - a) * (z - b) / (e - b) + a) c = !c; }); return c; };
    for (const p of this.d.decks) use(...p[0]), poly(M, p, deckTop(p), mt('boards', '#8d7458'), 1.1, mt('boards', '#6a5744'));
    for (const p of this.d.pools) { use(...p[0]); const cx = p.reduce((a, v) => a + v[0], 0) / p.length, cz = p.reduce((a, v) => a + v[1], 0) / p.length, deck = this.d.decks.find(q => inside(cx, cz, q)), y = deck ? deckTop(deck) + .04 : Math.max(...p.map(v => this.height(...v))) + .1, out = p.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz) || 1; return [x + (x - cx) / l * .45, z + (z - cz) / l * .45]; }); poly(M, out, y, mt('concrete', '#c2baa7'), .8, mt('concrete', '#a39c8c')); poly(water, p, y + .03, '#2f8f9c'); this.addObstacle({ x: cx, z: cz, r: Math.min(...p.map(v => Math.hypot(v[0] - cx, v[1] - cz))) + .2, h: -1e9 }); }
    const add = (g, m, s) => { const o = new THREE.Mesh(g.geometry(), m); o.castShadow = o.receiveShadow = s; this.scene.add(o); return o; };
    const net = toon({ packed: true, vertexColors: true, transparent: true, depthWrite: false }), old = net.onBeforeCompile; net.onBeforeCompile = s => { old(s); s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      { vec2 g=vec2(vTuv.x+vTuv.y,vTuv.x-vTuv.y)/.0806,f=abs(fract(g)-.5),w=fwidth(g);float t=.034;vec2 k=1.-smoothstep(vec2(t)-w*.5,vec2(t)+w*.5,.5-f);k=mix(k,vec2(t*2.),smoothstep(.35,1.2,w));diffuseColor.a=max(k.x,k.y); }
      #include <opaque_fragment>`); }; net.customProgramCacheKey = () => 'net';
    this.propMesh = sets.flatMap(([m, l, w]) => [add(m, this.solidMat, true), add(l, this.litMat, false), add(w, net, false)]); for (const m of this.propMesh) { m.geometry.index.setUsage(THREE.DynamicDrawUsage); m.onBeforeShadow = (r, o, c, sc, g) => { if (sc.right > 100) g.setDrawRange(0, 0); }; m.onAfterShadow = (r, o, c, sc, g) => g.setDrawRange(0, Infinity); } // the wide shadow map skips fences and posts
    this.water = add(water, toon({ packed: true, vertexColors: true, glass: true, roughness: 1, envMapIntensity: 1.3 }), false);
  }
}
