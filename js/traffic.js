import { rng, clamp } from './util.js';
import { World } from './world.js';
import { TYPES } from './cars.js';

const NEAR = 165, FAR = 270, GONE = 310, SPEED = { r: 9.5, u: 9.5, t: 13, s: 15, p: 15 };

// A stretch of road to follow: points plus running distance.
function piece(p, more) { const d = [0]; for (let i = 1; i < p.length; i++) d.push(d[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return { p, d, len: d.at(-1), ...more }; }
function along(q, s) { let i = 1; while (i < q.d.length - 1 && q.d[i] < s) i++; const [a, b] = [q.p[i - 1], q.p[i]], t = (s - q.d[i - 1]) / (q.d[i] - q.d[i - 1] || 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
function cut(q, s0, s1) { const o = [along(q, s0)]; q.p.forEach((v, i) => { if (q.d[i] > s0 + .3 && q.d[i] < s1 - .3) o.push(v); }); o.push(along(q, s1)); return o; }

// Keeps a handful of cars driving the real streets around the player.
export class Traffic {
  constructor(world, cars) {
    this.w = world; this.cars = cars; this.R = rng(77); this.t = 0; this.first = true;
    const { nodes, lanes, signs } = world.d; this.nodes = nodes; this.from = nodes.map(() => []); this.lanes = [];
    for (const [a, b, k, one, w, flat] of lanes) {
      const c = []; for (let i = 0; i < flat.length; i += 2) c.push([flat[i], flat[i + 1]]);
      for (const back of one ? [0] : [0, 1]) {
        const p = back ? c.slice().reverse() : c, n0 = back ? b : a, n1 = back ? a : b, off = one ? 0 : Math.min(w * .5, 2.6); if (nodes[n1][2] === 3) continue; // no turning round at a street that just stops
        const side = piece(p.map((v, i) => { const u = p[Math.max(0, i - 1)], q = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(q[0] - u[0], q[1] - u[1]) || 1; return [v[0] - (q[1] - u[1]) / l * off, v[1] + (q[0] - u[0]) / l * off]; }));
        const trim = n => [9, 0, 9, 0][nodes[n][2]], m = side.len * .4, l = piece(cut(side, Math.min(trim(n0), m), side.len - Math.min(trim(n1), m)), { n0, n1, back, id: lanes.indexOf(lanes.find(q => q[5] === flat)), v: SPEED[k] || 9.5 });
        const [e0, e1] = [along(l, l.len - 2), l.p.at(-1)], h = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) || 1; l.end = [(e1[0] - e0[0]) / h, (e1[1] - e0[1]) / h]; const s0 = l.p[0], s1 = along(l, 2), g = Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) || 1; l.start = [(s1[0] - s0[0]) / g, (s1[1] - s0[1]) / g];
        l.stop = nodes[n1][2] === 0 && signs.some(([x, z, yaw, t]) => t === 'stop' && Math.hypot(x - e1[0], z - e1[1]) < 15 && -Math.sin(yaw) * l.end[0] - Math.cos(yaw) * l.end[1] > .6);
        this.lanes.push(l); this.from[n0].push(l);
      }
    }
    this.pool = cars.list.filter(c => c.pool);
  }
  // The curve through a junction, or round the end of a cul-de-sac.
  turn(a, b) {
    const p = a.p.at(-1), q = b.p[0], loop = a.id === b.id, d = Math.hypot(p[0] - q[0], p[1] - q[1]), dot = a.end[0] * b.start[0] + a.end[1] * b.start[1], k = loop ? 14 : d * .4, s = loop ? 6 : 0;
    const c1 = [p[0] + a.end[0] * k - a.end[1] * s, p[1] + a.end[1] * k + a.end[0] * s], c2 = [q[0] - b.start[0] * k - b.start[1] * s, q[1] - b.start[1] * k + b.start[0] * s], o = [];
    for (let i = 0; i <= 14; i++) { const t = i / 14, u = 1 - t, f = j => u * u * u * p[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t * t * t * q[j]; o.push([f(0), f(1)]); }
    return piece(o, { node: a.n1, v: loop ? 3.6 : dot > .85 ? Math.min(a.v, 10) : 4.8 });
  }
  next(l, me) {
    const o = this.from[l.n1].filter(q => q.id !== l.id), all = o.length ? o : this.nodes[l.n1][2] === 2 ? this.from[l.n1] : []; if (!all.length) return null;
    const n = this.nodes[l.n1], dx = me.x - n[0], dz = me.z - n[1], D = Math.hypot(dx, dz), wt = all.map(q => (this.nodes[q.n1][2] === 2 ? .3 : 1) * (D > 60 ? 1 + .75 * (dx * q.start[0] + dz * q.start[1]) / D : 1) * (.6 + .4 * Math.max(0, q.start[0] * l.end[0] + q.start[1] * l.end[1])));
    let r = this.R() * wt.reduce((a, b) => a + b, 0); for (let i = 0; i < all.length; i++) if ((r -= wt[i]) <= 0) return all[i]; return all.at(-1);
  }
  extend(a, me) { while (a.q.length < 4) { const l = a.q.at(-1), n = this.next(l, me); if (!n) break; a.q.push(this.turn(l, n), n); } }
  at(a, s) { let i = 0; while (i < a.q.length - 1 && s > a.q[i].len) s -= a.q[i++].len; return along(a.q[i], s); }
  // Position on the path, shifted sideways when passing something.
  spot(a, s) { const p = this.at(a, s); if (Math.abs(a.side) < .01) return p; const q = this.at(a, s + 1), r = this.at(a, Math.max(0, s - 1)), l = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1; return [p[0] - (q[1] - r[1]) / l * a.side, p[1] + (q[0] - r[0]) / l * a.side]; }
  spawn(c, me) {
    this.cars.wreck.mend(c);
    let best = null, score = -9; const lo = this.first ? 35 : NEAR, hi = this.first ? 230 : FAR;
    for (let i = 0; i < 40; i++) {
      const l = this.lanes[this.R() * this.lanes.length | 0]; if (l.len < 14) continue; const s = 4 + this.R() * (l.len - 10), p = along(l, s), dx = me.x - p[0], dz = me.z - p[1], D = Math.hypot(dx, dz); if (D < lo || D > hi) continue;
      if (this.cars.list.some(o => o !== c && Math.hypot(o.x - p[0], o.z - p[1]) < (o.ai ? 22 : 5))) continue;
      const q = along(l, s + 1), k = ((q[0] - p[0]) * dx + (q[1] - p[1]) * dz) / D + this.R() * .8; if (k > score) { score = k; best = [l, s]; }
    }
    if (!best) { c.ai = null; c.hidden = true; return false; }
    c.ai = { q: [best[0]], s: best[1], v: best[0].v * .8, side: 0, aim: 0, stuck: 0, wait: 0, ghost: 0, brake: false }; this.extend(c.ai, me); c.hidden = false; this.settle(c); return true;
  }
  settle(c) { const a = c.ai, h = TYPES[c.type].wb / 2, f = this.spot(a, a.s + h), r = a.s > h ? this.spot(a, a.s - h) : null, m = this.spot(a, a.s); c.x = m[0]; c.z = m[1]; const t = r || m; if (Math.hypot(f[0] - t[0], f[1] - t[1]) > .2) c.yaw = Math.atan2(f[0] - t[0], f[1] - t[1]); this.cars.move(c); }
  busy(node, me, stop) {
    const n = this.nodes[node]; for (const o of this.pool) { const a = o.ai; if (o === me || !a) continue; const l = a.q[0]; if (l.node === node) return true; if (stop && !l.stop && l.n1 === node && l.len - a.s < 7 + a.v * 3 && a.v > 1) return true; }
    const p = this.cars.active; return !!p && Math.abs(p.v) > 1 && Math.hypot(p.x - n[0], p.z - n[1]) < (stop ? 24 : 9);
  }
  // First thing in the way within `reach` metres, as [distance, thing].
  ahead(c, near, reach, a = c.ai) { const t = TYPES[c.type], r = t.W / 2 + .2; for (let d = t.L / 2; d < reach; d += 1.2) { const p = this.spot(a, a.s + d); for (const o of near) if (World.push(o.o, p[0], p[1], r)) return [d - t.L / 2, o]; } return null; }
  step(dt, player) {
    this.t += dt; const act = this.cars.active, me = { x: player.x, z: player.z };
    for (const c of this.pool) {
      if (c === act || this.cars.wreck.loose.has(c)) continue; const D = Math.hypot(c.x - me.x, c.z - me.z); if (c.hidden || D > GONE) { if (!this.spawn(c, me)) continue; } if (!c.ai) continue; // left parked by the player until out of sight
      const a = c.ai, l = a.q[0], T = TYPES[c.type]; let v = l.v, left = l.len - a.s; a.ghost -= dt;
      let run = left; for (const q of a.q.slice(1, 3)) { v = Math.min(v, Math.sqrt(q.v * q.v + 5 * Math.max(0, run))); run += q.len; }
      if (l.n1 !== undefined && this.nodes[l.n1][2] === 0 && a.q.length > 1 && !a.go) { // stop signs, and giving way at junctions
        const near = left < 26; if (l.stop) { v = Math.min(v, Math.sqrt(5 * Math.max(0, left - .6))); if (left < 1.6 && a.v < .6) { a.wait += dt; if (a.wait > 1.1 && !this.busy(l.n1, c, true) || a.wait > 9) { a.go = true; a.wait = 0; } } }
        else if (near && this.busy(l.n1, c, false) && a.wait < 7) { v = Math.min(v, Math.sqrt(5 * Math.max(0, left - .6))); if (a.v < .6) a.wait += dt; }
      }
      const near = []; for (const o of this.cars.list) if (o !== c && !(o.hidden && o !== act) && Math.abs(o.x - c.x) < 38 && Math.abs(o.z - c.z) < 38 && !(a.ghost > 0 && o.ai)) near.push({ o: this.cars.obstacle(o), c: o }); if (!act) near.push({ o: { x: me.x, z: me.z, r: .55 }, c: null });
      const reach = T.L / 2 + 5 + a.v * a.v / 6 + a.v * .5, hit = this.ahead(c, near, reach); if (hit) v = Math.min(v, Math.sqrt(7 * Math.max(0, hit[0] - 1.8)));
      if (hit && a.v < .4) { a.stuck += dt; if (hit[1].c?.ai) { if (a.stuck > 6) { a.ghost = 3; a.stuck = 0; } } else if (a.stuck > 3) { a.aim = a.aim ? 0 : -3.6; a.stuck = 0; } } else a.stuck = Math.max(0, a.stuck - dt);
      if (a.aim && !hit) { const mid = { ...a, side: 0, s: Math.max(0, a.s - 6) }; if (!this.ahead(c, near.filter(o => !o.c?.ai), 16, mid)) a.aim = 0; } // back into lane once past
      if (a.aim !== a.side) { v = Math.min(v, 4); if (a.v < 1 && a.stuck < .2) v = Math.max(v, 1.5); a.side += clamp(a.aim - a.side, -1.6 * dt, 1.6 * dt); }
      a.brake = v < a.v - .4 || a.v < .3; a.v = Math.max(0, a.v + clamp(v - a.v, -7 * dt, 2.6 * dt)); a.s += a.v * dt;
      while (a.s > a.q[0].len) { if (a.q.length < 2) { a.q = null; break; } a.s -= a.q.shift().len; a.go = false; a.wait = 0; }
      if (!a.q) { this.spawn(c, me); continue; } this.extend(a, me); this.settle(c);
    }
    this.first = false;
  }
}
