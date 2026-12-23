import * as THREE from 'three';
import { rng, clamp, damp, Mesher, toon } from './util.js';
import { World } from './world.js';
import { Wrecks } from './wreck.js';

export const COLORS = [['Bone White', '#d8d3c4'], ['Coal Black', '#26282b'], ['Pewter', '#8b8f90'], ['Gunmetal', '#4d555b'], ['Oxblood', '#6d2426'], ['Barn Red', '#a5382c'], ['Burnt Orange', '#b9602b'], ['Mustard', '#c1952f'], ['Butter', '#d9c07c'], ['Moss', '#66713a'], ['Pine Green', '#2c4f3d'], ['Sea Glass', '#7fa899'], ['Teal', '#24676b'], ['Harbor Blue', '#2f5878'], ['Midnight', '#1f2d47'], ['Sky', '#7d9db0'], ['Plum', '#533450'], ['Dusty Rose', '#a8716c'], ['Bronze', '#735338'], ['Sand', '#b3a081']];

export const TOP = 120 / 2.237; // every car tops out at 120 mph; they differ in how fast they get there
// z is forward. `body` is the side silhouette above the sills; `cab` = [rear base, rear top, front top, front base].
export const TYPES = [
  { name: 'Sedan', L: 4.75, W: 1.82, wb: 2.8, wr: .33, belt: .92, roof: 1.45, body: [[-2.37, .5], [-2.33, .88], [-1.6, .98], [.95, .95], [2.1, .78], [2.36, .6]], cab: [-1.75, -.95, .3, 1.15], pil: [.33, .66], acc: 8.6, grip: 2.5 },
  { name: 'SUV', L: 4.75, W: 1.95, wb: 2.8, wr: .4, belt: 1.12, roof: 1.82, body: [[-2.36, .55], [-2.36, 1.1], [-1.7, 1.15], [1.1, 1.14], [2.2, 1.0], [2.36, .7]], cab: [-2.3, -2.02, .35, 1.15], pil: [.3, .62], acc: 7.4, grip: 2.2, rails: 1 },
  { name: 'Pickup', L: 5.6, W: 2.0, wb: 3.5, wr: .43, belt: 1.18, roof: 1.88, body: [[-2.8, .6], [-2.8, 1.16], [-.5, 1.16], [1.55, 1.17], [2.65, 1.08], [2.8, .7]], cab: [-.72, -.62, .85, 1.55], pil: [.5], acc: 7.2, grip: 2, bed: 1 },
  { name: 'Minivan', L: 5.05, W: 1.96, wb: 3.0, wr: .35, belt: 1.02, roof: 1.78, body: [[-2.52, .5], [-2.52, 1.0], [-1.7, 1.04], [1.45, 1.0], [2.35, .78], [2.52, .58]], cab: [-2.48, -2.25, .6, 1.75], pil: [.28, .58], acc: 6.6, grip: 2.1 },
  { name: 'Hatchback', L: 3.95, W: 1.74, wb: 2.5, wr: .32, belt: .94, roof: 1.5, body: [[-1.97, .5], [-1.97, .9], [-1.4, .97], [.75, .95], [1.75, .78], [1.97, .58]], cab: [-1.92, -1.4, .25, 1.08], pil: [.5], acc: 9, grip: 2.9 },
];

function wheel(M, x, y, z, r) { const n = 12, w = .11; for (let i = 0; i < n; i++) { const a = i / n * 6.283, b = (i + 1) / n * 6.283, q = (t, k, s) => [x + s * w, y + Math.sin(t) * r * k, z + Math.cos(t) * r * k]; M.quad(q(a, 1, -1), q(b, 1, -1), q(b, 1, 1), q(a, 1, 1), '#1b1c1e'); for (const s of [-1, 1]) { M.quad(q(a, 1, s), q(b, 1, s), q(b, .62, s), q(a, .62, s), '#232426'); M.tri([x + s * w * 1.1, y, z], q(a, .62, s), q(b, .62, s), i % 3 ? '#a3a39c' : '#595b5b'); } } }

