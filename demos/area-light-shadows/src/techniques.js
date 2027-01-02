// Real-time techniques: LTC lighting (no shadow) multiplied by a shadow factor from a shadow map.
//  0 none   : no shadow
//  1 hard   : one shadow-map test towards the light centre (nearest texel)
//  2 pcf    : fixed-size filter (Reeves, Salesin & Cook 1987) over a fixed angle
//  3 pcss   : blocker search + penumbra estimate + filter of that size (Fernando 2005)
// All three compare taps with a receiver-plane depth (Isidoro 2006) plus a small relative bias.
// The shadow map stores, for each direction of the light's emitting hemisphere, the distance from
// the light centre to the first surface. It is rendered by casting rays against the same analytic
// primitives as the reference, so the geometry is identical; the directions are laid out with a
// hemi-octahedral mapping, which covers the whole hemisphere without a singular edge.
import * as THREE from 'three';
import {
  Fn, If, Loop, uniform, float, int, vec2, vec3, vec4, ivec2, screenCoordinate, textureLoad,
  dot, normalize, abs, max, min, cross, select, sign, fract, sqrt, cos, sin,
} from 'three/tsl';
import { hitScene, cameraRay, ID, EPS } from './reference.js';
import { ltcShade } from './ltc.js';

export const TECHNIQUES = ['none', 'hard', 'pcf', 'pcss'];
export const TECH_LABEL = { none: 'No shadow', hard: 'Hard shadow', pcf: 'Fixed blur (PCF)', pcss: 'Variable penumbra (PCSS)' };

// Fixed parameters, chosen once and documented in the page (not tuned per case).
export const SHADOW = {
  size: 2048,           // shadow-map resolution (texels per side)
  normalOffset: 2.0,    // receiver offset along its normal, in texel footprints
  depthBias: 0.003,     // relative distance bias
  pcfAngle: 0.05,       // PCF filter radius, radians (best mean of 0.02 / 0.05 / 0.1 over the 5 cases)
  pcssNear: 0.25,       // PCSS "near plane" distance used to size the blocker search, metres
  pcssMaxAngle: 0.35,   // PCSS cap on search and filter half-width, radians
  kernel: 'disk',       // 'square' grid or 'disk' (Vogel spiral); the disk widens the penumbra evenly
  rotate: true,         // per-pixel rotation of the disk kernel (removes banding)
  filterTaps: 32,       // PCF and PCSS filter taps
  searchTaps: 16,       // PCSS blocker-search taps
};

// light-local direction (x along T, y along B, z along the emission normal, z >= 0) -> [0,1]^2
function octEncode(d) {
  const p = d.xy.div(abs(d.x).add(abs(d.y)).add(d.z));
  return vec2(p.x.add(p.y), p.x.sub(p.y)).mul(0.5).add(0.5);
}
function octDecode(uv) {
  const f = uv.mul(2).sub(1);
  const p = vec2(f.x.add(f.y), f.x.sub(f.y)).mul(0.5);
  return normalize(vec3(p.x, p.y, float(1).sub(abs(p.x)).sub(abs(p.y))));
}

export class Techniques {
  // opts overrides SHADOW (kernel shape and tap counts are compiled into the shader)
  constructor(renderer, ref, opts = {}) {
    this.cfg = { ...SHADOW, ...opts };
    this.renderer = renderer;
    this.ref = ref;
    const U = ref.U;
    this.U = U;
    this.mode = uniform(3, 'int');
    this.smSize = uniform(SHADOW.size);
    this.normalOffset = uniform(this.cfg.normalOffset);
    this.depthBias = uniform(this.cfg.depthBias);
    this.pcfAngle = uniform(this.cfg.pcfAngle);
    this.pcssNear = uniform(this.cfg.pcssNear);
    this.pcssMax = uniform(this.cfg.pcssMaxAngle);

    // ---- shadow map pass
    this.smRT = new THREE.RenderTarget(SHADOW.size, SHADOW.size, {
      type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    });
    const smMat = new THREE.NodeMaterial();
    smMat.fragmentNode = Fn(() => {
      const uv = screenCoordinate.add(0.5).div(this.smSize);
      const d = octDecode(uv).toVar();
      const dir = U.lightT.mul(d.x).add(U.lightB.mul(d.y)).add(U.lightN.mul(d.z)).toVar();
      const rec = { t: float(1e5).toVar(), n: vec3(0).toVar(), id: int(0).toVar() };
      hitScene(U, U.lightC, dir, rec, false);
      return vec4(rec.t, 0, 0, 1);
    })();
    this.smQuad = new THREE.QuadMesh(smMat);

    // ---- technique pass (radiance in r, surface id in a)
    this.rt = ref.makeTarget(ref.width, ref.height);
    this.leftRT = ref.makeTarget(ref.width, ref.height);   // technique shown on the left, if any
    const mat = new THREE.NodeMaterial();
    mat.fragmentNode = this.#node();
    this.quad = new THREE.QuadMesh(mat);
  }

