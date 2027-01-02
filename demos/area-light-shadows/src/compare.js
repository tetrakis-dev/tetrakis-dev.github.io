// Comparison: display of the reference, or of a second technique, on the left and of the technique
// on the right, with a curtain or side by side, and live error measurement. The error map and the
// measurements are always against the reference, whatever the left side shows.
// Errors are measured on surface pixels only (light and background excluded), in linear radiance:
//   mean error  = sum |T - R| / sum R          (share of the mean brightness)
//   worst error = max |T - R| / max R          (largest pixel difference, share of the brightest pixel)
import * as THREE from 'three';
import {
  Fn, If, Loop, uniform, float, int, vec3, vec4, ivec2, screenCoordinate, textureLoad, abs, max,
  select, mix,
} from 'three/tsl';
import { ID } from './reference.js';

const RED_SIZE = 64;   // reduction target is 64 x 64 texels (row = 1024 bytes, readable as is)

export class Compare {
  constructor(renderer) {
    this.renderer = renderer;
    this.exposure = uniform(2.0);
    this.split = uniform(0.5);          // curtain position, 0..1 of the width
    this.view = uniform(0, 'int');      // 0 images, 1 error map on every technique side
    this.errGain = uniform(8.0);        // error map: |T-R| * exposure * gain
    this.width = uniform(960);
    this.height = uniform(540);
    // 0 curtain; 1 side by side (canvas twice as wide); 2 stacked (canvas twice as tall)
    this.layout = uniform(0, 'int');
    this.block = uniform(15, 'int');

    // pixel of the source images: the same pixel in curtain mode; in the two other layouts each
    // half of the canvas shows a whole image at its own resolution
    const sc = ivec2(screenCoordinate);
    const w = int(this.width), h = int(this.height);
    const src = select(this.layout.equal(1), ivec2(sc.x.sub(select(sc.x.greaterThanEqual(w), w, int(0))), sc.y),
      select(this.layout.equal(2), ivec2(sc.x, sc.y.sub(select(sc.y.greaterThanEqual(h), h, int(0)))), sc));
    const second = select(this.layout.equal(1), sc.x.greaterThanEqual(w), sc.y.greaterThanEqual(h));
    const refNode = textureLoad(new THREE.Texture(), src);
    const techNode = textureLoad(new THREE.Texture(), src);
    const leftNode = textureLoad(new THREE.Texture(), src);
    this.refNode = refNode; this.techNode = techNode; this.leftNode = leftNode;
    this.leftTech = uniform(0, 'int');  // 1: leftNode holds a technique; 0: the left is the reference
    const mat = new THREE.NodeMaterial();
    mat.fragmentNode = Fn(() => {
      const ref = refNode.toVar();
      const r = ref.r.div(max(ref.a, 1)).toVar();
      const t = techNode.r.toVar();
      const l = leftNode.r.toVar();
      const x = screenCoordinate.x.div(this.width).toVar();
      // what this pixel shows: the right technique, the left one, or the reference
      const onRight = select(this.layout.equal(0), x.greaterThanEqual(this.split), second).toVar();
      const isTech = onRight.or(this.leftTech.equal(1)).toVar();
      const v = select(onRight, t, select(isTech, l, r)).toVar();
      // error map: red = technique too bright, blue = too dark
      const d = v.sub(r).mul(this.exposure).mul(this.errGain).toVar();
      const err = vec3(1, 0.25, 0.15).mul(max(d, 0)).add(vec3(0.2, 0.45, 1).mul(max(d.negate(), 0))).toVar();
      const c = select(isTech.and(this.view.equal(1)), err, vec3(v).mul(this.exposure)).toVar();
      If(this.layout.equal(0), () => {
        // curtain line
        If(abs(screenCoordinate.x.sub(this.split.mul(this.width))).lessThan(1.0), () => { c.assign(vec3(1, 0.85, 0.2)); });
      }).Else(() => {
        // a dark gap between the two images
        const edge = select(this.layout.equal(1), screenCoordinate.x.sub(this.width), screenCoordinate.y.sub(this.height));
        If(abs(edge).lessThan(2.0), () => { c.assign(vec3(0.07, 0.08, 0.09)); });
      });
      return vec4(c, 1);
    })();
    this.quad = new THREE.QuadMesh(mat);

    // reduction: each texel sums a block x block region
    this.redRT = new THREE.RenderTarget(RED_SIZE, RED_SIZE, {
      type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    });
    this.redRef = textureLoad(new THREE.Texture(), ivec2(0, 0));
    this.redTech = textureLoad(new THREE.Texture(), ivec2(0, 0));
    // optional zone mask (1 inside, 0 outside), same pixel layout as the render targets
    this.redMask = textureLoad(new THREE.DataTexture(new Float32Array(1), 1, 1, THREE.RedFormat, THREE.FloatType), ivec2(0, 0));
    this.useMask = uniform(0, 'int');
    this.srcSize = uniform(new THREE.Vector2(960, 540));
    const redMat = new THREE.NodeMaterial();
    redMat.fragmentNode = Fn(() => {
      const base = ivec2(screenCoordinate).mul(this.block);
      const sAbs = float(0).toVar(), sRef = float(0).toVar(), mAbs = float(0).toVar(), mRef = float(0).toVar();
      const sTech = float(0).toVar();
      Loop({ start: int(0), end: this.block, type: 'int', condition: '<', name: 'by' }, ({ by }) => {
        Loop({ start: int(0), end: this.block, type: 'int', condition: '<', name: 'bx' }, ({ bx }) => {
          const p = base.add(ivec2(bx, by)).toVar();
          If(p.x.lessThan(int(this.srcSize.x)).and(p.y.lessThan(int(this.srcSize.y))), () => {
            const rr = this.redRef.load(p);
            const tt = this.redTech.load(p);
            const id = tt.a;
            const inZone = this.useMask.equal(0).or(this.redMask.load(p).r.greaterThan(0.5));
            If(id.greaterThan(ID.none + 0.5).and(id.lessThan(ID.light - 0.5)).and(inZone), () => {
              const r = rr.r.div(max(rr.a, 1));
              const e = abs(tt.r.sub(r));
              sAbs.addAssign(e); sRef.addAssign(r); mAbs.assign(max(mAbs, e)); mRef.assign(max(mRef, r));
              sTech.addAssign(tt.r);
            });
          });
        });
      });
      // with a mask, the 4th channel carries the sum of the technique instead of the brightest pixel
      return vec4(sAbs, sRef, mAbs, select(this.useMask.equal(1), sTech, mRef));
    })();
    this.redQuad = new THREE.QuadMesh(redMat);
  }

