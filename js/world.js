import * as THREE from 'three';
import { rng, clamp, Mesher, toon } from './util.js';

const noiseGLSL = `
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
`;
// Breaks up flat colour with streaky, brush-like variation in world space.
function brushy(mat, amount, streak) {
  mat.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;' + noiseGLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { vec2 q=vWP.xz; vec2 w=vec2(vn(q*.21),vn(q*.21+31.))*3.; vec2 r=mat2(.8,-.6,.6,.8)*q+w;
        float n=vn(r*vec2(.55,${streak}))*.35+vn(r.yx*vec2(.8,${streak})+9.)*.25+vn(q*.35)*.4; diffuseColor.rgb*=1.+(n-.5)*${amount}; }`);
  };
  return mat;
}

export class World {
  constructor(data, tex, scene) {
    this.d = data; this.scene = scene; [this.x0, this.z0, this.x1, this.z1] = data.b;
    this.cells = new Map(); this.lit = []; this.emissive = [];
    this.terrain(tex); this.roads(tex.paving.image); this.buildings(); this.trees(); this.props();
  }
  height(x, z) {
    const { gx, gz, h } = this.d;
    const u = clamp((x - this.x0) / (this.x1 - this.x0), 0, .99999) * (gx - 1), v = clamp((z - this.z0) / (this.z1 - this.z0), 0, .99999) * (gz - 1);
    const i = u | 0, j = v | 0, fx = u - i, fz = v - j, k = j * gx + i;
    const a = h[k], b = h[k + 1], c = h[k + gx], d = h[k + gx + 1];
    return (fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz)) / 100;
  }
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
    const mat = brushy(new THREE.MeshLambertMaterial({ map: tex.ground }), '.42', '3.2'), brush = mat.onBeforeCompile;
    mat.onBeforeCompile = s => { // surveyed pavement: red = road, green = driveway or parking, blue = sidewalk or patio
      s.uniforms.paving = { value: tex.paving }; s.uniforms.paveColor = { value: tex.color };
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D paving,paveColor;').replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 p=texture2D(paving,vMapUv).rgb,w=max(fwidth(p)*.75,vec3(.05)),k=smoothstep(.5-w,.5+w,p);vec3 c=texture2D(paveColor,vMapUv).rgb;
          float rim=max(max(k.r,k.g),k.b);diffuseColor.rgb*=1.-.22*smoothstep(.12,.45,max(max(p.r,p.g),p.b))*(1.-rim);
          diffuseColor.rgb=mix(diffuseColor.rgb,c,max(k.g,k.b));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.098,.105,.114),k.r); }`);
      brush(s);
    };
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m);
  }
  roads(img) {
    const W = this.rw = Math.ceil((this.x1 - this.x0) / 1.5), H = this.rh = Math.ceil((this.z1 - this.z0) / 1.5), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H); const px = g.getImageData(0, 0, W, H).data; this.roadMask = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) this.roadMask[i] = px[i * 4] > 110 ? 1 : px[i * 4 + 1] > 110 ? 2 : 0;
    const lines = new Mesher();
    const mid = this.d.lanes.filter(l => 'pst'.includes(l[2]) && !l[3]).map(l => l[5].reduce((a, v, i) => (i % 2 ? a.at(-1).push(v) : a.push([v]), a), []));
    for (const p of mid) { const r = { p }; // centre lines, only where there is surveyed road underneath
      for (let i = 0; i < r.p.length - 1; i++) { const [a, b] = r.p[i], [c, d] = r.p[i + 1], L = Math.hypot(c - a, d - b), n = Math.max(1, Math.ceil(L / 2)), nx = -(d - b) / L, nz = (c - a) / L; for (let k = 0; k < n; k++) { const P = t => [a + (c - a) * t / n, b + (d - b) * t / n], [p, q] = [P(k), P(k + 1)]; if (this.surface(...p) !== 1 || this.surface(...q) !== 1) continue;
        for (const o of [-.2, .2]) { const v = (e, w) => { const x = e[0] + nx * (o + w), z = e[1] + nz * (o + w); return [x, this.height(x, z) + .03, z]; }; lines.quad(v(p, -.08), v(p, .08), v(q, .08), v(q, -.08), '#b9913f'); } } } }
    const m = new THREE.Mesh(lines.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })), N = m.geometry.attributes.normal; for (let i = 0; i < N.count; i++) N.setXYZ(i, 0, 1, 0); m.receiveShadow = true; this.scene.add(m);
  }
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
    let nx = 0, nz = 0, hit = false;
    for (let pass = 0; pass < 2; pass++) for (const o of [...this.nearby(x, z), ...extra]) {
      if (o.fence && r < .5) continue; // people can hop a fence, cars can't
      const p = World.push(o, x, z, r); if (p) { x += p[0] * p[2]; z += p[1] * p[2]; nx = p[0]; nz = p[1]; hit = true; }
    }
    const e = 45, X = clamp(x, this.x0 + e, this.x1 - e), Z = clamp(z, this.z0 + e, this.z1 - e), edge = X !== x || Z !== z;
    if (edge) { nx = Math.sign(X - x); nz = Math.sign(Z - z); }
    return { x: X, z: Z, nx, nz, hit: hit || edge, edge };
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

  // ---- buildings -------------------------------------------------------
  buildings() {
    const chunks = new Map(); this.mail = [];
    this.d.buildings.forEach((b, n) => {
      const key = Math.floor(b.r[0][0] / 160) + ',' + Math.floor(b.r[0][1] / 160);
      if (!chunks.has(key)) chunks.set(key, { solid: new Mesher(), dark: new Mesher(), lit: new Mesher() });
      this.building(b, rng(n * 977 + 13), chunks.get(key));
    });
    const solid = toon({ vertexColors: true }), dark = toon({ vertexColors: true, emissive: '#1c2b33', emissiveIntensity: .5 });
    this.litMat = new THREE.MeshBasicMaterial({ color: '#ffb861', side: THREE.DoubleSide });
    for (const c of chunks.values()) for (const [M, mat, sh] of [[c.solid, solid, true], [c.dark, dark, false], [c.lit, this.litMat, false]]) { if (!M.p.length) continue; const m = new THREE.Mesh(M.geometry(), mat); m.castShadow = m.receiveShadow = sh; this.scene.add(m); }
  }
  // Footprint, roof shape, eave and ridge heights are measured; `b.s` is the recorded style and `b.y` the decade built.
  building(b, R, M) {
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
    const lum = (b.c[0] + b.c[1] + b.c[2]) / 3, roof = new THREE.Color().setRGB(...b.c.map(v => clamp(lum + (v - lum) * 1.5 - 8, 42, 175) / 255), THREE.SRGBColorSpace), white = '#ddd8c8', found = '#77716a';
    const old = b.y && b.y < 1990, inset = b.k === 'big' || b.k === 'terrace' ? .1 : .32;
    const siding = pick(b.y >= 1990 || !b.y ? ['#d9d2bd', '#cfc4a6', '#c4b48f', '#b9b4a6', '#a9adab', '#ddd8ca', '#9aa5a8', '#bfae8c', '#8f9a92'] : ['#ddd8ca', '#d9d2bd', '#cdbf95', '#c4b48f', '#a9adab', '#8f9f97', '#b9b4a6', '#93a3ad']), brick = pick(['#8f5a49', '#85503f', '#9a6552', '#7c4c40']);
    let wall = b.w ? b.w[0] : b.m === 'brick' ? brick : b.m === 'stucco' ? '#cbbda0' : siding, face = wall; if (!b.w && old && b.y >= 1960 && (st[0] === '1' || st === 'foyer' || st === 'level') && R() < .6) face = brick; else if (!b.w && b.y >= 1990 && R() < .25) face = brick; if (b.home) wall = face = '#94604c';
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
    const win = (x, y, z, w, h, f, sh = shut, lights = 1) => { const lit = R() < .4 ? M.lit : M.dark, g = R() < .5 ? '#33474d' : '#2a3a42', fr = f < 2, k = f === 0 || f === 3 ? 1 : -1, bx = (m, u, v, t, a, q, dd, col) => fr ? m.box(x + u, v, z + k * t, a, q, dd, col) : m.box(x + k * t, v, z + u, dd, q, a, col);
      bx(S, 0, y - .09, .03, w + .2, h + .18, .08, white); bx(lit, 0, y, .07, w, h, .05, g); bx(S, 0, y + h / 2 - .025, .1, w, .05, .02, white); for (let i = 1; i < lights; i++) bx(S, (i / lights - .5) * w, y, .1, .08, h, .02, white); if (sh) for (const e of [-1, 1]) bx(S, e * (w / 2 + .3), y - .05, .05, .34, h + .1, .06, sh); };
    const covered = (x, z, me) => parts.some(p => p !== me && Math.abs(p.x - x) < p.w / 2 && Math.abs(p.z - z) < p.d / 2);
    const yAt = (p, x, z) => p.type === 0 ? p.ridge : p.type === 2 ? Math.min(...p.eave) : p.ridge - p.slope * Math.abs((p.along ? z - p.z : x - p.x) - p.off);
    const garage = (x, z, w) => { const g0 = clamp(G(x, z + 1) - base + .04, -.9, 0), n = w > 4 ? 2 : 1, q = n === 2 ? 2.5 : Math.min(2.7, w); for (let i = 0; i < n; i++) { const X = x + (i - (n - 1) / 2) * 2.85; S.box(X, g0, z + .02, q + .26, 2.24 - g0 * .5, .08, white); S.box(X, g0, z + .06, q, 2.1 - g0 * .5, .08, '#dcd7c9'); for (const y of [.52, 1.04, 1.56]) S.box(X, y + g0 * .6, z + .11, q, .03, .01, '#a9a498'); if (b.home) for (let j = -1.5; j < 2; j++) M.dark.box(X + j * q / 4.3, 1.68, z + .11, q / 5.4, .26, .02, '#2a3a42'); } };

    if (b.k === 'shed') { for (const p of parts) { shell(p, siding, siding); solidPart(p); } S.box(main.x, 0, front - inset + .03, Math.min(2.4, main.w * .6), 1.95, .08, white); return; }
    if (b.k === 'big') { wall = face = pick(['#9a6250', '#a99c84', '#b3aa97']); for (const p of parts) { shell(p, wall, wall); solidPart(p); for (const f of [0, 1]) for (let x = -p.w / 2 + 2.5; x < p.w / 2 - 1.5; x += 4) { const z = p.z + (f ? -1 : 1) * (p.d / 2 - inset); if (!covered(p.x + x, z + (f ? -.6 : .6), p) && yAt(p, p.x + x, z) > 3) win(p.x + x, 1.1, z, 2.4, 1.5, f, null, 3); } } M.lit.box(main.x, 0, front, 2.6, 2.4, .16, '#fff'); S.box(main.x, 2.5, front + .7, 4, .22, 1.6, white); return; }
    if (b.k === 'terrace') { for (const p of parts) { shell(p, siding, siding); solidPart(p); if (p !== main) continue; const n = b.u || Math.max(2, Math.round(p.w / 6)), uw = p.w / n, e = yAt(p, p.x, front - inset), three = st[0] === '3' || e > 6.8; for (let i = 0; i < n; i++) { const x = p.x - p.w / 2 + uw * (i + .5), z = front - inset + .02, col = pick(['#d9d2bd', '#c4b48f', '#a9adab', '#93a3ad', '#9a6552']); S.box(x, sink, z, uw - .04, e - sink - .1, .14, col); S.box(x - uw * .3, 0, z + .08, .95, 2.05, .1, pick(['#7d2f28', '#23454a', '#3c2c24'])); if (three) garage(x + uw * .15, z + .06, 2.6); else win(x + uw * .18, .9, z + .07, 1.6, 1.3, 0, null, 2); for (const y of three ? [3.3, 5.8] : [3.4]) if (y + 1.3 < e) { win(x - uw * .22, y, z + .07, 1, 1.25, 0, null); win(x + uw * .22, y, z + .07, 1, 1.25, 0, null); } } } return; }

    if (b.home) return this.homeplace(b, { S, M, parts, main, toW, base, sink, roof, white, wall, win, garage, solidPart, front, inset, tx: b.f });
    // ---- ordinary houses
    for (const p of parts) { shell(p, wall, face); solidPart(p); S.box(p.x, sink, p.z, p.w - inset * 2 + .06, -sink + .1, p.d - inset * 2 + .06, found); }
    const fz = p => p.z + p.d / 2 - inset, eF = yAt(main, main.x, front - inset), foyer = st === 'foyer' || (st[0] === '1' && !b.s.includes('.') && eF > 3.7 && eF < 5), two = !foyer && (eF > 4.5 || (st[0] === '2' && eF > 4.1)), up = two ? 3.45 : 0;
    let gx = null, gp = null, gw = 0; if (b.g) { gw = b.g[1] >= 4.6 ? 5.4 : 2.7; gp = parts.filter(p => Math.abs(p.x - b.g[0]) < p.w / 2 + .3 && p.w > gw + .5).sort((a, q) => fz(q) - fz(a))[0]; if (!gp) { gw = 2.7; gp = parts.filter(p => Math.abs(p.x - b.g[0]) < p.w / 2 && p.w > 3.4).sort((a, q) => fz(q) - fz(a))[0]; } if (gp && gp === main && main.w < 8.5) gw = Math.min(gw, main.w * .5); if (gp) { gx = clamp(b.g[0], gp.x - gp.w / 2 + gw / 2 + .7, gp.x + gp.w / 2 - gw / 2 - .7); garage(gx, fz(gp), gw); } }
    const inGar = (p, x, m) => p === gp && Math.abs(x - gx) < gw / 2 + m;
    let dp = main, dx = main.x, cand = [0, .12, -.12, .24, -.24, .34, -.34].map(k => main.x + k * main.w).filter(x => !covered(x, fz(main) + .5, main) && !inGar(main, x, 1)); if (cand.length) dx = cand[two || foyer ? 0 : Math.min(cand.length - 1, R() * 3 | 0)];
    const dz = fz(dp), dy = foyer ? .5 : 0; S.box(dx, dy, dz + .02, 1.32, 2.3, .1, white); S.box(dx, dy, dz + .07, .95, 2.1, .08, door); M.lit.box(dx + .9, dy + 1.75, dz + .08, .15, .28, .14, '#fff'); S.box(dx, sink, dz + .75, 2.1, dy - sink + .02, 1.5, '#9b958a'); S.box(dx, sink, dz + 1.7, 1.6, dy / 2 - sink - .1, .5, '#8d877d');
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
  // The starting house, modelled by hand: brick rancher, recessed white-posted porch, two-car garage under a lower roof.
  homeplace(b, { S, M, parts, main, toW, sink, roof, white, wall, win, garage, solidPart, front, inset }) {
    const W = main.w, x0 = main.x - W / 2, split = main.x + W / 2, gar = parts[1], x1 = gar.x + gar.w / 2, gF = gar.z + gar.d / 2, gB = gar.z - gar.d / 2, back = main.z - main.d / 2, wing = x0 + 3.9, rec = 1.9, F = front - .35, B = back + .35, eave = 2.62, trim = '#e4e0d4', shutter = '#1f2426', sl = .33;
    const slab = (a, c, f, bk, ye) => { const m = (f + bk) / 2, r = ye + (f - bk) / 2 * sl, T = .18; for (const [z, k] of [[f, 1], [bk, -1]]) { S.quad([a, r + T, m], [c, r + T, m], [c, ye + T, z], [a, ye + T, z], roof); S.quad([a, r, m], [c, r, m], [c, ye, z], [a, ye, z], trim); S.box((a + c) / 2, ye - .06, z - k * .03, c - a, .26, .08, trim); for (const x of [a, c]) S.quad([x, r - .1, m], [x, r + T, m], [x, ye + T, z], [x, ye - .1, z], trim); } for (const x of [a + .35, c - .35]) S.tri([x, ye, bk + .35], [x, ye, f - .35], [x, r - .1, m], wall); return r; };
    const box = (a, c, f, bk, h) => S.box((a + c) / 2, sink, (f + bk) / 2, c - a, h - sink, f - bk, wall);
    const top = slab(x0, split + .3, front, back, eave); slab(split - .2, x1, gF, gB, eave - .28);
    box(x0 + .35, wing, F, B, eave); box(wing, split, F - rec, B, eave); box(split - .3, x1 - .35, gF - .35, gB + .35, eave - .28);
    S.box((wing + split) / 2, sink, F - rec / 2, split - wing, -sink + .06, rec + .1, '#a39c90'); // porch floor
    for (const x of [wing + .12, wing + (split - wing) * .37, split - .1]) S.box(x, 0, F - .06, .2, eave, .2, trim);
    const P = F - rec, dx = wing + (split - wing) * .2; S.box(dx, .06, P + .02, 1.95, 2.25, .1, trim); S.box(dx, .06, P + .07, .95, 2.08, .08, '#efece2'); for (const e of [-1, 1]) { M.lit.box(dx + e * .72, .35, P + .07, .24, 1.7, .05, '#fff'); S.box(dx + e * .2, 1.2, P + .12, .2, .7, .02, '#d2cec2'); } S.box(dx + .36, 1, P + .13, .06, .1, .06, '#3a3a36'); M.lit.box(dx + 1.25, 1.7, P + .1, .15, .3, .15, '#fff');
    win(wing + (split - wing) * .68, .75, P, 3.6, 1.35, 0, shutter, 3); win((x0 + wing) / 2, .9, F, 1.15, 1.25, 0, shutter); garage((split + x1) / 2 - .15, gF - .35, 5.4);
    for (const x of [x0 + 2.5, x0 + 6.5, x0 + 10.5, x0 + 14.5]) win(x, .9, B, 1.1, 1.2, 1, null); for (const z of [main.z - 2, main.z + 1.5]) win(x0 + .35, .95, z, 1, 1.2, 2, null);
    S.box(split - 1, 0, main.z - .6, .75, top + 1, 1.3, '#7f4c3e'); S.box(split - 1, top + 1, main.z - .6, .9, .12, 1.45, '#6b6660');
    S.box(wing + .75, .06, P + .75, .5, .42, .5, '#cfcabb'); S.box(wing + .75, .48, P + .52, .5, .5, .07, '#cfcabb'); // porch chair
    solidPart(main); solidPart(gar); this.shrubs ||= []; for (let x = wing + .6; x < split - .4; x += 1.7) if (Math.abs(x - dx) > 1.2) this.shrubs.push([...toW(x, F + .7), .38]); this.shrubs.push([...toW(x0 + .7, F + 1), .95]);
    const [mx, mz] = [b.f[0] - 2.2, b.f[1] + 5.4]; this.mail.push([mx, mz, Math.PI]); this.shrubs.push([mx + .9, mz + .5, .8]); const [x, z] = toW(dx, F + 1.4); this.home = { x, z, yaw: b.n };
  }

  // ---- greenery ----------------------------------------------------------
  trees() {
    const R = rng(42), blob = (M, x, y, z, r, det, col, sq = 1) => { const g = new THREE.IcosahedronGeometry(r, det), p = g.attributes.position; for (let i = 0; i < p.count; i += 3) { const v = [0, 1, 2].map(k => { const a = p.getX(i + k), b = p.getY(i + k), c = p.getZ(i + k), n = 1 + .13 * Math.sin(a * 7 + b * 5) * Math.cos(c * 6 + b * 3); return [x + a * n, y + b * n * sq, z + c * n]; }); M.tri(...v, col); } };
    const cone = (M, y0, y1, r, col, n = 7) => { for (let i = 0; i < n; i++) { const a = i / n * 6.283, b = (i + 1) / n * 6.283; M.tri([Math.cos(a) * r, y0, Math.sin(a) * r], [Math.cos(b) * r, y0, Math.sin(b) * r], [0, y1, 0], col); } };
    const trunk = (M, h, r) => { for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283, b = (i + 1) / 5 * 6.283, q = (t, y, k) => [Math.cos(t) * r * k, y, Math.sin(t) * r * k]; M.quad(q(a, -.3, 1.3), q(b, -.3, 1.3), q(b, h, .7), q(a, h, .7), '#4a3b32'); } };
    const kinds = [0, 1, 2, 3, 4, 5].map(n => { const k = n % 3, far = n > 2, M = new Mesher(); if (k === 2) { trunk(M, 1.2, .065); cone(M, .8, 2.4, .85, '#8fa08f'); cone(M, 1.6, 3.2, .68, '#a5b5a2'); cone(M, 2.5, 4.1, .45, '#c0ccb8'); } else { trunk(M, 1.9, .075); blob(M, 0, 2.1, 0, .82, far ? 0 : 1, '#9fae98', .85); blob(M, k ? .42 : -.4, 1.85, .3, .55, 0, '#87988a', .85); blob(M, k ? -.3 : .35, 2.65, -.2, .52, far ? 0 : k, '#c9d0ae', .85); } return M.geometry(); });
    const cols = ['#5f7a4c', '#54704f', '#6c7f48', '#4b6a55', '#7b8447', '#5a7a5e'], warm = ['#a8763a', '#97532f', '#b08b3d'], pine = ['#3f5f52', '#365349', '#4a6853'];
    const parked = this.d.cars, chunks = new Map(), list = this.d.trees; this.treeCount = list.length; this.groves = [];
    for (const [x, z, r, h, ever, red] of list) { // position, crown radius and height are all measured
      const kind = ever ? 2 : R() < .5 ? 0 : 1, key = Math.floor(x / 90) + ',' + Math.floor(z / 90) + ',' + kind; if (!chunks.has(key)) chunks.set(key, []);
      const c = new THREE.Color(ever ? pine[R() * 3 | 0] : red ? warm[1] : R() < .06 ? warm[R() * 3 | 0] : cols[R() * 6 | 0]).multiplyScalar(1.7 + R() * .5);
      chunks.get(key).push([x, z, ever ? Math.min(r * 1.1, h * .28) : r * 1.05, h / (ever ? 4.1 : 3.05), R() * 6.28, c]); if (!parked.some(p => Math.hypot(p[0] - x, p[1] - z) < 2.2)) this.addObstacle({ x, z, r: clamp(.012 * h, .08, .32), h: -1e9 });
    }
    const mat = toon({ vertexColors: true }), q = new THREE.Object3D();
    for (const [key, l] of chunks) { const m = new THREE.InstancedMesh(kinds[+key.split(',')[2]], mat, l.length); l.forEach(([x, z, s, h, a, c], i) => { q.position.set(x, this.height(x, z), z); q.scale.set(s, h, s); q.rotation.y = a; q.updateMatrix(); m.setMatrixAt(i, q.matrix); m.setColorAt(i, c); }); m.castShadow = m.receiveShadow = true; this.scene.add(m); m.computeBoundingSphere(); const lo = new THREE.InstancedMesh(kinds[+key.split(',')[2] + 3], mat, l.length); lo.instanceMatrix = m.instanceMatrix; lo.instanceColor = m.instanceColor; lo.boundingSphere = m.boundingSphere; this.scene.add(lo); this.groves.push([m, lo]); }
    const sh = new Mesher(); blob(sh, 0, .35, 0, 1, 1, '#ffffff', .8);
    const sm = new THREE.InstancedMesh(sh.geometry(), mat, this.shrubs.length); this.shrubs.forEach(([x, z, s], i) => { q.position.set(x, this.height(x, z), z); q.scale.setScalar(s); q.rotation.y = i; q.updateMatrix(); sm.setMatrixAt(i, q.matrix); sm.setColorAt(i, new THREE.Color(cols[i % 6])); }); sm.castShadow = sm.receiveShadow = true; this.scene.add(sm);
  }
  // Nearby groves get full trees and shadows, distant ones a cheaper stand-in, and fogged-out ones nothing.
  cull(p, far) { for (const [a, b] of this.groves) { const s = a.boundingSphere, d = Math.hypot(s.center.x - p.x, s.center.z - p.z) - s.radius; a.visible = d < 25; b.visible = !a.visible && d < far; } }
  props() { // lights, signs, fences, decks and pools, all at surveyed positions
    const M = new Mesher(), lit = new Mesher(), water = new Mesher(), at = (x, z, yaw) => { const y = this.height(x, z); M.at(x, y, z, yaw); lit.at(x, y, z, yaw); };
    for (const [x, z, yaw] of this.mail) { if (this.onRoad(x, z)) continue; at(x, z, yaw); M.box(0, -.2, 0, .1, 1.2, .1, '#6b5a48'); M.box(0, 1, .05, .22, .24, .5, '#3c4346'); M.box(.13, 1.12, .1, .03, .2, .05, '#a5402f'); }
    for (const [x, z, yaw, pole] of this.d.lamps) { at(x, z, yaw); this.addObstacle({ x, z, r: pole ? .18 : .1, h: -1e9 });
      if (pole) { M.box(0, -.4, 0, .26, 10.4, .26, '#5d4c3d'); M.box(0, 9.1, 0, 1.9, .12, .12, '#5d4c3d'); M.box(0, 7.7, 1.1, .08, .08, 2.2, '#8b8f8c'); M.box(0, 7.62, 2.2, .3, .15, .6, '#8b8f8c'); lit.box(0, 7.52, 2.25, .26, .1, .4, '#fff'); }
      else { M.box(0, -.3, 0, .3, .8, .3, '#23272a'); M.box(0, .4, 0, .11, 3.5, .11, '#23272a'); lit.box(0, 3.92, 0, .24, .38, .24, '#fff'); M.box(0, 3.86, 0, .34, .06, .34, '#23272a'); M.box(0, 4.3, 0, .4, .07, .4, '#23272a'); M.box(0, 4.37, 0, .2, .14, .2, '#23272a'); } }
    const font = { S: 'fcf3f', T: 'f4444', O: 'f999f', P: 'f9f88', 2: 'f1f8f', 5: 'f8f1f' }, text = (t, y, h, col) => { const u = h / 5, w = t.length * 5 - 1; [...t].forEach((ch, i) => [...font[ch]].forEach((row, j) => { for (let k = 0; k < 4; k++) if (parseInt(row, 16) >> (3 - k) & 1) M.box((i * 5 + k + .5 - w / 2) * u * .8, y + (4 - j) * u, .075, u * .8, u, .01, col); })); };
    const plate = (n, r, y, col, z, rot = 0) => { for (let i = 0; i < n; i++) { const a = rot + i / n * 6.2832, b = rot + (i + 1) / n * 6.2832; M.tri([0, y, z], [Math.cos(a) * r, y + Math.sin(a) * r, z], [Math.cos(b) * r, y + Math.sin(b) * r, z], col); } };
    for (const [x, z, yaw, k] of this.d.signs) { at(x, z, yaw); this.addObstacle({ x, z, r: .06, h: -1e9 }); M.box(0, -.2, 0, .06, k === 'name' ? 2.9 : 2.8, .05, '#7d827f');
      if (k === 'stop') { const o = Math.PI / 8; plate(8, .41, 2.45, '#8b8f8c', .035, o); plate(8, .41, 2.45, '#e4e0d4', .045, o); plate(8, .37, 2.45, '#a8261f', .06, o); text('STOP', 2.34, .22, '#ece8dc'); }
      else if (k === 'speed') { M.box(0, 1.95, .04, .6, .76, .03, '#e4e0d4'); text('25', 2.05, .34, '#23272a'); M.box(0, 2.52, .06, .4, .05, .01, '#23272a'); }
      else if (k === 'warn') { plate(4, .5, 2.4, '#8b8f8c', .035); plate(4, .5, 2.4, '#d3a52f', .05); }
      else if (k === 'park') { M.box(0, 2.05, .04, .3, .45, .03, '#e4e0d4'); plate(10, .1, 2.33, '#a8261f', .06); }
      else { M.box(0, 2.5, 0, .85, .2, .04, '#2c5a44'); M.box(0, 2.72, 0, .04, .2, .85, '#2c5a44'); } }
    for (const l of this.d.fences) for (let i = 0; i < l.length - 1; i++) { const [a, b] = l[i], [c, d] = l[i + 1], L = Math.hypot(c - a, d - b); if (L < .3) continue; const n = Math.ceil(L / 2.4), yaw = Math.atan2(c - a, d - b);
      this.addObstacle({ x: (a + c) / 2, z: (b + d) / 2, yaw, hx: .06, hz: L / 2, h: -1e9, fence: true }); M.at(0, 0, 0, 0);
      for (let k = 0; k <= n; k++) { const x = a + (c - a) * k / n, z = b + (d - b) * k / n, y = this.height(x, z); M.box(x, y - .2, z, .1, 1.45, .1, '#6f6152'); if (k < n) { const X = a + (c - a) * (k + 1) / n, Z = b + (d - b) * (k + 1) / n, Y = this.height(X, Z); for (const [u, v] of [[.25, .37], [.65, .77], [1.05, 1.17]]) M.quad([x, y + u, z], [X, Y + u, Z], [X, Y + v, Z], [x, y + v, z], '#85755f'); } } }
    const poly = (G, p, top, col, skirt, scol) => { const f = THREE.ShapeUtils.triangulateShape(p.map(v => new THREE.Vector2(...v)), []); G.at(0, 0, 0, 0); for (const t of f) G.tri(...t.map(i => [p[i][0], top, p[i][1]]), col); if (skirt) p.forEach((v, i) => { const w = p[(i + 1) % p.length]; M.at(0, 0, 0, 0); M.quad([v[0], top, v[1]], [w[0], top, w[1]], [w[0], top - skirt, w[1]], [v[0], top - skirt, v[1]], scol); }); };
    for (const p of this.d.decks) poly(M, p, Math.max(...p.map(v => this.height(...v))) + .45, '#8d7458', 1.1, '#6a5744');
    for (const p of this.d.pools) { const y = Math.max(...p.map(v => this.height(...v))) + .1, cx = p.reduce((a, v) => a + v[0], 0) / p.length, cz = p.reduce((a, v) => a + v[1], 0) / p.length, out = p.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz) || 1; return [x + (x - cx) / l * .45, z + (z - cz) / l * .45]; }); poly(M, out, y, '#c2baa7', .8, '#a39c8c'); poly(water, p, y + .03, '#3f9aa3'); this.addObstacle({ x: cx, z: cz, r: Math.min(...p.map(v => Math.hypot(v[0] - cx, v[1] - cz))) + .2, h: -1e9 }); }
    const add = (g, m, s) => { const o = new THREE.Mesh(g.geometry(), m); o.castShadow = o.receiveShadow = s; this.scene.add(o); };
    add(M, toon({ vertexColors: true }), true); add(lit, this.litMat, false); add(water, toon({ vertexColors: true, emissive: '#174b55', emissiveIntensity: .6 }), false);
  }
}
