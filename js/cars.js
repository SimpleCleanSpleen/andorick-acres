import * as THREE from 'three';
import { rng, clamp, damp, toon, lite } from './util.js';
import { model } from './model.js';
import { paintJob } from './mat.js';
import { World } from './world.js';
import { Wrecks } from './wreck.js';

export const COLORS = [['Bone White', '#d8d3c4'], ['Coal Black', '#26282b'], ['Pewter', '#8b8f90'], ['Gunmetal', '#4d555b'], ['Oxblood', '#6d2426'], ['Barn Red', '#a5382c'], ['Burnt Orange', '#b9602b'], ['Mustard', '#c1952f'], ['Butter', '#d9c07c'], ['Moss', '#66713a'], ['Pine Green', '#2c4f3d'], ['Sea Glass', '#7fa899'], ['Teal', '#24676b'], ['Harbor Blue', '#2f5878'], ['Midnight', '#1f2d47'], ['Sky', '#7d9db0'], ['Plum', '#533450'], ['Dusty Rose', '#a8716c'], ['Bronze', '#735338'], ['Sand', '#b3a081']];

export const TOP = 120 / 2.237; // every car tops out at 120 mph; they differ in how fast they get there
// z is forward. `body` is the side silhouette above the sills; `cab` = [rear base, rear top, front top, front base].
export const TYPES = [
  { name: 'Sedan', L: 4.85, W: 1.85, wb: 2.82, wr: .335, belt: .97, roof: 1.45, body: [[-2.42, .80], [-2.36, 1.03], [-1.75, 1.07], [-1.0, .99], [.95, .96], [1.35, .945], [2.15, .87], [2.42, .74]], cab: [-1.95, -.92, .22, 1.24], pil: [.24, .57], acc: 8.6, grip: 2.5, tuck: .21 },
  { name: 'SUV', L: 4.72, W: 1.92, wb: 2.75, wr: .375, belt: 1.12, roof: 1.74, body: [[-2.36, .72], [-2.34, 1.10], [-1.7, 1.13], [1.0, 1.10], [1.35, 1.085], [2.15, 1.0], [2.36, .84]], cab: [-2.27, -1.92, .28, 1.22], pil: [.26, .60], acc: 7.4, grip: 2.2, rails: 1, tail: [.56, .82] },
  { name: 'Pickup', L: 5.75, W: 2.0, wb: 3.6, wr: .41, belt: 1.20, roof: 1.90, body: [[-2.875, 1.0], [-2.86, 1.17], [-.5, 1.18], [1.5, 1.19], [1.85, 1.18], [2.7, 1.10], [2.875, .86]], cab: [-.78, -.62, .78, 1.62], pil: [.46], acc: 7.2, grip: 2, bed: 1, boxy: 1, sill: .42, tall: 1, tail: [.42, .80], lamp: [.62, .80], tuck: .13 },
  { name: 'Minivan', L: 5.08, W: 1.98, wb: 3.0, wr: .35, belt: 1.06, roof: 1.76, body: [[-2.54, .72], [-2.52, 1.04], [-1.7, 1.07], [1.35, 1.03], [1.75, .99], [2.3, .88], [2.54, .72]], cab: [-2.46, -2.18, .50, 1.80], pil: [.30, .60], acc: 6.6, grip: 2.1, tall: 1, tail: [.50, .84] },
  { name: 'Hatchback', L: 4.05, W: 1.76, wb: 2.56, wr: .32, belt: .98, roof: 1.49, body: [[-2.02, .72], [-2.0, 1.0], [-1.5, 1.02], [.8, .97], [1.1, .955], [1.8, .86], [2.02, .73]], cab: [-1.93, -1.42, .16, 1.14], pil: [.24, .56], acc: 9, grip: 2.9 },
  { name: 'Station wagon', L: 4.92, W: 1.84, wb: 2.80, wr: .33, belt: .96, roof: 1.47, body: [[-2.46, .70], [-2.44, .96], [-1.8, .99], [.95, .95], [1.3, .935], [2.2, .86], [2.46, .73]], cab: [-2.36, -1.95, .20, 1.22], pil: [.27, .60], acc: 8, grip: 2.5, rails: 1, tuck: .19, tail: [.50, .82] },
];