  // leftRT: target for the left technique; leftTech: show it, else the reference is on the left.
  // The three targets must always be different: three.js merges for good two texture nodes that
  // hold the same texture when the shader is compiled.
  render(refRT, techRT, leftRT, leftTech = false) {
    this.leftTech.value = leftTech ? 1 : 0;
    this.leftNode.value = leftRT.texture;
    this.refNode.value = refRT.texture;
    this.techNode.value = techRT.texture;
    this.width.value = refRT.width;
    this.height.value = refRT.height;
    this.renderer.setRenderTarget(null);
    this.quad.render(this.renderer);
  }

  // Zone mask: Float32Array of width*height (1 inside), or null to measure the whole image.
  // Under WebGL 2 the rows of a read-back target and of an uploaded texture run in opposite
  // directions, so the mask is flipped there (checked against JS sums in the tour suite).
  setMask(mask, w, h) {
    if (!mask) { this.useMask.value = 0; return; }
    if (this.maskTex) this.maskTex.dispose();
    let data = mask;
    if (!this.renderer.backend.isWebGPUBackend) {
      data = new Float32Array(mask.length);
      for (let y = 0; y < h; y++) data.set(mask.subarray(y * w, (y + 1) * w), (h - 1 - y) * w);
    }
    this.maskTex = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.FloatType);
    this.maskTex.needsUpdate = true;
    this.redMask.value = this.maskTex;
  }

  // Mean error inside the zone set by setMask: { mean, signed, sRef, sTech }.
  async measureZone(refRT, techRT) {
    this.useMask.value = 1;
    const d = await this.#reduce(refRT, techRT);
    this.useMask.value = 0;
    let sAbs = 0, sRef = 0, sTech = 0;
    for (let i = 0; i < d.length; i += 4) { sAbs += d[i]; sRef += d[i + 1]; sTech += d[i + 3]; }
    return { mean: sAbs / Math.max(sRef, 1e-30), signed: (sTech - sRef) / Math.max(sRef, 1e-30), sRef, sTech };
  }

  async #reduce(refRT, techRT) {
    const w = refRT.width, h = refRT.height;
    this.block.value = Math.ceil(Math.max(w, h) / RED_SIZE);
    this.srcSize.value.set(w, h);
    this.redRef.value = refRT.texture;
    this.redTech.value = techRT.texture;
    this.renderer.setRenderTarget(this.redRT);
    this.redQuad.render(this.renderer);
    this.renderer.setRenderTarget(null);
    return this.renderer.readRenderTargetPixelsAsync(this.redRT, 0, 0, RED_SIZE, RED_SIZE);
  }

  // Returns { mean, worst, maxRef } computed on the GPU, then summed over 64x64 blocks in JS.
  async measure(refRT, techRT) {
    this.useMask.value = 0;
    const d = await this.#reduce(refRT, techRT);
    let sAbs = 0, sRef = 0, mAbs = 0, mRef = 0;
    for (let i = 0; i < d.length; i += 4) { sAbs += d[i]; sRef += d[i + 1]; mAbs = Math.max(mAbs, d[i + 2]); mRef = Math.max(mRef, d[i + 3]); }
    return { mean: sAbs / Math.max(sRef, 1e-30), worst: mAbs / Math.max(mRef, 1e-30), maxRef: mRef };
  }
}

export { mix };
