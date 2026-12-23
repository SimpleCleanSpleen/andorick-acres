import * as THREE from 'three';
import { toon } from './util.js';
const ME = { skin: '#e6b898', beard: '#5a3a24', shirt: '#1d1e21', jeans: '#3d5674' };

export class Player {
  constructor(scene) { this.g = new THREE.Group(); scene.add(this.g); this.x = this.z = this.y = this.yaw = this.v = this.phase = 0; }
  dress() {
    const C = c => toon({ color: c }), skin = C(ME.skin), hair = C(ME.beard), top = C(ME.shirt), pants = C(ME.jeans), dark = C('#2a211c'), eye = C('#191a1c');
    const wide = 1.2, root = this.root = new THREE.Group(); this.g.add(root);
    const add = (p, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; m.receiveShadow = true; p.add(m); return m; };
    const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 10), sph = (r, ...a) => new THREE.SphereGeometry(r, 16, 12, ...a), box = (a, b, c) => new THREE.BoxGeometry(a, b, c), piv = (p, x, y, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };
    const body = this.body = piv(root, 0, .88); add(body, cap(.17, .3), top, 0, .32, 0, 1.12 * wide, 1, .8 * wide); add(body, cap(.15, .06), pants, 0, .02, 0, 1.1 * wide, 1, .85 * wide); add(body, box(.35 * wide, .045, .25 * wide), dark, 0, .11);
    const limb = (p, x, y, r, a, b, m1, m2) => { const u = piv(p, x, y); add(u, cap(r, a - r), m1, 0, -a / 2); const l = piv(u, 0, -a); add(l, cap(r * .85, b - r), m2, 0, -b / 2); return [u, l]; };
    this.legs = [-1, 1].map(s => { const [u, l] = limb(root, s * .095 * wide, .88, .078 * wide, .4, .4, pants, pants); add(l, box(.105, .09, .26), dark, 0, -.435, .045); return [u, l]; });
    this.arms = [-1, 1].map(s => { const [u, l] = limb(body, s * .228 * wide, .53, .058 * wide, .27, .25, top, skin); u.rotation.z = s * .1; add(l, sph(.055), skin, 0, -.29); return [u, l]; });
    this.arms.forEach(([u]) => add(u, cap(.066 * wide, .12), top, 0, -.1)); // short sleeves
    const hd = this.head = piv(body, 0, .62); add(hd, cap(.055, .08), skin, 0, 0); add(hd, sph(.125), skin, 0, .17, 0, .92, 1.1, 1);
    add(hd, sph(.025), skin, 0, .155, .13); for (const s of [-1, 1]) { add(hd, sph(.017), eye, s * .045, .185, .113); add(hd, sph(.028), skin, s * .115, .165, 0); add(hd, box(.045, .01, .015), hair, s * .045, .222, .112); }
    // full beard: jaw, chin, moustache and sideburns
    add(hd, sph(.108), hair, 0, .098, .026, 1, .68, .98); add(hd, sph(.05), hair, 0, .05, .085, 1.15, .8, .8); add(hd, box(.085, .02, .022), hair, 0, .126, .121); add(hd, box(.045, .01, .012), dark, 0, .108, .134);
    for (const s of [-1, 1]) add(hd, box(.018, .075, .05), hair, s * .108, .15, .035);
  }
  pose(dt, y) {
    this.phase += this.v * dt * (this.v > 4 ? 1.75 : 2.35); const run = Math.min(1, this.v / 7), a = Math.min(1, this.v / 2.4) * (.5 + run * .4), s = Math.sin(this.phase), t = performance.now() / 1000;
    [1, -1].forEach((k, i) => { this.legs[i][0].rotation.x = -s * k * a; this.legs[i][1].rotation.x = Math.max(0, Math.cos(this.phase) * k) * a * 1.5 + .04; this.arms[i][0].rotation.x = s * k * a * .85; this.arms[i][1].rotation.x = -.15 - run * 1.1; });
    this.body.rotation.x = run * .16; this.body.position.y = .88 + Math.abs(Math.cos(this.phase)) * .035 * a + Math.sin(t * 1.8) * .004; this.head.rotation.x = -run * .1; this.y = y; this.g.position.set(this.x, y, this.z); this.g.rotation.y = this.yaw;
  }
}