export class Cars {
  constructor(world, scene) {
    this.w = world; this.scene = scene; this.models = TYPES.map(t => model(t)); this.simple = TYPES.map(t => model(t, true)); this.list = [];
    const R = rng(2024), combos = []; const deal = () => { const a = Array.from({ length: 100 }, (_, i) => i); for (let i = 99; i; i--) { const j = R() * (i + 1) | 0;[a[i], a[j]] = [a[j], a[i]]; } combos.push(...a); };
    const h = world.home, spots = world.d.cars.slice().sort((a, b) => Math.hypot(a[0] - h.x, a[1] - h.z) - Math.hypot(b[0] - h.x, b[1] - h.z));
    for (const [x, z, a, mail] of spots) {
      if (this.list.some(c => Math.hypot(c.x - x, c.z - z) < (mail === undefined ? 5 : 2.4))) continue; // shop lots are packed tighter
      if (!combos.length) deal(); const own = !this.list.length, n = combos.pop(), type = own ? 5 : mail ? 3 : n % 5, t = TYPES[type];
      const rad = t.W / 2, ax = Math.sin(a) * t.L * .33, az = Math.cos(a) * t.L * .33; if ([-1, 0, 1].some(k => world.resolve(x + ax * k, z + az * k, rad).hit)) { combos.push(n); continue; }
      if (own || mail) combos.push(n); this.list.push({ type, color: own ? 0 : n / 5 | 0, x, z, yaw: a + (R() < .7 ? Math.PI : 0), v: 0, ...(own ? { paint: new THREE.Color('#ffffff'), label: 'white station wagon' } : mail ? { paint: new THREE.Color('#e9e6dc'), label: 'mail van' } : {}) }); // the wagon at home
    }
    this.trimMat = toon({ vertexColors: true, envMapIntensity: 1.2 }); this.paintMat = paintJob();
    const lens = () => { const m = new THREE.MeshPhysicalMaterial({ roughness: .18, metalness: .1, clearcoat: 1, clearcoatRoughness: .03, side: THREE.DoubleSide }); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nvec3 glowing=max(vec3(0.),diffuseColor.rgb-1.);diffuseColor.rgb=min(diffuseColor.rgb,vec3(1.));').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=glowing;'); }; m.customProgramCacheKey = () => 'lens'; return m; }; this.headMat = lens(); this.tailMat = lens();
    this.activeHead = lens(); this.activeTail = lens(); this.lens = lens;
    // Leave out any car that couldn't pull straight out either way.
    const clear = (c, d) => { const t = TYPES[c.type], o = this.around(c.x, c.z, c); for (let k = .5; k <= 5; k += .5) { const f = d * (t.L / 2 - t.W / 2 + k); if (world.resolve(c.x + Math.sin(c.yaw) * f, c.z + Math.cos(c.yaw) * f, t.W / 2, o).hit) return false; } return true; };
    for (const c of [...this.list]) if (!clear(c, 1) && !clear(c, -1)) this.list.splice(this.list.indexOf(c), 1);
    for (let i = 0; i < 10; i++) this.list.push({ type: i % 5, color: R() * 20 | 0, x: 1e5, z: 1e5 + i * 50, yaw: 0, v: 0, pool: true, hidden: true }); // driven by Traffic
    this.night = 0; this.headMat.color.set('#fff'); this.tailMat.color.set('#fff'); this.glow = { off: new THREE.Color('#d5d8d6'), on: new THREE.Color(), tail: new THREE.Color('#8a1512'), lit: new THREE.Color(), brake: new THREE.Color(5, .35, .2) };
    const batch = (models, sh) => models.map((m, i) => { const n = Math.max(1, this.list.filter(c => c.type === i).length); return [[m.paint, this.paintMat], [m.parkedTrim, this.trimMat], [m.head, this.headMat], [m.tail, this.tailMat]].map(([g, mat], k) => { const o = new THREE.InstancedMesh(g, mat, n); o.castShadow = sh && k < 2; o.receiveShadow = true; o.frustumCulled = false; o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(o); return o; }); });
    this.inst = batch(this.models, true); this.instLo = batch(this.simple, true);
    this.paints = COLORS.map(c => new THREE.Color(c[1])); for (const set of [...this.inst, ...this.instLo]) for (const k of [0, 2, 3]) set[k].setColorAt(0, this.paints[0]); for (const c of this.list) this.place(c, c.hidden);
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
    this.dirty = false; this.seen = { x: p.x, z: p.z, far }; const n = TYPES.map(() => [0, 0]), g = this.glow; g.on.set('#fff0c4').multiplyScalar(1.1 + this.night * 4); g.lit.setRGB(.6 + this.night * 1.6, .03, .02);
    for (const c of this.list) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (c.body) { c.body.visible = d < far; continue; } if (c.hidden || d > far) continue; const lo = d > (lite ? 24 : 42) ? 1 : 0, i = n[c.type][lo]++, set = (lo ? this.instLo : this.inst)[c.type]; for (const m of set) m.setMatrixAt(i, c.m); set[0].setColorAt(i, c.paint || this.paints[c.color]); set[2].setColorAt(i, c.ai ? g.on : g.off); set[3].setColorAt(i, c.ai ? c.ai.brake ? g.brake : g.lit : g.tail); }
    [this.inst, this.instLo].forEach((L, lo) => L.forEach((set, t) => { for (const k of [0, 2, 3]) set[k].instanceColor.needsUpdate = true; for (const m of set) { m.count = n[t][lo]; m.instanceMatrix.needsUpdate = true; } }));
  }
  obstacle(c) { const t = TYPES[c.type]; return { car: c, x: c.x, z: c.z, yaw: c.yaw, hx: t.W / 2, hz: t.L / 2, h: this.w.height(c.x, c.z) + 1.4 }; }
  around(x, z, not) { return this.list.filter(c => c !== not && Math.abs(c.x - x) < 9 && Math.abs(c.z - z) < 9).map(c => this.obstacle(c)); }
  nearest(x, z, max = 1.7) { let best = null, bd = max; for (const c of this.list) { if (Math.abs(c.x - x) > 6 || Math.abs(c.z - z) > 6 || c.ai?.v > 2 || this.wreck.loose.has(c)) continue; const o = this.obstacle(c), s = Math.sin(c.yaw), k = Math.cos(c.yaw), dx = x - c.x, dz = z - c.z, d = Math.hypot(Math.max(0, Math.abs(dx * k - dz * s) - o.hx), Math.max(0, Math.abs(dx * s + dz * k) - o.hz)); if (d < bd) { bd = d; best = c; } } return best; }
  // One car as separate meshes: paint, trim, lights and four wheels, using its own dented panels if it has any.
  build(c, head, tail) {
    const m = this.models[c.type], q = c.g || m, g = new THREE.Group(), add = (geo, mat, sh) => { const o = new THREE.Mesh(geo, mat); o.castShadow = o.receiveShadow = sh; g.add(o); return o; };
    add(q.paint, paintJob({ color: c.paint || COLORS[c.color][1] }), true); add(q.trim, this.trimMat, true); add(q.head, head); add(q.tail, tail);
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
    if (gas > 0) a = gas * (c.v < -.3 ? 16 : t.acc * pep * (1 - .8 * clamp(c.v / (TOP * pep), 0, 1.25) ** 1.7)); else if (gas < 0) a = -gas * (c.v > .3 ? -16 : -4 * (1 - clamp(-c.v / 9, 0, 1)));
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw), slope = this.w.height(c.x + s * 2, c.z + k * 2) - this.w.height(c.x - s * 2, c.z - k * 2); a -= slope * 1.2 * (Math.abs(c.v) > .4 || gas ? 1 : 0);
    c.v += a * dt; const drag = (gas ? 0 : dead ? 1.1 : .3) + (road ? 0 : .3 + Math.abs(c.v) * .012) + (brake ? 2.6 : 0); c.v *= Math.exp(-drag * dt); c.v = Math.min(c.v, TOP * pep); if (!gas && Math.abs(c.v) < .25) c.v = 0;
    c.steer = damp(c.steer, steer * .58 / (1 + Math.abs(c.v) * .055), 7, dt); const lim = Math.min(t.grip, (brake ? 21 : 15) / (Math.abs(c.v) || 1)); // tyres can only hold so much sideways pull
    const yr = clamp(c.v / t.wb * Math.tan(c.steer + (c.pull || 0) * .012), -lim, lim) * (brake && Math.abs(c.v) > 6 ? 1.35 : 1); c.kr *= Math.exp(-3.5 * dt); c.kx *= Math.exp(-3.2 * dt); c.kz *= Math.exp(-3.2 * dt); c.yaw += (yr + c.kr) * dt; c.v *= W.plough(c, c.x + Math.sin(c.yaw) * c.v * dt, c.z + Math.cos(c.yaw) * c.v * dt, c.yaw, c.v);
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
    this.wheels.forEach((w, i) => { w.rotation.x = c.spin; w.rotation.y = i % 2 ? c.steer : 0; }); this.activeTail.color.copy(gas * c.v < 0 || brake ? this.glow.brake : this.night > .3 ? this.glow.lit : this.glow.tail); return bump;
  }
  exitSpot() { const c = this.active, t = TYPES[c.type], s = Math.sin(c.yaw), k = Math.cos(c.yaw), me = this.obstacle(c), others = this.around(c.x, c.z, c); // driver's side first, then around the car
    for (const [r, f] of [[1, .3], [-1, .3], [1, -1], [-1, -1], [0, 1], [0, -1]]) { const a = r * (t.W / 2 + .6), b = r ? f : f * (t.L / 2 + .7), x = c.x + k * a + s * b, z = c.z - s * a + k * b; if (!this.w.resolve(x, z, .36, [...others, me]).hit) return [x, z]; }
    const q = this.w.resolve(c.x + k * 1.6, c.z - s * 1.6, .36, [...others, me]); return [q.x, q.z]; }
}
Cars.tmp = new THREE.Object3D();
