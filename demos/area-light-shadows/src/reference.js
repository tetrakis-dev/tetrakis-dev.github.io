// Ground truth: direct lighting from one area light, Monte Carlo over the light's area,
// with a shadow ray per sample against the analytic primitives. Accumulated frame after
// frame in a float render target (sum of radiance in rgb, sample count in a).
import * as THREE from 'three';
import {
  Fn, If, Loop, uniform, float, int, uint, vec2, vec3, vec4, ivec2,
  screenCoordinate, textureLoad, hash, sqrt, max, abs, dot, normalize, fract, select,
  cos, sin, pow, PI,
} from 'three/tsl';
import { SCENE, cameraBasis, lightFrame, lightOverlap } from './scene.js';

export const EPS = 1e-4;
const R2 = [0.7548776662466927, 0.5698402909980532];   // R2 low-discrepancy sequence
export const ID = { none: 0, floor: 1, wall: 2, sphere: 3, box: 4, column: 5, light: 6 };

// ---------------------------------------------------------------- uniforms
export function makeUniforms() {
  const s = SCENE;
  return {
    camPos: uniform(new THREE.Vector3()), camFwd: uniform(new THREE.Vector3()),
    camRight: uniform(new THREE.Vector3()), camUp: uniform(new THREE.Vector3()),
    tanHalf: uniform(0.36), aspect: uniform(16 / 9),

    lightC: uniform(new THREE.Vector3()), lightN: uniform(new THREE.Vector3(0, -1, 0)),
    lightT: uniform(new THREE.Vector3(1, 0, 0)), lightB: uniform(new THREE.Vector3(0, 0, 1)),
    lightHx: uniform(0.5), lightHy: uniform(0.25), lightDisk: uniform(0), lightArea: uniform(0.5),
    Le: uniform(1),

    albedo: uniform(s.albedo), f0: uniform(s.f0), rough: uniform(0.5),
    diffW: uniform(1), specW: uniform(1),

    wallOn: uniform(1), sphereOn: uniform(1), boxOn: uniform(1), columnOn: uniform(1),
    wallZ: uniform(s.wall.z), wallHalfW: uniform(s.wall.halfWidth), wallH: uniform(s.wall.height),
    sphere: uniform(new THREE.Vector4(...s.sphere.c, s.sphere.r)),
    boxC: uniform(new THREE.Vector3(...s.box.c)), boxH: uniform(new THREE.Vector3(...s.box.h)),
    column: uniform(new THREE.Vector4(s.column.x, s.column.z, s.column.r, s.column.h)),

    seed: uniform(0, 'uint'),
    qmcBase: uniform(new THREE.Vector2()),
    spf: uniform(16, 'int'),
    keep: uniform(0),          // 0 on the first frame after a reset, 1 afterwards
    visMode: uniform(0, 'int'),  // 0 per-sample shadow ray, 1 visibility of the light centre, 2 none
    outMode: uniform(0, 'int'),  // 0 radiance, 1 world position + surface id
  };
}

