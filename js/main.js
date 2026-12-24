import * as THREE from 'three';
import { World } from './world.js';
import { Painter } from './post.js';
import { Sky } from './sky.js';
import { loadMaterials, patchLights, shared } from './mat.js';
import { Cars, TYPES } from './cars.js';
import { Traffic } from './traffic.js';
import { Player } from './player.js';
import { Plants } from './plants.js';
import { clamp, lerp, damp, wrap, lite } from './util.js';
import { pad, sticks, tap, hold, letGo, useTouch } from './touch.js';
const $ = id => document.getElementById(id), store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };

// dir: where the sun (or moon) is. fog: how thick the air is, and how fast it thins with height.
const TIMES = [
  { name: 'Golden hour', dir: [-.80, .25, -.55], sun: 7.6, tint: '#ffd3a0', haze: 2.3, sky: 1.25, skyAdd: '#07080a', disc: 1, cover: .47, night: 0, fog: .0011, fogH: 55, near: 14, fogTint: '#fff4e8', exp: .66, lamps: .22, glow: .55, shafts: .5, warm: '#fff3df', cool: '#dfeef6', sat: 1.16, env: 1.75 },
  { name: 'Night', dir: [.45, .62, -.42], sun: .62, tint: '#a9c4ff', haze: 1, sky: .014, skyAdd: '#1a2740', disc: .10, cover: .40, night: 1, fog: .0016, fogH: 40, near: 8, fogTint: '#d6e4ff', exp: 2.9, lamps: 1.5, glow: 1.0, shafts: 0, warm: '#fff1dc', cool: '#cfe2ff', sat: 1.12, env: 1.1 },
  { name: 'Morning fog', dir: [.80, .26, -.48], sun: 4.0, tint: '#ffe2bd', haze: 3.4, sky: 1.15, skyAdd: '#1c1e20', disc: .6, cover: .62, night: 0, fog: .0105, fogH: 30, near: 4, fogTint: '#fffaf2', exp: .92, lamps: .35, glow: .8, shafts: .8, warm: '#fff6e6', cool: '#e2eef2', sat: 1.04, env: 1.45 },
  { name: 'Afternoon', dir: [-.58, .74, -.34], sun: 9.5, tint: '#fff3e2', haze: 1.1, sky: 1.15, skyAdd: '#04070c', disc: 1, cover: .52, night: 0, fog: .00062, fogH: 70, near: 30, fogTint: '#ffffff', exp: .50, lamps: 0, glow: .35, shafts: .15, warm: '#fffaf0', cool: '#e6f1fa', sat: 1.16, env: 1.8 },
].map(t => { for (const k of ['tint', 'skyAdd', 'fogTint', 'warm', 'cool']) t[k] = new THREE.Color(t[k]); t.dir = new THREE.Vector3(...t.dir).normalize(); return t; });

const canvas = $('view'); let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' }); } catch (e) { $('load').textContent = 'This game needs WebGL, which this browser has turned off.'; throw e; }
canvas.addEventListener('webglcontextlost', () => { if (document.hidden) document.addEventListener('visibilitychange', () => location.reload(), { once: true }); else location.reload(); }); // phones may reclaim the graphics memory of a tab left in the background
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.info.autoReset = false; renderer.shadowMap.autoUpdate = false; renderer.toneMapping = THREE.NoToneMapping; patchLights();
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, 1, .15, 1500), painter = new Painter(renderer), sky = new Sky(renderer, scene);
// One sun, two shadow maps: a sharp one around the camera and a wide one for everything further off.
const NEAR = 46, FAR = 270, mkSun = (r, px, bias, nb) => { const l = new THREE.DirectionalLight(); l.castShadow = true; l.shadow.mapSize.set(px, px); Object.assign(l.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 620 }); l.shadow.bias = bias; l.shadow.normalBias = nb; scene.add(l, l.target); return l; };
const sun = mkSun(NEAR, lite ? 1536 : 2048, -.00012, lite ? .06 : .045), sunFar = mkSun(FAR, lite ? 1024 : 2048, -.0009, lite ? .6 : .32); sunFar.shadow.autoUpdate = false; let farAt = null;

