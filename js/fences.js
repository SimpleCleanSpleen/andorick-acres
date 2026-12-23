import { mt } from './mat.js';
import { rng } from './util.js';
// Every fence follows its surveyed line. Its kind and height come from how laser pulses passed through it and how it looks from the air:
// 0 board privacy, 1 white vinyl privacy, 2 wooden picket, 3 white picket, 4 split rail, 5 white rail, 6 chain link
const WOOD = ['#94806a', '#857565', '#8f8a80', '#a38a6a', '#7f7264', '#9b8f7c'];
export function fences(world, kit) {
  const R = rng(77), H = (x, z) => world.height(x, z), VIN = mt('gloss', '#e9e8e3'), ZINC = mt('metal', '#9aa0a2');
  world.d.fences.forEach((line, n) => {
    const [kind, h] = world.d.fk?.[n] || [4, 1.2], tone = WOOD[(R() * 6) | 0], wood = mt('boards', tone), post = mt('bark', '#6f6253'), step = kind === 6 ? 3 : kind === 4 ? 2.9 : 2.4, chip = kind === 1 || kind === 3 || kind === 5 ? '#e9e8e3' : kind === 6 ? '#9aa0a2' : tone, home = kind === 2 && Math.hypot(...line[0]) < 45;
    for (let i = 0; i < line.length - 1; i++) {
      const [a, b] = line[i], [c, d] = line[i + 1], L = Math.hypot(c - a, d - b); if (L < .3) continue; const N = Math.max(1, Math.round(L / step)), ux = (c - a) / L, uz = (d - b) / L, nx = -uz, nz = ux, yaw = Math.atan2(c - a, d - b);
      for (let k = 0; k < N; k++) {
        const s0 = L * k / N, s1 = L * (k + 1) / N, w = s1 - s0, mx = a + ux * (s0 + s1) / 2, mz = b + uz * (s0 + s1) / 2, { M, wire, from } = kit.begin(mx, mz); M.at(0, 0, 0, 0); wire.at(0, 0, 0, 0);
        const y0 = H(a + ux * s0, b + uz * s0), y1 = H(a + ux * s1, b + uz * s1), P = (s, v, o = 0) => [a + ux * (s0 + s) + nx * o, y0 + (y1 - y0) * s / w + v, b + uz * (s0 + s) + nz * o];
        // a plank running along the fence, and one standing up
        const along = (v0, v1, o, t, col, e = 0) => { const q = [P(-e, v0, o), P(w + e, v0, o), P(w + e, v1, o), P(-e, v1, o)], r = [P(-e, v0, o + t), P(w + e, v0, o + t), P(w + e, v1, o + t), P(-e, v1, o + t)]; M.quad(...q, col); M.quad(...r, col); M.quad(q[3], q[2], r[2], r[3], col); M.quad(q[0], q[1], r[1], r[0], col); };
        const slat = (s, sw, v0, v1, o, t, col, tip = 0) => { const q = [P(s, v0, o), P(s + sw, v0, o), P(s + sw, v1, o), P(s, v1, o)], r = [P(s, v0, o + t), P(s + sw, v0, o + t), P(s + sw, v1, o + t), P(s, v1, o + t)]; M.quad(...q, col); M.quad(...r, col); M.quad(q[0], q[3], r[3], r[0], col); M.quad(q[1], q[2], r[2], r[1], col); if (tip) { const p = P(s + sw / 2, v1 + tip, o), g = P(s + sw / 2, v1 + tip, o + t); M.tri(q[3], q[2], p, col); M.tri(r[3], r[2], g, col); M.quad(q[3], p, g, r[3], col); M.quad(q[2], p, g, r[2], col); } else M.quad(q[3], q[2], r[2], r[3], col); };
        const stake = (s, r, v, col, cap) => { const [x, y, z] = P(s, 0); M.at(x, y, z, yaw); M.box(0, -.25, 0, r * 2, v + .25, r * 2, col); if (cap) { M.box(0, v, 0, r * 2.5, .03, r * 2.5, col); for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const e = r * 1.2; M.tri(p ? [p * e, v + .03, -e] : [-e, v + .03, q * e], p ? [p * e, v + .03, e] : [e, v + .03, q * e], [0, v + .1, 0], col); } } M.at(0, 0, 0, 0); };
        const tube = (s, r, v, col) => { const [x, y, z] = P(s, 0); for (let q = 0; q < 6; q++) { const t = q / 6 * 6.283, u = (q + 1) / 6 * 6.283, e = (g, v) => [x + Math.cos(g) * r, y + v, z + Math.sin(g) * r]; M.quad(e(t, -.2), e(u, -.2), e(u, v), e(t, v), col); } M.box(x, y + v, z, r * 2.4, .035, r * 2.4, col); };
        const last = k === N - 1 && i === line.length - 2;
        if (kind === 0) { // stockade boards on posts and rails
          const t = h - .02 * ((n + k) % 3); along(.04, t, 0, .02, wood); stake(0, .05, h - .1, post); if (last) stake(w, .05, h - .1, post); for (const v of [.3, h * .55, h - .3]) along(v, v + .085, -.045, .04, post);
          for (let s = .07, e = .14; s < w; s += e) { const q = P(s - .045, t, 0), r = P(s + .045, t, 0), u = P(s + .025, t + .035, 0), g = P(s - .025, t + .035, 0), f = p => [p[0] + nx * .02, p[1], p[2] + nz * .02]; M.quad(q, r, u, g, wood); M.quad(f(q), f(r), f(u), f(g), wood); } // dog-eared tops
        } else if (kind === 1) { stake(0, .064, h + .06, VIN, true); if (last) stake(w, .064, h + .06, VIN, true); along(.1, h - .05, -.012, .024, mt('gloss', '#e2e1db')); along(.05, .2, -.025, .05, VIN); along(h - .14, h, -.025, .05, VIN); for (let s = .2; s < w - .05; s += .2) { M.quad(P(s, .2, .0125), P(s + .006, .2, .0125), P(s + .006, h - .14, .0125), P(s, h - .14, .0125), '#b9b8b2'); M.quad(P(s, .2, -.0125), P(s + .006, .2, -.0125), P(s + .006, h - .14, -.0125), P(s, h - .14, -.0125), '#b9b8b2'); } }
        else if (kind === 2 || kind === 3) { const col = kind === 3 ? mt('paint', '#e6e4dc') : wood, g = home ? .150 : .135, pw = home ? .088 : .085, m = Math.max(1, Math.round(w / g)); stake(0, .048, h + (kind === 3 ? .04 : 0), kind === 3 ? col : home ? wood : post, kind === 3); if (last) stake(w, .048, h, kind === 3 ? col : home ? wood : post, kind === 3); for (const v of [.22, h - .3]) along(v, v + .085, -.04, .035, col); for (let j = 0; j < m; j++) slat((j + .5) * w / m - pw / 2, pw, .06, h - (kind === 3 ? .07 : home ? .035 : 0) - (home ? 0 : R() * .012), 0, .018, col, kind === 3 ? .06 : home ? 0 : .03); if (home) along(h - .035, h, -.05, .085, wood, .02); }
        else if (kind === 4) { const col = mt('bark', ['#83735f', '#7a7064', '#8f7c62'][n % 3]); stake(0, .062, h, col); if (last) stake(w, .062, h, col); for (const f of [.27, .58, .9]) { const v = h * f + (R() - .5) * .05, j = (R() - .5) * .05, q = .052; const e = [[0, q], [q * .8, 0], [0, -q], [-q * .8, 0]]; for (let g = 0; g < 4; g++) { const [o1, v1] = e[g], [o2, v2] = e[(g + 1) % 4]; M.quad(P(-.05, v + v1 + j, o1), P(w + .05, v + v1 - j, o1), P(w + .05, v + v2 - j, o2), P(-.05, v + v2 + j, o2), col); } } }
        else if (kind === 5) { stake(0, .064, h, VIN, true); if (last) stake(w, .064, h, VIN, true); for (const f of [.22, .55, .88]) along(h * f - .07, h * f + .07, -.02, .04, VIN); }
        else { tube(0, k && k < N ? .024 : .034, h + .02, ZINC); if (last) tube(w, .034, h + .02, ZINC); for (let g = 0; g < 4; g++) { const r = .021, e = [[r, 0], [0, r], [-r, 0], [0, -r]], [o1, v1] = e[g], [o2, v2] = e[(g + 1) % 4]; M.quad(P(0, h - .01 + v1, o1), P(w, h - .01 + v1, o1), P(w, h - .01 + v2, o2), P(0, h - .01 + v2, o2), ZINC); } wire.quad(P(0, .02), P(w, .02), P(w, h - .02), P(0, h - .02), '#a7adb0'); }
        kit.end({ x: mx, z: mz, yaw, hx: .06, hz: w / 2, h: -1e9, fence: true }, from, 5, chip);
      }
    }
  });
}
