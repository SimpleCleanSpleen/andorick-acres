import * as THREE from 'three';
import { pbr } from './mat.js';
import { clamp, damp, lerp } from './util.js';
// The player: one skinned body with 13 joints, moved by a simple walk and run cycle.
const JOINTS = [['pelvis', -1, 0, .93, 0], ['chest', 0, 0, 1.02, 0], ['head', 1, 0, 1.53, -.015], ['armL', 1, -.222, 1.406, -.012], ['armR', 1, .222, 1.406, -.012], ['foreL', 3, -.306, 1.134, -.018], ['foreR', 4, .306, 1.134, -.018], ['legL', 0, -.10, .918, 0], ['legR', 0, .10, .918, 0], ['shinL', 7, -.112, .498, .012], ['shinR', 8, .112, .498, .012], ['footL', 9, -.118, .083, -.022], ['footR', 10, .118, .083, -.022]];

export class Player {
  constructor(scene) { this.g = new THREE.Group(); scene.add(this.g); this.x = this.z = this.y = this.yaw = this.v = this.phase = this.run = this.go = 0; }
  static load() { return fetch('assets/me.bin').then(r => { if (!r.ok) throw Error('me.bin ' + r.status); return r.arrayBuffer(); }); }
  dress(buf) {
    const [nv, ni] = new Uint32Array(buf, 0, 2); let o = 8; const take = (T, n) => { const a = new T(buf, o, n); o += Math.ceil(n * T.BYTES_PER_ELEMENT / 4) * 4; return a; }, g = new THREE.BufferGeometry(), N = nv * 3;
    g.setIndex(new THREE.BufferAttribute(take(nv > 65535 ? Uint32Array : Uint16Array, ni), 1)); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(take(Int16Array, N), v => v / 16000), 3)); g.setAttribute('tuv', new THREE.BufferAttribute(Float32Array.from(take(Int16Array, nv * 2), v => v / 2000), 2)); g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(take(Int8Array, N), v => v / 127), 3));
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(take(Uint8Array, N), v => (v /= 255) < .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), 3)); g.setAttribute('mt', new THREE.BufferAttribute(take(Uint8Array, nv), 1)); const b = take(Uint8Array, nv * 2), w = take(Uint8Array, nv), si = new Uint8Array(nv * 4), sw = new Float32Array(nv * 4); for (let i = 0; i < nv; i++) { si[i * 4] = b[i * 2]; si[i * 4 + 1] = b[i * 2 + 1]; sw[i * 4] = w[i] / 255; sw[i * 4 + 1] = 1 - w[i] / 255; } g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    const bones = JOINTS.map(() => new THREE.Bone()); this.j = {}; JOINTS.forEach(([n, p, x, y, z], i) => { const q = JOINTS[p] || [0, 0, 0, 0, 0]; bones[i].position.set(x - q[2], y - q[3], z - q[4]); if (p >= 0) bones[p].add(bones[i]); this.j[n] = bones[i]; });
    const m = this.mesh = new THREE.SkinnedMesh(g, pbr({ vertexColors: true })); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.add(bones[0]); this.g.add(m); m.updateMatrixWorld(true); m.bind(new THREE.Skeleton(bones));
  }
  pose(dt, y) {
    const J = this.j, t = performance.now() / 1000, go = this.go = damp(this.go, clamp(this.v / 1.6, 0, 1), 10, dt), run = this.run = damp(this.run, clamp((this.v - 2.2) / 3.4, 0, 1), 7, dt); this.phase += this.v * dt * lerp(4.0, 2.55, run) * .9; let low = 1e9; const f = this.phase, A = go * lerp(.42, .78, run), breathe = Math.sin(t * 1.7);
    for (const [s, S, k] of [['L', -1, 1], ['R', 1, -1]]) { // k: the legs are half a step apart
      const p = Math.sin(f) * k, c = Math.cos(f) * k, hip = -p * A - run * go * .16, knee = .05 + go * (Math.max(0, c) ** 1.4 * lerp(.95, 1.65, run) + Math.max(0, -c) * lerp(.10, .38, run)), leg = J['leg' + s], sh = J['shin' + s], ft = J['foot' + s];
      leg.rotation.set(hip - knee * .30 * go, 0, S * .012); sh.rotation.x = knee; const flat = -(leg.rotation.x + knee); ft.rotation.x = clamp(flat * (c > 0 ? .45 : .85) + Math.max(0, -p) * go * .30, -.6, .8); low = Math.min(low, 0 - (.42 * Math.cos(leg.rotation.x) + .415 * Math.cos(leg.rotation.x + knee)));
      J['arm' + s].rotation.set(p * go * lerp(.36, .75, run) + run * .12, 0, -S * (.135 - run * .06 - breathe * .006)); J['fore' + s].rotation.set(-.16 - go * lerp(.14, 1.30, run) - Math.max(0, -p) * go * .25, 0, -S * run * .25); }
    J.pelvis.position.y = .93 + (-.835 - low) - .002; J.pelvis.rotation.set(run * go * .06, -Math.sin(f) * go * .10, Math.cos(f) * go * .025); J.chest.rotation.set(run * go * .13 + go * .02 + breathe * .006, Math.sin(f) * go * lerp(.17, .28, run), -Math.cos(f) * go * .03); J.head.rotation.set(-run * go * .14 - go * .02, -Math.sin(f) * go * .08 + Math.sin(t * .37) * .10 * (1 - go), 0);
    y = this.y = Math.abs(y - this.y) > 1.2 || !dt ? y : y + (this.y - y) * Math.exp(-16 * dt); this.g.position.set(this.x, y + run * go * .05 * Math.abs(Math.sin(f)), this.z); this.g.rotation.y = this.yaw;
  }
}