// ---------------------------------------------------------------- intersection (inline TSL)
// rec = { t, n, id } TSL vars; updated with the closest hit in (EPS, rec.t).
export function hitScene(U, ro, rd, rec, withLight) {
  // floor y = 0 (stops at the wall when the wall is present)
  If(rd.y.lessThan(-1e-7), () => {
    const t = ro.y.negate().div(rd.y).toVar();
    const pz = ro.z.add(rd.z.mul(t));
    If(t.greaterThan(EPS).and(t.lessThan(rec.t)).and(pz.greaterThan(U.wallZ).or(U.wallOn.lessThan(0.5))), () => {
      rec.t.assign(t); rec.n.assign(vec3(0, 1, 0)); rec.id.assign(ID.floor);
    });
  });
  // wall z = wallZ, facing +z
  If(U.wallOn.greaterThan(0.5).and(rd.z.lessThan(-1e-7)).and(ro.z.greaterThan(U.wallZ)), () => {
    const t = U.wallZ.sub(ro.z).div(rd.z).toVar();
    const p = ro.add(rd.mul(t)).toVar();
    If(t.greaterThan(EPS).and(t.lessThan(rec.t)).and(abs(p.x).lessThan(U.wallHalfW))
      .and(p.y.greaterThan(0)).and(p.y.lessThan(U.wallH)), () => {
      rec.t.assign(t); rec.n.assign(vec3(0, 0, 1)); rec.id.assign(ID.wall);
    });
  });
  // sphere
  If(U.sphereOn.greaterThan(0.5), () => {
    const oc = ro.sub(U.sphere.xyz).toVar();
    const b = dot(oc, rd).toVar();
    const h = b.mul(b).sub(dot(oc, oc)).add(U.sphere.w.mul(U.sphere.w)).toVar();
    If(h.greaterThan(0), () => {
      const t = b.negate().sub(sqrt(h)).toVar();
      If(t.greaterThan(EPS).and(t.lessThan(rec.t)), () => {
        rec.t.assign(t);
        rec.n.assign(normalize(oc.add(rd.mul(t))));
        rec.id.assign(ID.sphere);
      });
    });
  });
  // axis-aligned box (slabs)
  If(U.boxOn.greaterThan(0.5), () => {
    const inv = vec3(1).div(rd).toVar();
    const t1 = U.boxC.sub(U.boxH).sub(ro).mul(inv).toVar();
    const t2 = U.boxC.add(U.boxH).sub(ro).mul(inv).toVar();
    const tn = t1.min(t2).toVar();
    const tf = t1.max(t2).toVar();
    const tNear = max(max(tn.x, tn.y), tn.z).toVar();
    const tFar = tf.x.min(tf.y).min(tf.z).toVar();
    If(tNear.lessThan(tFar).and(tNear.greaterThan(EPS)).and(tNear.lessThan(rec.t)), () => {
      const d = ro.add(rd.mul(tNear)).sub(U.boxC).div(U.boxH).toVar();
      const a = abs(d).toVar();
      const n = select(a.x.greaterThanEqual(a.y).and(a.x.greaterThanEqual(a.z)), vec3(d.x.sign(), 0, 0),
        select(a.y.greaterThanEqual(a.z), vec3(0, d.y.sign(), 0), vec3(0, 0, d.z.sign())));
      rec.t.assign(tNear); rec.n.assign(n); rec.id.assign(ID.box);
    });
  });
  // thin vertical cylinder with a top cap
  If(U.columnOn.greaterThan(0.5), () => {
    const o2 = ro.xz.sub(U.column.xy).toVar();
    const d2 = rd.xz;
    const a = dot(d2, d2).toVar();
    const b = dot(o2, d2).toVar();
    const c = dot(o2, o2).sub(U.column.z.mul(U.column.z));
    const h = b.mul(b).sub(a.mul(c)).toVar();
    If(a.greaterThan(1e-12).and(h.greaterThan(0)), () => {
      const t = b.negate().sub(sqrt(h)).div(a).toVar();
      const y = ro.y.add(rd.y.mul(t));
      If(t.greaterThan(EPS).and(t.lessThan(rec.t)).and(y.greaterThan(0)).and(y.lessThan(U.column.w)), () => {
        const q = o2.add(d2.mul(t));
        rec.t.assign(t); rec.n.assign(normalize(vec3(q.x, 0, q.y))); rec.id.assign(ID.column);
      });
    });
    If(rd.y.lessThan(-1e-7), () => {
      const t = U.column.w.sub(ro.y).div(rd.y).toVar();
      const q = o2.add(d2.mul(t));
      If(t.greaterThan(EPS).and(t.lessThan(rec.t)).and(dot(q, q).lessThan(U.column.z.mul(U.column.z))), () => {
        rec.t.assign(t); rec.n.assign(vec3(0, 1, 0)); rec.id.assign(ID.column);
      });
    });
  });
  if (withLight) {
    // emitting side of the light only
    const den = dot(rd, U.lightN).toVar();
    If(den.lessThan(-1e-7), () => {
      const t = dot(U.lightC.sub(ro), U.lightN).div(den).toVar();
      const l = ro.add(rd.mul(t)).sub(U.lightC).toVar();
      const u = dot(l, U.lightT).toVar();
      const v = dot(l, U.lightB).toVar();
      const inRect = abs(u).lessThan(U.lightHx).and(abs(v).lessThan(U.lightHy));
      const inDisk = u.mul(u).add(v.mul(v)).lessThan(U.lightHx.mul(U.lightHx));
      If(t.greaterThan(EPS).and(t.lessThan(rec.t)).and(select(U.lightDisk.greaterThan(0.5), inDisk, inRect)), () => {
        rec.t.assign(t); rec.n.assign(U.lightN); rec.id.assign(ID.light);
      });
    });
  }
}

