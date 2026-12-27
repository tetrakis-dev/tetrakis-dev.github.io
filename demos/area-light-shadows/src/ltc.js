// Unshadowed area lighting with Linearly Transformed Cosines.
//  - LUTs: the fitted GGX tables shipped with three.js (from selfshadow/ltc_code, BSD licence).
//  - Rectangle: Heitz et al. 2016, with exact clipping of the transformed polygon to the horizon.
//  - Disk: Heitz & Hill 2017. The transformed disk is an ellipse; the form factor of its elliptic
//    cone is computed exactly; only when the ellipse crosses the horizon is it replaced by the
//    spherical cap with the same vector form factor (cap form factor from Snyder's formula).
// Written from the publications; see the sources (sources.html in the published page).
import { RectAreaLightTexturesLib } from 'three/addons/lights/RectAreaLightTexturesLib.js';
import {
  If, Loop, float, int, vec2, vec3, ivec2, mat3, textureLoad, dot, sin, cross, normalize, sqrt, max, abs, atan, acos, cos,
  select, mix, uniform, PI,
} from 'three/tsl';

RectAreaLightTexturesLib.init();
// 0: clipped disks as a clipped 64-gon (default); 1: Heitz & Hill's equivalent cap (for measurements)
export const U_DISK_MODE = uniform(0, 'int');
// Float32 tables, filtered by hand (4 texel loads): hardware filtering of float32 textures is an
// optional WebGPU feature, and the half-float tables were read wrongly in our tests on one GPU.
const LTC1 = textureLoad(RectAreaLightTexturesLib.LTC_FLOAT_1, ivec2(0, 0));
const LTC2 = textureLoad(RectAreaLightTexturesLib.LTC_FLOAT_2, ivec2(0, 0));
function lutBilinear(tex, uv) {
  const x = uv.x.mul(64).sub(0.5).clamp(0, 63), y = uv.y.mul(64).sub(0.5).clamp(0, 63);
  const x0 = x.floor().min(62), y0 = y.floor().min(62);
  const fx = x.sub(x0), fy = y.sub(y0);
  const i0 = ivec2(int(x0), int(y0));
  const a = tex.load(i0), b = tex.load(i0.add(ivec2(1, 0)));
  const c = tex.load(i0.add(ivec2(0, 1))), d = tex.load(i0.add(ivec2(1, 1)));
  return mix(mix(a, b, fx), mix(c, d, fx), fy);
}

const TWO_PI = 2 * Math.PI;


// z component of the vector form factor of the great-circle arc a -> b, times 2*pi.
function edgeZ(a, b) {
  const an = normalize(a);
  const bn = normalize(b);
  const c = cross(an, bn);
  const s = c.length();
  const theta = atan(s, dot(an, bn));             // atan2: accurate for small and large angles
  return select(s.greaterThan(1e-12), c.z.mul(theta).div(s), float(0));
}

// Form factor of a convex quad given in the cosine frame (z = normal), clipped to z >= 0.
function quadFormFactor(q) {
  const sum = float(0).toVar();
  const exitP = vec3(0).toVar();
  const entryP = vec3(0).toVar();
  const clipped = float(0).toVar();
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    If(a.z.greaterThanEqual(0).and(b.z.greaterThanEqual(0)), () => {
      sum.addAssign(edgeZ(a, b));
    }).ElseIf(a.z.greaterThanEqual(0), () => {
      const p = a.add(b.sub(a).mul(a.z.div(a.z.sub(b.z)))).toVar();
      sum.addAssign(edgeZ(a, p));
      exitP.assign(p); clipped.assign(1);
    }).ElseIf(b.z.greaterThanEqual(0), () => {
      const p = a.add(b.sub(a).mul(a.z.div(a.z.sub(b.z)))).toVar();
      sum.addAssign(edgeZ(p, b));
      entryP.assign(p);
    });
  }
  If(clipped.greaterThan(0.5), () => { sum.addAssign(edgeZ(exitP, entryP)); });
  return abs(sum).div(TWO_PI);
}

// Form factor of a spherical cap (sin^2 of half-angle = s2, axis cosine to the normal = cosT),
// clipped to the horizon. Snyder 1996; same form as in Lagarde & de Rousiers 2014.
function capFormFactor(s2, cosT) {
  const r = float(0).toVar();
  const c = cosT.clamp(-1, 1).toVar();
  If(c.mul(c).greaterThan(s2), () => {
    r.assign(s2.mul(max(c, 0)));                  // entirely above, or entirely below, the horizon
  }).Else(() => {
    const sinT = sqrt(max(float(1).sub(c.mul(c)), 1e-12)).toVar();
    const x = sqrt(max(float(1).div(s2).sub(1), 0)).toVar();
    const y = x.negate().mul(c).div(sinT).clamp(-1, 1).toVar();
    const sty = sinT.mul(sqrt(float(1).sub(y.mul(y)))).toVar();
    r.assign(c.mul(acos(y)).sub(x.mul(sty)).mul(s2).add(atan(sty, x)).div(Math.PI));
  });
  return r;
}

