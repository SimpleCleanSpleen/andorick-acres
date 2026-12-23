import * as THREE from 'three';
import { toon } from './util.js';
export const LOOK = {
  skin: { label: 'Skin', colors: ['#f0cfb4', '#e3b592', '#cf9a72', '#b57d55', '#95623f', '#75492e', '#57351f', '#3d2517'] },
  hair: { label: 'Hair', names: ['None', 'Buzzed', 'Short', 'Swept', 'Curly', 'Long', 'Ponytail', 'Bun'] },
  hairColor: { label: 'Hair color', colors: ['#1c1715', '#3a271c', '#5e3f28', '#8a6137', '#c39a58', '#a3512b', '#8c8a86', '#dcd8cf'] },
  beard: { label: 'Facial hair', names: ['None', 'Mustache', 'Goatee', 'Beard'] },
  glasses: { label: 'Glasses', names: ['None', 'Round', 'Square'] },
  hat: { label: 'Hat', names: ['None', 'Cap', 'Beanie'] },
  top: { label: 'Top', colors: ['#c1952f', '#a5382c', '#2f5878', '#2c4f3d', '#d8d3c4', '#33383d', '#533450', '#735338'] },
  pants: { label: 'Pants', colors: ['#34455a', '#26282b', '#6f6250', '#4e5a48', '#8b8272', '#5a3a30'] },
  build: { label: 'Build', names: ['Slim', 'Average', 'Broad'] },
  height: { label: 'Height', names: ['Short', 'Average', 'Tall'] },
};
export const DEFAULT = { skin: 1, hair: 2, hairColor: 1, beard: 0, glasses: 0, hat: 0, top: 0, pants: 0, build: 1, height: 1 };