export function occluded(U, ro, rd, dist) {
  const rec = { t: float(dist).toVar(), n: vec3(0).toVar(), id: int(0).toVar() };
  hitScene(U, ro, rd, rec, false);
  return rec.id.greaterThan(0);
}

// Camera ray through the centre of the current pixel; size = render target size (uniform vec2).
export function cameraRay(U, size) {
  const uv = screenCoordinate.add(0.5).div(size);
  const x = uv.x.mul(2).sub(1).mul(U.tanHalf).mul(U.aspect);
  const y = float(1).sub(uv.y.mul(2)).mul(U.tanHalf);
  return normalize(U.camFwd.add(U.camRight.mul(x)).add(U.camUp.mul(y)));
}

// GGX with height-correlated Smith visibility and Schlick Fresnel; alpha = roughness^2.
export function ggxSpec(U, N, V, L) {
  const H = normalize(V.add(L));
  const NdotL = max(dot(N, L), 1e-6);
  const NdotV = max(dot(N, V), 1e-6);
  const NdotH = dot(N, H).clamp(0, 1);
  const VdotH = dot(V, H).clamp(0, 1);
  const a = U.rough.mul(U.rough).max(1e-3);
  const a2 = a.mul(a);
  const dd = NdotH.mul(NdotH).mul(a2.sub(1)).add(1);
  const D = a2.div(PI.mul(dd).mul(dd));
  const gv = NdotL.mul(sqrt(NdotV.mul(NdotV).mul(float(1).sub(a2)).add(a2)));
  const gl = NdotV.mul(sqrt(NdotL.mul(NdotL).mul(float(1).sub(a2)).add(a2)));
  const Vis = float(0.5).div(gv.add(gl));
  const F = U.f0.add(float(1).sub(U.f0).mul(pow(max(float(1).sub(VdotH), 0), 5)));
  return D.mul(Vis).mul(F);
}

// Point on the light for a 2D sample u in [0,1)^2.
export function lightPoint(U, u) {
  const rect = vec2(u.x.mul(2).sub(1).mul(U.lightHx), u.y.mul(2).sub(1).mul(U.lightHy));
  const r = U.lightHx.mul(sqrt(u.x));
  const phi = u.y.mul(2 * Math.PI);
  const disk = vec2(r.mul(cos(phi)), r.mul(sin(phi)));
  const p = select(U.lightDisk.greaterThan(0.5), disk, rect);
  return U.lightC.add(U.lightT.mul(p.x)).add(U.lightB.mul(p.y));
}