// Disk crossing the horizon: area-preserving 64-gon inscribed in the ellipse, clipped exactly.
const DISK_SEGMENTS = 64;
const DISK_SCALE = Math.sqrt((2 * Math.PI / DISK_SEGMENTS) / Math.sin(2 * Math.PI / DISK_SEGMENTS));
function clippedEllipseFormFactor(C, V1, V2) {
  const sum = float(0).toVar();
  const exitP = vec3(0).toVar(), entryP = vec3(0).toVar(), clipped = float(0).toVar();
  const step = 2 * Math.PI / DISK_SEGMENTS;
  const W1 = V1.mul(DISK_SCALE).toVar(), W2 = V2.mul(DISK_SCALE).toVar();
  Loop({ start: int(0), end: int(DISK_SEGMENTS), type: 'int', condition: '<', name: 'k' }, ({ k }) => {
    const t0 = float(k).mul(step), t1 = float(k).add(1).mul(step);
    const a = C.add(W1.mul(cos(t0))).add(W2.mul(sin(t0))).toVar();
    const b = C.add(W1.mul(cos(t1))).add(W2.mul(sin(t1))).toVar();
    If(a.z.greaterThanEqual(0).and(b.z.greaterThanEqual(0)), () => {
      sum.addAssign(edgeZ(a, b));
    }).ElseIf(a.z.greaterThanEqual(0), () => {
      const p = a.add(b.sub(a).mul(a.z.div(a.z.sub(b.z)))).toVar();
      sum.addAssign(edgeZ(a, p)); exitP.assign(p); clipped.assign(1);
    }).ElseIf(b.z.greaterThanEqual(0), () => {
      const p = a.add(b.sub(a).mul(a.z.div(a.z.sub(b.z)))).toVar();
      sum.addAssign(edgeZ(p, b)); entryP.assign(p);
    });
  });
  If(clipped.greaterThan(0.5), () => { sum.addAssign(edgeZ(exitP, entryP)); });
  return abs(sum).div(TWO_PI);
}

