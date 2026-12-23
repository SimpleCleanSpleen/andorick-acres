import * as THREE from 'three';
import { rng, clamp, toon, weld, smooth } from './util.js';
import { World } from './world.js';

const KEYS = ['paint', 'trim', 'head', 'tail'], GLASS = new THREE.Color('#25363d'), MASS = [1, 1.25, 1.35, 1.25, .8, 1.1], MAX_BODIES = 22;

// Splits big panels into small ones so that they can crumple.
function dense(g, crease, max = .3) {
  const A = g.attributes, P = A.position.array, C = A.color.array, T = A.tuv.array, K = A.mt.array, p = [], c = [], t = [], m = [];
  const cut = (a, b, d, i) => { // corners are [x, y, z, u, v]
    const L = (u, v) => (u[0] - v[0]) ** 2 + (u[1] - v[1]) ** 2 + (u[2] - v[2]) ** 2, l = [L(a, b), L(b, d), L(d, a)], w = Math.max(...l);
    if (w < (C[i * 3] === GLASS.r && C[i * 3 + 2] === GLASS.b || Math.abs(C[i * 3] - GLASS.r) + Math.abs(C[i * 3 + 2] - GLASS.b) < .004 ? .012 : max * max)) { for (const q of [a, b, d]) { p.push(q[0], q[1], q[2]); t.push(q[3], q[4]); c.push(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]); m.push(K[i]); } return; }
    const mid = (u, v) => u.map((n, k) => (n + v[k]) / 2);
    if (w === l[0]) { const q = mid(a, b); cut(a, q, d, i); cut(q, b, d, i); } else if (w === l[1]) { const q = mid(b, d); cut(a, b, q, i); cut(a, q, d, i); } else { const q = mid(d, a); cut(a, b, q, i); cut(q, b, d, i); }
  }, at = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], T[i * 2], T[i * 2 + 1]];
  for (let i = 0; i < P.length / 3; i += 3) cut(at(i), at(i + 1), at(i + 2), i);
  const o = new THREE.BufferGeometry(), F = (n, a, k) => o.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); F('position', p, 3); F('color', c, 3); F('tuv', t, 2); o.setAttribute('mt', new THREE.BufferAttribute(new Uint8Array(m), 1)); o.userData.weld = weld(o, crease); return smooth(o);
}