const st = { mode: 'load', time: store.get('aa-time') ?? 0, yaw: 0, pitch: .16, dist: 4.6, idle: 9, map: true, keys: {}, camAt: new THREE.Vector3(), first: true }; if (!TIMES[st.time]) st.time = 0;
let world, cars, traffic, player, plants, mapImg;
const cur = {}; for (const k in TIMES[0]) cur[k] = TIMES[st.time][k]?.clone ? TIMES[st.time][k].clone() : TIMES[st.time][k];
cur.sunCol = new THREE.Color();
if (lite) useTouch(true);
function light(dt, now) {
  const t = TIMES[st.time], k = now ? 1 : 1 - Math.exp(-dt * 1.8); for (const n in t) { if (n === 'name') continue; if (n === 'dir') cur.dir.lerp(t.dir, k).normalize(); else if (t[n].isColor) cur[n].lerp(t[n], k); else cur[n] = lerp(cur[n], t[n], k); }
  const a = Sky.sun(cur.dir, cur.haze), m = Math.max(...a); cur.sunCol.setRGB(a[0] / m, a[1] / m, a[2] / m).multiply(cur.tint); sun.color.copy(cur.sunCol); sun.intensity = cur.sun; sunFar.color.copy(sun.color); sunFar.intensity = cur.sun; scene.environmentIntensity = cur.env; sky.update(cur, dt, now);
  shared.time.value += dt; shared.night.value = cur.night; shared.lamps.value = cur.lamps; shared.sunDir.value.copy(cur.dir); painter.sunDir.copy(cur.dir); painter.shafts = cur.shafts;
  const g = painter.grade.uniforms; g.atmo.value = sky.atmo.texture; g.sunc.value.copy(cur.sunCol).multiplyScalar(cur.sun); g.fog.value.set(cur.fog, cur.fogH, world.height(player.x, player.z), cur.near); g.fogTint.value.copy(cur.fogTint); g.exposure.value = cur.exp; g.glow.value = cur.glow * .35; g.warm.value.copy(cur.warm); g.cool.value.copy(cur.cool); g.sat.value = cur.sat;
  world.litMat.emissiveIntensity = .05 + cur.lamps * 1.6; cars.activeHead.color.set('#fff0c4').multiplyScalar(.9 + cur.lamps * 3); cars.night = cur.lamps; world.signMat.emissiveIntensity = .02 + cur.lamps * .9; cars.lamp.intensity = cars.active && !cars.active.blind ? cur.lamps * cur.lamps * 60 : 0;
}

