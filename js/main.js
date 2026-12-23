import * as THREE from 'three';
import { World } from './world.js';
import { Painter } from './post.js';
import { Cars, TYPES } from './cars.js';
import { Player, LOOK, DEFAULT } from './player.js';
import { clamp, lerp, damp, wrap } from './util.js';
const $ = id => document.getElementById(id), store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };

const TIMES = [
  { name: 'Dusk', sun: '#ffae62', si: 3.1, dir: [-.75, .36, -.42], sky: '#7f9aa3', ground: '#5a4a3c', hi: 3.9, top: '#33545f', hor: '#dba673', fog: '#b89a7e', near: 35, far: 390, shadow: '#3f5a66', light: '#ffc58c', exp: 1.10, lamps: .5 },
  { name: 'Night', sun: '#7fa3c4', si: 1.0, dir: [.45, .7, -.35], sky: '#3b5a70', ground: '#182428', hi: 4.2, top: '#0b1a26', hor: '#23434f', fog: '#1b343f', near: 12, far: 230, shadow: '#2a5266', light: '#ffdca4', exp: 1.09, lamps: 1.3 },
  { name: 'Morning fog', sun: '#f2dcb4', si: 1.7, dir: [.8, .4, -.3], sky: '#a9bcb8', ground: '#5d6256', hi: 4.4, top: '#839c9d', hor: '#cfcbb4', fog: '#b7bdaf', near: 8, far: 190, shadow: '#4a6468', light: '#ffe8c0', exp: 1.05, lamps: .45 },
  { name: 'Afternoon', sun: '#ffe9bd', si: 3.1, dir: [.4, .85, -.45], sky: '#9fc0c6', ground: '#6b6449', hi: 4.2, top: '#4b8290', hor: '#c9d0b6', fog: '#aebfb3', near: 60, far: 480, shadow: '#48686c', light: '#fff0c8', exp: 1.00, lamps: .12 },
].map(t => { for (const k of ['sun', 'sky', 'ground', 'top', 'hor', 'fog', 'shadow', 'light']) t[k] = new THREE.Color(t[k]); t.dir = new THREE.Vector3(...t.dir).normalize(); return t; });