// Smooth creases: neighbouring points move together, so that metal folds and never tears.
const lattice = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = t => t * t * (3 - 2 * t), u = e(x - i), v = e(y - j), w = e(z - k), m = (a, b, t) => a + (b - a) * t, h = (a, b, c) => { let n = Math.imul(i + a, 374761393) ^ Math.imul(j + b, 668265263) ^ Math.imul(k + c, 2147483647); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; }; return m(m(m(h(0, 0, 0), h(1, 0, 0), u), m(h(0, 1, 0), h(1, 1, 0), u), v), m(m(h(0, 0, 1), h(1, 0, 1), u), m(h(0, 1, 1), h(1, 1, 1), u), v), w); };
const folds = (x, y, z) => { const a = lattice(x * 5.5, y * 6.5, z * 5.5), b = lattice(x * 12 + 7, y * 14, z * 12); return a * .62 + (1 - Math.abs(b * 2 - 1)) * .38; };
// Crash damage: crumpled panels, broken glass and lights, cars knocked around, smoke and flying bits.
// Soft-edged smoke: each puff fades out towards its rim.
const smoke = () => { const m = new THREE.MeshLambertMaterial({ transparent: true, opacity: .42, depthWrite: false }); m.onBeforeCompile = q => { q.fragmentShader = q.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a*=pow(abs(dot(normalize(vNormal),normalize(vViewPosition))),2.4);\n#include <opaque_fragment>'); }; return m; };
export class Wrecks {
  constructor(world, scene, cars, TYPES) {
    this.w = world; this.scene = scene; this.cars = cars; this.T = TYPES; this.R = rng(9); this.fine = []; this.loose = new Set(); this.bodies = new Set();
    const pool = (g, mat, n) => { const m = new THREE.InstancedMesh(g, mat, n); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < n; i++) { m.setMatrixAt(i, ZERO); m.setColorAt(i, GLASS); } scene.add(m); return { m, n, i: 0, live: Array(n).fill(null) }; };
    this.bits = pool(new THREE.BoxGeometry(1, 1, 1), toon(), 170); this.puffs = pool(new THREE.SphereGeometry(1, 18, 12), smoke(), 110);
    this.offHead = cars.lens(); this.offHead.color.set('#d5d8d6'); this.offTail = cars.lens(); this.offTail.color.set('#8a1512');
  }
  // ---- crumpling
  soften(c) { // give this car its own panels
    if (c.g) return; const m = this.cars.models[c.type], f = this.fine[c.type] ||= Object.fromEntries(KEYS.map(k => [k, dense(m[k], 40)])); c.g = {}; for (const k of KEYS) { c.g[k] = f[k].clone(); c.g[k].userData.base = f[k].attributes.position.array; }
    if (c === this.cars.active) KEYS.forEach((k, i) => this.cars.group.children[i].geometry = c.g[k]); else this.stand(c);
  }
  stand(c) { // a damaged car leaves the shared instances and is drawn by itself
    if (c.body) return; const b = this.cars.build(c, this.offHead, this.offTail); c.body = b.g; c.wheels = b.wheels; this.scene.add(c.body); this.bodies.add(c); this.cars.pose(c, c.body); this.settleWheels(c); this.cars.dirty = true;
    if (this.bodies.size > MAX_BODIES) { const p = this.cars.seen || c; let far = null, d = 90; for (const o of this.bodies) { const q = Math.hypot(o.x - p.x, o.z - p.z); if (q > d && !this.loose.has(o)) { d = q; far = o; } } if (far) this.mend(far); }
  }
  settleWheels(c) { if (c.bent !== undefined && c.wheels) { const w = c.wheels[c.bent]; w.rotation.z = .42 * (c.bent < 2 ? 1 : -1); w.position.y = this.T[c.type].wr * .82; } }
  unstand(c) { if (!c.body) return; this.scene.remove(c.body); c.body.children[0].material.dispose(); c.body = null; this.bodies.delete(c); this.cars.dirty = true; }
  mend(c) {
    this.loose.delete(c); c.hurt = 0; c.vx = c.vz = c.vr = 0; c.kx = c.kz = c.kr = 0; c.pull = 0; c.bent = undefined; c.smoke = 0; c.dropped = c.blind = false; if (!c.g) return;
    this.unstand(c); if (c === this.cars.active) { const m = this.cars.models[c.type]; KEYS.forEach((k, i) => this.cars.group.children[i].geometry = m[k]); this.cars.wheels.forEach((w, i) => { w.rotation.z = 0; w.position.set(...m.spots[i]); }); } for (const k of KEYS) c.g[k].dispose(); c.g = null; this.cars.dirty = true;
  }
  // Push the bodywork in around a contact point. (px,pz) and the push direction are in world space.
  dent(c, px, pz, nx, nz, depth, wide) {
    this.soften(c); const s = Math.sin(c.yaw), k = Math.cos(c.yaw), T = this.T[c.type], loc = (x, z) => [x * k - z * s, x * s + z * k]; let [lx, lz] = loc(px - c.x, pz - c.z); const [ax, az] = loc(nx, nz); lx = clamp(lx, -T.W / 2, T.W / 2); lz = clamp(lz, -T.L / 2, T.L / 2);
    const rad = .95 + depth * 1.5, squash = wide ? .5 : 1;
    for (const key of KEYS) { const g = c.g[key], P = g.attributes.position, a = P.array, C = g.attributes.color, base = g.userData.base; let moved = false;
      for (let i = 0; i < a.length; i += 3) { const x = a[i] - lx, z = a[i + 2] - lz, along = x * ax + z * az, side = (x * az - z * ax) * squash, y = (a[i + 1] - .65) * .75, d = Math.sqrt(along * along + side * side + y * y); if (d > rad) continue;
        const f = (1 - d / rad), w = f * (2 - f), h1 = folds(base[i], base[i + 1], base[i + 2]), h2 = folds(base[i + 2] + 9, base[i] + 5, base[i + 1]), D = depth * w * (.6 + .8 * h1), lift = depth * w * (h2 - .38) * .75; let X = a[i] + ax * D + (h2 - .5) * depth * w * .55, Y = a[i + 1] + lift, Z = a[i + 2] + az * D + (h1 - .5) * depth * w * .55;
        const ox = X - base[i], oy = Y - base[i + 1], oz = Z - base[i + 2], q = Math.hypot(ox, oy, oz), m = q > 1 ? 1 / q : 1; a[i] = base[i] + ox * m; a[i + 1] = Math.max(.12, base[i + 1] + oy * m); a[i + 2] = base[i + 2] + oz * m; moved = true; }
      if (key === 'trim' && depth > .16) for (let i = 0; i < C.count; i += 3) if (Math.abs(C.getX(i) - GLASS.r) < .01 && Math.abs(C.getZ(i) - GLASS.b) < .01 && Math.hypot(a[i * 3] - lx, a[i * 3 + 2] - lz) < rad + depth * 2.2) { const r = folds(a[i * 3] * 1.6 + 3, a[i * 3 + 1] * 1.6, a[i * 3 + 2] * 1.6), v = r < .40 ? .008 : .13 + .13 * this.R(), M = g.attributes.mt; for (let j = 0; j < 3; j++) { C.setXYZ(i + j, v, v * 1.06, v * 1.07); M.array[i + j] = v > .05 ? 16 : 19; } C.needsUpdate = M.needsUpdate = true; }
      if (moved) { P.needsUpdate = true; smooth(g); g.computeBoundingSphere(); } }
    if (depth > .12 && Math.abs(lz) > T.L * .32) { const g = c.g[lz > 0 ? 'head' : 'tail']; if (g.drawRange.count) { g.setDrawRange(0, 0); this.burst(px, pz, T.belt * .7, 8, ['#e8e4d2', lz > 0 ? '#cfd8da' : '#a8261f'], .05, 3); } if (lz > 0) c.blind = true; }
  }
  // A blow of `speed` metres a second at (px,pz).
  hit(c, px, pz, nx, nz, speed, wide) {
    if (speed < 3.2) return; const before = c.hurt || 0, T = this.T[c.type]; c.hurt = Math.min(130, before + (speed - 3) ** 1.5 * .34);
    this.dent(c, px, pz, nx, nz, clamp((speed - 2.5) * .027, .05, .85), wide);
    const col = c.paint ? '#' + c.paint.getHexString() : '#' + this.cars.paints[c.color].getHexString(); this.burst(px, pz, .7, Math.min(26, 3 + speed * .9 | 0), [col, '#23282a', '#9aa0a0', '#cfd8da'], .09 + speed * .002, 2 + speed * .22, nx, nz); if (speed > 8) this.burst(px, pz, .6, Math.min(16, speed * .5 | 0), ['#ffc25a', '#ff8a35'], .035, 5 + speed * .2, nx, nz);
    for (let i = 0; i < Math.min(5, speed / 6); i++) this.puff(px, .6, pz, '#a59e90', .5, 1.1);
    if (speed > 13 && !c.dropped) { c.dropped = true; this.bit(px, pz, .5, [T.W * .8, .2, .14], '#2f3335', nx * 3, 3.2, nz * 3, 14); }
    if (c.hurt > 50 && !c.pull) { c.pull = this.R() < .5 ? -1 : 1; if (c.bent === undefined) { const s = Math.sin(c.yaw), k = Math.cos(c.yaw), lx = (px - c.x) * k - (pz - c.z) * s, lz = (px - c.x) * s + (pz - c.z) * k; c.bent = (lx > 0 ? 2 : 0) + (lz > 0 ? 1 : 0); if (c === this.cars.active) { c.wheels = this.cars.wheels; } this.settleWheels(c); } }
    if (c.hurt >= 100 && before < 100) { c.smoke = 45; for (let i = 0; i < 14; i++) this.puff(c.x, 1, c.z, i % 2 ? '#e8862e' : '#3a3632', 1.1, 1.3); this.burst(c.x, c.z, 1, 20, [col, '#1d1f21', '#5b5f60'], .16, 8); } else if (c.hurt > 45) c.smoke = Math.max(c.smoke || 0, 25);
  }
  // ---- knocking cars about
  shove(c, dx, dz, px, pz, speed) {
    if (c === this.cars.active) { c.kx = (c.kx || 0) + dx * .8; c.kz = (c.kz || 0) + dz * .8; } else {
      if (c.ai) { c.vx = Math.sin(c.yaw) * c.ai.v; c.vz = Math.cos(c.yaw) * c.ai.v; c.ai = null; this.cars.dirty = true; }
      c.vx = (c.vx || 0) + dx; c.vz = (c.vz || 0) + dz; c.vr = clamp((c.vr || 0) + ((pz - c.z) * dx - (px - c.x) * dz) * .26, -5, 5); this.loose.add(c); }
    const l = Math.hypot(dx, dz) || 1; this.hit(c, px, pz, dx / l, dz / l, speed);
  }
  // Flatten fences, signs and mailboxes in the way of something moving fast enough. Returns how much speed is left.
  plough(c, x, z, yaw, v) {
    const t = this.T[c.type], S = Math.sin(yaw), K = Math.cos(yaw); let keep = 1;
    for (const o of this.w.nearby(x, z)) { if (!o.brk || o.gone || Math.abs(v) < o.brk) continue; for (const f of [t.L / 2 - t.W / 2, 0, -t.L / 2 + t.W / 2]) { const px = x + S * f, pz = z + K * f, p = World.push(o, px, pz, t.W / 2 + .05); if (!p) continue; this.w.smash(o); const X = o.fence ? px - p[0] * t.W / 2 : o.x, Z = o.fence ? pz - p[1] * t.W / 2 : o.z;
      this.burst(X, Z, .8, o.fence ? 13 : 7, [o.col, '#6f6152'], o.fence ? .16 : .1, 3 + Math.abs(v) * .22, S * Math.sign(v), K * Math.sign(v), o.fence); keep *= o.fence ? .9 : .96; if (Math.abs(v) > 9) this.hit(c, X, Z, p[0], p[1], 3.3 + Math.abs(v) * .09); break; } }
    return keep;
  }
  step(dt) {
    const cars = this.cars;
    for (const c of this.loose) { const n = Math.ceil(Math.hypot(c.vx, c.vz) * dt / .45) || 1; for (let i = 0; i < n; i++) if (!this.slide(c, dt / n)) break; cars.move(c); if (c.body) cars.pose(c, c.body); }
    for (const c of cars.active?.hurt > 45 ? [...this.bodies, cars.active] : this.bodies) { if (!(c.smoke > 0)) continue; if (c !== cars.active || c.hurt < 60) c.smoke -= dt; const T = this.T[c.type], bad = c.hurt >= 100, rate = bad ? 9 : c.hurt > 72 ? 6 : 3; if (this.R() < rate * dt) { const f = T.L / 2 - .7, x = c.x + Math.sin(c.yaw) * f, z = c.z + Math.cos(c.yaw) * f; this.puff(x, T.belt, z, bad ? '#35312e' : c.hurt > 72 ? '#5d5852' : '#a8a398', bad ? .75 : .5, 2.4); if (bad && c.smoke > 25) { this.puff(x, T.belt - .1, z, '#e8752a', .2, .5); this.puff(x, T.belt - .1, z, '#ffc04d', .12, .4); } } }
    this.animate(dt);
  }
  slide(c, dt) {
    const t = this.T[c.type], v = Math.hypot(c.vx, c.vz); if (v < .25 && Math.abs(c.vr) < .15) { c.vx = c.vz = c.vr = 0; this.loose.delete(c); return false; }
    const S0 = Math.sin(c.yaw), K0 = Math.cos(c.yaw), sideways = v ? Math.abs(c.vx * K0 - c.vz * S0) / v : 0, k = Math.max(0, 1 - (4 + 5 * sideways) * dt / (v || 1)); c.vx *= k; c.vz *= k; c.vr *= Math.exp(-2.6 * dt);
    if (this.plough(c, c.x + c.vx * dt, c.z + c.vz * dt, c.yaw, v) < 1) { c.vx *= .92; c.vz *= .92; }
    c.yaw += c.vr * dt; let x = c.x + c.vx * dt, z = c.z + c.vz * dt; const S = Math.sin(c.yaw), K = Math.cos(c.yaw), others = this.cars.around(x, z, c);
    for (const o of [t.L / 2 - t.W / 2, 0, -t.L / 2 + t.W / 2]) { const px = x + S * o, pz = z + K * o, q = this.w.resolve(px, pz, t.W / 2, others); if (!q.hit) continue; x += q.x - px; z += q.z - pz; const h = q.what?.car, into = -((c.vx - (h?.vx || 0)) * q.nx + (c.vz - (h?.vz || 0)) * q.nz); if (into <= 0) continue; const X = q.x - q.nx * t.W / 2, Z = q.z - q.nz * t.W / 2;
      if (h) { const j = 1.2 * into / (1 / MASS[c.type] + 1 / MASS[h.type]); c.vx += q.nx * j / MASS[c.type]; c.vz += q.nz * j / MASS[c.type]; if (into > 1) this.shove(h, -q.nx * j / MASS[h.type], -q.nz * j / MASS[h.type], X, Z, into * .8); } else { c.vx += q.nx * into * 1.25; c.vz += q.nz * into * 1.25; c.vr = clamp(c.vr + (K * q.nx - S * q.nz) * o * into * .1, -5, 5); }
      if (!q.edge) this.hit(c, X, Z, q.nx, q.nz, into * .85, !h && q.what?.hx > 1); }
    c.x = x; c.z = z; return true;
  }
  static mass(t) { return MASS[t]; }
  // ---- bits and smoke
  bit(x, z, y, size, col, vx, vy, vz, life = 5) { const b = this.bits, i = b.i = (b.i + 1) % b.n, R = this.R; b.live[i] = { x, y: this.w.height(x, z) + y, z, vx, vy, vz, a: R() * 6, b: R() * 6, sa: (R() - .5) * 16, sb: (R() - .5) * 16, s: size, t: life }; b.m.setColorAt(i, new THREE.Color(col)); b.m.instanceColor.needsUpdate = true; }
  burst(x, z, y, n, cols, size, v, nx = 0, nz = 0, planks) { const R = this.R; for (let i = 0; i < n; i++) { const a = R() * 6.283, s = v * (.25 + R() * .6); this.bit(x + (R() - .5) * .5, z + (R() - .5) * .5, y + (R() - .5) * .5, planks ? [.12, .12, .6 + R() * .9] : [size * (.5 + R()), size * (.3 + R() * .6), size * (.6 + R() * 1.4)], cols[R() * cols.length | 0], Math.cos(a) * s + nx * v * .5, 1 + R() * v * .55, Math.sin(a) * s + nz * v * .5, 3 + R() * 5); } }
  puff(x, y, z, col, size, life) { const b = this.puffs, i = b.i = (b.i + 1) % b.n, R = this.R; b.live[i] = { x: x + (R() - .5) * .5, y: this.w.height(x, z) + y, z: z + (R() - .5) * .5, vx: (R() - .3) * .7, vy: 1 + R() * .8, vz: (R() - .5) * .7, a: R() * 6, s: size * (.7 + R() * .6), t: life, T: life }; b.m.setColorAt(i, new THREE.Color(col)); b.m.instanceColor.needsUpdate = true; }
  animate(dt) {
    const o = TMP; for (const [b, smoke] of [[this.bits, false], [this.puffs, true]]) { let any = false; b.live.forEach((p, i) => { if (!p) return; any = true; p.t -= dt; if (p.t <= 0) { b.live[i] = null; b.m.setMatrixAt(i, ZERO); return; }
      if (smoke) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const u = 1 - p.t / p.T; o.position.set(p.x, p.y, p.z); o.rotation.set(p.a, p.a + u, 0); o.scale.setScalar(p.s * (.45 + u * 1.5) * Math.min(1, (1 - u) * 3)); }
      else { if (!p.still) { p.vy -= 13 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += p.sa * dt; p.b += p.sb * dt; const g = this.w.height(p.x, p.z) + p.s[1] / 2; if (p.y < g) { p.y = g; if (Math.abs(p.vy) < 1.6) { p.still = true; p.a = 0; } p.vy *= -.32; p.vx *= .55; p.vz *= .55; p.sa *= .4; p.sb *= .4; } } const f = Math.min(1, p.t * 1.5); o.position.set(p.x, p.y, p.z); o.rotation.set(p.a, p.b, 0); o.scale.set(p.s[0] * f, p.s[1] * f, p.s[2] * f); }
      o.updateMatrix(); b.m.setMatrixAt(i, o.matrix); }); b.m.visible = any; if (any) b.m.instanceMatrix.needsUpdate = true; }
  }
}
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), TMP = new THREE.Object3D();