// ---- input -------------------------------------------------------------
const k = st.keys, moveKeys = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; if (e.target.closest?.('#pad') && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Tab')) return; if (moveKeys.includes(e.code) && st.mode === 'play') e.preventDefault(); if (e.repeat) return; k[e.code] = true; if (st.mode !== 'play') return; if (/^(Key|Arrow)/.test(e.code)) { useTouch(false); menu(false); } press(e.code);
});
function press(code) {
  if (code === 'KeyE' || code === 'KeyF') useCar(); if (code === 'KeyT') { st.time = (st.time + 1) % TIMES.length; store.set('aa-time', st.time); toast(TIMES[st.time].name); } if (code === 'KeyM') { st.map = !st.map; $('map').hidden = !st.map; }
  if (code === 'KeyR') fix(); if (code === 'KeyH') { world.unsmash(); goHome(); } if (code === 'KeyP') { const u = painter.paint.uniforms.amt; u.value = u.value ? 0 : 1; toast(u.value ? 'Painted look' : 'Realistic look'); } if (code === 'KeyQ') { painter.q = painter.q === 1 ? .45 : 1; slow = -20; plants.thin(painter.q); size(); toast(painter.q === 1 ? 'High quality' : 'Faster, softer picture'); }
}
// Touch: two thumbsticks you can't see, and a few buttons for what they can't do.
sticks(canvas, () => menu(false)); tap($('act'), () => press('KeyE')); tap($('fix'), () => press('KeyR')); hold($('brake'), on => { k.Space = on; }); tap($('more'), () => menu($('menu').hidden));
for (const b of $('menu').querySelectorAll('button')) tap(b, () => { press(b.dataset.key); if (b.dataset.key === 'KeyH') menu(false); });
function menu(open) { $('menu').hidden = !open; $('more').setAttribute('aria-expanded', open); }
const show = (id, on, text) => { const b = $(id); if (b.hidden === on) b.hidden = !on; if (text && b.textContent !== text) b.textContent = text; };
addEventListener('keyup', e => k[e.code] = false); addEventListener('blur', () => { for (const c in k) k[c] = false; letGo(); });
let drag = false; canvas.addEventListener('mousedown', () => { drag = true; st.looked = true; if (st.mode === 'play') canvas.requestPointerLock?.()?.catch?.(() => { }); }); addEventListener('mouseup', () => drag = false);
addEventListener('mousemove', e => { if (document.pointerLockElement !== canvas && !drag) return; st.yaw -= e.movementX * .0026; st.pitch = clamp(st.pitch + e.movementY * .002, -.25, 1.1); st.idle = 0; });
canvas.addEventListener('wheel', e => { e.preventDefault(); st.dist = clamp(st.dist * (1 + e.deltaY * .001), 2, 9); }, { passive: false });
let toastT; function toast(s) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 2200); }

