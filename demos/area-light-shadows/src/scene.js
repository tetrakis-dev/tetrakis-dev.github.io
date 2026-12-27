// Scene description shared by the GPU passes and by the JS-side checks.
// Units: metres. y is up. All surfaces share one material.

export const SCENE = {
  albedo: 0.7,          // Lambert albedo, grey
  f0: 0.04,             // GGX specular reflectance at normal incidence (Schlick)
  wall: { z: -2.0, halfWidth: 3.0, height: 2.5 },   // plane z = wall.z, facing +z
  sphere: { c: [-0.95, 0.4, 0.1], r: 0.4 },
  box: { c: [0.85, 0.3, 0.35], h: [0.3, 0.3, 0.3] },
  column: { x: 0.05, z: -0.9, r: 0.035, h: 1.5 },   // thin vertical cylinder on the floor
};

export const CAMERA = {
  eye: [0.0, 1.9, 4.6],
  target: [0.0, 0.55, -0.4],
  fovY: 40,             // degrees
};

// Default light state. "distance" is the height of the light centre above the floor.
export const DEFAULT_LIGHT = {
  shape: 'rect',        // 'rect' | 'disk'
  size: 1.0,            // rect: width (depth is size/2); disk: diameter
  distance: 1.6,
  x: 0.15,
  z: 0.15,
  roughness: 0.5,
  power: 6.0,           // Le * area, kept constant when the size changes
};

// ---- small vector helpers (JS, double precision) ----
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.sqrt(dot(a, a));
export const norm = (a) => mul(a, 1 / len(a));

export function cameraBasis(aspect) {
  const fwd = norm(sub(CAMERA.target, CAMERA.eye));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  return { eye: CAMERA.eye, fwd, right, up, tanHalf: Math.tan((CAMERA.fovY * Math.PI) / 360), aspect };
}

export const LIGHT_LIMITS = { size: [0.02, 2.0], distance: [0.95, 2.4], roughness: [0.05, 1.0] };

// The light must not cut through any object: its horizontal bounding box may overlap an
// object's footprint only if the light is above the object's top (2 cm margin).
export function lightOverlap(L) {
  const F = lightFrame(L);
  const lx = [F.c[0] - F.hx, F.c[0] + F.hx], lz = [F.c[2] - F.hy, F.c[2] + F.hy];
  const s = SCENE.sphere, b = SCENE.box, col = SCENE.column;
  const objs = [
    { name: 'sphere', x: [s.c[0] - s.r, s.c[0] + s.r], z: [s.c[2] - s.r, s.c[2] + s.r], top: s.c[1] + s.r },
    { name: 'box', x: [b.c[0] - b.h[0], b.c[0] + b.h[0]], z: [b.c[2] - b.h[2], b.c[2] + b.h[2]], top: b.c[1] + b.h[1] },
    { name: 'column', x: [col.x - col.r, col.x + col.r], z: [col.z - col.r, col.z + col.r], top: col.h },
  ];
  for (const o of objs) {
    const overlapXZ = lx[0] < o.x[1] && lx[1] > o.x[0] && lz[0] < o.z[1] && lz[1] > o.z[0];
    if (overlapXZ && F.c[1] < o.top + 0.02) return o.name;
  }
  return null;
}

// Light frame: centre, emission normal, tangents, half extents, area, radiance.
export function lightFrame(L) {
  const c = [L.x, L.distance, L.z];
  const n = [0, -1, 0];            // emits downwards (one-sided)
  const t = [1, 0, 0];
  const b = [0, 0, 1];
  let hx, hy, area;
  if (L.shape === 'disk') {
    hx = hy = L.size / 2;
    area = Math.PI * hx * hx;
  } else {
    hx = L.size / 2;
    hy = L.size / 4;
    area = 4 * hx * hy;
  }
  return { c, n, t, b, hx, hy, area, Le: L.power / area, shape: L.shape };
}

// Vertices of the light, counter-clockwise seen from the emitting side.
export function lightPolygon(F, diskSegments = 1024) {
  const pts = [];
  if (F.shape === 'disk') {
    for (let i = 0; i < diskSegments; i++) {
      const a = (2 * Math.PI * i) / diskSegments;
      pts.push(add(F.c, add(mul(F.t, F.hx * Math.cos(a)), mul(F.b, F.hx * Math.sin(a)))));
    }
  } else {
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pts.push(add(F.c, add(mul(F.t, sx * F.hx), mul(F.b, sy * F.hy))));
    }
  }
  return pts;
}

// Exact irradiance at p (normal n) from a uniform one-sided Lambertian polygon of radiance Le,
// without occlusion (Lambert's contour formula). Requires the polygon to lie entirely above
// the receiver's tangent plane, which holds for every check point used in the tests.
export function irradiancePolygon(p, n, polyIn, Le, lightN, lightC) {
  if (dot(sub(p, lightC), lightN) <= 0) return 0;  // behind the emitting side
  // clip the polygon to the receiver's upper half-space (Sutherland-Hodgman)
  const poly = [];
  for (let i = 0; i < polyIn.length; i++) {
    const a = polyIn[i], b = polyIn[(i + 1) % polyIn.length];
    const da = dot(sub(a, p), n), db = dot(sub(b, p), n);
    if (da >= 0) poly.push(a);
    if ((da >= 0) !== (db >= 0)) poly.push(add(a, mul(sub(b, a), da / (da - db))));
  }
  if (poly.length < 3) return 0;
  let s = 0;
  const m = poly.length;
  for (let i = 0; i < m; i++) {
    const a = norm(sub(poly[i], p));
    const b = norm(sub(poly[(i + 1) % m], p));
    const c = cross(a, b);
    const lc = len(c);
    if (lc < 1e-15) continue;
    const theta = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
    s += theta * dot(n, mul(c, 1 / lc));
  }
  return 0.5 * Le * Math.abs(s);
}

// Lambert outgoing radiance from the contour formula.
export function diffuseRadianceExact(p, n, L, albedo = SCENE.albedo) {
  const F = lightFrame(L);
  const E = irradiancePolygon(p, n, lightPolygon(F), F.Le, F.n, F.c);
  return (albedo / Math.PI) * E;
}
