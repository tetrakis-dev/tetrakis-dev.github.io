// The four preset cases of the tour. Each sentence was checked against the measured errors
// (reference at 65,536 samples per pixel).
import { DEFAULT_LIGHT } from './scene.js';

// errors, zoneErrors: mean error of each technique over the image and in the column's shadow,
// without specular, computed with this page's own code (Compare.measure, measureZone) at
// TOUR_SAMPLES samples per pixel. To be computed again after any change to the scene, the cases,
// the reference or the techniques.
export const TOUR_SAMPLES = 65536;

export const TOUR = [
  {
    key: 'small',
    title: 'Small light',
    light: { ...DEFAULT_LIGHT, shape: 'rect', size: 0.1, distance: 1.6 },
    tech: 'pcf', split: 0.76, exposure: 2.0,
    errors: { none: 0.09301, hard: 0.00449, pcf: 0.02300, pcss: 0.00268 },
    text: 'With a 0.1 m light, a hard shadow is almost enough and the fixed blur is too wide.',
  },
  {
    key: 'medium',
    title: 'Medium light',
    light: { ...DEFAULT_LIGHT, shape: 'rect', size: 1.0, distance: 1.6 },
    tech: 'pcf', split: 0.76, exposure: 2.0,
    errors: { none: 0.09247, hard: 0.03742, pcf: 0.02541, pcss: 0.03025 },
    text: 'With a 1 m light, the fixed blur happens to fit and even beats the variable penumbra.',
  },
  {
    key: 'large',
    title: 'Large, close light',
    light: { ...DEFAULT_LIGHT, shape: 'rect', size: 2.0, distance: 0.95 },
    tech: 'pcss', split: 0.75, exposure: 1.0,
    errors: { none: 0.20210, hard: 0.16838, pcf: 0.15580, pcss: 0.10411 },
    text: 'With a 2 m light at 0.95 m, every technique is clearly off.',
  },
  {
    key: 'column',
    title: 'Thin column',
    light: { ...DEFAULT_LIGHT, shape: 'rect', size: 0.3, distance: 1.6, x: -0.6, z: 0.3 },
    tech: 'pcss', split: 0.54, exposure: 2.0, zone: 'column',
    errors: { none: 0.09049, hard: 0.01228, pcf: 0.01335, pcss: 0.00961 },
    zoneErrors: { none: 0.57121, hard: 0.46019, pcf: 0.11977, pcss: 0.38069 },
    text: 'The variable penumbra turns the column\'s shadow into a thin line that is too dark, and loses its soft sides.',
  },
];