// ---------------------------------------------------------------- the reference pass
export function referenceNode(U, prevTexNode, size) {
  return Fn(() => {
    const prev = select(U.keep.greaterThan(0.5), prevTexNode, vec4(0)).toVar();
    const out = vec4(0).toVar();
    const rd = cameraRay(U, size).toVar();
    const ro = U.camPos;
    const rec = { t: float(1e5).toVar(), n: vec3(0).toVar(), id: int(0).toVar() };
    hitScene(U, ro, rd, rec, true);
    const spf = float(U.spf);

    If(U.outMode.equal(1), () => {
      out.assign(vec4(ro.add(rd.mul(rec.t)), float(rec.id)));
    }).ElseIf(rec.id.equal(ID.light), () => {
      out.assign(prev.add(vec4(vec3(U.Le.mul(spf)), spf)));
    }).ElseIf(rec.id.equal(ID.none), () => {
      out.assign(prev.add(vec4(0, 0, 0, spf)));
    }).Else(() => {
      const P = ro.add(rd.mul(rec.t)).toVar();
      const N = rec.n.toVar();
      const V = rd.negate().toVar();
      const Po = P.add(N.mul(EPS * 10)).toVar();
      const pix = uint(screenCoordinate.x).add(uint(screenCoordinate.y).mul(uint(8192))).toVar();
      const sm = U.seed.mul(uint(747796405)).add(uint(1013904223)).toVar();
      const rot = vec2(hash(pix.mul(uint(2)).bitXor(sm)), hash(pix.mul(uint(2)).add(uint(1)).bitXor(sm))).toVar();

      // visibility of the light centre, used by visMode 1
      const visC = float(1).toVar();
      If(U.visMode.equal(1), () => {
        const dc = U.lightC.sub(Po).toVar();
        const lc = dc.length().toVar();
        If(occluded(U, Po, dc.div(lc), lc.sub(EPS)), () => { visC.assign(0); });
      });

      const sum = float(0).toVar();
      Loop({ start: int(0), end: U.spf, type: 'int', condition: '<' }, ({ i }) => {
        const u = fract(U.qmcBase.add(vec2(R2[0], R2[1]).mul(float(i))).add(rot)).toVar();
        const q = lightPoint(U, u).toVar();
        // the integrand is evaluated at P; only the shadow ray starts from the offset point Po
        const w = q.sub(P).toVar();
        const d2 = dot(w, w).toVar();
        const d = sqrt(d2).toVar();
        const L = w.div(d).toVar();
        const cosP = dot(N, L).toVar();
        const cosL = dot(U.lightN, L.negate()).toVar();
        If(cosP.greaterThan(0).and(cosL.greaterThan(0)), () => {
          const vis = float(1).toVar();
          If(U.visMode.equal(0), () => {
            const ws = q.sub(Po).toVar();
            const ds = ws.length().toVar();
            If(occluded(U, Po, ws.div(ds), ds.sub(EPS)), () => { vis.assign(0); });
          }).ElseIf(U.visMode.equal(1), () => { vis.assign(visC); });
          const brdf = U.albedo.div(PI).mul(U.diffW).add(ggxSpec(U, N, V, L).mul(U.specW));
          sum.addAssign(U.Le.mul(brdf).mul(cosP).mul(cosL).mul(U.lightArea).div(d2).mul(vis));
        });
      });
      out.assign(prev.add(vec4(vec3(sum), spf)));
    });
    return out;
  })();
}