function useCar() {
  if (cars.active) { if (Math.abs(cars.active.v) > 4) return toast('Slow down first'); const [x, z] = cars.exitSpot(), c = cars.leave(); player.x = x; player.z = z; player.yaw = c.yaw; player.v = 0; player.g.visible = true; st.idle = 0; return; }
  const c = cars.nearest(player.x, player.z); if (c?.hurt >= 100) return toast('It won’t start'); if (c) { cars.enter(c); player.g.visible = false; st.idle = 9; toast(cars.name(c)); }
}
function fix() { const c = cars.active || cars.nearest(player.x, player.z, 3); if (!c?.hurt) return; cars.wreck.mend(c); toast('Good as new'); }
function goHome() { if (cars.active) cars.leave(); const h = world.home; player.x = h.x; player.z = h.z; player.yaw = h.yaw; player.v = 0; player.g.visible = true; st.yaw = h.yaw + 1.25; st.pitch = .16; st.first = true; }
// ---- simulation ---------------------------------------------------------
const want = new THREE.Vector3(), eye = new THREE.Vector3();
function step(dt) {
  st.idle += dt; const play = st.mode === 'play', m = pad.move, l = pad.look; let f = play ? (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) : 0, s = play ? (k.KeyA || k.ArrowLeft ? 1 : 0) - (k.KeyD || k.ArrowRight ? 1 : 0) : 0, push = 0, edge = false;
  if (play && !f && !s && (m.x || m.y)) { push = Math.hypot(m.x, m.y); if (cars.active) { f = -Math.sign(m.y) * clamp((Math.abs(m.y) - .2) / .55, 0, 1); s = -Math.sign(m.x) * clamp(Math.abs(m.x) * 1.15, 0, 1) ** 1.4; } else { f = -m.y; s = -m.x; } }
  if (play && (l.x || l.y)) { const g = Math.hypot(l.x, l.y) ** .7; st.yaw -= l.x * g * 2.7 * dt; st.pitch = clamp(st.pitch + l.y * g * 1.5 * dt, -.25, 1.1); st.idle = 0; }
  if (cars.active) { const c = cars.active, was = c.hurt || 0, bump = cars.drive(dt, f, s, k.Space); if (bump > 4) st.shake = Math.min(.55, Math.max(st.shake || 0, bump * .016)); if (c.hurt >= 100 && was < 100) toast('Wrecked!'); edge = cars.edge; player.x = c.x; player.z = c.z; if (st.idle > 1.6) { st.yaw += wrap(c.yaw + (c.v < -1.5 ? 0 : 0) - st.yaw) * (1 - Math.exp(-3.2 * dt)); st.pitch = damp(st.pitch, .2, 2, dt); } $('speed').textContent = Math.round(Math.abs(c.v) * 2.237); $('cond').style.width = Math.max(0, 100 - (c.hurt || 0)) + '%'; }
  else {
    const mv = Math.hypot(f, s); const sp = push ? (push < .75 ? Math.max(.9, push / .75 * 2.9) : lerp(2.9, 7, clamp((push - .75) / .2, 0, 1))) : mv ? (k.ShiftLeft || k.ShiftRight ? 7 : 2.9) : 0; player.v = damp(player.v, sp, 9, dt); if (player.v < .03) player.v = 0;
    if (mv) { const a = st.yaw + Math.atan2(s, f); player.yaw += wrap(a - player.yaw) * (1 - Math.exp(-11 * dt)); }
    const q = world.resolve(player.x + Math.sin(player.yaw) * player.v * dt, player.z + Math.cos(player.yaw) * player.v * dt, .34, cars.around(player.x, player.z)); player.x = q.x; player.z = q.z; edge = q.edge; player.pose(dt, world.floor(q.x, q.z));
  }
  if (play) { traffic.step(dt, player); cars.wreck.step(dt); }
  if (edge && !st.edge) toast('That’s the edge of Andorick Acres.'); st.edge = edge;
  const near = play && !cars.active && cars.nearest(player.x, player.z); const me = cars.active, ruin = (me || near)?.hurt >= 100; if (pad.on) { show('act', !!me || !!near && !ruin, me ? 'Get out' : 'Get in'); show('brake', !!me); show('fix', (me || near)?.hurt > 25); }
  $('hint').textContent = pad.on ? (m.used && l.used || !play ? '' : !m.used ? 'Left thumb moves' + (l.used ? '' : ' · Right thumb looks') : 'Right thumb looks') : ruin ? `R  Fix the ${cars.name(me || near)}` + (me ? ' · E  Get out' : '') : near ? `E  Drive the ${cars.name(near)}` : me && Math.abs(me.v) < 1 ? 'E  Get out' : !st.looked ? 'Click to look around' : ''; $('dash').hidden = !cars.active; camera(dt); light(dt);
  aim(sun, 30, NEAR * 2 / sun.shadow.mapSize.x); if (!farAt || farAt.distanceTo(cam.position) > 26 || farAt.dir.distanceTo(cur.dir) > .004) { farAt = cam.position.clone(); farAt.dir = cur.dir.clone(); aim(sunFar, 90, FAR * 2 / sunFar.shadow.mapSize.x); sunFar.shadow.needsUpdate = true; }
  plants.update(cam.position); cars.refresh(cam.position, 260);
}
// Centre a shadow map a little ahead of the camera, moving only in whole texels so that edges don't shimmer.
const fwd = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3();
function aim(l, ahead, texel) { cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); const p = l.target.position.copy(cam.position).addScaledVector(fwd, ahead); p.y = world.height(p.x, p.z); ax.set(0, 1, 0).cross(cur.dir).normalize(); ay.copy(cur.dir).cross(ax); const u = p.dot(ax), v = p.dot(ay); p.addScaledVector(ax, Math.round(u / texel) * texel - u).addScaledVector(ay, Math.round(v / texel) * texel - v); l.position.copy(p).addScaledVector(cur.dir, 300); }
function camera(dt) {
  const c = cars.active, y = world.height(player.x, player.z); let d, yaw = st.yaw, pitch = st.pitch;
  if (c) { const t = TYPES[c.type]; want.set(c.x, y + t.roof + .15, c.z); d = t.L * 1.05 + st.dist * .55 + Math.min(2.4, Math.abs(c.v) * .06); } else { want.set(player.x - Math.cos(yaw) * .38, player.y + 1.62, player.z + Math.sin(yaw) * .38); d = st.dist; }
  if (st.first) { st.camAt.copy(want); st.d = d; st.first = false; } st.camAt.x = c ? want.x : damp(st.camAt.x, want.x, 18, dt); st.camAt.z = c ? want.z : damp(st.camAt.z, want.z, 18, dt); st.camAt.y = damp(st.camAt.y, want.y, 10, dt);
  let free, dx, dy, dz; const reach = pitch => { const cp = Math.cos(pitch); dx = -Math.sin(yaw) * cp; dy = Math.sin(pitch); dz = -Math.cos(yaw) * cp; free = d; const obs = new Set([...world.nearby(st.camAt.x, st.camAt.z), ...world.nearby(st.camAt.x + dx * d, st.camAt.z + dz * d)]);
  for (let i = 1; i <= 16; i++) { const t = d * i / 16, x = st.camAt.x + dx * t, Y = st.camAt.y + dy * t, z = st.camAt.z + dz * t; let bad = false; for (const o of obs) if (o.h > Y && World.push(o, x, z, .3)) { bad = true; break; } if (bad) { free = Math.max(.5, d * (i - 1) / 16); break; } } return free > d * .8; };
  let lift = 0; if (!reach(pitch) && c) for (const p of [.45, .75, 1.05]) if (p > pitch && reach(p)) { lift = p - pitch; break; } // look over a house behind the car
  st.lift = damp(st.lift || 0, lift, 4, dt); reach(pitch + st.lift);
  st.d = free < st.d ? free : damp(st.d, free, 4, dt); cam.position.set(st.camAt.x + dx * st.d, st.camAt.y + dy * st.d, st.camAt.z + dz * st.d); cam.position.y = Math.max(cam.position.y, world.height(cam.position.x, cam.position.z) + .35); cam.lookAt(st.camAt); if (st.shake > .004) { const q = st.shake, w = performance.now() / 1000; cam.position.y += Math.sin(w * 71) * q * .5; cam.rotateZ(Math.sin(w * 53) * q * .09); cam.rotateX(Math.sin(w * 61) * q * .06); st.shake *= Math.exp(-6 * dt); } const fov = 50 + Math.max(0, 1 - cam.aspect) * 34 + (c ? clamp(Math.abs(c.v) * .36, 0, 19) : 0); if (Math.abs(cam.fov - fov) > .05) { cam.fov = damp(cam.fov, fov, 5, dt); cam.updateProjectionMatrix(); }
}
// ---- little map ----------------------------------------------------------
function drawMapImage(paving) { const s = 1.2, c = document.createElement('canvas'); c.width = (world.x1 - world.x0) * s; c.height = (world.z1 - world.z0) * s; const g = c.getContext('2d'), X = x => (x - world.x0) * s, Z = z => (z - world.z0) * s; g.fillStyle = '#c9bb94'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = 'rgba(76,96,66,.28)'; for (const [x, z, r] of world.d.trees) { g.beginPath(); g.arc(X(x), Z(z), r * s, 0, 7); g.fill(); } { const im = document.createElement('canvas'), w = im.width = c.width | 0, h = im.height = c.height | 0, q = im.getContext('2d'); q.drawImage(paving, 0, 0, w, h); const d = q.getImageData(0, 0, w, h), p = d.data; for (let i = 0; i < p.length; i += 4) { const r = p[i] > 120, k = p[i + 1] > 120 || p[i + 2] > 120; p[i + 3] = r ? 255 : k ? 150 : 0; p[i] = r ? 91 : 150; p[i + 1] = r ? 74 : 132; p[i + 2] = r ? 58 : 104; } q.putImageData(d, 0, 0); g.drawImage(im, 0, 0, c.width, c.height); } for (const b of world.d.buildings) { g.fillStyle = b.home ? '#b03a26' : '#8d7657'; for (const [x, z, w, d] of b.r) { g.save(); g.translate(X(x), Z(z)); g.rotate(b.t); g.fillRect(-w / 2 * s, -d / 2 * s, w * s, d * s); g.restore(); } } mapImg = c; }
function drawMap() { if (!st.map || st.mode !== 'play') return; const c = $('map'), g = c.getContext('2d'), R = c.width / 2, z = cars.active ? 1.1 : 1.7, s = 1.2; g.save(); g.clearRect(0, 0, 2 * R, 2 * R); g.beginPath(); g.arc(R, R, R - 3, 0, 7); g.clip(); g.fillStyle = '#c9bb94'; g.fillRect(0, 0, 2 * R, 2 * R); g.translate(R, R); g.rotate(st.yaw + Math.PI); g.scale(z, z); g.drawImage(mapImg, -(player.x - world.x0) * s, -(player.z - world.z0) * s); g.restore(); g.save(); g.translate(R, R); g.rotate(st.yaw - (cars.active || player).yaw); g.fillStyle = '#b03a26'; g.strokeStyle = '#f3ead0'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke(); g.restore(); }

