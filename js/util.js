import * as THREE from 'three';
export const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

const steps = new Uint8Array([70, 128, 196, 255]);
export const ramp = new THREE.DataTexture(steps, 4, 1, THREE.RedFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;
export const toon = (o = {}) => new THREE.MeshToonMaterial({ gradientMap: ramp, side: THREE.DoubleSide, ...o });

// Collects flat-shaded, vertex-coloured polygons into a single mesh.
export class Mesher {
  constructor() { this.p = []; this.c = []; this.at(0, 0, 0, 0); }
  at(x, y, z, yaw) { this.o = [x, y, z, Math.cos(yaw), Math.sin(yaw)]; return this; }
  v(a, col) { const [x, y, z, c, s] = this.o; this.p.push(x + a[0] * c + a[2] * s, y + a[1], z - a[0] * s + a[2] * c); this.c.push(col.r, col.g, col.b); }
  tri(a, b, c, col) { col = tint(col); this.v(a, col); this.v(b, col); this.v(c, col); }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  box(x, y, z, w, h, d, col) {
    const a = x - w / 2, b = x + w / 2, e = y, f = y + h, g = z - d / 2, k = z + d / 2;
    this.quad([a, e, k], [b, e, k], [b, f, k], [a, f, k], col); this.quad([b, e, g], [a, e, g], [a, f, g], [b, f, g], col);
    this.quad([a, e, g], [a, e, k], [a, f, k], [a, f, g], col); this.quad([b, e, k], [b, e, g], [b, f, g], [b, f, k], col);
    this.quad([a, f, k], [b, f, k], [b, f, g], [a, f, g], col); this.quad([a, e, g], [b, e, g], [b, e, k], [a, e, k], col);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals(); return g;
  }
}
const cache = new Map();
export function tint(c) { if (c.isColor) return c; let k = cache.get(c); if (!k) cache.set(c, k = new THREE.Color(c)); return k; }
