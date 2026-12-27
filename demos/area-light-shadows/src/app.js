import { createRenderer } from './renderer.js';
import { Reference } from './reference.js';
import { Techniques, SHADOW, TECH_LABEL } from './techniques.js';
import { Compare } from './compare.js';
import { lightOverlap } from './scene.js';
import { TOUR } from './tour.js';
import { columnShadowZone } from './zone.js';
import { createPacer, pace } from './pace.js';

const W = 960, H = 540;
// The noise of the reference inflates the measured error while it accumulates: by up to 0.05 point
// at 2048 samples in the large case of the tour, 0.04 at most from 4096 on. No number before.
const MEASURE_FROM = 4096;
const $ = (id) => document.getElementById(id);
const canvas = $('c');
const stage = $('stage');

function fatal(msg, keepImage = false) {
  const el = $('fatal');
  el.textContent = msg;
  el.hidden = false;
  if (!keepImage) document.body.classList.add('no-gpu');
}
const NO_GPU = 'This page needs WebGPU, or WebGL 2 with floating-point render targets, and this browser offers neither here. ' +
  'Try another browser or device, or turn on hardware acceleration.';

async function main() {
  let R;
  try {
    R = await createRenderer(canvas, W, H);
  } catch (e) {
    fatal(NO_GPU);
    return;
  }
  const { renderer, backend, adapter, revision } = R;
  if (!renderer.backend.isWebGPUBackend) {
    const gl = renderer.backend.gl;
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) { fatal(NO_GPU); return; }
    const n = $('notice');
    n.textContent = 'WebGPU is not available here, so the page runs on WebGL 2. The measurements are the same.';
    n.hidden = false;
  }

  let lost = false;
  const onLost = (message) => {
    if (lost) return;
    lost = true;
    const why = message && message !== 'Unknown reason' ? ` (${message})` : '';
    fatal(`The graphics device was lost${why}. Reload the page to start again.`);
  };
  renderer.onDeviceLost = (info) => onLost(info?.message);
  // three.js leaves out a WebGPU device that was destroyed; this page never destroys its own,
  // so any loss is reported
  renderer.backend.device?.lost.then((info) => onLost(info.message));

  const ref = new Reference(renderer, W, H);
  const tech = new Techniques(renderer, ref);
  const cmp = new Compare(renderer);
  // unshadowed reference and LTC, only while specular is on: their difference is the lighting
  // error that does not come from shadows (the LTC specular fit)
  const refNoVis = new Reference(renderer, W, H);
  const ltcOnly = new Techniques(renderer, refNoVis);

  $('pcf-rad').textContent = SHADOW.pcfAngle;
  $('pcss-cap').textContent = SHADOW.pcssMaxAngle;

  // ------------------------------------------------------------------ state
  const st = { caseKey: null, light: null, tech: 'pcf', split: 0.5, exposure: 2, view: 0, side: false };
  let gen = 0;                    // bumped whenever the measured quantity changes
  let smDirty = true, techDirty = true, displayDirty = true;
  let zone = null;                // { gen } while the column zone mask matches the light
  let result = null;              // last measure { m, z, l, spp, gen }
  const spec = () => $('specular').checked;
  const maxSpp = () => parseInt($('max').value, 10);
  const currentCase = () => TOUR.find((t) => t.key === st.caseKey);
  const zoneWanted = () => !!currentCase()?.zone;

  function applyLight() {
    const o = { specW: spec() ? 1 : 0 };
    ref.setState(st.light, o);
    if (spec()) refNoVis.setState(st.light, { ...o, visMode: 2 });
    smDirty = techDirty = displayDirty = true;
    gen++; result = null; zone = null;
    cmp.setMask(null);
  }
  function setTech(t) {
    st.tech = t;
    techDirty = displayDirty = true;
    gen++; result = null;
  }

  // ------------------------------------------------------------------ UI sync
  const fmt2 = (x) => x.toFixed(2);
  function syncUI() {
    for (const k of ['size', 'distance', 'roughness']) { $(k).value = st.light[k]; $(k + '-o').textContent = fmt2(st.light[k]) + (k === 'roughness' ? '' : ' m'); }
    $('exposure').value = st.exposure; $('exposure-o').textContent = fmt2(st.exposure);
    document.querySelector(`input[name=tech][value=${st.tech}]`).checked = true;
    document.querySelector(`input[name=shape][value=${st.light.shape}]`).checked = true;
    document.querySelector(`input[name=view][value="${st.view}"]`).checked = true;
    document.querySelector(`input[name=layout][value=${st.side ? 'side' : 'curtain'}]`).checked = true;
    for (const b of $('cases').children) b.setAttribute('aria-pressed', String(b.dataset.key === st.caseKey));
    const c = currentCase();
    $('case-text').textContent = c ? c.text : 'Your own settings: pick a case above to go back to a measured situation.';
    $('label-right').textContent = (st.view === 1 ? 'Error map: ' : '') + TECH_LABEL[st.tech];
    if (st.side) stage.setAttribute('aria-label', `Ray-traced reference and ${$('label-right').textContent}, ${cmp.layout.value === 2 ? 'one above the other' : 'side by side'}`);
    setSplit(st.split);
    cmp.exposure.value = st.exposure;
    cmp.view.value = st.view;
  }
  function setSplit(x) {
    st.split = Math.min(1, Math.max(0, x));
    cmp.split.value = st.split;
    $('grip').style.left = `${100 * st.split}%`;
    const pct = Math.round(100 * st.split);
    stage.setAttribute('aria-valuenow', String(pct));
    stage.setAttribute('aria-valuetext', `${pct} %: reference on the left, ${TECH_LABEL[st.tech]} on the right`);
    displayDirty = true;
  }

  // side by side: each image whole, at its own resolution, left and right; stacked on narrow screens
  const narrow = matchMedia('(max-width: 560px)');
  function applyLayout() {
    const mode = st.side ? (narrow.matches ? 2 : 1) : 0;
    renderer.setSize(mode === 1 ? 2 * W : W, mode === 2 ? 2 * H : H, false);
    cmp.layout.value = mode;
    stage.classList.toggle('side', mode === 1);
    stage.classList.toggle('stacked', mode === 2);
    if (mode === 0) {
      stage.setAttribute('role', 'slider'); stage.tabIndex = 0;
      stage.setAttribute('aria-label', 'Curtain between the reference and the technique');
    } else {
      stage.setAttribute('role', 'img'); stage.removeAttribute('tabindex');
    }
    $('hint').hidden = mode !== 0;
    displayDirty = true;
  }
  narrow.addEventListener('change', () => { if (st.side) { applyLayout(); kick(); } });

  function selectCase(c) {
    st.caseKey = c.key;
    st.light = { ...c.light };
    st.split = c.split; st.exposure = c.exposure;
    applyLight();
    setTech(c.tech);
    syncUI();
    if (c.zone === 'column') buildZone();
    kick();
  }
  async function buildZone() {
    const g = gen;
    const pos = await ref.readPositions();
    if (g !== gen) return;
    const { mask } = columnShadowZone(pos, st.light);
    cmp.setMask(mask, W, H);
    zone = { gen: g };
    result = null;
    kick();
  }
  function leaveCase() {
    if (st.caseKey === null) return;
    st.caseKey = null;
    syncUI();
  }

  // ------------------------------------------------------------------ controls
  const casesEl = $('cases');
  for (const c of TOUR) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = c.title; b.dataset.key = c.key;
    b.addEventListener('click', () => selectCase(c));
    casesEl.appendChild(b);
  }
  for (const r of document.querySelectorAll('input[name=tech]')) r.addEventListener('change', () => { setTech(r.value); syncUI(); kick(); });
  for (const r of document.querySelectorAll('input[name=view]')) r.addEventListener('change', () => { st.view = parseInt(r.value, 10); syncUI(); kick(); });
  for (const r of document.querySelectorAll('input[name=layout]')) r.addEventListener('change', () => { st.side = r.value === 'side'; applyLayout(); syncUI(); kick(); });
  for (const r of document.querySelectorAll('input[name=shape]')) {
    r.addEventListener('change', () => {
      const before = st.light.shape;
      st.light.shape = r.value;
      if (lightOverlap(st.light)) { st.light.shape = before; syncUI(); return; }
      applyLight(); leaveCase(); syncUI(); kick();
    });
  }
  for (const k of ['size', 'distance', 'roughness']) {
    $(k).addEventListener('input', () => {
      const before = st.light[k];
      st.light[k] = parseFloat($(k).value);
      if (lightOverlap(st.light)) st.light[k] = before;     // the light may not cut through an object
      if (st.light[k] !== before) { applyLight(); leaveCase(); }
      syncUI(); kick();
    });
  }
  $('exposure').addEventListener('input', () => { st.exposure = parseFloat($('exposure').value); syncUI(); kick(); });
  $('specular').addEventListener('change', () => { applyLight(); if (zoneWanted()) buildZone(); kick(); });
  $('max').addEventListener('change', () => { result = null; kick(); });

  // curtain: the mouse drags from the press; a finger moves it only through pointermove, which
  // the browser sends for horizontal gestures only (touch-action: pan-y keeps vertical swipes
  // for the page scroll)
  let dragId = null;
  const splitAt = (e) => { const r = canvas.getBoundingClientRect(); setSplit((e.clientX - r.left) / r.width); kick(); };
  stage.addEventListener('pointerdown', (e) => {
    if (st.side) return;
    dragId = e.pointerId;
    if (e.pointerType === 'mouse') { stage.setPointerCapture(e.pointerId); splitAt(e); }
  });
  stage.addEventListener('pointermove', (e) => { if (e.pointerId === dragId && (e.pointerType !== 'mouse' || e.buttons & 1)) splitAt(e); });
  for (const ev of ['pointerup', 'pointercancel']) stage.addEventListener(ev, (e) => { if (e.pointerId === dragId) dragId = null; });
  stage.addEventListener('keydown', (e) => {
    if (st.side) return;
    const step = e.shiftKey || e.key === 'PageUp' || e.key === 'PageDown' ? 0.1 : 0.02;
    const k = { ArrowLeft: -step, ArrowDown: -step, PageDown: -step, ArrowRight: step, ArrowUp: step, PageUp: step }[e.key];
    if (k !== undefined) setSplit(st.split + k);
    else if (e.key === 'Home') setSplit(0);
    else if (e.key === 'End') setSplit(1);
    else return;
    e.preventDefault();
    kick();
  });

  // ------------------------------------------------------------------ render on demand
  let scheduled = false, lastT = 0, wasHidden = document.hidden;
  const pacer = createPacer();
  let spf = pacer.spf;
  // a hidden tab gets no frames: the gap until it shows again says nothing about the machine
  document.addEventListener('visibilitychange', () => { if (document.hidden) wasHidden = true; });
  let frames = 0, fpsT0 = performance.now(), fpsN = 0, fps = 0, measuring = false, lastMeasure = 0;
  function kick() { if (!scheduled && !lost) { scheduled = true; requestAnimationFrame(frame); } }

  function needsWork() {
    const max = maxSpp();
    if (smDirty || techDirty || displayDirty || measuring) return true;
    if (ref.samples < max || (spec() && refNoVis.samples < max)) return true;
    if (zoneWanted() && !(zone && zone.gen === gen)) return true;
    return !(result && result.gen === gen && result.spp >= max && (!zoneWanted() || result.z) && (!spec() || result.l));
  }

  function frame(now) {
    scheduled = false;
    if (lost) return;
    frames++; fpsN++;
    // samples per frame follow the machine (pace.js), also while a setting is dragged; the first
    // frames (shader compilation), the first frame after a stop and the first after the tab was
    // hidden have no meaningful frame time
    spf = pace(pacer, now - lastT, !lastT || wasHidden || document.hidden || frames <= 2);
    wasHidden = false;
    lastT = now;
    if (smDirty) { tech.renderShadowMap(); if (spec()) ltcOnly.renderShadowMap(); smDirty = false; }
    if (techDirty) { tech.render(st.tech); if (spec()) ltcOnly.render('none'); techDirty = false; }
    const max = maxSpp();
    let stepped = false;
    if (ref.samples < max) { ref.step(Math.min(spf, max - ref.samples)); stepped = true; }
    if (spec() && refNoVis.samples < max) refNoVis.step(Math.min(spf, max - refNoVis.samples));
    if (stepped || displayDirty) { cmp.render(ref.target, tech.rt); displayDirty = false; }
    measure(now);
    if (now - fpsT0 > 500) { fps = (1000 * fpsN) / (now - fpsT0); fpsT0 = now; fpsN = 0; }
    if (needsWork()) kick();
    else { lastT = 0; fpsN = 0; }
    texts();
  }

  function measure(now) {
    if (measuring) return;
    const max = maxSpp();
    const done = ref.samples >= max && (!spec() || refNoVis.samples >= max);
    if (ref.samples < MEASURE_FROM) return;
    if (!done && now - lastMeasure < 400) return;
    const withZone = !!(zone && zone.gen === gen);
    if (result && result.gen === gen && result.spp === ref.samples && (!withZone || result.z) && (!spec() || result.l)) return;
    measuring = true; lastMeasure = now;
    const g = gen, spp = ref.samples;
    Promise.all([
      cmp.measure(ref.target, tech.rt),
      withZone ? cmp.measureZone(ref.target, tech.rt) : null,
      spec() && refNoVis.samples >= MEASURE_FROM ? cmp.measure(refNoVis.target, ltcOnly.rt) : null,
    ]).then(([m, z, l]) => {
      measuring = false;
      if (g === gen) { result = { m, z, l, spp, gen: g }; texts(); }
      kick();
    }, () => { measuring = false; kick(); });
  }

  const pct1 = (x) => `${(100 * x).toFixed(1)}\u00a0%`;     // no line break before the % sign
  function texts() {
    const r = result && result.gen === gen ? result : null;
    const max = maxSpp();
    $('mean').textContent = r ? pct1(r.m.mean) : `measuring… (${Math.min(ref.samples, MEASURE_FROM)} of ${MEASURE_FROM} samples)`;
    const zl = $('zone-line');
    zl.hidden = !zoneWanted();
    if (zoneWanted()) zl.textContent = `In the column's shadow alone: mean error ${r && r.z ? pct1(r.z.mean) : 'measuring…'}`;
    $('worst').textContent = r ? `Worst pixel: ${(100 * r.m.worst).toFixed(0)}\u00a0% of the brightest reference pixel.` : 'Worst pixel: measuring…';
    const ll = $('ltc-line');
    ll.hidden = !spec();
    if (spec()) ll.textContent = `Part of the mean error that does not come from shadows (LTC specular approximation, measured without shadows): ${r && r.l ? pct1(r.l.mean) : 'measuring…'}`;
    const running = scheduled;
    $('status').textContent = `${backend} · three.js r${revision} · GPU: ${adapter || 'not reported'} · reference ${ref.samples} of ${max} samples per pixel · ` +
      `${spf} samples per frame · ${running ? `${fps.toFixed(0)} frames/s` : 'idle, rendering stopped'} · ${frames} frames drawn`;
  }

  selectCase(TOUR.find((t) => t.key === 'medium'));
}

main().catch((e) => { fatal(`The page stopped on an error: ${e?.message || e}`); });