const canvas = $('view'); let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' }); } catch (e) { $('load').textContent = 'This game needs WebGL, which this browser has turned off.'; throw e; }
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.info.autoReset = false; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, .15, 900), painter = new Painter(renderer);
scene.fog = new THREE.Fog('#000', 10, 300);
const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 1, far: 320 }); sun.shadow.normalBias = .09; sun.shadow.bias = -.0006; scene.add(hemi, sun, sun.target);
const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, fogc: { value: new THREE.Color() }, sunc: { value: new THREE.Color() }, dir: { value: new THREE.Vector3() }, time: { value: 0 } },
  vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec3 d;uniform vec3 top,hor,fogc,sunc,dir;uniform float time;
  float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
  float fb(vec2 p){return n(p)*.5+n(p*2.1+3.)*.28+n(p*4.3+9.)*.15+n(p*9.)*.07;}
  void main(){vec3 v=normalize(d);float y=max(v.y,0.);vec3 c=mix(hor,top,pow(smoothstep(0.,.62,y),.7));vec2 p=v.xz/(y+.22);float k=fb(p*vec2(1.1,2.3)+time*.006);float s=max(dot(v,dir),0.);
  float cl=smoothstep(.42,.66,k);c=mix(c,mix(top*.75+hor*.25,hor*1.15+sunc*.18,smoothstep(.45,.8,k+s*.18)),cl*.75);c+=sunc*(pow(s,6.)*.2+pow(s,90.)*.6);c+=sunc*smoothstep(.9988,.9992,s)*1.5;
  gl_FragColor=vec4(mix(fogc,c,smoothstep(-.01,.16,v.y)),1.);}` })); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);

const st = { mode: 'load', time: store.get('aa-time') ?? 0, yaw: 0, pitch: .16, dist: 4.6, idle: 9, look: { ...DEFAULT, ...store.get('aa-look') }, map: true, keys: {}, camAt: new THREE.Vector3(), first: true }; if (!TIMES[st.time]) st.time = 0;
let world, cars, player, mapImg;
const cur = {}; for (const k in TIMES[0]) cur[k] = TIMES[st.time][k]?.clone ? TIMES[st.time][k].clone() : TIMES[st.time][k];
function light(dt) {
  const t = TIMES[st.time], k = 1 - Math.exp(-dt * 1.6); for (const n in t) { if (n === 'name') continue; if (n === 'dir') cur.dir.lerp(t.dir, k).normalize(); else if (t[n].isColor) cur[n].lerp(t[n], k); else cur[n] = lerp(cur[n], t[n], k); }
  hemi.color.copy(cur.sky); hemi.groundColor.copy(cur.ground); hemi.intensity = cur.hi; sun.color.copy(cur.sun); sun.intensity = cur.si; scene.fog.color.copy(cur.fog); scene.fog.near = cur.near; scene.fog.far = cur.far; cam.far = 900;
  const u = sky.material.uniforms; u.top.value.copy(cur.top); u.hor.value.copy(cur.hor); u.fogc.value.copy(cur.fog); u.sunc.value.copy(cur.sun); u.dir.value.copy(cur.dir); u.time.value += dt;
  const g = painter.grade.uniforms; g.shadow.value.copy(cur.shadow).convertLinearToSRGB(); g.light.value.copy(cur.light).convertLinearToSRGB().multiplyScalar(.68); g.exposure.value = cur.exp * (st.mode === 'create' ? 1.7 : 1);
  world.litMat.color.set('#ffb35c').multiplyScalar(.35 + cur.lamps * 1.15); cars.activeHead.color.set('#fff0c4').multiplyScalar(.7 + cur.lamps); cars.lamp.intensity = cars.active ? cur.lamps * cur.lamps * 170 : 0;
}

// ---- input -------------------------------------------------------------
const k = st.keys, moveKeys = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; if (moveKeys.includes(e.code) && st.mode === 'play') e.preventDefault(); if (e.repeat) return; k[e.code] = true; if (st.mode !== 'play') return;
  if (e.code === 'KeyE' || e.code === 'KeyF') useCar(); if (e.code === 'KeyT') { st.time = (st.time + 1) % TIMES.length; store.set('aa-time', st.time); toast(TIMES[st.time].name); } if (e.code === 'KeyM') { st.map = !st.map; $('map').hidden = !st.map; }
  if (e.code === 'KeyH') goHome(); if (e.code === 'KeyC') create(); if (e.code === 'KeyP') { const u = painter.paint.uniforms.amt; u.value = u.value ? 0 : 1; toast(u.value ? 'Brushwork on' : 'Brushwork off'); } if (e.code === 'KeyQ') { painter.q = painter.q === 1 ? .45 : 1; slow = -20; size(); toast(painter.q === 1 ? 'High quality' : 'Faster, softer picture'); }
});
addEventListener('keyup', e => k[e.code] = false); addEventListener('blur', () => { for (const c in k) k[c] = false; });
let drag = false; canvas.addEventListener('mousedown', () => { drag = true; if (st.mode === 'play') canvas.requestPointerLock?.()?.catch?.(() => { }); }); addEventListener('mouseup', () => drag = false);
addEventListener('mousemove', e => { if (document.pointerLockElement !== canvas && !drag) return; if (st.mode === 'create') { player.yaw += e.movementX * .01; return; } st.yaw -= e.movementX * .0026; st.pitch = clamp(st.pitch + e.movementY * .002, -.25, 1.1); st.idle = 0; });
canvas.addEventListener('wheel', e => { e.preventDefault(); st.dist = clamp(st.dist * (1 + e.deltaY * .001), 2, 9); }, { passive: false });
let toastT; function toast(s) { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 2200); }

function useCar() {
  if (cars.active) { if (Math.abs(cars.active.v) > 4) return toast('Slow down first'); const [x, z] = cars.exitSpot(), c = cars.leave(); player.x = x; player.z = z; player.yaw = c.yaw; player.v = 0; player.g.visible = true; st.idle = 0; return; }
  const c = cars.nearest(player.x, player.z); if (c) { cars.enter(c); player.g.visible = false; st.idle = 9; toast(cars.name(c)); }
}
function goHome() { if (cars.active) cars.leave(); const h = world.home; player.x = h.x; player.z = h.z; player.yaw = h.yaw; player.v = 0; player.g.visible = true; st.yaw = h.yaw + .35; st.pitch = .16; st.first = true; }
function create() {
  if (cars.active) return toast('Step out of the car first'); st.mode = 'create'; document.exitPointerLock?.(); document.body.className = 'create'; const box = $('rows'); box.replaceChildren(); st.yaw = player.yaw;
  for (const [key, def] of Object.entries(LOOK)) { const f = document.createElement('fieldset'), l = document.createElement('legend'); l.textContent = def.label; f.append(l); (def.colors || def.names).forEach((v, i) => { const b = document.createElement('button'); b.type = 'button'; if (def.colors) { b.className = 'sw'; b.style.background = v; b.setAttribute('aria-label', `${def.label} ${i + 1}`); } else b.textContent = v; b.setAttribute('aria-pressed', st.look[key] === i); b.onclick = () => { st.look[key] = i; for (const o of f.querySelectorAll('button')) o.setAttribute('aria-pressed', o === b); player.dress(st.look); store.set('aa-look', st.look); }; f.append(b); }); box.append(f); }
}
$('go').onclick = () => { store.set('aa-look', st.look); st.mode = 'play'; document.body.className = 'play'; $('go').blur(); st.first = true; player.yaw = st.yaw; canvas.requestPointerLock?.()?.catch?.(() => { }); toast('Andorick Acres'); };

// ---- simulation ---------------------------------------------------------
const want = new THREE.Vector3(), eye = new THREE.Vector3();
function step(dt) {
  st.idle += dt; const play = st.mode === 'play', f = play ? (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) : 0, s = play ? (k.KeyA || k.ArrowLeft ? 1 : 0) - (k.KeyD || k.ArrowRight ? 1 : 0) : 0; let edge = false;
  if (cars.active) { const c = cars.active; cars.drive(dt, f, s, k.Space); edge = cars.edge; player.x = c.x; player.z = c.z; if (st.idle > 1.6) { st.yaw += wrap(c.yaw + (c.v < -1.5 ? 0 : 0) - st.yaw) * (1 - Math.exp(-3.2 * dt)); st.pitch = damp(st.pitch, .2, 2, dt); } $('speed').textContent = Math.round(Math.abs(c.v) * 2.237); }
  else {
    const mv = Math.hypot(f, s); let sp = mv ? (k.ShiftLeft || k.ShiftRight ? 7 : 2.9) : 0; player.v = damp(player.v, sp, 9, dt); if (player.v < .03) player.v = 0;
    if (mv) { const a = st.yaw + Math.atan2(s, f); player.yaw += wrap(a - player.yaw) * (1 - Math.exp(-11 * dt)); }
    const q = world.resolve(player.x + Math.sin(player.yaw) * player.v * dt, player.z + Math.cos(player.yaw) * player.v * dt, .34, cars.around(player.x, player.z)); player.x = q.x; player.z = q.z; edge = q.edge; player.pose(dt, world.height(q.x, q.z) + (world.onRoad(q.x, q.z) ? .045 : 0));
  }
  if (edge && !st.edge) toast('The fog is too thick to go on.'); st.edge = edge;
  const near = play && !cars.active && cars.nearest(player.x, player.z); $('hint').textContent = near ? `E  Drive the ${cars.name(near)}` : cars.active && Math.abs(cars.active.v) < 1 ? 'E  Get out' : ''; $('dash').hidden = !cars.active; camera(dt); light(dt);
  const y = world.height(player.x, player.z); sun.target.position.set(Math.round(cam.position.x / 4) * 4, y, Math.round(cam.position.z / 4) * 4); sun.position.copy(sun.target.position).addScaledVector(cur.dir, 160); sky.position.copy(cam.position); world.cull(cam.position, cur.far); cars.refresh(cam.position, st.time === 1 ? 170 : 150);
}
function camera(dt) {
  const c = cars.active, y = world.height(player.x, player.z); let d, yaw = st.yaw, pitch = st.pitch;
  if (st.mode === 'create') { const a = st.yaw + .22, wide = innerWidth > 760, r = wide ? 2.7 : 4; eye.set(player.x + Math.sin(a) * r, y + 1.45, player.z + Math.cos(a) * r); cam.position.copy(eye); const o = wide ? .55 : 0; cam.lookAt(player.x - Math.cos(a) * -o, y + (wide ? 1.05 : .5), player.z - Math.sin(a) * o); return; }
  if (c) { const t = TYPES[c.type]; want.set(c.x, y + t.roof + .15, c.z); d = t.L * 1.05 + st.dist * .55 + Math.abs(c.v) * .06; } else { want.set(player.x - Math.cos(yaw) * .38, y + 1.62, player.z + Math.sin(yaw) * .38); d = st.dist; }
  if (st.first) { st.camAt.copy(want); st.d = d; st.first = false; } st.camAt.x = c ? want.x : damp(st.camAt.x, want.x, 18, dt); st.camAt.z = c ? want.z : damp(st.camAt.z, want.z, 18, dt); st.camAt.y = damp(st.camAt.y, want.y, 10, dt);
  let free, dx, dy, dz; const reach = pitch => { const cp = Math.cos(pitch); dx = -Math.sin(yaw) * cp; dy = Math.sin(pitch); dz = -Math.cos(yaw) * cp; free = d; const obs = new Set([...world.nearby(st.camAt.x, st.camAt.z), ...world.nearby(st.camAt.x + dx * d, st.camAt.z + dz * d)]);
  for (let i = 1; i <= 16; i++) { const t = d * i / 16, x = st.camAt.x + dx * t, Y = st.camAt.y + dy * t, z = st.camAt.z + dz * t; let bad = false; for (const o of obs) if (o.h > Y && World.push(o, x, z, .3)) { bad = true; break; } if (bad) { free = Math.max(.5, d * (i - 1) / 16); break; } } return free > d * .8; };
  let lift = 0; if (!reach(pitch) && c) for (const p of [.45, .75, 1.05]) if (p > pitch && reach(p)) { lift = p - pitch; break; } // look over a house behind the car
  st.lift = damp(st.lift || 0, lift, 4, dt); reach(pitch + st.lift);
  st.d = free < st.d ? free : damp(st.d, free, 4, dt); cam.position.set(st.camAt.x + dx * st.d, st.camAt.y + dy * st.d, st.camAt.z + dz * st.d); cam.position.y = Math.max(cam.position.y, world.height(cam.position.x, cam.position.z) + .35); cam.lookAt(st.camAt); const fov = 55 + (c ? clamp(Math.abs(c.v) * .4, 0, 13) : 0); if (Math.abs(cam.fov - fov) > .05) { cam.fov = damp(cam.fov, fov, 5, dt); cam.updateProjectionMatrix(); }
}
// ---- little map ----------------------------------------------------------
function drawMapImage() { const s = 1.2, c = document.createElement('canvas'); c.width = (world.x1 - world.x0) * s; c.height = (world.z1 - world.z0) * s; const g = c.getContext('2d'), X = x => (x - world.x0) * s, Z = z => (z - world.z0) * s; g.fillStyle = '#c9bb94'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = 'rgba(76,96,66,.28)'; for (const [x, z, r] of world.d.trees) { g.beginPath(); g.arc(X(x), Z(z), r * s, 0, 7); g.fill(); } g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#5b4a3a'; for (const r of world.d.roads) { g.lineWidth = r.w * s; g.beginPath(); r.p.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](X(x), Z(z))); g.stroke(); } for (const b of world.d.buildings) { g.fillStyle = b.home ? '#b03a26' : '#8d7657'; for (const [x, z, w, d] of b.r) { g.save(); g.translate(X(x), Z(z)); g.rotate(b.t); g.fillRect(-w / 2 * s, -d / 2 * s, w * s, d * s); g.restore(); } } mapImg = c; }
function drawMap() { if (!st.map || st.mode !== 'play') return; const c = $('map'), g = c.getContext('2d'), R = c.width / 2, z = cars.active ? 1.1 : 1.7, s = 1.2; g.save(); g.clearRect(0, 0, 2 * R, 2 * R); g.beginPath(); g.arc(R, R, R - 3, 0, 7); g.clip(); g.fillStyle = '#c9bb94'; g.fillRect(0, 0, 2 * R, 2 * R); g.translate(R, R); g.rotate(st.yaw + Math.PI); g.scale(z, z); g.drawImage(mapImg, -(player.x - world.x0) * s, -(player.z - world.z0) * s); g.restore(); g.save(); g.translate(R, R); g.rotate(st.yaw - (cars.active || player).yaw); g.fillStyle = '#b03a26'; g.strokeStyle = '#f3ead0'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke(); g.restore(); }

function size() { painter.resize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); } addEventListener('resize', size);
let frame = 0, slow = 0; function render() { renderer.info.reset(); renderer.shadowMap.needsUpdate = frame++ % 2 === 0; painter.render(scene, cam); drawMap(); }
let last = 0; function loop(t) { requestAnimationFrame(loop); let dt = Math.min(.1, (t - last) / 1000 || 0); last = t; if (dt > .034) { const n = Math.ceil(dt / .025); for (let i = 0; i < n; i++) step(dt / n); } else step(dt); render(); slow = Math.min(5, slow + (dt > .036 ? dt : slow > 0 ? -dt : 0)); if (slow > 4 && painter.q > .45 && document.hasFocus()) { painter.q = Math.max(.45, painter.q * .7); slow = 0; size(); } }
try {
  const [data, tex] = await Promise.all([fetch('data/world.json').then(r => { if (!r.ok) throw Error('map ' + r.status); return r.json(); }), new THREE.TextureLoader().loadAsync('assets/ground.jpg')]);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; world = new World(data, tex, scene); cars = new Cars(world, scene); player = new Player(scene); player.dress(st.look); drawMapImage(); goHome(); size(); create(); requestAnimationFrame(loop); window.game = { st, world, cars, player, cam, step, render, renderer, useCar, goHome, painter };
} catch (e) { console.error(e); $('load').textContent = 'The town failed to load. Refresh to try again.'; }