function model(t) {
  const paint = new Mesher(), trim = new Mesher(), head = new Mesher(), tail = new Mesher(), sill = t.wr * .85, wz = t.wb / 2;
  const hw = y => t.W / 2 - Math.max(0, y - t.belt * .75) * .22 - Math.max(0, .5 - y) * .12;
  const out = []; for (const c of [-wz, wz]) { out.push([c - t.wr * 1.25, sill]); for (let i = 1; i < 7; i++) { const a = Math.PI * (1 - i / 7); out.push([c + Math.cos(a) * t.wr * 1.22, t.wr + Math.sin(a) * t.wr * 1.22]); } out.push([c + t.wr * 1.25, sill]); }
  const bottom = [[-t.L / 2 + .05, sill + .05], ...out, [t.L / 2 - .06, sill + .05]], poly = [...bottom, ...t.body.slice().reverse()];
  const faces = THREE.ShapeUtils.triangulateShape(poly.map(p => new THREE.Vector2(...p)), []);
  for (const s of [-1, 1]) for (const f of faces) paint.tri(...f.map(i => [s * hw(poly[i][1]), poly[i][1], poly[i][0]]), '#fff');
  for (let i = bottom.length - 1; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], A = hw(a[1]), B = hw(b[1]); paint.quad([-A, a[1], a[0]], [A, a[1], a[0]], [B, b[1], b[0]], [-B, b[1], b[0]], '#fff'); }
  for (let i = 0; i < bottom.length - 1; i++) { const a = bottom[i], b = bottom[i + 1], A = hw(a[1]) - .01, B = hw(b[1]) - .01; trim.quad([-A, a[1], a[0]], [A, a[1], a[0]], [B, b[1], b[0]], [-B, b[1], b[0]], '#17191b'); }
  const [rb, rt, ft, fb] = t.cab, y0 = t.belt - .02, y1 = t.roof - .07, w0 = hw(t.belt) - .03, w1 = w0 - .2, side = (s, u, v, o = 0) => { const zb = rb + (fb - rb) * u, zt = rt + (ft - rt) * u, w = w0 + (w1 - w0) * v; return [s * (w + o), y0 + (y1 - y0) * v, zb + (zt - zb) * v]; };
  const glass = '#25363d';
  for (const s of [-1, 1]) { trim.quad(side(s, 0, 0), side(s, 1, 0), side(s, 1, 1), side(s, 0, 1), glass); for (const [u, w] of [[0, .05], [.955, .045], ...t.pil.map(p => [p, .035])]) paint.quad(side(s, u, 0, .012), side(s, u + w, 0, .012), side(s, u + w, 1, .012), side(s, u, 1, .012), '#fff'); paint.quad(side(s, 0, .9, .014), side(s, 1, .9, .014), side(s, 1, 1, .014), side(s, 0, 1, .014), '#fff');
    trim.box(s * (w0 + .12), t.belt + .02, fb - .35, .2, .14, .12, '#2b2e30'); for (const p of t.pil) trim.box(s * (hw(t.belt - .14) + .005), t.belt - .16, rb + (fb - rb) * p + .28, .03, .035, .18, '#2b2e30'); if (t.rails) trim.box(s * (w1 - .08), t.roof + .03, (rt + ft) / 2, .05, .05, (ft - rt) * .85, '#2b2e30'); }
  trim.quad(side(-1, 0, 0), side(1, 0, 0), side(1, 0, 1), side(-1, 0, 1), glass); trim.quad(side(-1, 1, 0), side(1, 1, 0), side(1, 1, 1), side(-1, 1, 1), glass);
  const R = (x, y, z) => [x, y, z], e = .04, k = .16; paint.quad(R(-w1 - e, y1, rt - e), R(w1 + e, y1, rt - e), R(w1 - k, t.roof, rt + k), R(-w1 + k, t.roof, rt + k), '#fff'); paint.quad(R(-w1 - e, y1, ft + e), R(w1 + e, y1, ft + e), R(w1 - k, t.roof, ft - k), R(-w1 + k, t.roof, ft - k), '#fff');
  for (const s of [-1, 1]) paint.quad(R(s * (w1 + e), y1, rt - e), R(s * (w1 + e), y1, ft + e), R(s * (w1 - k), t.roof, ft - k), R(s * (w1 - k), t.roof, rt + k), '#fff'); paint.quad(R(-w1 + k, t.roof, rt + k), R(w1 - k, t.roof, rt + k), R(w1 - k, t.roof, ft - k), R(-w1 + k, t.roof, ft - k), '#fff');
  if (t.bed) { trim.box(0, t.belt - .02, (-t.L / 2 + rb) / 2, t.W - .42, .03, rb + t.L / 2 - .25, '#1d1f21'); for (const s of [-1, 1]) paint.box(s * (t.W / 2 - .17), t.belt - .06, (-t.L / 2 + rb) / 2, .12, .12, rb + t.L / 2 - .1, '#fff'); paint.box(0, t.belt - .06, -t.L / 2 + .08, t.W - .3, .12, .1, '#fff'); }
  const F = t.L / 2, by = t.body.at(-1)[1], ry = t.body[0][1];
  trim.box(0, sill + .02, F - .03, t.W - .22, .2, .12, '#2f3335'); trim.box(0, sill + .02, -F + .03, t.W - .22, .2, .12, '#2f3335'); trim.box(0, by - .06, F - .06, t.W * .42, .14, .1, '#1d2022'); trim.box(0, ry + .06, -F, .5, .13, .04, '#c6c2b2');
  for (const s of [-1, 1]) { head.box(s * (t.W / 2 - .3), by - .03, F - .09, .34, .15, .14, '#fff'); tail.box(s * (t.W / 2 - .2), ry + .16, -F + .02, .2, .24, .08, '#fff'); }
  const spots = []; for (const x of [-1, 1]) for (const z of [-1, 1]) spots.push([x * (t.W / 2 - .12), t.wr, z * wz]);
  const parkedTrim = new Mesher(); parkedTrim.p = trim.p.slice(); parkedTrim.c = trim.c.slice(); for (const s of spots) wheel(parkedTrim, ...s, t.wr);
  const wm = new Mesher(); wheel(wm, 0, 0, 0, t.wr);
  return { paint: paint.geometry(), trim: trim.geometry(), parkedTrim: parkedTrim.geometry(), head: head.geometry(), tail: tail.geometry(), wheel: wm.geometry(), spots };
}

