import * as THREE from 'three';
export const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export { pbr as toon } from './mat.js';
// Phones and tablets get the same town with smaller textures and shorter detail distances.
export const lite = new URLSearchParams(location.search).has('lite') || matchMedia('(pointer: coarse)').matches;

// Collects flat-shaded, vertex-coloured polygons into a single mesh.
export class Mesher {
  constructor(def = 0) { this.def = def; this.p = []; this.c = []; this.t = []; this.m = []; this.at(0, 0, 0, 0); }
  at(x, y, z, yaw) { this.o = [x, y, z, Math.cos(yaw), Math.sin(yaw)]; return this; }
  world(x, z) { const [a, , b, c, s] = this.o; return [a + x * c + z * s, b - x * s + z * c]; }
  v(a, col, u, v) { const [x, y, z, c, s] = this.o; this.p.push(x + a[0] * c + a[2] * s, y + a[1], z - a[0] * s + a[2] * c); this.c.push(col.r, col.g, col.b); this.t.push(u, v); this.m.push(col.m ?? this.def); }
  // Texture position comes from the surface itself: metres along it and metres up it.
  tri(a, b, c, col) {
    col = tint(col); const p = b[0] - a[0], q = b[1] - a[1], r = b[2] - a[2], d = c[0] - a[0], e = c[1] - a[1], f = c[2] - a[2]; let x = q * f - r * e, y = r * d - p * f, z = p * e - q * d; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    if (Math.abs(y) > .995) { this.v(a, col, a[0], a[2]); this.v(b, col, b[0], b[2]); this.v(c, col, c[0], c[2]); return; }
    const h = Math.hypot(x, z); let tx = -z / h, tz = x / h; if (Math.abs(tx) > Math.abs(tz) ? tx < 0 : tz < 0) { tx = -tx; tz = -tz; } let bx = y * tz, by = z * tx - x * tz, bz = -y * tx; if (by < 0) { bx = -bx; by = -by; bz = -bz; }
    for (const k of [a, b, c]) this.v(k, col, k[0] * tx + k[2] * tz, k[0] * bx + k[1] * by + k[2] * bz);
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  box(x, y, z, w, h, d, col) {
    const a = x - w / 2, b = x + w / 2, e = y, f = y + h, g = z - d / 2, k = z + d / 2;
    this.quad([a, e, k], [b, e, k], [b, f, k], [a, f, k], col); this.quad([b, e, g], [a, e, g], [a, f, g], [b, f, g], col);
    this.quad([a, e, g], [a, e, k], [a, f, k], [a, f, g], col); this.quad([b, e, k], [b, e, g], [b, f, g], [b, f, k], col);
    this.quad([a, f, k], [b, f, k], [b, f, g], [a, f, g], col); this.quad([a, e, g], [b, e, g], [b, e, k], [a, e, k], col);
  }
  // A pane with a make-believe room behind it. The colour channels carry which curtains and lights it has.
  window(a, b, c, d, R = Math.random) { const col = new THREE.Color(R(), R(), R()); col.m = 20; for (const [p, u, v] of [[a, 0, 0], [b, 1, 0], [c, 1, 1], [a, 0, 0], [c, 1, 1], [d, 0, 1]]) this.v(p, col, u, v); }
  geometry(crease) { // crease: round off edges gentler than this many degrees
    const g = new THREE.BufferGeometry(), F = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); F('position', this.p, 3); F('color', this.c, 3); F('tuv', this.t, 2); g.setAttribute('mt', new THREE.BufferAttribute(new Uint8Array(this.m), 1));
    if (crease) { g.userData.weld = weld(g, crease); smooth(g); } else g.computeVertexNormals(); return g;
  }
}
// The same for scenery that never bends. Corners shared by the two halves of a flat panel are stored once, in small
// numbers, which takes less than half the memory. Its materials need `packed: true`.
export class Slab extends Mesher {
  constructor(def = 0) { super(def); this.n = this.k = 0; this.room(256); }
  room(n) { const more = (A, a, w) => { const b = new A(n * w); if (a) b.set(a); return b; }; this.P = more(Float32Array, this.P, 3); this.T = more(Float32Array, this.T, 2); this.K = more(Uint8Array, this.K, 4); this.N = more(Int8Array, this.N, 4); this.I = more(Uint32Array, this.I, 2); this.cap = n; }
  v(a, col, u, v) {
    if (this.n + 6 > this.cap || this.k + 6 > this.cap * 2) this.room(Math.ceil(this.cap * 1.6)); const [x, y, z, c, s] = this.o, n = this.n++, q = t => Math.round(Math.sqrt(clamp(t, 0, 1)) * 255);
    this.P[n * 3] = x + a[0] * c + a[2] * s; this.P[n * 3 + 1] = y + a[1]; this.P[n * 3 + 2] = z - a[0] * s + a[2] * c; this.T[n * 2] = u; this.T[n * 2 + 1] = v; this.K[n * 4] = q(col.r); this.K[n * 4 + 1] = q(col.g); this.K[n * 4 + 2] = q(col.b); this.K[n * 4 + 3] = col.m ?? this.def;
  }
  face() { // turn the last three corners into a triangle
    const n = this.n - 3, P = this.P, o = n * 3, a = P[o + 3] - P[o], b = P[o + 4] - P[o + 1], c = P[o + 5] - P[o + 2], d = P[o + 6] - P[o], e = P[o + 7] - P[o + 1], f = P[o + 8] - P[o + 2], x = b * f - c * e, y = c * d - a * f, z = a * e - b * d, l = 127 / (Math.hypot(x, y, z) || 1);
    for (let i = n; i < n + 3; i++) { this.N[i * 4] = Math.round(x * l); this.N[i * 4 + 1] = Math.round(y * l); this.N[i * 4 + 2] = Math.round(z * l); this.I[this.k++] = i; }
  }
  join() { // a, b, c, a, c, d: drop the second a and c if the panel is flat
    const n = this.n - 6, { P, T, K, N, I } = this, same = (i, j) => Math.abs(T[i * 2] - T[j * 2]) + Math.abs(T[i * 2 + 1] - T[j * 2 + 1]) < 2e-3 && Math.abs(N[i * 4] - N[j * 4]) + Math.abs(N[i * 4 + 1] - N[j * 4 + 1]) + Math.abs(N[i * 4 + 2] - N[j * 4 + 2]) < 3; if (!same(n, n + 3) || !same(n + 2, n + 4)) return;
    for (const [A, w] of [[P, 3], [T, 2], [K, 4], [N, 4]]) for (let i = 0; i < w; i++) A[(n + 3) * w + i] = A[(n + 5) * w + i]; this.n = n + 4; I[this.k - 3] = n; I[this.k - 2] = n + 2; I[this.k - 1] = n + 3;
  }
  tri(a, b, c, col) { super.tri(a, b, c, col); this.face(); }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); this.join(); }
  window(a, b, c, d, R = Math.random) { const col = new THREE.Color(R(), R(), R()); col.m = 20; for (const t of [[[a, 0, 0], [b, 1, 0], [c, 1, 1]], [[a, 0, 0], [c, 1, 1], [d, 0, 1]]]) { for (const [p, u, v] of t) this.v(p, col, u, v); this.face(); } this.join(); }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.n, F = (name, A, w, norm) => { const at = new THREE.BufferAttribute(A.slice(0, n * w), w, norm); at.onUpload(function () { this.array = null; }); g.setAttribute(name, at); }; // the graphics card's copy is enough
    F('position', this.P, 3); F('normal', this.N, 4, true); F('cm', this.K, 4, true); F('tuv', this.T, 2); g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.I.subarray(0, this.k)) : this.I.slice(0, this.k), 1)); g.computeBoundingSphere(); this.P = this.T = this.K = this.N = this.I = null; return g;
  }
}
// Which corners share a rounded surface. Kept with the geometry so dented panels can be re-lit cheaply.
export function weld(g, crease = 40) {
  const P = g.attributes.position.array, n = P.length / 9, N = new Float32Array(n * 3), by = new Map(), cos = Math.cos(crease * Math.PI / 180);
  for (let i = 0, o = 0; i < n; i++, o += 9) { const a = P[o + 3] - P[o], b = P[o + 4] - P[o + 1], c = P[o + 5] - P[o + 2], d = P[o + 6] - P[o], e = P[o + 7] - P[o + 1], f = P[o + 8] - P[o + 2], x = b * f - c * e, y = c * d - a * f, z = a * e - b * d, l = Math.hypot(x, y, z) || 1; N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l; }
  const at = [], list = [], sg = []; for (let v = 0; v < n * 3; v++) { const k = Math.round(P[v * 3] * 2e3) + '_' + Math.round(P[v * 3 + 1] * 2e3) + '_' + Math.round(P[v * 3 + 2] * 2e3); let l = by.get(k); if (!l) by.set(k, l = []); l.push(v / 3 | 0); at.push(l); }
  const start = new Uint32Array(n * 3 + 1); for (let v = 0; v < n * 3; v++) { const t = v / 3 | 0; for (const u of at[v]) { const d = N[t * 3] * N[u * 3] + N[t * 3 + 1] * N[u * 3 + 1] + N[t * 3 + 2] * N[u * 3 + 2]; if (Math.abs(d) >= cos) { list.push(u); sg.push(d < 0 ? -1 : 1); } } start[v + 1] = list.length; }
  return { start, list: new Uint32Array(list), sg: new Int8Array(sg) };
}
export function smooth(g, w = g.userData.weld) {
  const P = g.attributes.position.array, n = P.length / 9, A = new Float32Array(n * 3), out = g.attributes.normal?.array || new Float32Array(P.length);
  for (let i = 0, o = 0; i < n; i++, o += 9) { const a = P[o + 3] - P[o], b = P[o + 4] - P[o + 1], c = P[o + 5] - P[o + 2], d = P[o + 6] - P[o], e = P[o + 7] - P[o + 1], f = P[o + 8] - P[o + 2]; A[i * 3] = b * f - c * e; A[i * 3 + 1] = c * d - a * f; A[i * 3 + 2] = a * e - b * d; }
  for (let v = 0; v < n * 3; v++) { let x = 0, y = 0, z = 0; for (let k = w.start[v]; k < w.start[v + 1]; k++) { const u = w.list[k] * 3, s = w.sg[k]; x += A[u] * s; y += A[u + 1] * s; z += A[u + 2] * s; } const l = Math.hypot(x, y, z) || 1; out[v * 3] = x / l; out[v * 3 + 1] = y / l; out[v * 3 + 2] = z / l; }
  if (g.attributes.normal) g.attributes.normal.needsUpdate = true; else g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
}
const cache = new Map();
export function tint(c) { if (c.isColor) return c; let k = cache.get(c); if (!k) cache.set(c, k = new THREE.Color(c)); return k; }