// ---------------------------------------------------------------- driver
export class Reference {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.U = makeUniforms();
    this.size = uniform(new THREE.Vector2(width, height));
    this.samples = 0;
    this.seed = 0;
    this.rt = [0, 1].map(() => this.makeTarget(width, height));
    this.cur = 0;
    this.prevTexNode = textureLoad(this.rt[1].texture, ivec2(screenCoordinate));
    this.material = new THREE.NodeMaterial();
    this.material.fragmentNode = referenceNode(this.U, this.prevTexNode, this.size);
    this.quad = new THREE.QuadMesh(this.material);
    this.posRT = this.makeTarget(width, height);
  }

  makeTarget(w, h) {
    return new THREE.RenderTarget(w, h, {
      type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    });
  }

  setSize(w, h) {
    this.rt.forEach((r) => r.setSize(w, h));
    this.posRT.setSize(w, h);
    this.size.value.set(w, h);
    this.reset();
  }

  get width() { return this.size.value.x; }
  get height() { return this.size.value.y; }

  // light: see DEFAULT_LIGHT; opts: { obstacles, wall, diffW, specW, visMode, flipLightNormal }
  setState(light, opts = {}) {
    const U = this.U;
    const cam = cameraBasis(this.width / this.height);
    U.camPos.value.set(...cam.eye); U.camFwd.value.set(...cam.fwd);
    U.camRight.value.set(...cam.right); U.camUp.value.set(...cam.up);
    U.tanHalf.value = cam.tanHalf; U.aspect.value = cam.aspect;
    const F = lightFrame(light);
    U.lightC.value.set(...F.c);
    const s = opts.flipLightNormal ? -1 : 1;
    U.lightN.value.set(F.n[0] * s, F.n[1] * s, F.n[2] * s);
    U.lightT.value.set(...F.t); U.lightB.value.set(...F.b);
    U.lightHx.value = F.hx; U.lightHy.value = F.hy;
    U.lightDisk.value = F.shape === 'disk' ? 1 : 0;
    U.lightArea.value = F.area; U.Le.value = F.Le;
    U.rough.value = light.roughness;
    const obst = opts.obstacles ?? true;
    const hit = obst && lightOverlap(light);
    if (hit) throw new Error(`light cuts through the ${hit}`);
    U.sphereOn.value = U.boxOn.value = U.columnOn.value = obst ? 1 : 0;
    U.wallOn.value = (opts.wall ?? true) ? 1 : 0;
    U.diffW.value = opts.diffW ?? 1;
    U.specW.value = opts.specW ?? 1;
    U.visMode.value = opts.visMode ?? 0;
    this.reset();
  }

  setSeed(seed) { this.seed = seed >>> 0; this.reset(); }
  reset() { this.samples = 0; }

  // One accumulation frame of `spf` samples per pixel.
  step(spf = 16) {
    const U = this.U;
    U.outMode.value = 0;
    U.spf.value = spf;
    U.seed.value = this.seed;
    const n = this.samples;
    U.qmcBase.value.set((n * R2[0]) % 1, (n * R2[1]) % 1);
    U.keep.value = n === 0 ? 0 : 1;
    const src = this.rt[this.cur];
    const dst = this.rt[1 - this.cur];
    this.prevTexNode.value = src.texture;
    this.renderer.setRenderTarget(dst);
    this.quad.render(this.renderer);
    this.renderer.setRenderTarget(null);
    this.cur = 1 - this.cur;
    this.samples += spf;
  }

  get target() { return this.rt[this.cur]; }

  async readSum() {
    const { width: w, height: h } = this.target;
    return this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, w, h);
  }

  // Mean radiance per pixel (Float32Array, w*h) from the accumulated sums.
  // this.lastRead records the sample counts found in the target and non-finite pixels.
  async readMean() {
    const d = await this.readSum();
    const n = d.length / 4;
    const out = new Float32Array(n);
    const bad = [];
    let nonFinite = 0, minCount = Infinity, maxCount = 0;
    for (let i = 0; i < n; i++) {
      const c = d[4 * i + 3];
      minCount = Math.min(minCount, c); maxCount = Math.max(maxCount, c);
      out[i] = c > 0 ? d[4 * i] / c : 0;
      if (!Number.isFinite(out[i])) { nonFinite++; if (bad.length < 8) bad.push(i); }
    }
    this.lastRead = { bad, nonFinite, minCount, maxCount, expected: this.samples };
    return out;
  }

  // World positions and surface ids, same pixel layout as readMean().
  async readPositions() {
    const U = this.U;
    U.outMode.value = 1; U.keep.value = 0; U.spf.value = 1;
    this.prevTexNode.value = this.rt[this.cur].texture;
    this.renderer.setRenderTarget(this.posRT);
    this.quad.render(this.renderer);
    this.renderer.setRenderTarget(null);
    U.outMode.value = 0;
    const { width: w, height: h } = this.posRT;
    return this.renderer.readRenderTargetPixelsAsync(this.posRT, 0, 0, w, h);
  }
}

// Display pass: mean radiance * exposure to the canvas (linear in, renderer handles sRGB output).
export class Display {
  constructor() {
    this.tex = new THREE.Texture();
    this.exposure = uniform(2.0);
    this.material = new THREE.NodeMaterial();
    const node = textureLoad(new THREE.Texture(), ivec2(screenCoordinate));
    this.texNode = node;
    this.material.fragmentNode = Fn(() => {
      const s = node;
      const c = s.rgb.div(max(s.a, 1)).mul(this.exposure);
      return vec4(c, 1);
    })();
    this.quad = new THREE.QuadMesh(this.material);
  }
  render(renderer, rt) {
    this.texNode.value = rt.texture;
    renderer.setRenderTarget(null);
    this.quad.render(renderer);
  }
}