  #fetch(uv) {
    const c = ivec2(uv.mul(this.smSize).clamp(0, this.smSize.sub(1)));
    return textureLoad(this.smRT.texture, c).x;
  }

  // distance stored in the map along light-local direction d
  #depthAt(d) { return this.#fetch(octEncode(d)); }

  #node() {
    const U = this.U;
    return Fn(() => {
      const rd = cameraRay(U, this.ref.size).toVar();
      const ro = U.camPos;
      const rec = { t: float(1e5).toVar(), n: vec3(0).toVar(), id: int(0).toVar() };
      hitScene(U, ro, rd, rec, true);
      const out = vec4(0, 0, 0, float(rec.id)).toVar();
      If(rec.id.equal(ID.light), () => {
        out.assign(vec4(vec3(U.Le), float(rec.id)));
      }).ElseIf(rec.id.greaterThan(0), () => {
        const P = ro.add(rd.mul(rec.t)).toVar();
        const N = rec.n.toVar();
        const V = rd.negate().toVar();
        const L = ltcShade(U, P, N, V);
        const vis = float(1).toVar();
        If(this.mode.greaterThan(0), () => { vis.assign(this.#visibility(P, N)); });
        out.assign(vec4(vec3(L.diffuse.add(L.specular).mul(vis)), float(rec.id)));
      });
      return out;
    })();
  }

  #visibility(P, N) {
    const U = this.U;
    const vis = float(1).toVar();
    const texelAngle = float(2.2).div(this.smSize);                    // ~ angular size of a texel
    const w0 = P.sub(U.lightC).toVar();
    const dist0 = w0.length().toVar();
    const Po = P.add(N.mul(this.normalOffset.mul(texelAngle).mul(dist0))).toVar();
    const w = Po.sub(U.lightC).toVar();
    const dr = w.length().toVar();                                      // receiver distance
    const dl = vec3(dot(w, U.lightT), dot(w, U.lightB), dot(w, U.lightN)).div(dr).toVar();
    If(dl.z.greaterThan(1e-4), () => {
      // tangent frame around the receiver direction, for angular offsets
      const up = select(abs(dl.z).lessThan(0.9), vec3(0, 0, 1), vec3(1, 0, 0));
      const t1 = normalize(cross(up, dl)).toVar();
      const t2 = cross(dl, t1).toVar();
      const dirAt = (ox, oy) => {
        const d = normalize(dl.add(t1.mul(ox)).add(t2.mul(oy)));
        return vec3(d.x, d.y, max(d.z, 1e-5));
      };
      // Receiver-plane depth: distance from the light centre, along light-local direction d, to the
      // receiver's tangent plane (Isidoro 2006). Taps are compared to it instead of to dr, so a
      // tilted receiver does not shadow itself inside large kernels.
      const planeK = dot(Po.sub(U.lightC), N).toVar();          // < 0 when the light is in front
      const planeDepth = (d) => {
        const dw = U.lightT.mul(d.x).add(U.lightB.mul(d.y)).add(U.lightN.mul(d.z));
        const den = dot(dw, N);
        return select(den.lessThan(-1e-4), planeK.div(den), float(1e5));
      };
      const lit = (d) => select(this.#depthAt(d).greaterThanEqual(planeDepth(d).mul(float(1).sub(this.depthBias))), float(1), float(0));
      const cfg = this.cfg;
      // Kernel: 'square' = regular (2h+1)^2 grid; 'disk' = Vogel spiral of N taps (uniform over the
      // disk), optionally rotated per pixel with interleaved gradient noise (Jimenez 2014), which
      // trades the regular pattern of a sparse kernel for fine noise.
      const rot = cfg.rotate
        ? fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189)).mul(2 * Math.PI).toVar()
        : float(0);
      let loopId = 0;
      const forTaps = (taps, radius, body) => {
        const a = `ka${loopId}`, b = `kb${loopId}`; loopId++;
        if (cfg.kernel === 'square') {
          const h = Math.max(1, Math.round((Math.sqrt(taps) - 1) / 2));
          Loop({ start: int(-h), end: int(h + 1), type: 'int', condition: '<', name: a }, (v) => {
            Loop({ start: int(-h), end: int(h + 1), type: 'int', condition: '<', name: b }, (w) => {
              body(dirAt(float(v[a]).mul(radius).div(h), float(w[b]).mul(radius).div(h)));
            });
          });
          return (2 * h + 1) * (2 * h + 1);
        }
        Loop({ start: int(0), end: int(taps), type: 'int', condition: '<', name: a }, (v) => {
          const fk = float(v[a]);
          const rr = sqrt(fk.add(0.5).div(taps)).mul(radius);
          const th = fk.mul(2.399963229728653).add(rot);
          body(dirAt(rr.mul(cos(th)), rr.mul(sin(th))));
        });
        return taps;
      };
      const pcf = (radius) => {
        const s = float(0).toVar();
        const n = forTaps(cfg.filterTaps, radius, (d) => { s.addAssign(lit(d)); });
        return s.div(n);
      };
      If(this.mode.equal(1), () => {
        vis.assign(lit(dl));
      }).ElseIf(this.mode.equal(2), () => {
        vis.assign(pcf(this.pcfAngle));
      }).ElseIf(this.mode.equal(3), () => {
        // light size: radius of the disk with the same area (exact for the disk light)
        const wl = U.lightArea.div(Math.PI).sqrt();
        const search = min(wl.mul(max(dr.sub(this.pcssNear), 0)).div(dr.mul(this.pcssNear)), this.pcssMax).toVar();
        const sumB = float(0).toVar();
        const nB = float(0).toVar();
        forTaps(cfg.searchTaps, search, (dd0) => {
          const dd = dd0.toVar();
          const z = this.#depthAt(dd).toVar();
          If(z.lessThan(planeDepth(dd).mul(float(1).sub(this.depthBias))), () => { sumB.addAssign(z); nB.addAssign(1); });
        });
        If(nB.greaterThan(0), () => {
          const db = sumB.div(nB);
          const penumbra = wl.mul(dr.sub(db)).div(db);                // width on the receiver
          const radius = min(penumbra.div(dr), this.pcssMax).max(texelAngle);
          vis.assign(pcf(radius));
        });
      });
    });
    return vis;
  }

  renderShadowMap() {
    this.renderer.setRenderTarget(this.smRT);
    this.smQuad.render(this.renderer);
    this.renderer.setRenderTarget(null);
  }

  // mode: 'none' | 'hard' | 'pcf' | 'pcss'
  render(mode, target = this.rt) {
    this.mode.value = TECHNIQUES.indexOf(mode);
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
    this.renderer.setRenderTarget(null);
  }

  setSize(w, h) { this.rt.setSize(w, h); this.leftRT.setSize(w, h); }

  dispose() {
    this.smRT.dispose(); this.rt.dispose(); this.leftRT.dispose();
    this.smQuad.material.dispose(); this.quad.material.dispose();
  }

  async readRadiance() {
    const { width: w, height: h } = this.rt;
    const d = await this.renderer.readRenderTargetPixelsAsync(this.rt, 0, 0, w, h);
    const out = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) out[i] = d[4 * i];
    return out;
  }
}
