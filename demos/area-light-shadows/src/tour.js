// The four preset cases of the tour. Each sentence was checked against the measured errors
// (reference at 65,536 samples per pixel).
import { DEFAULT_LIGHT } from './scene.js';

export const TOUR = [
  {
    key: 'small',
    title: 'Small light',
    light: { ...DEFAULT_LIGHT, shape: 'rect', size: 0.1, distance: 1.6 },
    tech: 'pcf', split: 0.76, exposure: 2.0,
    text: 'With a 0.1 m light, a hard shadow is almost enough and the fixed blur is too wide.',
  },
  {
    key: 'medium',
    title: 'Medium light',
    light: { ...DEFAULT_LIGHT, shape: 'rect', size: 1.0, distance: 1.6 },
    tech: 'pcf', split: 0.76, exposure: 2.0,
    text: 'With a 1 m light, the fixed blur happens to fit and even beats the variable penumbra.',
  },
  {
    key: 'large',
    title: 'Large, close light',
    light: { ...DEFAULT_LIGHT, shape: 'rect', size: 2.0, distance: 0.95 },
    tech: 'pcss', split: 0.75, exposure: 1.0,
    text: 'With a 2 m light at 0.95 m, every technique is clearly off.',
  },
  {
    key: 'column',
    title: 'Thin column',
    light: { ...DEFAULT_LIGHT, shape: 'rect', size: 0.3, distance: 1.6, x: -0.6, z: 0.3 },
    tech: 'pcss', split: 0.54, exposure: 2.0, zone: 'column',
    text: 'The variable penumbra turns the column\'s shadow into a thin line that is too dark, and loses its soft sides.',
  },
];
