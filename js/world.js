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
  constructor(data, groundTex, scene) {
    this.d = data; this.scene = scene; [this.x0, this.z0, this.x1, this.z1] = data.b;
    this.cells = new Map(); this.lit = []; this.emissive = [];
    this.terrain(groundTex); this.roads(); this.buildings(); this.trees(); this.props();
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
    const m = new THREE.Mesh(g, brushy(new THREE.MeshLambertMaterial({ map: tex }), '.42', '3.2')); m.receiveShadow = true; this.scene.add(m);
  }
  roads() {
    this.rw = Math.ceil((this.x1 - this.x0) / 2); this.rh = Math.ceil((this.z1 - this.z0) / 2); this.roadMask = new Uint8Array(this.rw * this.rh);
    const m = new Mesher(), lines = new Mesher();
    for (const r of this.d.roads) {
      const walk = r.k === 'footway' || r.k === 'cycleway', col = walk ? '#9a937f' : r.k === 'service' ? '#65676a' : '#56595d';
      const pts = [];
      for (let i = 0; i < r.p.length - 1; i++) { const [a, b] = r.p[i], [c, d] = r.p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(c - a, d - b) / 3)); for (let k = 0; k < n; k++) pts.push([a + (c - a) * k / n, b + (d - b) * k / n]); }
      pts.push(r.p.at(-1));
      const frames = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0], p[1], -(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
      const strip = (M, o0, o1, n, y, c) => { for (let i = 0; i < frames.length - 1; i++) for (let k = 0; k < n; k++) {
        const q = (f, t) => { const o = o0 + (o1 - o0) * t, x = f[0] + f[2] * o, z = f[1] + f[3] * o; return [x, this.height(x, z) + y, z]; };
        M.quad(q(frames[i], k / n), q(frames[i], (k + 1) / n), q(frames[i + 1], (k + 1) / n), q(frames[i + 1], k / n), c); } };
      strip(m, -r.w / 2, r.w / 2, walk ? 1 : 6, .045, col);
      if (!walk && r.k !== 'service') { // rounded ends hide gaps at joints and cul-de-sacs
        for (const f of [frames[0], frames.at(-1)]) for (let k = 0; k < 12; k++) { const e = a => { const x = f[0] + Math.cos(a) * r.w / 2, z = f[1] + Math.sin(a) * r.w / 2; return [x, this.height(x, z) + .045, z]; }; m.tri([f[0], this.height(f[0], f[1]) + .045, f[1]], e(k * Math.PI / 6), e((k + 1) * Math.PI / 6), col); }
      }
      if (r.k === 'primary' || r.k === 'secondary') { strip(lines, -.3, -.1, 1, .07, '#b9913f'); strip(lines, .1, .3, 1, .07, '#b9913f'); strip(lines, -r.w / 2 + .5, -r.w / 2 + .68, 1, .07, '#b8b6a6'); strip(lines, r.w / 2 - .68, r.w / 2 - .5, 1, .07, '#b8b6a6'); }
      if (!walk) for (const [x, z] of pts) { const R = Math.ceil(r.w / 4); for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const i = Math.round((x - this.x0) / 2) + a, j = Math.round((z - this.z0) / 2) + b; if (Math.hypot(a, b) * 2 <= r.w / 2 + 1 && i >= 0 && j >= 0 && i < this.rw && j < this.rh) this.roadMask[j * this.rw + i] = 1; } }
    }
    const mat = f => brushy(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f * 2 }), '.3', '2.2');
    for (const [M, f] of [[m, -2], [lines, -4]]) {
      const g = M.geometry(), mesh = new THREE.Mesh(g, mat(f)); // smooth upward normals so ribbons don't facet
      const N = g.attributes.normal; for (let i = 0; i < N.count; i++) N.setXYZ(i, 0, 1, 0);
      const P = g.attributes.position; for (let i = 0; i < P.count; i += 3) { const ax = P.getX(i + 1) - P.getX(i), az = P.getZ(i + 1) - P.getZ(i), bx = P.getX(i + 2) - P.getX(i), bz = P.getZ(i + 2) - P.getZ(i); if (az * bx - ax * bz < 0) { const t = [P.getX(i + 1), P.getY(i + 1), P.getZ(i + 1)]; P.setXYZ(i + 1, P.getX(i + 2), P.getY(i + 2), P.getZ(i + 2)); P.setXYZ(i + 2, ...t); } }
      mesh.receiveShadow = true; this.scene.add(mesh);
    }
  }
  onRoad(x, z) { const i = Math.round((x - this.x0) / 2), j = Math.round((z - this.z0) / 2); return !!this.roadMask[j * this.rw + i]; }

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
      const p = World.push(o, x, z, r); if (p) { x += p[0] * p[2]; z += p[1] * p[2]; nx = p[0]; nz = p[1]; hit = true; }
    }
    const e = 10, X = clamp(x, this.x0 + e, this.x1 - e), Z = clamp(z, this.z0 + e, this.z1 - e), edge = X !== x || Z !== z;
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
  building(b, R, M) {
    const pick = a => a[R() * a.length | 0], S = M.solid;
    const [cx, cz, w0, d0] = b.r[0], cu = Math.cos(b.t), su = Math.sin(b.t);
    // choose which side of the footprint is the front: the one that faces its street
    const tx = b.f[0] - cx, tz = b.f[1] - cz; let best = -1e9, front;
    for (const [nx, nz, long] of [[cu, su, d0 >= w0], [-cu, -su, d0 >= w0], [-su, cu, w0 >= d0], [su, -cu, w0 >= d0]]) { const s = (nx * tx + nz * tz) * (long ? 1.25 : 1); if (s > best) { best = s; front = [nx, nz]; } }
    const yaw = Math.atan2(front[0], front[1]), c = Math.cos(yaw), s = Math.sin(yaw), onU = Math.abs(front[0] * cu + front[1] * su) > .7;
    const parts = b.r.map(([x, z, w, d]) => { const dx = x - cx, dz = z - cz; return { x: dx * c - dz * s, z: dx * s + dz * c, w: onU ? d : w, d: onU ? w : d, wx: x, wz: z }; });
    const main = parts[0], toW = (x, z) => [cx + x * c + z * s, cz - x * s + z * c];
    let lo = 1e9; for (const p of parts) for (const i of [-1, 1]) for (const j of [-1, 1]) { const [x, z] = toW(p.x + i * p.w / 2, p.z + j * p.d / 2); lo = Math.min(lo, this.height(x, z)); }
    const [fx, fz] = toW(0, main.d / 2 + 1), base = Math.max(this.height(cx, cz), this.height(fx, fz), lo) + .22, sink = lo - base - .6;
    S.at(cx, base, cz, yaw); M.dark.at(cx, base, cz, yaw); M.lit.at(cx, base, cz, yaw);
    const roof = new THREE.Color().setRGB(...b.c.map(v => clamp(v * .92 + 4, 40, 190) / 255), THREE.SRGBColorSpace);
    const white = '#d9d3c0', found = '#77716a';
    const sidings = ['#cbbf9f', '#d3cdbb', '#8f9c86', '#7f909b', '#b39d7b', '#c9ad74', '#99938a', '#8a5145', '#6c7f80', '#a8a78f', '#b5654c', '#e0d8c3', '#75645a'];
    let wall = pick(sidings), door = pick(['#7d2f28', '#23454a', '#3c2c24', '#d0a03f', '#2f4a35', '#ded6c2']);
    const solidPart = (p, h) => this.addObstacle({ x: p.wx, z: p.wz, hx: p.w / 2, hz: p.d / 2, yaw, h: base + h });
    const win = (x, y, z, w, h, side) => { // side: 0 front, 1 back, 2 left, 3 right
      const f = side < 2, k = side === 0 || side === 3 ? 1 : -1, G = R() < .42 ? M.lit : M.dark, g = R() < .5 ? '#33474d' : '#2a3a42';
      if (f) { S.box(x, y - .1, z, w + .24, h + .2, .1, white); G.box(x, y, z + k * .05, w, h, .06, g); S.box(x, y + h / 2 - .03, z + k * .09, w, .06, .02, white); if (shutters) for (const e of [-1, 1]) S.box(x + e * (w / 2 + .32), y - .06, z + k * .02, .36, h + .12, .08, door); }
      else { S.box(x, y - .1, z, .1, h + .2, w + .24, white); G.box(x + k * .05, y, z, .06, h, w, g); S.box(x + k * .09, y + h / 2 - .03, z, .02, .06, w, white); }
    };
    const gable = (p, h, col, over = .45, pitch = .44) => {
      const alongX = p.w >= p.d, L = (alongX ? p.w : p.d) / 2, H = (alongX ? p.d : p.w) / 2, rise = Math.min(H * pitch, 3.2), k = rise / H, y0 = h - over * k, T = .2;
      const q = (l, y, t) => alongX ? [p.x + l, y, p.z + t] : [p.x + t, y, p.z + l], l = L + over, t = H + over;
      for (const e of [-1, 1]) {
        S.quad(q(-l, h + rise + T, 0), q(l, h + rise + T, 0), q(l, y0 + T, e * t), q(-l, y0 + T, e * t), roof); S.quad(q(-l, h + rise, 0), q(l, h + rise, 0), q(l, y0, e * t), q(-l, y0, e * t), white);
        S.quad(q(-l, y0, e * t), q(l, y0, e * t), q(l, y0 + T, e * t), q(-l, y0 + T, e * t), white);
        for (const a of [-1, 1]) S.quad(q(a * l, h + rise, 0), q(a * l, h + rise + T, 0), q(a * l, y0 + T, e * t), q(a * l, y0, e * t), white);
      }
      for (const a of [-1, 1]) S.tri(q(a * L, h, -H), q(a * L, h, H), q(a * L, h + rise, 0), col);
      return rise;
    };
    let shutters = false;
    if (b.k === 'shed') { for (const p of parts) { S.box(p.x, sink, p.z, p.w, 2.4 - sink, p.d, wall); gable(p, 2.4, wall, .25); solidPart(p, 2.4); } S.box(main.x, 0, main.d / 2, Math.min(2.4, main.w * .7), 2, .1, white); return; }
    if (b.k === 'big') {
      wall = pick(['#9a6250', '#a99c84', '#b3aa97']); const h = b.a > 1500 ? 6.5 : 4.6;
      for (const p of parts) { S.box(p.x, sink, p.z, p.w, h - sink, p.d, wall); S.box(p.x, h, p.z, p.w + .3, .5, p.d + .3, white); S.box(p.x, h + .1, p.z, p.w - .6, .45, p.d - .6, roof); solidPart(p, h);
        for (let x = -p.w / 2 + 2.5; x < p.w / 2 - 1.5; x += 4) { win(p.x + x, 1.1, p.z + p.d / 2, 2.4, 1.7, 0); win(p.x + x, 1.1, p.z - p.d / 2, 2.4, 1.7, 1); } }
      M.lit.box(main.x, 0, main.z + main.d / 2, 2.6, 2.5, .16, '#fff'); S.box(main.x, 2.6, main.z + main.d / 2 + .8, 4, .25, 1.8, white); return;
    }
    if (b.k === 'terrace') {
      const n = Math.max(2, Math.round(main.w / 6)), uw = main.w / n, h = 7.6;
      for (let i = 0; i < n; i++) { const x = main.x - main.w / 2 + uw * (i + .5), col = pick(sidings); S.box(x, sink, main.z, uw, h - sink, main.d + (i % 2) * .5, col); const z = main.z + main.d / 2 + (i % 2) * .25; S.box(x - uw * .28, 0, z, 1, 2.1, .12, pick(['#7d2f28', '#23454a', '#3c2c24'])); win(x + uw * .18, .8, z, 1.7, 1.4, 0); for (const y of [3.4, 5.9]) { win(x - uw * .22, y, z, 1, 1.2, 0); win(x + uw * .22, y, z, 1, 1.2, 0); } }
      gable(main, h, wall); solidPart(main, h); return;
    }
    // ---- houses: pick a plausible 1970s–90s suburban type from the footprint
    let type = b.a < 112 ? 'colonial' : b.a < 150 ? pick(['colonial', 'colonial', 'split', 'rancher']) : pick(['split', 'rancher', 'colonial', 'split']);
    if (b.home) { type = 'split'; wall = '#d3cdbb'; door = '#7d2f28'; }
    const h = { colonial: 5.6, split: 4.7, rancher: 3 }[type]; shutters = b.home || R() < .6;
    const brick = type === 'split' || R() < .3 ? pick(['#8a5145', '#7d4b3f', '#94614f']) : null, lower = type === 'split' ? 2.05 : 2.75;
    parts.forEach((p, i) => {
      const ph = i === 0 ? h : Math.min(p.w, p.d) < 2.6 ? 2.6 : type === 'colonial' && p.w * p.d > 32 && R() < .35 ? h : 2.9;
      p.h = ph; S.box(p.x, sink, p.z, p.w, ph - sink, p.d, wall); S.box(p.x, sink, p.z, p.w + .08, -sink + .12, p.d + .08, found);
      if (brick && (i === 0 || type !== 'split')) S.box(p.x, 0, p.z + .04, p.w + .06, Math.min(lower, ph), p.d + .08, brick);
      p.rise = gable(p, ph, wall); solidPart(p, ph + 1);
    });
    const Z = main.z + main.d / 2 + .08, half = main.w / 2, wing = parts.slice(1).find(p => p.w > 3.2 && p.w < 9 && p.d > 4 && Math.abs(p.x) > half * .5);
    const garageIn = !wing && type !== 'rancher' && main.w > 11, gs = b.home ? 1 : R() < .5 ? -1 : 1, gx = garageIn ? gs * (half - 2.3) : 0;
    const garage = (x, z, w) => { S.box(x, 0, z, w + .3, 2.25, .1, white); S.box(x, 0, z + .04, w, 2.1, .1, '#bdb6a2'); for (let y = .5; y < 2; y += .52) S.box(x, y, z + .1, w, .04, .02, '#8f8977'); };
    if (wing) garage(wing.x, wing.z + wing.d / 2 + .06, Math.min(wing.w - 1, 4.8));
    if (garageIn) garage(gx, Z, 2.9);
    // front door, stoop, porch light
    const dx = b.home ? 0 : type === 'colonial' ? 0 : (R() - .5) * main.w * .25, dy = type === 'split' ? .55 : 0;
    S.box(dx, dy, Z, 1.36, 2.36, .1, white); S.box(dx, dy, Z + .05, 1, 2.15, .1, door); S.box(dx + .36, dy + 1, Z + .12, .08, .08, .08, '#c9a24a'); M.lit.box(dx + .95, dy + 1.8, Z + .1, .16, .3, .16, '#fff');
    if (type === 'split') win(dx, 3.15, Z, 1.2, .95, 0);
    const porch = !b.home && type !== 'split' && R() < .45, pw = porch ? Math.min(main.w - .6, 7) : 2.2, pz = porch ? 1.9 : 1.4;
    S.box(dx * (porch ? .3 : 1), sink, Z + pz / 2, pw, dy - sink + .02, pz, '#9b958a'); if (dy) S.box(dx, sink, Z + pz + .2, pw, dy / 2 - sink, .4, '#8d877d');
    S.box(dx * (porch ? .3 : 1), sink, Z + pz + .35, porch ? 1.8 : pw, -sink - .1, .7, '#8d877d');
    if (porch) { const px = dx * .3; for (const e of [-1, -.33, .33, 1]) S.box(px + e * (pw / 2 - .15), 0, Z + pz - .12, .16, 2.55, .16, white); S.quad([px - pw / 2 - .2, 3.0, Z], [px + pw / 2 + .2, 3.0, Z], [px + pw / 2 + .2, 2.55, Z + pz + .3], [px - pw / 2 - .2, 2.55, Z + pz + .3], roof); S.box(px, 2.42, Z + pz - .1, pw + .3, .16, .2, white); }
    // windows on every side, aligned per floor
    const rows = type === 'colonial' ? [[.95, 1.3], [3.55, 1.25]] : type === 'split' ? [[.75, .85], [3, 1.25]] : [[1, 1.25]];
    rows.forEach(([y, wh], r) => {
      const n = Math.max(1, Math.floor(main.w / 3.1)), st = main.w / n;
      for (let i = 0; i < n; i++) { const x = -half + st * (i + .5);
        const blocked = (Math.abs(x - dx) < 1.75 && (r === 0 || type === 'split')) || (garageIn && r === 0 && Math.abs(x - gx) < 2.7) || parts.slice(1).some(p => p.z + p.d / 2 > main.d / 2 && Math.abs(p.x - x) < p.w / 2 + .7 && y < p.h + p.rise);
        if (!blocked) win(x, y, Z, type === 'rancher' && i === 1 ? 1.9 : 1.05, wh, 0);
        if (R() < .75 && !parts.slice(1).some(p => p.z - p.d / 2 < -main.d / 2 && Math.abs(p.x - x) < p.w / 2 + .7)) win(x, y, -main.d / 2 - .06, 1.05, wh, 1); }
      for (const e of [2, 3]) for (const z of main.d > 7 ? [-main.d / 4, main.d / 4] : [0]) { const x = (e === 3 ? 1 : -1) * (half + .06); if (R() < .7 && !parts.slice(1).some(p => Math.sign(p.x) === Math.sign(x) && Math.abs(p.x) + p.w / 2 > half)) win(x, y, z, .95, wh, e); }
    });
    if (R() < .55) { const e = R() < .5 ? -1 : 1; S.box(e * (half + .35), sink, -main.d * .1, .8, h + main.rise + .9 - sink, 1.3, '#7d4b3f'); }
    // foundation shrubs
    for (let x = -half + .8; x < half - .5; x += 1.5) if (R() < .5 && Math.abs(x - dx) > 1.9 && !(garageIn && Math.abs(x - gx) < 2.4)) { const q = .5 + R() * .4; const [wx, wz] = toW(x, main.d / 2 + .9); if (!this.shrubs) this.shrubs = []; this.shrubs.push([wx, wz, q]); }
    const L = Math.hypot(tx, tz); this.mail.push([b.f[0] - tx / L * 5.2 + tz / L * 3, b.f[1] - tz / L * 5.2 - tx / L * 3, Math.atan2(tx, tz)]);
    if (b.home) { const [x, z] = toW(dx, main.d / 2 + 2.6); this.home = { x, z, yaw }; }
  }

  // ---- greenery ----------------------------------------------------------
  trees() {
    const R = rng(42), blob = (M, x, y, z, r, det, col, sq = 1) => { const g = new THREE.IcosahedronGeometry(r, det), p = g.attributes.position; for (let i = 0; i < p.count; i += 3) { const v = [0, 1, 2].map(k => { const a = p.getX(i + k), b = p.getY(i + k), c = p.getZ(i + k), n = 1 + .13 * Math.sin(a * 7 + b * 5) * Math.cos(c * 6 + b * 3); return [x + a * n, y + b * n * sq, z + c * n]; }); M.tri(...v, col); } };
    const cone = (M, y0, y1, r, col, n = 7) => { for (let i = 0; i < n; i++) { const a = i / n * 6.283, b = (i + 1) / n * 6.283; M.tri([Math.cos(a) * r, y0, Math.sin(a) * r], [Math.cos(b) * r, y0, Math.sin(b) * r], [0, y1, 0], col); } };
    const trunk = (M, h, r) => { for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283, b = (i + 1) / 5 * 6.283, q = (t, y, k) => [Math.cos(t) * r * k, y, Math.sin(t) * r * k]; M.quad(q(a, -.3, 1.3), q(b, -.3, 1.3), q(b, h, .7), q(a, h, .7), '#4a3b32'); } };
    const kinds = [0, 1, 2, 3, 4, 5].map(n => { const k = n % 3, far = n > 2, M = new Mesher(); if (k === 2) { trunk(M, 1.2, .065); cone(M, .8, 2.4, .85, '#8fa08f'); cone(M, 1.6, 3.2, .68, '#a5b5a2'); cone(M, 2.5, 4.1, .45, '#c0ccb8'); } else { trunk(M, 1.9, .068); blob(M, 0, 2.1, 0, .82, far ? 0 : 1, '#9fae98', .85); blob(M, k ? .42 : -.4, 1.85, .3, .55, 0, '#87988a', .85); blob(M, k ? -.3 : .35, 2.65, -.2, .52, far ? 0 : k, '#c9d0ae', .85); } return M.geometry(); });
    const cols = ['#5f7a4c', '#54704f', '#6c7f48', '#4b6a55', '#7b8447', '#5a7a5e'], warm = ['#a8763a', '#97532f', '#b08b3d'], pine = ['#3f5f52', '#365349', '#4a6853'];
    const parked = this.d.cars, chunks = new Map(), list = this.d.trees.filter(([x, z]) => !parked.some(c => Math.abs(c[0] - x) < 2.8 && Math.abs(c[1] - z) < 2.8));
    for (let k = 0; k < 420; k++) { const s = R() * 4 | 0, t = R(), o = 4 + R() * 45; const x = s < 2 ? this.x0 + t * (this.x1 - this.x0) : s === 2 ? this.x0 - o : this.x1 + o, z = s >= 2 ? this.z0 + t * (this.z1 - this.z0) : s === 0 ? this.z0 - o : this.z1 + o; list.push([x, z, 4 + R() * 1.5]); }
    this.treeCount = list.length; this.groves = [];
    for (const [x, z, r] of list) {
      const kind = R() < .16 ? 2 : R() < .5 ? 0 : 1, key = Math.floor(x / 120) + ',' + Math.floor(z / 120) + ',' + kind;
      if (!chunks.has(key)) chunks.set(key, []);
      const c = new THREE.Color(kind === 2 ? pine[R() * 3 | 0] : R() < .07 ? warm[R() * 3 | 0] : cols[R() * 6 | 0]).multiplyScalar(1.7 + R() * .5);
      chunks.get(key).push([x, z, r * (kind === 2 ? .8 : 1), r * (.85 + R() * .35), R() * 6.28, c]); this.addObstacle({ x, z, r: .07 * r + .06, h: -1e9 });
    }
    const mat = toon({ vertexColors: true }), q = new THREE.Object3D();
    for (const [key, l] of chunks) { const m = new THREE.InstancedMesh(kinds[+key.split(',')[2]], mat, l.length); l.forEach(([x, z, s, h, a, c], i) => { q.position.set(x, this.height(x, z), z); q.scale.set(s, h, s); q.rotation.y = a; q.updateMatrix(); m.setMatrixAt(i, q.matrix); m.setColorAt(i, c); }); m.castShadow = m.receiveShadow = true; this.scene.add(m); m.computeBoundingSphere(); const lo = new THREE.InstancedMesh(kinds[+key.split(',')[2] + 3], mat, l.length); lo.instanceMatrix = m.instanceMatrix; lo.instanceColor = m.instanceColor; lo.boundingSphere = m.boundingSphere; this.scene.add(lo); this.groves.push([m, lo]); }
    const sh = new Mesher(); blob(sh, 0, .35, 0, 1, 1, '#ffffff', .8);
    const sm = new THREE.InstancedMesh(sh.geometry(), mat, this.shrubs.length); this.shrubs.forEach(([x, z, s], i) => { q.position.set(x, this.height(x, z), z); q.scale.setScalar(s); q.rotation.y = i; q.updateMatrix(); sm.setMatrixAt(i, q.matrix); sm.setColorAt(i, new THREE.Color(cols[i % 6])); }); sm.castShadow = sm.receiveShadow = true; this.scene.add(sm);
  }
  // Nearby groves get full trees and shadows, distant ones a cheaper stand-in, and fogged-out ones nothing.
  cull(p, far) { for (const [a, b] of this.groves) { const s = a.boundingSphere, d = Math.hypot(s.center.x - p.x, s.center.z - p.z) - s.radius; a.visible = d < 25; b.visible = !a.visible && d < far; } }
  props() {
    const M = new Mesher(), lit = new Mesher(), water = new Mesher();
    for (const [x, z, yaw] of this.mail) { if (this.onRoad(x, z)) continue; M.at(x, this.height(x, z), z, yaw); M.box(0, -.2, 0, .1, 1.2, .1, '#6b5a48'); M.box(0, 1, .05, .22, .24, .5, '#3c4346'); M.box(.13, 1.12, .1, .03, .2, .05, '#a5402f'); }
    for (const r of this.d.roads) { if (r.k !== 'residential' && r.k !== 'secondary') continue; let acc = 25, side = 1;
      for (let i = 0; i < r.p.length - 1; i++) { const [a, b] = r.p[i], [c, d] = r.p[i + 1], L = Math.hypot(c - a, d - b), dx = (c - a) / L, dz = (d - b) / L; let t = 0;
        while (t + acc <= L) { t += acc; acc = 62; const o = (r.w / 2 + 1.4) * side, x = a + dx * t - dz * o, z = b + dz * t + dx * o; if (this.onRoad(x, z) || x < this.x0 || x > this.x1 || z < this.z0 || z > this.z1 || [...this.nearby(x, z)].some(q => World.push(q, x, z, .8))) continue;
          M.at(x, this.height(x, z), z, Math.atan2(dz * side, -dx * side)); M.box(0, -.3, 0, .16, 6.3, .16, '#4a4d4c'); M.box(0, 5.9, .75, .1, .1, 1.5, '#4a4d4c'); M.box(0, 5.85, 1.5, .34, .16, .6, '#4a4d4c'); lit.at(...M.o.slice(0, 3), Math.atan2(dz * side, -dx * side)); lit.box(0, 5.72, 1.5, .3, .13, .5, '#fff'); this.addObstacle({ x, z, r: .15, h: -1e9 }); }
        acc -= L - t; } }
    for (const [x, z, a, b, t] of this.d.pools) { const y = this.height(x, z), n = 14, ring = (k, h) => Array.from({ length: n }, (_, i) => { const q = i / n * 6.283, p = v => Math.sign(v) * Math.abs(v) ** .6; return [p(Math.cos(q)) * (a + k), h, p(Math.sin(q)) * (b + k)]; });
      M.at(x, y, z, -t); water.at(x, y, z, -t); const A = ring(.8, .16), B = ring(0, .16), C = ring(.8, -.7); for (let i = 0; i < n; i++) { const j = (i + 1) % n; M.quad(A[i], A[j], B[j], B[i], '#b9b2a0'); M.quad(A[i], A[j], C[j], C[i], '#8d877d'); water.tri([0, .1, 0], B[i], B[j], '#3f9aa3'); } this.addObstacle({ x, z, hx: a + .5, hz: b + .5, yaw: -t, h: -1e9 }); }
    const add = (g, m, s) => { const o = new THREE.Mesh(g.geometry(), m); o.castShadow = o.receiveShadow = s; this.scene.add(o); };
    add(M, toon({ vertexColors: true }), true); add(lit, this.litMat, false); add(water, toon({ vertexColors: true, emissive: '#174b55', emissiveIntensity: .6 }), false);
  }
}