function size() { painter.resize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); } addEventListener('resize', size);
let frame = 0, slow = 0; function render() { renderer.info.reset(); renderer.shadowMap.needsUpdate = frame++ % 2 === 0; painter.render(scene, cam); drawMap(); }
let last = 0, pace = .016, tried = 0; function loop(t) { requestAnimationFrame(loop); let dt = Math.min(.1, (t - last) / 1000 || 0); last = t; if (dt > .034) { const n = Math.ceil(dt / .025); for (let i = 0; i < n; i++) step(dt / n); } else step(dt); render(); pace += (dt - pace) * .04; slow = Math.min(5, slow + (dt > .024 ? dt : slow > 0 ? -dt * .5 : 0));
  if (slow > 2.5 && painter.q > .45 && document.hasFocus()) { const stuck = tried && pace > tried * .9; tried = pace; painter.q = stuck ? 1 : Math.max(.45, painter.q * .75); plants.thin(painter.q); slow = stuck ? -1e9 : 0; size(); } } // a browser that is capped at 30 frames gains nothing from a softer picture
try {
  const [, leaves, body, data, ground, paving, color] = await Promise.all([loadMaterials(renderer, lite), new THREE.TextureLoader().loadAsync('assets/tex/leaves.webp'), Player.load(), fetch('data/world.json').then(r => { if (!r.ok) throw Error('map ' + r.status); return r.json(); }), ...['ground.jpg', 'paving.png', 'paving-color.jpg'].map(f => new THREE.TextureLoader().loadAsync('assets/' + f))]);
  if (lite) { const c = document.createElement('canvas'); c.width = c.height = 1536; c.getContext('2d').drawImage(color.image, 0, 0, 1536, 1536); color.image = c; }
  ground.colorSpace = color.colorSpace = THREE.SRGBColorSpace; ground.anisotropy = 2; paving.anisotropy = 6; for (const t of [ground, color]) t.flipY = true; world = new World(data, { ground, paving, color }, scene); plants = new Plants(world, renderer, leaves); cars = new Cars(world, scene); traffic = new Traffic(world, cars); player = new Player(scene); player.dress(body); drawMapImage(paving.image); goHome(); size(); light(0, true); st.mode = 'play'; document.body.classList.replace('load', 'play'); toast('Andorick Acres'); requestAnimationFrame(loop); window.game = { st, world, cars, traffic, player, cam, step, render, renderer, useCar, goHome, painter, plants, sun, sunFar, pad, aimAll() { aim(sun, 30, NEAR * 2 / sun.shadow.mapSize.x); aim(sunFar, 90, FAR * 2 / sunFar.shadow.mapSize.x); sunFar.shadow.needsUpdate = true; } };
} catch (e) { console.error(e); $('load').textContent = 'The town failed to load. Refresh to try again.'; }