export class Cars {
  constructor(world, scene) {
    this.w = world; this.scene = scene; this.models = TYPES.map(model); this.list = [];
    const R = rng(2024), combos = []; const deal = () => { const a = Array.from({ length: 100 }, (_, i) => i); for (let i = 99; i; i--) { const j = R() * (i + 1) | 0;[a[i], a[j]] = [a[j], a[i]]; } combos.push(...a); };
    const h = world.home, spots = world.d.cars.slice().sort((a, b) => Math.hypot(a[0] - h.x, a[1] - h.z) - Math.hypot(b[0] - h.x, b[1] - h.z));
    for (const [x, z, a, mail] of spots) {
      if (this.list.some(c => Math.hypot(c.x - x, c.z - z) < (mail === undefined ? 5 : 2.4))) continue; // shop lots are packed tighter
      if (!combos.length) deal(); const own = !this.list.length, n = combos.pop(), type = own ? 1 : mail ? 3 : n % 5, t = TYPES[type];
      const rad = t.W / 2, ax = Math.sin(a) * t.L * .33, az = Math.cos(a) * t.L * .33; if ([-1, 0, 1].some(k => world.resolve(x + ax * k, z + az * k, rad).hit)) { combos.push(n); continue; }
      if (own || mail) combos.push(n); this.list.push({ type, color: own ? 0 : n / 5 | 0, x, z, yaw: a + (R() < .7 ? Math.PI : 0), v: 0, ...(own ? { paint: new THREE.Color('#ffffff'), label: 'white station wagon' } : mail ? { paint: new THREE.Color('#e9e6dc'), label: 'mail van' } : {}) }); // the wagon at home
    }
    this.trimMat = toon({ vertexColors: true }); this.headMat = new THREE.MeshBasicMaterial({ color: '#cfc9b4', side: 2 }); this.tailMat = new THREE.MeshBasicMaterial({ color: '#7a1f1a', side: 2 }); this.paintMat = toon();
    this.activeHead = this.headMat.clone(); this.activeTail = this.tailMat.clone();
    // Leave out any car that couldn't pull straight out either way.
    const clear = (c, d) => { const t = TYPES[c.type], o = this.around(c.x, c.z, c); for (let k = .5; k <= 5; k += .5) { const f = d * (t.L / 2 - t.W / 2 + k); if (world.resolve(c.x + Math.sin(c.yaw) * f, c.z + Math.cos(c.yaw) * f, t.W / 2, o).hit) return false; } return true; };
    for (const c of [...this.list]) if (!clear(c, 1) && !clear(c, -1)) this.list.splice(this.list.indexOf(c), 1);
    for (let i = 0; i < 10; i++) this.list.push({ type: i % 5, color: R() * 20 | 0, x: 1e5, z: 1e5 + i * 50, yaw: 0, v: 0, pool: true, hidden: true }); // driven by Traffic
    this.night = 0; this.headMat.color.set('#fff'); this.tailMat.color.set('#fff'); this.glow = { off: new THREE.Color('#cfc9b4'), on: new THREE.Color(), tail: new THREE.Color('#7a1f1a'), brake: new THREE.Color('#ff4a30') };
    this.inst = this.models.map((m, i) => { const n = this.list.filter(c => c.type === i).length; return [[m.paint, this.paintMat], [m.parkedTrim, this.trimMat], [m.head, this.headMat], [m.tail, this.tailMat]].map(([g, mat], k) => { const o = new THREE.InstancedMesh(g, mat, n); o.castShadow = k < 2; o.receiveShadow = k < 2; o.frustumCulled = false; o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(o); return o; }); });
    this.paints = COLORS.map(c => new THREE.Color(c[1])); for (const c of this.list) { for (const k of [0, 2, 3]) this.inst[c.type][k].setColorAt(0, this.paints[0]); this.place(c, c.hidden); }
    this.lamp = new THREE.SpotLight('#ffdf9e', 0, 60, .5, .7, 1.1); this.lamp.position.set(0, 1, 1.6); this.lamp.target.position.set(0, -.2, 14); this.wreck = new Wrecks(world, scene, this, TYPES); scene.add(this.lamp, this.lamp.target); // stays in the scene so shaders never recompile
  }
  name(c) { return c.label || COLORS[c.color][0] + ' ' + TYPES[c.type].name.replace(/^(?!SUV)./, x => x.toLowerCase()); }
  pose(c, o) { // sit the car on the ground under its four wheels
    const t = TYPES[c.type], s = Math.sin(c.yaw), k = Math.cos(c.yaw), H = (f, r) => this.w.height(c.x + s * f + k * r, c.z + k * f - s * r), a = t.wb / 2, b = t.W / 2, f = (H(a, b) + H(a, -b)) / 2, r = (H(-a, b) + H(-a, -b)) / 2, l = (H(a, b) + H(-a, b)) / 2, q = (H(a, -b) + H(-a, -b)) / 2;
    o.position.set(c.x, (f + r) / 2 + .01, c.z); o.rotation.set(-Math.atan2(f - r, t.wb) + (c.pitch || 0), c.yaw, Math.atan2(l - q, t.W) + (c.roll || 0), 'YXZ');
  }
  move(c) { const o = Cars.tmp; this.pose(c, o); o.updateMatrix(); c.m.copy(o.matrix); this.dirty = true; }
  place(c, hide) { const o = Cars.tmp; this.pose(c, o); o.updateMatrix(); c.m = o.matrix.clone(); c.hidden = !!hide; this.dirty = true; }
  // Only parked cars near the camera are handed to the GPU.
  refresh(p, far) {
    if (!this.dirty && this.seen && Math.hypot(p.x - this.seen.x, p.z - this.seen.z) < 8 && this.seen.far === far) return;
    this.dirty = false; this.seen = { x: p.x, z: p.z, far }; const n = [0, 0, 0, 0, 0], g = this.glow; g.on.set('#fff0c4').multiplyScalar(.7 + this.night);
    for (const c of this.list) { if (c.body) { c.body.visible = Math.hypot(c.x - p.x, c.z - p.z) < far; continue; } if (c.hidden || Math.hypot(c.x - p.x, c.z - p.z) > far) continue; const i = n[c.type]++, set = this.inst[c.type]; for (const m of set) m.setMatrixAt(i, c.m); set[0].setColorAt(i, c.paint || this.paints[c.color]); set[2].setColorAt(i, c.ai ? g.on : g.off); set[3].setColorAt(i, c.ai?.brake ? g.brake : g.tail); }
    this.inst.forEach((set, t) => { for (const k of [0, 2, 3]) set[k].instanceColor.needsUpdate = true; for (const m of set) { m.count = n[t]; m.instanceMatrix.needsUpdate = true; } });
  }
  obstacle(c) { const t = TYPES[c.type]; return { car: c, x: c.x, z: c.z, yaw: c.yaw, hx: t.W / 2, hz: t.L / 2, h: this.w.height(c.x, c.z) + 1.4 }; }
  around(x, z, not) { return this.list.filter(c => c !== not && Math.abs(c.x - x) < 9 && Math.abs(c.z - z) < 9).map(c => this.obstacle(c)); }
  nearest(x, z, max = 1.7) { let best = null, bd = max; for (const c of this.list) { if (Math.abs(c.x - x) > 6 || Math.abs(c.z - z) > 6 || c.ai?.v > 2 || this.wreck.loose.has(c)) continue; const o = this.obstacle(c), s = Math.sin(c.yaw), k = Math.cos(c.yaw), dx = x - c.x, dz = z - c.z, d = Math.hypot(Math.max(0, Math.abs(dx * k - dz * s) - o.hx), Math.max(0, Math.abs(dx * s + dz * k) - o.hz)); if (d < bd) { bd = d; best = c; } } return best; }
  // One car as separate meshes: paint, trim, lights and four wheels, using its own dented panels if it has any.
  build(c, head, tail) {
    const m = this.models[c.type], q = c.g || m, g = new THREE.Group(), add = (geo, mat, sh) => { const o = new THREE.Mesh(geo, mat); o.castShadow = o.receiveShadow = sh; g.add(o); return o; };
    add(q.paint, toon({ color: c.paint || COLORS[c.color][1] }), true); add(q.trim, this.trimMat, true); add(q.head, head); add(q.tail, tail);
    return { g, wheels: m.spots.map(s => { const o = add(m.wheel, this.trimMat, true); o.position.set(...s); o.rotation.order = 'YXZ'; return o; }) };
  }
  enter(c) {
    this.wreck.unstand(c); this.active = c; c.ai = null; c.steer = 0; c.spin = 0; c.kx = c.kz = c.kr = 0; this.place(c, true); const b = this.build(c, this.activeHead, this.activeTail);
    this.group = b.g; this.wheels = c.wheels = b.wheels; this.wreck.settleWheels(c); this.group.add(this.lamp, this.lamp.target); this.scene.add(this.group); this.pose(c, this.group);
  }
  leave() { const c = this.active; c.v = 0; c.pitch = c.roll = 0; this.group.children[0].material.dispose(); this.scene.add(this.lamp, this.lamp.target); this.scene.remove(this.group); this.place(c); this.active = null; if (c.g) this.wreck.stand(c); return c; }
  // Fast cars move in short hops so that nothing is thin enough to skip through.
  drive(dt, gas, steer, brake) { const c = this.active, n = Math.max(1, Math.ceil((Math.abs(c.v) + Math.hypot(c.kx, c.kz)) * dt / .4)); let bump = 0; this.edge = false; for (let i = 0; i < n; i++) bump = Math.max(bump, this.hop(dt / n, gas, steer, brake)); return bump; }
  hop(dt, gas, steer, brake) {
    const c = this.active, t = TYPES[c.type], W = this.wreck, road = this.w.onRoad(c.x, c.z), hurt = c.hurt || 0, dead = hurt >= 100, pep = 1 - clamp((hurt - 30) / 70, 0, 1) * .55; let a = 0; if (dead) gas = 0;
    if (gas > 0) a = c.v < -.3 ? 16 : t.acc * pep * (1 - .8 * clamp(c.v / (TOP * pep), 0, 1.25) ** 1.7); else if (gas < 0) a = c.v > .3 ? -16 : -4 * (1 - clamp(-c.v / 9, 0, 1));
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw), slope = this.w.height(c.x + s * 2, c.z + k * 2) - this.w.height(c.x - s * 2, c.z - k * 2); a -= slope * 1.2 * (Math.abs(c.v) > .4 || gas ? 1 : 0);
    c.v += a * dt; const drag = (gas ? 0 : dead ? 1.1 : .3) + (road ? 0 : .3 + Math.abs(c.v) * .012) + (brake ? 2.6 : 0); c.v *= Math.exp(-drag * dt); c.v = Math.min(c.v, TOP * pep); if (!gas && Math.abs(c.v) < .25) c.v = 0;
    c.steer = damp(c.steer, steer * .58 / (1 + Math.abs(c.v) * .055), 7, dt); const lim = Math.min(t.grip, (brake ? 21 : 15) / (Math.abs(c.v) || 1)); // tyres can only hold so much sideways pull
    const yr = clamp(c.v / t.wb * Math.tan(c.steer + (c.pull || 0) * .012), -lim, lim) * (brake && Math.abs(c.v) > 6 ? 1.35 : 1); c.kr *= Math.exp(-3.5 * dt); c.kx *= Math.exp(-3.2 * dt); c.kz *= Math.exp(-3.2 * dt); c.yaw += (yr + c.kr) * dt; c.v *= W.plough(c, c.x, c.z, c.yaw, c.v);
    let x = c.x + (Math.sin(c.yaw) * c.v + c.kx) * dt, z = c.z + (Math.cos(c.yaw) * c.v + c.kz) * dt, bump = 0; const others = this.around(x, z, c), S = Math.sin(c.yaw), K = Math.cos(c.yaw);
    for (const o of [t.L / 2 - t.W / 2, 0, -t.L / 2 + t.W / 2]) {
      const px = x + S * o, pz = z + K * o, q = this.w.resolve(px, pz, t.W / 2, others); if (!q.hit) continue; x += q.x - px; z += q.z - pz; this.edge ||= q.edge;
      const h = q.what?.car, hv = h?.ai ? h.ai.v : 0, hx = h ? (h.vx || 0) + Math.sin(h.yaw) * hv : 0, hz = h ? (h.vz || 0) + Math.cos(h.yaw) * hv : 0, along = S * q.nx + K * q.nz, into = -((S * c.v + c.kx - hx) * q.nx + (K * c.v + c.kz - hz) * q.nz);
      if (into > 0) {
        const X = q.x - q.nx * t.W / 2, Z = q.z - q.nz * t.W / 2; bump = Math.max(bump, into);
        if (h && into > 1.2) { const m1 = Wrecks.mass(c.type), m2 = Wrecks.mass(h.type), j = 1.15 * into / (1 / m1 + 1 / m2), d1 = j / m1; c.v += d1 * along; c.kx += (q.nx - S * along) * d1 * .7; c.kz += (q.nz - K * along) * d1 * .7; W.shove(h, -q.nx * j / m2, -q.nz * j / m2, X, Z, into * .8); }
        else { c.v *= 1 - Math.abs(along) * .85; const b = into > 3 ? .22 * into : 0; c.kx += q.nx * b; c.kz += q.nz * b; }
        if (into > 3) c.kr = clamp(c.kr + (K * q.nx - S * q.nz) * o * into * .035, -3.5, 3.5); if (!q.edge) W.hit(c, X, Z, q.nx, q.nz, into * (h ? .8 : 1), !h && q.what?.hx > 1);
      }
      c.yaw += (q.nx * K - q.nz * S) * Math.sign(o) * Math.min(1, Math.abs(c.v)) * dt * 1.2;
    }
    c.x = x; c.z = z; c.spin += c.v * dt / t.wr; c.roll = damp(c.roll || 0, clamp(yr * c.v * .006, -.08, .08), 6, dt); c.pitch = damp(c.pitch || 0, clamp(-a * .004, -.05, .05) + (c.bent !== undefined ? (c.bent % 2 ? .02 : -.02) : 0), 6, dt); this.pose(c, this.group);
    this.wheels.forEach((w, i) => { w.rotation.x = c.spin; w.rotation.y = i % 2 ? c.steer : 0; }); this.activeTail.color.set(gas * c.v < 0 || brake ? '#ff4a30' : '#7a1f1a'); return bump;
  }
  exitSpot() { const c = this.active, t = TYPES[c.type], s = Math.sin(c.yaw), k = Math.cos(c.yaw), me = this.obstacle(c), others = this.around(c.x, c.z, c); // driver's side first, then around the car
    for (const [r, f] of [[1, .3], [-1, .3], [1, -1], [-1, -1], [0, 1], [0, -1]]) { const a = r * (t.W / 2 + .6), b = r ? f : f * (t.L / 2 + .7), x = c.x + k * a + s * b, z = c.z - s * a + k * b; if (!this.w.resolve(x, z, .36, [...others, me]).hit) return [x, z]; }
    const q = this.w.resolve(c.x + k * 1.6, c.z - s * 1.6, .36, [...others, me]); return [q.x, q.z]; }
}
Cars.tmp = new THREE.Object3D();
