// Zone of the thin column's shadow, computed in JS from the world positions of the pixels.
// A pixel belongs to the zone when the column hides part of the light from it (any of an 8 x 8
// grid of points on the light) and no other object hides any of those points.
import { SCENE, lightFrame } from './scene.js';
import { ID } from './reference.js';

const GRID = 8;

function lightPoints(L) {
  const F = lightFrame(L);
  const pts = [];
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      let u = ((i + 0.5) / GRID) * 2 - 1, v = ((j + 0.5) / GRID) * 2 - 1;
      if (F.shape === 'disk') {
        // concentric map of the square onto the disk (Shirley and Chiu 1997)
        let r, a;
        if (Math.abs(u) > Math.abs(v)) { r = u; a = (Math.PI / 4) * (v / u); } else { r = v; a = Math.PI / 2 - (Math.PI / 4) * (u / v); }
        u = r * Math.cos(a); v = r * Math.sin(a);
      }
      pts.push([F.c[0] + u * F.hx, F.c[1], F.c[2] + v * F.hy]);
    }
  }
  return pts;
}

// segment p -> q (t in (eps, 1)) against the column, the sphere and the box
function hitsColumn(p, q) {
  const c = SCENE.column;
  const ox = p[0] - c.x, oz = p[2] - c.z, dx = q[0] - p[0], dz = q[2] - p[2];
  const a = dx * dx + dz * dz;
  if (a < 1e-12) return false;
  const b = ox * dx + oz * dz, cc = ox * ox + oz * oz - c.r * c.r;
  const disc = b * b - a * cc;
  if (disc < 0) return false;
  const s = Math.sqrt(disc);
  for (const t of [(-b - s) / a, (-b + s) / a]) {
    if (t > 1e-4 && t < 1) {
      const y = p[1] + t * (q[1] - p[1]);
      if (y > 0 && y < c.h) return true;
    }
  }
  return false;
}
function hitsSphere(p, q) {
  const s = SCENE.sphere;
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const o = [p[0] - s.c[0], p[1] - s.c[1], p[2] - s.c[2]];
  const a = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
  const cc = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - s.r * s.r;
  const disc = b * b - a * cc;
  if (disc < 0) return false;
  const t = (-b - Math.sqrt(disc)) / a;
  return t > 1e-4 && t < 1;
}
function hitsBox(p, q) {
  const B = SCENE.box;
  let t0 = 1e-4, t1 = 1;
  for (let k = 0; k < 3; k++) {
    const d = q[k] - p[k];
    const lo = B.c[k] - B.h[k], hi = B.c[k] + B.h[k];
    if (Math.abs(d) < 1e-12) { if (p[k] < lo || p[k] > hi) return false; continue; }
    let a = (lo - p[k]) / d, b = (hi - p[k]) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}

// pos: Float32Array RGBA (xyz world position, a surface id), as Reference.readPositions() returns.
// Returns { mask: Float32Array (1 in the zone, 0 elsewhere), frac (hidden share of the light), count }.
export function columnShadowZone(pos, light) {
  const n = pos.length / 4;
  const pts = lightPoints(light);
  const F = lightFrame(light);
  const col = SCENE.column;
  // quick reject: a segment from p to a point q of the light stays within t * |q - c| (xz) of the
  // segment from p to the light's centre c, so the column cannot be hit when that segment passes
  // farther than r + (light half-diagonal) from the column's axis
  const reach = col.r + Math.hypot(F.hx, F.hy) + 1e-3;
  const mask = new Float32Array(n);
  const frac = new Float32Array(n);      // share of the light grid hidden by the column
  let count = 0;
  for (let i = 0; i < n; i++) {
    const id = Math.round(pos[4 * i + 3]);
    if (id < ID.floor || id > ID.box) continue;          // surfaces other than the column itself
    const p = [pos[4 * i], pos[4 * i + 1], pos[4 * i + 2]];
    const dx = F.c[0] - p[0], dz = F.c[2] - p[2];
    const ox = col.x - p[0], oz = col.z - p[2];
    const t = Math.min(1, Math.max(0, (ox * dx + oz * dz) / Math.max(dx * dx + dz * dz, 1e-12)));
    if (Math.hypot(ox - t * dx, oz - t * dz) > reach) continue;
    let hidden = 0;
    for (const q of pts) if (hitsColumn(p, q)) hidden++;
    if (hidden === 0) continue;
    let other = false;
    for (const q of pts) if (hitsSphere(p, q) || hitsBox(p, q)) { other = true; break; }
    if (!other) { mask[i] = 1; frac[i] = hidden / pts.length; count++; }
  }
  return { mask, frac, count };
}