// Form factor of a disk (centre C, conjugate semi-diameters V1, V2) in the cosine frame.
// The ellipse is reduced to principal semi-axes, then to the plane at unit distance (centre
// (c1, c2), squared semi-axes alpha, beta). Its cone x^T Q x <= 0 has one negative eigenvalue
// lambda, the root in [-1, 0) of
//   g(l) = (1 - alpha l)(1 - beta l)(1 + l) + l [c1^2 (1 - beta l) + c2^2 (1 - alpha l)],
// found by bisection then Newton. With the trace and determinant of Q this gives, in closed form,
// the projected solid angle around the cone axis, FF = L1 L2 / sqrt((1 + L1^2)(1 + L2^2)), and
// the axis direction (c1 / (1 - alpha l), c2 / (1 - beta l), 1). (Derivation: see the sources.)
function diskFormFactor(C, V1, V2) {
  const res = float(0).toVar();
  const reach = sqrt(V1.z.mul(V1.z).add(V2.z.mul(V2.z))).toVar();
  If(C.z.add(reach).greaterThan(0), () => {
    // principal semi-axes of the ellipse (stable for near-circles)
    const d11 = dot(V1, V1), d22 = dot(V2, V2), d12 = dot(V1, V2);
    const th = atan(d12.mul(2), d11.sub(d22)).mul(0.5).toVar();
    const cs = cos(th), sn = sin(th);
    const A1 = V1.mul(cs).add(V2.mul(sn)).toVar();
    const A2 = V2.mul(cs).sub(V1.mul(sn)).toVar();
    const a = A1.length().max(1e-12).toVar(), b = A2.length().max(1e-12).toVar();
    const e1v = A1.div(a).toVar(), e2v = A2.div(b).toVar();
    const nRaw = cross(e1v, e2v).toVar();
    const hRaw = dot(C, nRaw).toVar();
    const n = select(hRaw.lessThan(0), nRaw.negate(), nRaw).toVar();
    const h = abs(hRaw).max(1e-9).toVar();
    const c1 = dot(C, e1v).div(h).toVar(), c2 = dot(C, e2v).div(h).toVar();
    const al = a.div(h).mul(a.div(h)).toVar(), be = b.div(h).mul(b.div(h)).toVar();
    const k1 = c1.mul(c1).toVar(), k2 = c2.mul(c2).toVar();
    const g = (l) => float(1).sub(al.mul(l)).mul(float(1).sub(be.mul(l))).mul(float(1).add(l))
      .add(l.mul(k1.mul(float(1).sub(be.mul(l))).add(k2.mul(float(1).sub(al.mul(l))))));
    const lo = float(-1).toVar(), hi = float(0).toVar();
    Loop({ start: int(0), end: int(26), type: 'int', condition: '<', name: 'it' }, () => {
      const mid = lo.add(hi).mul(0.5).toVar();
      If(g(mid).greaterThan(0), () => { hi.assign(mid); }).Else(() => { lo.assign(mid); });
    });
    const l = lo.add(hi).mul(0.5).toVar();
    Loop({ start: int(0), end: int(3), type: 'int', condition: '<', name: 'nt' }, () => {
      const dg = al.negate().mul(float(1).sub(be.mul(l))).mul(float(1).add(l))
        .sub(be.mul(float(1).sub(al.mul(l))).mul(float(1).add(l)))
        .add(float(1).sub(al.mul(l)).mul(float(1).sub(be.mul(l))))
        .add(k1.mul(float(1).sub(be.mul(l).mul(2)))).add(k2.mul(float(1).sub(al.mul(l).mul(2))));
      const step = g(l).div(select(abs(dg).greaterThan(1e-20), dg, float(1e-20)));
      l.assign(l.sub(step).clamp(lo, hi));
    });
    const ab = al.mul(be);
    const sab = be.mul(float(1).add(k1)).add(al.mul(float(1).add(k2))).sub(ab);
    const l2 = l.mul(l), l3 = l2.mul(l);
    const ff = sqrt(max(l3.negate().mul(ab).div(float(1).add(l2.mul(sab)).sub(l3.mul(ab).mul(2))), 0)).toVar();
    const axis = normalize(e1v.mul(c1.div(float(1).sub(al.mul(l))))
      .add(e2v.mul(c2.div(float(1).sub(be.mul(l))))).add(n)).toVar();
    If(C.z.sub(reach).greaterThanEqual(0), () => {
      res.assign(ff.mul(axis.z));                 // ellipse entirely above the horizon: exact
    }).ElseIf(U_DISK_MODE.equal(1), () => {
      res.assign(capFormFactor(ff, axis.z));      // Heitz & Hill: equivalent spherical cap
    }).Else(() => {
      res.assign(clippedEllipseFormFactor(C, V1, V2));   // default: exact clipping of a 64-gon
    });
  });
  return res;
}

// Unshadowed direct lighting at P (normal N, view V) from the light described by the uniforms U.
// Returns { diffuse, specular } radiances (already multiplied by Le, albedo, Fresnel).
export function ltcShade(U, P, N, V) {
  const diffuse = float(0).toVar();
  const specular = float(0).toVar();
  If(dot(P.sub(U.lightC), U.lightN).greaterThan(0), () => {
    const T1 = normalize(V.sub(N.mul(dot(V, N)))).toVar();
    const T2 = cross(N, T1).toVar();
    const toLocal = mat3(T1, T2, N).transpose().toVar();      // world -> (T1, T2, N)

    const dotNV = dot(N, V).clamp(0, 1);
    const uv = vec2(U.rough, sqrt(float(1).sub(dotNV))).mul(63 / 64).add(0.5 / 64).toVar();
    const t1 = lutBilinear(LTC1, uv).toVar();
    const t2 = lutBilinear(LTC2, uv).toVar();
    const mInv = mat3(vec3(t1.x, 0, t1.y), vec3(0, 1, 0), vec3(t1.z, 0, t1.w)).toVar();
    const fresnel = U.f0.mul(t2.x).add(float(1).sub(U.f0).mul(t2.y));

    const Cw = U.lightC.sub(P).toVar();
    const Tw = U.lightT.mul(U.lightHx).toVar();
    const Bw = U.lightB.mul(U.lightHy).toVar();

    const evalFF = (M) => {
      const out = float(0).toVar();
      const C = M.mul(Cw).toVar(), Tx = M.mul(Tw).toVar(), By = M.mul(Bw).toVar();
      If(U.lightDisk.greaterThan(0.5), () => {
        out.assign(diskFormFactor(C, Tx, By));
      }).Else(() => {
        const q = [C.sub(Tx).sub(By).toVar(), C.add(Tx).sub(By).toVar(), C.add(Tx).add(By).toVar(), C.sub(Tx).add(By).toVar()];
        out.assign(quadFormFactor(q));
      });
      return out;
    };
    diffuse.assign(U.Le.mul(U.albedo).mul(evalFF(toLocal)).mul(U.diffW));
    specular.assign(U.Le.mul(fresnel).mul(evalFF(mInv.mul(toLocal))).mul(U.specW));
  });
  return { diffuse, specular };
}

export { PI };
