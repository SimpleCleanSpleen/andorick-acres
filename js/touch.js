// Two invisible thumbsticks for phones and tablets. Each one is centred wherever the thumb lands:
// the left half of the screen moves, the right half looks.
const REACH = 58, DEAD = 7, stick = () => ({ id: null, ox: 0, oy: 0, x: 0, y: 0, used: false });
export const pad = { on: false, move: stick(), look: stick() };
const drop = s => { s.id = null; s.x = s.y = 0; };
export const letGo = () => { drop(pad.move); drop(pad.look); };
export const useTouch = on => { if (pad.on === on) return; pad.on = on; document.body.classList.toggle('touch', on); if (!on) letGo(); };

export function sticks(el, began) {
  const find = e => [pad.move, pad.look].find(s => s.id === e.pointerId);
  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return; e.preventDefault(); useTouch(true); began();
    const s = e.clientX < innerWidth / 2 ? pad.move : pad.look; if (s.id !== null) return;
    s.id = e.pointerId; s.ox = e.clientX; s.oy = e.clientY; s.x = s.y = 0; try { el.setPointerCapture(e.pointerId); } catch { /* the finger has already gone */ }
  });
  el.addEventListener('pointermove', e => {
    const s = find(e); if (!s) return; let dx = e.clientX - s.ox, dy = e.clientY - s.oy; const d = Math.hypot(dx, dy); if (d < DEAD) { s.x = s.y = 0; return; }
    if (d > REACH) { s.ox += dx * (1 - REACH / d); s.oy += dy * (1 - REACH / d); } // the centre trails the thumb, so turning back is instant
    const m = Math.min(1, (d - DEAD) / (REACH - DEAD)); s.x = dx / d * m; s.y = dy / d * m; s.used = true;
  });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, e => { const s = find(e); if (s) drop(s); });
  for (const n of ['gesturestart', 'contextmenu']) document.addEventListener(n, e => { if (pad.on) e.preventDefault(); });
}
// Buttons answer as the finger lands. A plain click is not sent while another finger is down, so it only serves keyboards and screen readers.
export function tap(el, fn) { let at = -1e9; el.addEventListener('pointerdown', e => { e.preventDefault(); at = performance.now(); fn(); }); el.addEventListener('click', () => { if (performance.now() - at > 700) fn(); }); }
export function hold(el, fn) { el.addEventListener('pointerdown', e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* as above */ } fn(true); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, () => fn(false)); }