export class Player {
  constructor(scene) { this.g = new THREE.Group(); scene.add(this.g); this.x = this.z = this.y = this.yaw = this.v = this.phase = 0; }
  dress(o) {
    this.g.clear(); const C = k => toon({ color: LOOK[k].colors[o[k]] }), skin = C('skin'), hair = C('hairColor'), top = C('top'), pants = C('pants'), dark = toon({ color: '#241f1d' }), eye = toon({ color: '#191a1c' });
    const wide = [.88, 1, 1.18][o.build], root = this.root = new THREE.Group(); root.scale.setScalar([.93, 1, 1.07][o.height]); this.g.add(root);
    const add = (p, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; m.receiveShadow = true; p.add(m); return m; };
    const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 10), sph = (r, ...a) => new THREE.SphereGeometry(r, 16, 12, ...a), box = (a, b, c) => new THREE.BoxGeometry(a, b, c), piv = (p, x, y, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };
    const body = this.body = piv(root, 0, .88); add(body, cap(.17, .3), top, 0, .32, 0, 1.12 * wide, 1, .8 * wide); add(body, cap(.15, .06), pants, 0, .02, 0, 1.1 * wide, 1, .85 * wide); add(body, box(.35 * wide, .045, .25 * wide), dark, 0, .11);
    const limb = (p, x, y, r, a, b, m1, m2) => { const u = piv(p, x, y); add(u, cap(r, a - r), m1, 0, -a / 2); const l = piv(u, 0, -a); add(l, cap(r * .85, b - r), m2, 0, -b / 2); return [u, l]; };
    this.legs = [-1, 1].map(s => { const [u, l] = limb(root, s * .095 * wide, .88, .078 * wide, .4, .4, pants, pants); add(l, box(.105, .09, .26), dark, 0, -.435, .045); return [u, l]; });
    this.arms = [-1, 1].map(s => { const [u, l] = limb(body, s * .228 * wide, .53, .058 * wide, .27, .25, top, top); u.rotation.z = s * .1; add(l, sph(.055), skin, 0, -.29); return [u, l]; });
    const hd = this.head = piv(body, 0, .62); add(hd, cap(.055, .08), skin, 0, 0); add(hd, sph(.125), skin, 0, .17, 0, .92, 1.1, 1);
    add(hd, sph(.025), skin, 0, .155, .13); for (const s of [-1, 1]) { add(hd, sph(.017), eye, s * .045, .185, .113); add(hd, sph(.028), skin, s * .115, .165, 0); add(hd, box(.045, .01, .015), hair, s * .045, .222, .112); }
    const hy = .185, shell = (r, th, sy = 1.08) => { const m = add(hd, sph(r, 0, 6.29, 0, th), hair, 0, hy, -.012, .95, sy, 1.03); m.rotation.x = -.28; return m; }, H = o.hair, hat = o.hat > 0;
    if (H === 1) shell(.131, 1.5); if (H >= 2 && H !== 4) shell(.142, 1.62);
    if (H === 3 && !hat) { const m = add(hd, cap(.05, .13), hair, .02, .3, .06, 1, 1, .9); m.rotation.z = 1.35; }
    if (H === 4) for (let i = 0; i < 26; i++) { const a = i * 2.4, u = 1 - i / 25 * 1.05, r = Math.sqrt(Math.max(0, 1 - u * u)), z = Math.sin(a) * r; if (z > .55 && u < .5 || hat && u > .55) continue; add(hd, sph(.052), hair, Math.cos(a) * r * .12, hy + u * .125, z * .125 - .012); }
    if (H === 5) { add(hd, cap(.1, .2), hair, 0, .04, -.07, 1.15, 1, .6); for (const s of [-1, 1]) add(hd, cap(.032, .2), hair, s * .115, .07, .015); }
    if (H === 6) { const m = add(hd, cap(.042, .2), hair, 0, .08, -.18); m.rotation.x = .3; } if (H === 7) add(hd, sph(.065), hair, 0, .26, -.13);
    if (o.beard === 1 || o.beard === 3) add(hd, box(.075, .018, .02), hair, 0, .122, .12); if (o.beard === 2) add(hd, sph(.035), hair, 0, .07, .1); if (o.beard === 3) add(hd, sph(.105), hair, 0, .1, .028, .98, .62, .96);
    if (o.glasses) for (const s of [-1, 1]) { const m = add(hd, o.glasses === 1 ? new THREE.TorusGeometry(.032, .006, 5, 14) : new THREE.TorusGeometry(.04, .007, 4, 4), dark, s * .047, .185, .134); if (o.glasses === 2) m.rotation.z = Math.PI / 4; add(hd, box(.006, .008, .13), dark, s * .105, .19, .065); if (s > 0) add(hd, box(.03, .008, .008), dark, 0, .19, .135); }
    if (o.hat === 1) { const m = add(hd, sph(.15, 0, 6.29, 0, 1.5), top, 0, .2, 0, .96, .95, 1.04); m.rotation.x = -.06; add(hd, box(.18, .014, .13), top, 0, .218, .185); } if (o.hat === 2) { add(hd, sph(.152, 0, 6.29, 0, 1.55), top, 0, .2, -.008, .96, 1.12, 1.02); add(hd, new THREE.TorusGeometry(.13, .022, 6, 18), top, 0, .25, -.008).rotation.x = Math.PI / 2; }
  }
  pose(dt, y) {
    this.phase += this.v * dt * (this.v > 4 ? 1.75 : 2.35); const run = Math.min(1, this.v / 7), a = Math.min(1, this.v / 2.4) * (.5 + run * .4), s = Math.sin(this.phase), t = performance.now() / 1000;
    [1, -1].forEach((k, i) => { this.legs[i][0].rotation.x = -s * k * a; this.legs[i][1].rotation.x = Math.max(0, Math.cos(this.phase) * k) * a * 1.5 + .04; this.arms[i][0].rotation.x = s * k * a * .85; this.arms[i][1].rotation.x = -.15 - run * 1.1; });
    this.body.rotation.x = run * .16; this.body.position.y = .88 + Math.abs(Math.cos(this.phase)) * .035 * a + Math.sin(t * 1.8) * .004; this.head.rotation.x = -run * .1; this.y = y; this.g.position.set(this.x, y, this.z); this.g.rotation.y = this.yaw;
  }
}
